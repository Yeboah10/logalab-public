/**
 * CI: positive pinned production-format build, full Vite+prerender byte-for-byte reproducibility proof,
 * and rollback recovery + rejection proof in completely isolated temporary workspaces.
 *
 * Uses TEST-ONLY synthetic bundles, a synthetic verified source map, and a synthetic certified roster
 * (tests/helpers). Every temporary workspace has fixtures/demo/ deleted to prove production never depends
 * on demo data. Nothing from this run is deployed or uploaded: temp directories are deleted on exit.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { computeDistTreeSha256, sha256File } from "../release/release-pin.mjs";
import { runPinnedRelease } from "../release/run-pinned-release.mjs";
import { defaultRow, makeBundleZip, makeTestRoster } from "../../tests/helpers/bundle-fixture.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "logalab-repro-prod-"));
const SKIP = new Set(["node_modules", "dist", ".git", "tsconfig.tsbuildinfo"]);
const CODE_SHA = "1".repeat(40);
const INPUTS_SHA_R1 = "2".repeat(40);
const INPUTS_SHA_R2 = "3".repeat(40);

function cleanup() {
  fs.rmSync(tmp, { recursive: true, force: true });
}

function makeCleanWorkspace(name) {
  const work = path.join(tmp, name);
  fs.cpSync(ROOT, work, {
    recursive: true,
    filter: (src) => {
      const rel = path.relative(ROOT, src);
      if (!rel) return true;
      const top = rel.split(path.sep)[0];
      if (SKIP.has(top)) return false;
      if (rel === path.join("public", "data") || rel.startsWith(path.join("public", "data") + path.sep)) return false;
      if (rel === path.join("fixtures", "demo") || rel.startsWith(path.join("fixtures", "demo") + path.sep)) return false;
      return true;
    },
  });
  fs.symlinkSync(path.join(ROOT, "node_modules"), path.join(work, "node_modules"), "dir");
  if (fs.existsSync(path.join(work, "fixtures", "demo"))) {
    throw new Error("demo fixtures must be absent in isolated production workspace");
  }
  return work;
}

function createSyntheticInputs({ name, includeV2, inputsSha, releaseId, previousReleaseId = null, expectedDistSha = null }) {
  const dir = path.join(tmp, name);
  fs.mkdirSync(path.join(dir, "roster"), { recursive: true });
  fs.mkdirSync(path.join(dir, "sources"), { recursive: true });
  fs.mkdirSync(path.join(dir, "bundles"), { recursive: true });
  fs.mkdirSync(path.join(dir, "releases"), { recursive: true });

  const rosterPath = path.join(dir, "roster", "certified_roster.json");
  fs.writeFileSync(rosterPath, JSON.stringify(makeTestRoster()));

  const v1Path = path.join(dir, "bundles", "2026-07-v1.zip");
  const v1Bytes = makeBundleZip({
    releaseVersion: 1,
    documentSha: "a".repeat(64),
    manifestOverrides: { published_at: "2026-07-20" },
  });
  fs.writeFileSync(v1Path, v1Bytes);

  const sources = [
    {
      sharing_month: "2026-07",
      release_version: 1,
      role: "primary_workbook",
      document_sha256: "a".repeat(64),
      publisher: "National Bureau of Statistics (NBS)",
      report_title: "Synthetic FAAC July 2026 Disbursement v1",
      zip_member: "Synthetic_July_2026_v1.xlsx",
      public_url: "https://nigerianstat.gov.ng/resource/synthetic-july-2026-v1.zip",
      verified: true,
    },
  ];

  const bundles = [
    {
      sharing_month: "2026-07",
      release_version: 1,
      path: "bundles/2026-07-v1.zip",
      bundle_sha256: sha256File(v1Path),
      workbook_sha256: "a".repeat(64),
      zip_member: "Synthetic_July_2026_v1.xlsx",
    },
  ];

  if (includeV2) {
    const v2Path = path.join(dir, "bundles", "2026-07-v2.zip");
    const v2Bytes = makeBundleZip({
      releaseVersion: 2,
      documentSha: "b".repeat(64),
      manifestOverrides: { published_at: "2026-08-02" },
      allocOverrides: [defaultRow({ total_net_allocation_ngn: "820000000.00" })],
    });
    fs.writeFileSync(v2Path, v2Bytes);
    sources.push({
      sharing_month: "2026-07",
      release_version: 2,
      role: "primary_workbook",
      document_sha256: "b".repeat(64),
      publisher: "National Bureau of Statistics (NBS)",
      report_title: "Synthetic FAAC July 2026 Disbursement v2",
      zip_member: "Synthetic_July_2026_v2.xlsx",
      public_url: "https://nigerianstat.gov.ng/resource/synthetic-july-2026-v2.zip",
      verified: true,
    });
    bundles.push({
      sharing_month: "2026-07",
      release_version: 2,
      path: "bundles/2026-07-v2.zip",
      bundle_sha256: sha256File(v2Path),
      workbook_sha256: "b".repeat(64),
      zip_member: "Synthetic_July_2026_v2.xlsx",
    });
  }

  const sourcesPath = path.join(dir, "sources", "public-sources.json");
  fs.writeFileSync(sourcesPath, JSON.stringify(sources, null, 2));

  const pin = {
    schema_version: "logalab_release_pin_v1",
    release_id: releaseId,
    environment: "production",
    public_code_sha: CODE_SHA,
    inputs_repo_sha: inputsSha,
    release_timestamp: includeV2 ? "2026-08-02T12:00:00.000Z" : "2026-07-20T12:00:00.000Z",
    publication_mode: "charts_tables",
    roster: {
      version_code: "NBS_2026_V1",
      path: "roster/certified_roster.json",
      sha256: sha256File(rosterPath),
      certified: true,
    },
    sources: {
      path: "sources/public-sources.json",
      sha256: sha256File(sourcesPath),
    },
    bundles,
    previous_release_id: previousReleaseId,
    expected_dist_tree_sha256: expectedDistSha,
    owner_approval: {
      approved: true,
      approved_by: "Synthetic QA Owner",
      approved_at: "2026-12-28T15:00:00.000Z",
      approval_reference: `SYNTHETIC-APPROVAL-${releaseId}`,
    },
  };

  const pinPath = path.join(dir, "releases", "release-pin.json");
  fs.writeFileSync(pinPath, `${JSON.stringify(pin, null, 2)}\n`);
  return { dir, pinPath, pin };
}

try {
  // 1. Build synthetic Release R1 in two SEPARATE clean directories at different times (full Vite + prerender)
  const inputsR1 = createSyntheticInputs({
    name: "inputs_r1",
    includeV2: false,
    inputsSha: INPUTS_SHA_R1,
    releaseId: "2026-07-20-synth-v1",
  });

  const workA = makeCleanWorkspace("work_r1_a");
  const recA = runPinnedRelease({
    pinPath: inputsR1.pinPath,
    inputsRoot: inputsR1.dir,
    environment: "production",
    codeSha: CODE_SHA,
    inputsSha: INPUTS_SHA_R1,
    recordOut: path.join(tmp, "record_r1_a.json"),
    workDir: workA,
  });

  await new Promise((r) => setTimeout(r, 1200));

  const workB = makeCleanWorkspace("work_r1_b");
  const recB = runPinnedRelease({
    pinPath: inputsR1.pinPath,
    inputsRoot: inputsR1.dir,
    environment: "production",
    codeSha: CODE_SHA,
    inputsSha: INPUTS_SHA_R1,
    recordOut: path.join(tmp, "record_r1_b.json"),
    workDir: workB,
  });

  assert.equal(recA.dist_file_count, recB.dist_file_count, "File count must match across clean rebuilds");
  assert.equal(recA.dist_tree_sha256, recB.dist_tree_sha256, "Full Vite+prerender dist tree hash must be byte-identical");
  assert.notEqual(recA.built_at, recB.built_at, "Private built_at should differ while public dist stays byte-identical");

  const idxA = JSON.parse(fs.readFileSync(path.join(workA, "dist", "data", "index.json"), "utf8"));
  assert.equal(idxA.is_demo, false);
  assert.equal(idxA.build_mode, "production");
  assert.equal(idxA.total_expected_councils, 774);
  assert.equal(idxA.generated_at, "2026-07-20T12:00:00.000Z");

  // 2. Build newer synthetic Release R2 (v1 + v2) -> must have a distinct dist hash
  const inputsR2 = createSyntheticInputs({
    name: "inputs_r2",
    includeV2: true,
    inputsSha: INPUTS_SHA_R2,
    releaseId: "2026-08-02-synth-v2",
    previousReleaseId: "2026-07-20-synth-v1",
  });
  const workR2 = makeCleanWorkspace("work_r2");
  const recR2 = runPinnedRelease({
    pinPath: inputsR2.pinPath,
    inputsRoot: inputsR2.dir,
    environment: "production",
    codeSha: CODE_SHA,
    inputsSha: INPUTS_SHA_R2,
    recordOut: path.join(tmp, "record_r2.json"),
    workDir: workR2,
  });
  assert.notEqual(recR2.dist_tree_sha256, recA.dist_tree_sha256, "Newer release R2 must have a distinct dist hash");

  // 3. Rollback to earlier R1 AFTER R2: must fail when expected_dist_tree_sha256 is absent
  const workRbMissing = makeCleanWorkspace("work_rb_missing");
  assert.throws(
    () =>
      runPinnedRelease({
        pinPath: inputsR1.pinPath,
        inputsRoot: inputsR1.dir,
        environment: "production",
        codeSha: CODE_SHA,
        inputsSha: INPUTS_SHA_R1,
        recordOut: path.join(tmp, "record_rb_missing.json"),
        workDir: workRbMissing,
        isRollback: true,
      }),
    /expected_dist_tree_sha256/
  );

  // 4. Rollback to earlier R1 with trusted expected_dist_tree_sha256 -> exact byte-for-byte recovery!
  const inputsR1Rollback = createSyntheticInputs({
    name: "inputs_r1_rollback",
    includeV2: false,
    inputsSha: INPUTS_SHA_R1,
    releaseId: "2026-07-20-synth-v1",
    expectedDistSha: recA.dist_tree_sha256,
  });
  const workRbOk = makeCleanWorkspace("work_rb_ok");
  const recRb = runPinnedRelease({
    pinPath: inputsR1Rollback.pinPath,
    inputsRoot: inputsR1Rollback.dir,
    environment: "production",
    codeSha: CODE_SHA,
    inputsSha: INPUTS_SHA_R1,
    recordOut: path.join(tmp, "record_rb_ok.json"),
    workDir: workRbOk,
    isRollback: true,
  });
  assert.equal(recRb.is_rollback, true);
  assert.equal(recRb.rollback_hash_verified, true);
  assert.equal(recRb.dist_tree_sha256, recA.dist_tree_sha256);

  // 5. Rollback with altered expected hash / altered output -> MUST FAIL CLOSED
  const inputsR1WrongHash = createSyntheticInputs({
    name: "inputs_r1_wrong_hash",
    includeV2: false,
    inputsSha: INPUTS_SHA_R1,
    releaseId: "2026-07-20-synth-v1",
    expectedDistSha: recR2.dist_tree_sha256,
  });
  const workRbBad = makeCleanWorkspace("work_rb_bad");
  assert.throws(
    () =>
      runPinnedRelease({
        pinPath: inputsR1WrongHash.pinPath,
        inputsRoot: inputsR1WrongHash.dir,
        environment: "production",
        codeSha: CODE_SHA,
        inputsSha: INPUTS_SHA_R1,
        recordOut: path.join(tmp, "record_rb_bad.json"),
        workDir: workRbBad,
        isRollback: true,
      }),
    /Dist tree SHA-256 mismatch/
  );

  // Also verify direct file tampering changes dist hash
  fs.appendFileSync(path.join(workRbOk, "dist", "index.html"), "<!-- tampered -->");
  assert.notEqual(computeDistTreeSha256(path.join(workRbOk, "dist")).treeSha256, recA.dist_tree_sha256);

  console.log(
    `[positive-production-build] PASSED: full Vite+prerender reproducibility & rollback verified (R1_hash=${recA.dist_tree_sha256}, R2_hash=${recR2.dist_tree_sha256}, files=${recA.dist_file_count}). Test artifacts deleted, nothing deployed.`
  );
  cleanup();
} catch (err) {
  console.error("[positive-production-build] FAILED:", err);
  cleanup();
  process.exit(1);
}
