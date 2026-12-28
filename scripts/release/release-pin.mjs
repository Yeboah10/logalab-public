/**
 * Release pinning, input digest verification, deterministic dist tree hashing,
 * and rollback manifest verification for Staging & Production releases.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { VALID_PUBLICATION_MODES } from "../pipeline/publication-policy.mjs";

const SHA256_RE = /^[a-f0-9]{64}$/i;
const GIT_SHA_RE = /^[a-f0-9]{40}$/i;

export function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function walkSorted(dir, rootDir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkSorted(full, rootDir, out);
    else out.push(path.relative(rootDir, full).replace(/\\/g, "/"));
  }
  return out;
}

/** Deterministic SHA-256 over relative paths and contents of every file in dist/. */
export function computeDistTreeSha256(distDir) {
  if (!fs.existsSync(distDir)) throw new Error(`dist directory not found: ${distDir}`);
  const rels = walkSorted(distDir, distDir);
  const hash = crypto.createHash("sha256");
  for (const rel of rels) {
    hash.update(rel);
    hash.update("\0");
    hash.update(sha256File(path.join(distDir, rel)));
    hash.update("\n");
  }
  return { fileCount: rels.length, treeSha256: hash.digest("hex") };
}

/** Validate a release-pin.json object and verify every pinned input file matches its exact SHA-256. */
export function verifyReleasePin(pin, inputsRoot, { expectedEnvironment = null, expectedCodeSha = null } = {}) {
  const fail = (msg) => {
    throw new Error(`Invalid release pin: ${msg}`);
  };
  if (!pin || typeof pin !== "object") fail("pin must be an object");
  if (pin.schema_version !== "logalab_release_pin_v1") fail("schema_version must be logalab_release_pin_v1");
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}-[a-z0-9-]+$/.test(pin.release_id || "")) fail("invalid release_id");
  if (pin.environment !== "staging" && pin.environment !== "production") fail("environment must be staging or production");
  if (expectedEnvironment && pin.environment !== expectedEnvironment) {
    fail(`environment "${pin.environment}" does not match target "${expectedEnvironment}"`);
  }
  if (!GIT_SHA_RE.test(pin.public_code_sha || "")) fail("public_code_sha must be a 40-char git commit SHA");
  if (expectedCodeSha && pin.public_code_sha.toLowerCase() !== expectedCodeSha.toLowerCase()) {
    fail(`checked-out code SHA ${expectedCodeSha} does not match pinned public_code_sha ${pin.public_code_sha}`);
  }
  if (!VALID_PUBLICATION_MODES.has(pin.publication_mode)) fail(`invalid publication_mode "${pin.publication_mode}"`);
  if (!pin.owner_approval?.approved_by || !pin.owner_approval?.approved_at) {
    fail("owner_approval (approved_by, approved_at) is required");
  }
  if (!pin.roster || pin.roster.certified !== true || !SHA256_RE.test(pin.roster.sha256 || "")) {
    fail("roster must specify certified: true and a valid 64-hex sha256");
  }
  const rosterAbs = path.resolve(inputsRoot, pin.roster.path);
  if (!fs.existsSync(rosterAbs)) fail(`pinned roster file not found: ${pin.roster.path}`);
  const actualRosterSha = sha256File(rosterAbs);
  if (actualRosterSha !== pin.roster.sha256.toLowerCase()) {
    fail(`roster SHA-256 mismatch: expected ${pin.roster.sha256}, observed ${actualRosterSha}`);
  }

  let sourcesAbs = null;
  if (pin.sources) {
    if (!SHA256_RE.test(pin.sources.sha256 || "")) fail("sources.sha256 must be a valid 64-hex SHA-256");
    sourcesAbs = path.resolve(inputsRoot, pin.sources.path);
    if (!fs.existsSync(sourcesAbs)) fail(`pinned sources file not found: ${pin.sources.path}`);
    const actualSourcesSha = sha256File(sourcesAbs);
    if (actualSourcesSha !== pin.sources.sha256.toLowerCase()) {
      fail(`sources SHA-256 mismatch: expected ${pin.sources.sha256}, observed ${actualSourcesSha}`);
    }
  }

  if (!Array.isArray(pin.bundles) || pin.bundles.length === 0) fail("bundles array must contain at least one pinned bundle");
  const bundlePaths = [];
  for (const b of pin.bundles) {
    if (!SHA256_RE.test(b.bundle_sha256 || "")) fail(`bundle ${b.path}: bundle_sha256 must be 64-hex`);
    const abs = path.resolve(inputsRoot, b.path);
    if (!fs.existsSync(abs)) fail(`pinned bundle not found: ${b.path}`);
    const actual = sha256File(abs);
    if (actual !== b.bundle_sha256.toLowerCase()) {
      fail(`bundle ${b.path} SHA-256 mismatch: expected ${b.bundle_sha256}, observed ${actual}`);
    }
    bundlePaths.push(abs);
  }

  return {
    releaseId: pin.release_id,
    environment: pin.environment,
    publicationMode: pin.publication_mode,
    rosterPath: rosterAbs,
    sourcesPath: sourcesAbs,
    bundlePaths,
    previousReleaseId: pin.previous_release_id || null,
    expectedDistTreeSha256: pin.expected_dist_tree_sha256 || null,
  };
}

export function buildReleaseRecord({
  releaseId,
  environment,
  publicCodeSha,
  inputsRef,
  publicationMode,
  rosterVersion,
  rosterSha256,
  bundleFiles,
  distDir,
  previousReleaseId = null,
  isRollback = false,
}) {
  const distSummary = computeDistTreeSha256(distDir);
  return {
    schema_version: "logalab_release_record_v1",
    release_id: releaseId,
    environment,
    is_rollback: Boolean(isRollback),
    built_at: new Date().toISOString(),
    public_code_sha: publicCodeSha,
    inputs_repo_ref: inputsRef,
    publication_mode: publicationMode,
    roster_version: rosterVersion,
    roster_sha256: rosterSha256,
    bundles: bundleFiles.map((fp) => ({ filename: path.basename(fp), sha256: sha256File(fp) })),
    previous_release_id: previousReleaseId,
    dist_file_count: distSummary.fileCount,
    dist_tree_sha256: distSummary.treeSha256,
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  const flag = (k) => {
    const i = args.indexOf(k);
    return i >= 0 ? args[i + 1] : null;
  };
  const cmd = args[0];
  try {
    if (cmd === "verify-pin") {
      const pinPath = flag("--pin");
      const inputsRoot = flag("--inputs-root");
      const pin = JSON.parse(fs.readFileSync(pinPath, "utf8"));
      const verified = verifyReleasePin(pin, inputsRoot, {
        expectedEnvironment: flag("--environment"),
        expectedCodeSha: flag("--code-sha"),
      });
      console.log(JSON.stringify(verified, null, 2));
    } else if (cmd === "record") {
      const distDir = flag("--dist") || "dist";
      const outPath = flag("--out") || "release-record.json";
      const bundlesDir = flag("--bundles");
      const bundleFiles = bundlesDir && fs.existsSync(bundlesDir)
        ? fs.readdirSync(bundlesDir).filter((n) => n.endsWith(".zip")).sort().map((n) => path.join(bundlesDir, n))
        : [];
      const rosterPath = flag("--roster");
      const rosterRaw = rosterPath ? JSON.parse(fs.readFileSync(rosterPath, "utf8")) : {};
      const rec = buildReleaseRecord({
        releaseId: flag("--release-id") || `manual-${new Date().toISOString().slice(0, 10)}`,
        environment: flag("--environment") || "staging",
        publicCodeSha: flag("--code-sha") || "unknown",
        inputsRef: flag("--inputs-ref") || "unknown",
        publicationMode: flag("--publication-mode") || "charts_tables",
        rosterVersion: rosterRaw.roster_version || "unknown",
        rosterSha256: rosterPath ? sha256File(rosterPath) : "unknown",
        bundleFiles,
        distDir,
        previousReleaseId: flag("--previous-release-id") || null,
        isRollback: args.includes("--rollback"),
      });
      const expectedTree = flag("--expected-dist-sha");
      if (expectedTree && rec.dist_tree_sha256 !== expectedTree.toLowerCase()) {
        throw new Error(`Rollback dist tree hash mismatch: expected ${expectedTree}, got ${rec.dist_tree_sha256}`);
      }
      fs.writeFileSync(outPath, `${JSON.stringify(rec, null, 2)}\n`, "utf8");
      console.log(`[release-pin] Wrote ${outPath} (dist_tree_sha256=${rec.dist_tree_sha256}, files=${rec.dist_file_count})`);
    } else {
      throw new Error("Usage: node scripts/release/release-pin.mjs <verify-pin|record> ...");
    }
  } catch (err) {
    console.error(`[release-pin] ERROR: ${err.message}`);
    process.exit(1);
  }
}
