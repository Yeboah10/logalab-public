/**
 * Single deterministic pinned release & rollback runner.
 *
 * Designed to be executed ONLY inside private release orchestration (or synthetic local/CI tests) —
 * never inside public GitHub Actions workflows with genuine data.
 *
 * Guarantees:
 * - Verifies the approved release-pin.json manifest against actual checked-out code & inputs commit SHAs,
 *   target environment, optional requested publication mode, exact roster/source/bundle digests, and
 *   zero extra unapproved ZIP files.
 * - Builds strictly from the exact verified file paths and fixed release_timestamp listed in the manifest
 *   (never scanning a bundle directory or using wall-clock time inside dist/).
 * - Runs the full pipeline: build-public-data -> tsc -b -> vite build -> prerender-routes -> audit-dist.
 * - Computes deterministic dist_tree_sha256, requires exact expected_dist_tree_sha256 match on --rollback,
 *   and writes private release-record.json strictly OUTSIDE dist/.
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildReleaseRecord, sha256File, verifyReleasePin } from "./release-pin.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_WORK_DIR = path.resolve(__dirname, "..", "..");

function parseCli(argv) {
  const get = (flag) => {
    const idx = argv.indexOf(flag);
    return idx >= 0 ? argv[idx + 1] : null;
  };
  return {
    pinPath: get("--pin"),
    inputsRoot: get("--inputs-root"),
    environment: get("--environment"),
    codeSha: get("--code-sha"),
    inputsSha: get("--inputs-sha"),
    publicationMode: get("--publication-mode"),
    recordOut: get("--record-out"),
    basePath: get("--base-path") || "/",
    workDir: get("--work-dir") ? path.resolve(get("--work-dir")) : DEFAULT_WORK_DIR,
    isRollback: argv.includes("--rollback"),
  };
}

function runChecked(cmd, args, { cwd, env }) {
  const res = spawnSync(cmd, args, {
    cwd,
    env: { ...process.env, ...env },
    stdio: "inherit",
  });
  if (res.status !== 0) {
    throw new Error(`Command failed (${res.status}): ${cmd} ${args.join(" ")}`);
  }
}

export function runPinnedRelease({
  pinPath,
  inputsRoot,
  environment,
  codeSha,
  inputsSha,
  publicationMode = null,
  recordOut,
  basePath = "/",
  workDir = DEFAULT_WORK_DIR,
  isRollback = false,
}) {
  if (!pinPath || !inputsRoot || !environment || !codeSha || !inputsSha || !recordOut) {
    throw new Error(
      "Missing required arguments: --pin, --inputs-root, --environment, --code-sha, --inputs-sha, --record-out"
    );
  }
  const absPinPath = path.resolve(pinPath);
  const absInputsRoot = path.resolve(inputsRoot);
  const absWorkDir = path.resolve(workDir);
  const distDir = path.join(absWorkDir, "dist");
  const absRecordOut = path.resolve(recordOut);

  // Private release metadata must NEVER be written inside the hashed public dist/ tree
  const relToDist = path.relative(distDir, absRecordOut);
  if (!relToDist.startsWith("..") && !path.isAbsolute(relToDist)) {
    throw new Error(`--record-out (${absRecordOut}) must be strictly outside dist/ (${distDir})`);
  }

  const manifestSha256 = sha256File(absPinPath);
  const pin = JSON.parse(fs.readFileSync(absPinPath, "utf8"));
  const verified = verifyReleasePin(pin, absInputsRoot, {
    expectedEnvironment: environment,
    expectedCodeSha: codeSha,
    expectedInputsSha: inputsSha,
    expectedPublicationMode: publicationMode,
    isRollback,
  });

  const zipMembersByPath = {};
  for (const b of verified.bundles) {
    if (b.zipMember) zipMembersByPath[b.absPath] = b.zipMember;
  }

  const buildDataArgs = [
    "scripts/build-public-data.mjs",
    "--mode",
    "production",
    "--publication-mode",
    verified.publicationMode,
    "--roster",
    verified.rosterPath,
    "--sources",
    verified.sourcesPath,
    "--release-timestamp",
    verified.releaseTimestamp,
    "--require-release-timestamp",
  ];
  if (Object.keys(zipMembersByPath).length > 0) {
    buildDataArgs.push("--zip-members-json", JSON.stringify(zipMembersByPath));
  }
  // Pass ONLY exact pinned bundle paths — never a directory scan
  for (const bp of verified.bundlePaths) {
    buildDataArgs.push("--bundles", bp);
  }

  const buildEnv = {
    LOGALAB_BUILD_MODE: "production",
    LOGALAB_PUBLICATION_MODE: verified.publicationMode,
    LOGALAB_RELEASE_TIMESTAMP: verified.releaseTimestamp,
    VITE_BASE_PATH: basePath,
  };

  runChecked("node", buildDataArgs, { cwd: absWorkDir, env: buildEnv });
  runChecked("npx", ["tsc", "-b"], { cwd: absWorkDir, env: buildEnv });
  runChecked("npx", ["vite", "build"], { cwd: absWorkDir, env: buildEnv });
  runChecked("node", ["scripts/prerender-routes.mjs"], { cwd: absWorkDir, env: buildEnv });
  runChecked("node", ["scripts/audit-dist.mjs", "--mode", "production", "--dist", distDir], {
    cwd: absWorkDir,
    env: buildEnv,
  });

  const record = buildReleaseRecord({
    releaseId: verified.releaseId,
    environment: verified.environment,
    publicCodeSha: verified.publicCodeSha,
    inputsRepoSha: verified.inputsRepoSha,
    manifestSha256,
    releaseTimestamp: verified.releaseTimestamp,
    publicationMode: verified.publicationMode,
    rosterVersion: verified.rosterVersionCode,
    rosterSha256: verified.rosterSha256,
    sourcesSha256: verified.sourcesSha256,
    bundles: verified.bundles,
    distDir,
    ownerApproval: verified.ownerApproval,
    previousReleaseId: verified.previousReleaseId,
    expectedDistTreeSha256: verified.expectedDistTreeSha256,
    isRollback,
  });

  fs.mkdirSync(path.dirname(absRecordOut), { recursive: true });
  fs.writeFileSync(absRecordOut, `${JSON.stringify(record, null, 2)}\n`, "utf8");
  console.log(
    `[run-pinned-release] ${isRollback ? "ROLLBACK " : ""}OK release_id=${record.release_id} env=${record.environment} mode=${record.publication_mode} files=${record.dist_file_count} dist_tree_sha256=${record.dist_tree_sha256}`
  );
  return record;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    runPinnedRelease(parseCli(process.argv.slice(2)));
  } catch (err) {
    console.error(`[run-pinned-release] ERROR: ${err.message}`);
    process.exit(1);
  }
}
