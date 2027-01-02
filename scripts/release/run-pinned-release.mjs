/**
 * Non-circular deterministic pinned release & rollback runner.
 *
 * Designed to execute ONLY inside private release orchestration (or disposable synthetic Git rehearsals) —
 * never inside public GitHub Actions workflows with genuine data.
 *
 * Three strictly separate checkouts (ZERO circular SHA dependency):
 *   1. `workDir`       -> Public builder code checkout (actual Git HEAD verified against pin.public_code_sha)
 *   2. `inputsRoot`    -> Immutable inputs checkout (actual Git HEAD verified against pin.inputs_repo_sha;
 *                         clean working tree required; MUST NOT contain release-pin.json or release-record.json)
 *   3. `manifestsRoot` -> Separate approval manifest & append-only release ledger checkout (actual Git HEAD
 *                         verified against --manifest-sha when supplied; holds release-pin.json and historical
 *                         trusted release-record.json for rollback without mutating approved input commits)
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildReleaseRecord, isPathInside, sha256File, verifyReleasePin } from "./release-pin.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_WORK_DIR = path.resolve(__dirname, "..", "..");

function parseCli(argv) {
  const get = (flag) => {
    const idx = argv.indexOf(flag);
    return idx >= 0 ? argv[idx + 1] : null;
  };
  return {
    pinPath: get("--pin"),
    trustedRecordPath: get("--trusted-record"),
    currentWithdrawalsPath: get("--current-withdrawals"),
    inputsRoot: get("--inputs-root"),
    manifestsRoot: get("--manifests-root"),
    environment: get("--environment"),
    codeSha: get("--code-sha"),
    inputsSha: get("--inputs-sha"),
    manifestSha: get("--manifest-sha"),
    publicationMode: get("--publication-mode"),
    publicationScope: get("--publication-scope"),
    recordOut: get("--record-out"),
    basePath: get("--base-path") || "/",
    workDir: get("--work-dir") ? path.resolve(get("--work-dir")) : DEFAULT_WORK_DIR,
    isRollback: argv.includes("--rollback"),
    requireGit: argv.includes("--require-git"),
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

function gitCapture(dir, args) {
  return spawnSync("git", ["-C", dir, ...args], { encoding: "utf8" });
}

/** Verify actual Git commit HEAD and clean working tree for a checkout directory. */
export function verifyGitCheckout(dir, expectedSha, label, { requireGit = false, requireClean = true } = {}) {
  const probe = gitCapture(dir, ["rev-parse", "--is-inside-work-tree"]);
  const isGit = probe.status === 0 && probe.stdout.trim() === "true";
  if (!isGit) {
    if (requireGit) {
      throw new Error(`Git verification failed: ${label} (${dir}) is not a Git repository checkout`);
    }
    return null;
  }
  const headRes = gitCapture(dir, ["rev-parse", "HEAD"]);
  if (headRes.status !== 0) {
    throw new Error(`Git verification failed: unable to resolve HEAD in ${label} (${dir})`);
  }
  const actualSha = headRes.stdout.trim().toLowerCase();
  if (expectedSha && actualSha !== expectedSha.toLowerCase()) {
    throw new Error(
      `Git revision mismatch in ${label}: actual HEAD ${actualSha} does not match expected ${expectedSha.toLowerCase()}`
    );
  }
  if (requireClean) {
    const statusRes = gitCapture(dir, ["status", "--porcelain"]);
    if (statusRes.status !== 0) {
      throw new Error(`Git verification failed: unable to inspect status of ${label}`);
    }
    const dirty = statusRes.stdout.trim();
    if (dirty) {
      throw new Error(`Altered or untracked files detected in ${label} checkout:\n${dirty}`);
    }
  }
  return actualSha;
}

export function runPinnedRelease({
  pinPath,
  trustedRecordPath = null,
  currentWithdrawalsPath = null,
  inputsRoot,
  manifestsRoot = null,
  environment,
  codeSha,
  inputsSha,
  manifestSha = null,
  publicationMode = null,
  publicationScope = null,
  recordOut,
  basePath = "/",
  workDir = DEFAULT_WORK_DIR,
  isRollback = false,
  requireGit = false,
}) {
  if (!pinPath || !inputsRoot || !environment || !codeSha || !inputsSha || !recordOut) {
    throw new Error(
      "Missing required arguments: --pin, --inputs-root, --environment, --code-sha, --inputs-sha, --record-out"
    );
  }
  const absPinPath = path.resolve(pinPath);
  const absTrustedRecordPath = trustedRecordPath ? path.resolve(trustedRecordPath) : null;
  const absInputsRoot = path.resolve(inputsRoot);
  const absManifestsRoot = manifestsRoot ? path.resolve(manifestsRoot) : null;
  const absWorkDir = path.resolve(workDir);
  const distDir = path.join(absWorkDir, "dist");
  const absRecordOut = path.resolve(recordOut);

  // Private release metadata must NEVER be written inside the hashed public dist/ tree
  if (isPathInside(distDir, absRecordOut)) {
    throw new Error(`--record-out (${absRecordOut}) must be strictly outside dist/ (${distDir})`);
  }

  // Enforce non-circular checkout separation when manifestsRoot is provided
  if (absManifestsRoot) {
    if (isPathInside(absInputsRoot, absManifestsRoot) || isPathInside(absManifestsRoot, absInputsRoot)) {
      throw new Error("Circular checkout detected: manifestsRoot and inputsRoot must be separate directories");
    }
    if (!isPathInside(absManifestsRoot, absPinPath)) {
      throw new Error(`Approval manifest (${absPinPath}) must live inside manifestsRoot (${absManifestsRoot})`);
    }
    if (absTrustedRecordPath && !isPathInside(absManifestsRoot, absTrustedRecordPath)) {
      throw new Error(`Trusted rollback record (${absTrustedRecordPath}) must live inside manifestsRoot (${absManifestsRoot})`);
    }
  }

  // Verify actual Git revisions & clean checkouts (public code, immutable inputs, and manifests/ledger)
  const actualCodeSha = verifyGitCheckout(absWorkDir, codeSha, "public-app", {
    requireGit,
    requireClean: false, // public-app may have git-ignored node_modules symlink or build output
  });
  const actualInputsSha = verifyGitCheckout(absInputsRoot, inputsSha, "private-inputs", {
    requireGit,
    requireClean: true,
  });
  const actualManifestSha = absManifestsRoot
    ? verifyGitCheckout(absManifestsRoot, manifestSha, "private-manifests", {
        requireGit,
        requireClean: true,
      })
    : manifestSha
    ? manifestSha.toLowerCase()
    : null;

  let activeWithdrawals = null;
  if (currentWithdrawalsPath) {
    const absCurW = path.resolve(currentWithdrawalsPath);
    if (!fs.existsSync(absCurW)) {
      throw new Error(`Authoritative current withdrawal register not found: ${absCurW}`);
    }
    const parsedW = JSON.parse(fs.readFileSync(absCurW, "utf8"));
    if (!Array.isArray(parsedW)) {
      throw new Error(`Authoritative current withdrawal register must be a JSON array: ${absCurW}`);
    }
    activeWithdrawals = parsedW;
  }

  const manifestSha256 = sha256File(absPinPath);
  const pin = JSON.parse(fs.readFileSync(absPinPath, "utf8"));
  const verified = verifyReleasePin(pin, absInputsRoot, {
    pinPath: absPinPath,
    manifestSha256,
    expectedEnvironment: environment,
    expectedCodeSha: actualCodeSha || codeSha,
    expectedInputsSha: actualInputsSha || inputsSha,
    expectedPublicationMode: publicationMode,
    expectedPublicationScope: publicationScope,
    isRollback,
    trustedRecordPath: absTrustedRecordPath,
    activeWithdrawals,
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
    "--publication-scope",
    verified.publicationScope,
    "--roster",
    verified.rosterPath,
    "--sources",
    verified.sourcesPath,
    "--release-timestamp",
    verified.releaseTimestamp,
    "--require-release-timestamp",
  ];
  if (verified.officialWindowEndMonth) {
    buildDataArgs.push("--official-window-end", verified.officialWindowEndMonth);
  }
  if (verified.withdrawalsPath) {
    buildDataArgs.push("--withdrawals", verified.withdrawalsPath);
  }
  if (Object.keys(zipMembersByPath).length > 0) {
    buildDataArgs.push("--zip-members-json", JSON.stringify(zipMembersByPath));
  }
  for (const bp of verified.bundlePaths) {
    buildDataArgs.push("--bundles", bp);
  }

  const buildEnv = {
    LOGALAB_BUILD_MODE: "production",
    LOGALAB_TARGET_ENVIRONMENT: verified.environment,
    LOGALAB_DEPLOYMENT_STAGE: verified.deployment.deployment_stage,
    LOGALAB_ACCESS_REQUIRED: String(verified.deployment.cloudflare_access_required),
    LOGALAB_PUBLICATION_MODE: verified.publicationMode,
    LOGALAB_PUBLICATION_SCOPE: verified.publicationScope,
    LOGALAB_RELEASE_TIMESTAMP: verified.releaseTimestamp,
    VITE_BASE_PATH: basePath,
    LOGALAB_PUBLIC_ORIGIN: verified.deployment.target_origin,
    VITE_PUBLIC_ORIGIN: verified.deployment.target_origin,
    VITE_CORRECTIONS_EMAIL: verified.deployment.corrections_email,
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
    inputsPackManifestSha256: verified.inputsPackManifestSha256,
    manifestCommitSha: actualManifestSha,
    manifestSha256,
    releaseTimestamp: verified.releaseTimestamp,
    publicationMode: verified.publicationMode,
    publicationScope: verified.publicationScope,
    officialWindowEndMonth: verified.officialWindowEndMonth,
    rosterVersion: verified.rosterVersionCode,
    rosterSha256: verified.rosterSha256,
    sourcesSha256: verified.sourcesSha256,
    bundles: verified.bundles,
    distDir,
    ownerApproval: verified.ownerApproval,
    deployment: verified.deployment,
    previousReleaseId: verified.previousReleaseId,
    expectedDistTreeSha256: verified.expectedDistTreeSha256,
    trustedRollbackRecordSha256: verified.trustedRollbackRecordSha256,
    isRollback,
  });

  fs.mkdirSync(path.dirname(absRecordOut), { recursive: true });
  fs.writeFileSync(absRecordOut, `${JSON.stringify(record, null, 2)}\n`, "utf8");
  console.log(
    `[run-pinned-release] ${isRollback ? "ROLLBACK " : ""}OK release_id=${record.release_id} env=${record.environment} scope=${record.publication_scope} mode=${record.publication_mode} files=${record.dist_file_count} dist_tree_sha256=${record.dist_tree_sha256}`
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
