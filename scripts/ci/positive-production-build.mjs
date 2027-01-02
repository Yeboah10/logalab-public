/**
 * CI: Real Git-repository pinned production release, Bayelsa pilot scope enforcement,
 * historical release metadata preservation, and non-circular rollback rehearsal.
 *
 * Uses ACTUAL disposable Git repositories (git init / git commit / git rev-parse HEAD / git checkout)
 * with genuine Git-generated 40-char commit SHAs — zero simulated commit identifiers.
 *
 * Separates three immutable checkouts:
 *   1. public-app       -> public_code_sha (P1 / P2), with fixtures/demo/ deleted
 *   2. private-inputs   -> inputs_repo_sha (C1 / C2), containing ONLY roster/, sources/, bundles/
 *   3. private-manifests -> manifest_commit_sha (M1..M4), containing releases/<id>/release-pin.json
 *                          and append-only releases/<id>/release-record.json
 *
 * Uses TEST-ONLY synthetic 774-council national bundles (never genuine data; never deployed).
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { computeDistTreeSha256, sha256File } from "../release/release-pin.mjs";
import { runPinnedRelease } from "../release/run-pinned-release.mjs";
import { BAYELSA_CANONICAL_COUNCILS, defaultRow, makeBundleZip, makeTestRoster } from "../../tests/helpers/bundle-fixture.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "logalab-git-rehearsal-"));
const SKIP = new Set(["node_modules", "dist", ".git", "tsconfig.tsbuildinfo"]);

function cleanup() {
  fs.rmSync(tmp, { recursive: true, force: true });
}

function git(cwd, args) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function initGitRepo(dir, initialBranch = "main") {
  fs.mkdirSync(dir, { recursive: true });
  git(dir, ["init", "-b", initialBranch]);
  git(dir, ["config", "user.name", "LogaLab Release Rehearsal"]);
  git(dir, ["config", "user.email", "rehearsal@logalab.invalid"]);
}

function commitAll(dir, message) {
  git(dir, ["add", "-A"]);
  git(dir, ["commit", "-m", message]);
  return git(dir, ["rev-parse", "HEAD"]);
}

function cloneAtSha(repoDir, destDir, sha, { symlinkNodeModules = false } = {}) {
  git(tmp, ["clone", "--quiet", repoDir, destDir]);
  git(destDir, ["checkout", "--quiet", "--detach", sha]);
  if (symlinkNodeModules) {
    fs.symlinkSync(path.join(ROOT, "node_modules"), path.join(destDir, "node_modules"), "dir");
  }
  const actual = git(destDir, ["rev-parse", "HEAD"]);
  assert.equal(actual, sha, `Expected checkout ${sha}, got ${actual}`);
  return destDir;
}

function makePublicAppGitRepo() {
  const repoDir = path.join(tmp, "origin-public-app");
  fs.cpSync(ROOT, repoDir, {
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
  if (fs.existsSync(path.join(repoDir, "fixtures", "demo"))) {
    throw new Error("demo fixtures must be absent in isolated public-app repo");
  }
  // Ignore symlinked node_modules & build outputs so git status stays clean during builds
  fs.appendFileSync(path.join(repoDir, ".gitignore"), "\nnode_modules/\ndist/\npublic/data/\n");
  initGitRepo(repoDir);
  const shaP1 = commitAll(repoDir, "release: synthetic public app baseline (no demo fixtures)");

  // Second commit P2 used to prove wrong-code-revision rejection
  fs.writeFileSync(path.join(repoDir, "REHEARSAL_CODE_REVISION.txt"), "subsequent-unapproved-code-revision\n");
  const shaP2 = commitAll(repoDir, "chore: subsequent unapproved code revision");
  return { repoDir, shaP1, shaP2 };
}

function buildNationalRows(roster, monthIndex, overridesByCode = {}) {
  return roster.councils.map((c, idx) => {
    const baseNet = `${500000000 + monthIndex * 1000000 + idx}.00`;
    const baseStat = `${300000000 + monthIndex * 1000000 + idx}.00`;
    const custom = overridesByCode[c.place_code] || {};
    return defaultRow({
      place_code: c.place_code,
      jurisdiction_name: c.jurisdiction_name,
      canonical_council_name: c.canonical_council_name,
      total_net_allocation_ngn: baseNet,
      net_statutory_ngn: baseStat,
      vat_ngn: "200000000.00",
      signed_deduction_ngn: "0.00",
      net_ecology_ngn: "0.00",
      ...custom,
    });
  });
}

function makePrivateInputsGitRepo() {
  const repoDir = path.join(tmp, "origin-private-inputs");
  initGitRepo(repoDir);
  fs.mkdirSync(path.join(repoDir, "roster"), { recursive: true });
  fs.mkdirSync(path.join(repoDir, "sources"), { recursive: true });
  fs.mkdirSync(path.join(repoDir, "bundles"), { recursive: true });

  const roster = makeTestRoster();
  const rosterPath = path.join(repoDir, "roster", "certified_roster.json");
  fs.writeFileSync(rosterPath, `${JSON.stringify(roster, null, 2)}\n`);

  // National 774-council bundles spanning inside & outside the rolling 120-month window (2016-08 .. 2026-07):
  // - 2016-07 sits OUTSIDE the rolling 120-month pilot window -> excluded!
  // - 2016-08 sits INSIDE the rolling 120-month window -> retained!
  // - 2025-11 sits INSIDE the window and is absent -> never fabricated, reported as missing (112/960 observations)!
  const suppliedMonths = [
    ["2016-07", "2016-06"], // 121st older month -> MUST be excluded!
    ["2016-08", "2016-07"], // Earliest in rolling 120m window
    ["2020-07", "2020-06"],
    ["2025-07", "2025-06"],
    ["2025-08", "2025-07"],
    ["2025-09", "2025-08"],
    ["2025-10", "2025-09"],
    ["2025-12", "2025-11"],
    ["2026-01", "2025-12"],
    ["2026-02", "2026-01"],
    ["2026-03", "2026-02"],
    ["2026-04", "2026-03"],
    ["2026-05", "2026-04"],
    ["2026-06", "2026-05"],
    ["2026-07", "2026-05"], // Deliberately 2026-05 in v1 so v2 (2026-06) proves distinct historical metadata!
  ];

  const sourcesR1 = [];
  const bundleSpecsR1 = [];

  for (let mIdx = 0; mIdx < suppliedMonths.length; mIdx += 1) {
    const [sharingMonth, revenueMonth] = suppliedMonths[mIdx];
    const isJuly = sharingMonth === "2026-07";
    const docSha = crypto.createHash("sha256").update(`rehearsal-doc-${sharingMonth}-v1`).digest("hex");
    const rows = buildNationalRows(
      roster,
      mIdx,
      isJuly
        ? {
            "NG-BAYELSA-EKEREMOR": {
              total_net_allocation_ngn: "815705099.337755",
              net_statutory_ngn: "510000000.00",
              signed_deduction_ngn: "-4294900.662245",
              vat_ngn: "310000000.00",
            },
          }
        : {}
    );
    const zipBytes = makeBundleZip({
      sharingMonth,
      revenueMonth,
      releaseVersion: 1,
      documentSha: docSha,
      manifestOverrides: {
        published_at: isJuly ? "2026-07-11T09:00:00Z" : `${sharingMonth}-15`,
        limitations: isJuly
          ? ["Original v1 provisional Bayelsa pilot schedule note"]
          : [`Standard monthly national schedule for ${sharingMonth}`],
      },
      allocOverrides: rows,
      reconcilOverrides: {
        council_count: 774,
        jurisdiction_count: 37,
        council_vs_national_diff_ngn: isJuly ? "0.123456" : "0",
      },
    });
    const relPath = `bundles/${sharingMonth}-v1.zip`;
    const absPath = path.join(repoDir, relPath);
    fs.writeFileSync(absPath, zipBytes);

    const zipMember = `Synthetic_FAAC_${sharingMonth}_v1.xlsx`;
    sourcesR1.push({
      sharing_month: sharingMonth,
      release_version: 1,
      role: "primary_workbook",
      document_sha256: docSha,
      publisher: isJuly ? "Original NBS Release Office" : "National Bureau of Statistics (NBS)",
      report_title: isJuly ? "FAAC July 2026 Original Schedule (v1)" : `FAAC ${sharingMonth} Monthly Schedule`,
      zip_member: zipMember,
      public_url: `https://nigerianstat.gov.ng/resource/synthetic-faac-${sharingMonth}-v1.zip`,
      verified: true,
    });
    bundleSpecsR1.push({
      sharing_month: sharingMonth,
      release_version: 1,
      path: relPath,
      bundle_sha256: sha256File(absPath),
      workbook_sha256: docSha,
      zip_member: zipMember,
    });
  }

  const sourcesPath = path.join(repoDir, "sources", "public-sources.json");
  fs.writeFileSync(sourcesPath, `${JSON.stringify(sourcesR1, null, 2)}\n`);
  const rosterSha = sha256File(rosterPath);
  const sourcesShaR1 = sha256File(sourcesPath);

  // Commit C1: immutable inputs for Release R1 (ZERO manifests or records in this repo!)
  const shaC1 = commitAll(repoDir, "inputs(R1): 774-council certified roster + 12 monthly national bundles");

  // Commit C2: add revised 2026-07 v2 bundle with deliberately distinct historical metadata
  const docShaV2 = crypto.createHash("sha256").update("rehearsal-doc-2026-07-v2").digest("hex");
  const rowsV2 = buildNationalRows(roster, 11, {
    "NG-BAYELSA-EKEREMOR": {
      total_net_allocation_ngn: "820000000.00",
      net_statutory_ngn: "510000000.00",
      signed_deduction_ngn: "0.00",
      vat_ngn: "310000000.00",
    },
  });
  const relPathV2 = "bundles/2026-07-v2.zip";
  const absPathV2 = path.join(repoDir, relPathV2);
  fs.writeFileSync(
    absPathV2,
    makeBundleZip({
      sharingMonth: "2026-07",
      revenueMonth: "2026-06",
      releaseVersion: 2,
      documentSha: docShaV2,
      manifestOverrides: {
        published_at: "2026-07-21T14:30:00Z",
        limitations: ["Revised v2 post-reconciliation settlement schedule"],
      },
      allocOverrides: rowsV2,
      reconcilOverrides: {
        council_count: 774,
        jurisdiction_count: 37,
        council_vs_national_diff_ngn: "0",
      },
    })
  );
  const sourcesR2 = [
    ...sourcesR1,
    {
      sharing_month: "2026-07",
      release_version: 2,
      role: "primary_workbook",
      document_sha256: docShaV2,
      publisher: "Revised OAGF Reconciliation Desk",
      report_title: "FAAC July 2026 Revised Schedule (v2)",
      zip_member: "Synthetic_FAAC_2026-07_v2.xlsx",
      public_url: "https://nigerianstat.gov.ng/resource/synthetic-faac-2026-07-v2.zip",
      verified: true,
    },
  ];
  fs.writeFileSync(sourcesPath, `${JSON.stringify(sourcesR2, null, 2)}\n`);
  const sourcesShaR2 = sha256File(sourcesPath);
  const bundleSpecsR2 = [
    ...bundleSpecsR1,
    {
      sharing_month: "2026-07",
      release_version: 2,
      path: relPathV2,
      bundle_sha256: sha256File(absPathV2),
      workbook_sha256: docShaV2,
      zip_member: "Synthetic_FAAC_2026-07_v2.xlsx",
    },
  ];
  const shaC2 = commitAll(repoDir, "inputs(R2): add revised 2026-07 v2 bundle with distinct metadata");

  return {
    repoDir,
    shaC1,
    shaC2,
    rosterSha,
    sourcesShaR1,
    sourcesShaR2,
    bundleSpecsR1,
    bundleSpecsR2,
  };
}

function makePinPayload({ releaseId, codeSha, inputsSha, releaseTimestamp, rosterSha, sourcesSha, bundles, previousReleaseId = null }) {
  return {
    schema_version: "logalab_release_pin_v1",
    release_id: releaseId,
    environment: "production",
    deployment: {
      deployment_stage: "protected_production",
      target_origin: "https://logalab-public-production.pages.dev",
      cloudflare_pages_project: "logalab-public-production",
      deploy_branch: "main",
      cloudflare_access_required: true,
      corrections_email: "corrections@egberi.com",
    },
    public_code_sha: codeSha,
    inputs_repo_sha: inputsSha,
    release_timestamp: releaseTimestamp,
    publication_mode: "charts_tables",
    publication_scope: "bayelsa_pilot_120m",
    roster: {
      version_code: "NBS_2026_V1",
      path: "roster/certified_roster.json",
      sha256: rosterSha,
      certified: true,
    },
    sources: {
      path: "sources/public-sources.json",
      sha256: sourcesSha,
    },
    bundles,
    previous_release_id: previousReleaseId,
    owner_approval: {
      approved: true,
      approved_by: "Synthetic QA Owner",
      approved_at: releaseTimestamp,
      approval_reference: `SYNTHETIC-OWNER-APPROVAL-${releaseId}`,
    },
  };
}

try {
  // 0. Create genuine disposable Git repositories for all three separated checkouts
  const pubRepo = makePublicAppGitRepo();
  const inRepo = makePrivateInputsGitRepo();
  const manRepoDir = path.join(tmp, "origin-private-manifests");
  initGitRepo(manRepoDir);

  const R1_ID = "2026-07-11-bayelsa-pilot-r1";
  const R2_ID = "2026-07-21-bayelsa-pilot-r2";

  // Commit M1: Owner approves R1 release-pin.json AFTER C1 and P1 exist (ZERO circularity!)
  const r1PinRel = path.join("releases", R1_ID, "release-pin.json");
  fs.mkdirSync(path.dirname(path.join(manRepoDir, r1PinRel)), { recursive: true });
  fs.writeFileSync(
    path.join(manRepoDir, r1PinRel),
    `${JSON.stringify(
      makePinPayload({
        releaseId: R1_ID,
        codeSha: pubRepo.shaP1,
        inputsSha: inRepo.shaC1,
        releaseTimestamp: "2026-07-11T12:00:00.000Z",
        rosterSha: inRepo.rosterSha,
        sourcesSha: inRepo.sourcesShaR1,
        bundles: inRepo.bundleSpecsR1,
      }),
      null,
      2
    )}\n`
  );
  const shaM1 = commitAll(manRepoDir, `manifest(${R1_ID}): approve Bayelsa 10-year pilot release R1`);

  // 1. Initial Release R1 built TWICE from fresh Git clones at different wall-clock times (>1.1s apart)
  const workR1A = cloneAtSha(pubRepo.repoDir, path.join(tmp, "work-r1-a"), pubRepo.shaP1, { symlinkNodeModules: true });
  const inR1A = cloneAtSha(inRepo.repoDir, path.join(tmp, "inputs-r1-a"), inRepo.shaC1);
  const manR1A = cloneAtSha(manRepoDir, path.join(tmp, "manifests-r1-a"), shaM1);

  const recR1A = runPinnedRelease({
    pinPath: path.join(manR1A, r1PinRel),
    inputsRoot: inR1A,
    manifestsRoot: manR1A,
    environment: "production",
    codeSha: pubRepo.shaP1,
    inputsSha: inRepo.shaC1,
    manifestSha: shaM1,
    publicationMode: "charts_tables",
    publicationScope: "bayelsa_pilot_120m",
    requireGit: true,
    recordOut: path.join(tmp, "r1-record-a.json"),
    workDir: workR1A,
  });

  await new Promise((r) => setTimeout(r, 1150));

  const workR1B = cloneAtSha(pubRepo.repoDir, path.join(tmp, "work-r1-b"), pubRepo.shaP1, { symlinkNodeModules: true });
  const inR1B = cloneAtSha(inRepo.repoDir, path.join(tmp, "inputs-r1-b"), inRepo.shaC1);
  const manR1B = cloneAtSha(manRepoDir, path.join(tmp, "manifests-r1-b"), shaM1);

  const recR1B = runPinnedRelease({
    pinPath: path.join(manR1B, r1PinRel),
    inputsRoot: inR1B,
    manifestsRoot: manR1B,
    environment: "production",
    codeSha: pubRepo.shaP1,
    inputsSha: inRepo.shaC1,
    manifestSha: shaM1,
    publicationMode: "charts_tables",
    publicationScope: "bayelsa_pilot_120m",
    requireGit: true,
    recordOut: path.join(tmp, "r1-record-b.json"),
    workDir: workR1B,
  });

  assert.equal(recR1A.dist_file_count, recR1B.dist_file_count, "File count must match across clean Git builds");
  assert.equal(recR1A.dist_tree_sha256, recR1B.dist_tree_sha256, "Full Vite+prerender+sitemap dist hash must be byte-identical");
  assert.notEqual(recR1A.built_at, recR1B.built_at, "Private built_at should differ while public dist stays byte-identical");

  // Verify Bayelsa 10-year pilot scope outputs on R1 dist!
  const idxR1 = JSON.parse(fs.readFileSync(path.join(workR1A, "dist", "data", "index.json"), "utf8"));
  const covR1 = JSON.parse(fs.readFileSync(path.join(workR1A, "dist", "data", "coverage-report.json"), "utf8"));
  const sitemapR1 = fs.readFileSync(path.join(workR1A, "dist", "sitemap.xml"), "utf8");
  assert.equal(idxR1.is_demo, false);
  assert.equal(idxR1.publication_scope.scope_id, "bayelsa_pilot_120m");
  assert.equal(covR1.national_validation_passed, true);
  assert.equal(covR1.expected_councils, 8);
  assert.equal(covR1.expected_months, 120);
  assert.equal(covR1.expected_observations, 960);
  assert.equal(covR1.observed_observations, 112);
  assert.equal(covR1.missing_observations, 848);
  assert.equal(covR1.missing_months.includes("2025-11"), true);
  assert.deepEqual(covR1.excluded_older_months, ["2016-07"]);
  assert.equal(fs.readdirSync(path.join(workR1A, "dist", "data", "places")).length, 8);
  assert.equal(
    fs.readdirSync(path.join(workR1A, "dist", "places"), { withFileTypes: true }).filter((d) => d.isDirectory()).length,
    8
  );
  assert.equal(
    fs.readdirSync(path.join(workR1A, "dist", "jurisdictions"), { withFileTypes: true }).filter((d) => d.isDirectory()).length,
    1
  );
  assert.equal(sitemapR1.includes("NG-BAYELSA-EKEREMOR"), true);
  assert.equal(sitemapR1.includes("NG-FCT-C01"), false);
  assert.equal(sitemapR1.includes("teststate-01"), false);

  // Commit M2: append-only R1 release-record.json (NEVER modifies C1 or R1 release-pin.json!)
  const r1RecRel = path.join("releases", R1_ID, "release-record.json");
  fs.writeFileSync(path.join(manRepoDir, r1RecRel), `${JSON.stringify(recR1A, null, 2)}\n`);
  const shaM2 = commitAll(manRepoDir, `record(${R1_ID}): append trusted dist_tree_sha256 for rollback`);

  // Commit M3: Owner approves subsequent Release R2 (pinning P1 + C2)
  const r2PinRel = path.join("releases", R2_ID, "release-pin.json");
  fs.mkdirSync(path.dirname(path.join(manRepoDir, r2PinRel)), { recursive: true });
  fs.writeFileSync(
    path.join(manRepoDir, r2PinRel),
    `${JSON.stringify(
      makePinPayload({
        releaseId: R2_ID,
        codeSha: pubRepo.shaP1,
        inputsSha: inRepo.shaC2,
        releaseTimestamp: "2026-07-21T15:00:00.000Z",
        rosterSha: inRepo.rosterSha,
        sourcesSha: inRepo.sourcesShaR2,
        bundles: inRepo.bundleSpecsR2,
        previousReleaseId: R1_ID,
      }),
      null,
      2
    )}\n`
  );
  const shaM3 = commitAll(manRepoDir, `manifest(${R2_ID}): approve subsequent release R2 with July v2`);

  // 2. Subsequent Release R2 (P1 + C2 + M3)
  const workR2 = cloneAtSha(pubRepo.repoDir, path.join(tmp, "work-r2"), pubRepo.shaP1, { symlinkNodeModules: true });
  const inR2 = cloneAtSha(inRepo.repoDir, path.join(tmp, "inputs-r2"), inRepo.shaC2);
  const manR2 = cloneAtSha(manRepoDir, path.join(tmp, "manifests-r2"), shaM3);
  const recR2 = runPinnedRelease({
    pinPath: path.join(manR2, r2PinRel),
    inputsRoot: inR2,
    manifestsRoot: manR2,
    environment: "production",
    codeSha: pubRepo.shaP1,
    inputsSha: inRepo.shaC2,
    manifestSha: shaM3,
    publicationMode: "charts_tables",
    publicationScope: "bayelsa_pilot_120m",
    requireGit: true,
    recordOut: path.join(tmp, "r2-record.json"),
    workDir: workR2,
  });
  assert.notEqual(recR2.dist_tree_sha256, recR1A.dist_tree_sha256, "Subsequent release R2 must produce a distinct dist hash");

  // Confirm R2 preserved v1's distinct original metadata alongside v2!
  const ekeR2 = JSON.parse(fs.readFileSync(path.join(workR2, "dist", "data", "places", "NG-BAYELSA-EKEREMOR.json"), "utf8"));
  const v2Cur = ekeR2.records.find((r) => r.sharing_month === "2026-07");
  const v1Hist = ekeR2.pinned_versions["2026-07"][0];
  assert.equal(v1Hist.release_version, 1);
  assert.equal(v1Hist.revenue_month, "2026-05");
  assert.equal(v1Hist.published_at, "2026-07-11T09:00:00Z");
  assert.equal(v1Hist.source.issuing_body, "Original NBS Release Office");
  assert.equal(v1Hist.national_note.difference_ngn, "0.123456");
  assert.equal(v1Hist.correction, null);
  assert.equal(v2Cur.release_version, 2);
  assert.equal(v2Cur.revenue_month, "2026-06");
  assert.equal(v2Cur.published_at, "2026-07-21T14:30:00Z");
  assert.equal(v2Cur.source.issuing_body, "Revised OAGF Reconciliation Desk");
  assert.equal(v2Cur.national_note, null);
  assert.equal(v2Cur.correction.previous_version, 1);

  // Commit M4: append-only R2 release-record.json
  const r2RecRel = path.join("releases", R2_ID, "release-record.json");
  fs.writeFileSync(path.join(manRepoDir, r2RecRel), `${JSON.stringify(recR2, null, 2)}\n`);
  const shaM4 = commitAll(manRepoDir, `record(${R2_ID}): append trusted dist_tree_sha256 for R2`);

  // 3. Rollback to R1 AFTER R2: checks out untouched P1 + untouched C1 + ledger M4 (R1 pin + R1 trusted record)!
  const workRb = cloneAtSha(pubRepo.repoDir, path.join(tmp, "work-rb"), pubRepo.shaP1, { symlinkNodeModules: true });
  const inRb = cloneAtSha(inRepo.repoDir, path.join(tmp, "inputs-rb"), inRepo.shaC1);
  const manRb = cloneAtSha(manRepoDir, path.join(tmp, "manifests-rb"), shaM4);
  const recRb = runPinnedRelease({
    pinPath: path.join(manRb, r1PinRel),
    inputsRoot: inRb,
    manifestsRoot: manRb,
    trustedRecordPath: path.join(manRb, r1RecRel),
    environment: "production",
    codeSha: pubRepo.shaP1,
    inputsSha: inRepo.shaC1,
    manifestSha: shaM4,
    publicationMode: "charts_tables",
    publicationScope: "bayelsa_pilot_120m",
    isRollback: true,
    requireGit: true,
    recordOut: path.join(tmp, "rb-record.json"),
    workDir: workRb,
  });
  assert.equal(recRb.is_rollback, true);
  assert.equal(recRb.rollback_hash_verified, true);
  assert.equal(recRb.dist_tree_sha256, recR1A.dist_tree_sha256, "Rollback must recover byte-identical R1 dist_tree_sha256");

  // 4. Negative checks — ALL MUST FAIL CLOSED using genuine Git checkouts!
  // 4a. Incorrect public code revision (checked out P2 while manifest pins P1)
  const workWrongCode = cloneAtSha(pubRepo.repoDir, path.join(tmp, "work-wrong-code"), pubRepo.shaP2, { symlinkNodeModules: true });
  assert.throws(
    () =>
      runPinnedRelease({
        pinPath: path.join(manRb, r1PinRel),
        inputsRoot: inRb,
        manifestsRoot: manRb,
        environment: "production",
        codeSha: pubRepo.shaP2,
        inputsSha: inRepo.shaC1,
        manifestSha: shaM4,
        requireGit: true,
        recordOut: path.join(tmp, "neg-4a.json"),
        workDir: workWrongCode,
      }),
    /public_code_sha/
  );

  // 4b. Incorrect inputs revision (checked out C2 while manifest pins C1)
  assert.throws(
    () =>
      runPinnedRelease({
        pinPath: path.join(manRb, r1PinRel),
        inputsRoot: inR2,
        manifestsRoot: manRb,
        environment: "production",
        codeSha: pubRepo.shaP1,
        inputsSha: inRepo.shaC2,
        manifestSha: shaM4,
        requireGit: true,
        recordOut: path.join(tmp, "neg-4b.json"),
        workDir: workRb,
      }),
    /inputs_repo_sha/
  );

  // 4c. Altered inputs (uncommitted tampering in inputs checkout at C1)
  const inTampered = cloneAtSha(inRepo.repoDir, path.join(tmp, "inputs-tampered"), inRepo.shaC1);
  fs.appendFileSync(path.join(inTampered, "sources", "public-sources.json"), "\n");
  assert.throws(
    () =>
      runPinnedRelease({
        pinPath: path.join(manRb, r1PinRel),
        inputsRoot: inTampered,
        manifestsRoot: manRb,
        environment: "production",
        codeSha: pubRepo.shaP1,
        inputsSha: inRepo.shaC1,
        manifestSha: shaM4,
        requireGit: true,
        recordOut: path.join(tmp, "neg-4c.json"),
        workDir: workRb,
      }),
    /Altered or untracked files detected/
  );

  // 4d. Circular manifest committed inside inputs checkout -> clean Git tree, STILL rejected by anti-circularity guard!
  const inCircular = cloneAtSha(inRepo.repoDir, path.join(tmp, "inputs-circular"), inRepo.shaC1);
  git(inCircular, ["config", "user.name", "LogaLab Release Rehearsal"]);
  git(inCircular, ["config", "user.email", "rehearsal@logalab.invalid"]);
  fs.mkdirSync(path.join(inCircular, "releases"), { recursive: true });
  fs.copyFileSync(path.join(manRb, r1PinRel), path.join(inCircular, "releases", "release-pin.json"));
  const shaCircular = commitAll(inCircular, "test: circular manifest placed inside inputs repo");
  assert.throws(
    () =>
      runPinnedRelease({
        pinPath: path.join(inCircular, "releases", "release-pin.json"),
        inputsRoot: inCircular,
        environment: "production",
        codeSha: pubRepo.shaP1,
        inputsSha: shaCircular,
        requireGit: true,
        recordOut: path.join(tmp, "neg-4d.json"),
        workDir: workRb,
      }),
    /MUST live outside inputsRoot/
  );

  // 4e. Rollback without --trusted-record
  assert.throws(
    () =>
      runPinnedRelease({
        pinPath: path.join(manRb, r1PinRel),
        inputsRoot: inRb,
        manifestsRoot: manRb,
        environment: "production",
        codeSha: pubRepo.shaP1,
        inputsSha: inRepo.shaC1,
        manifestSha: shaM4,
        isRollback: true,
        requireGit: true,
        recordOut: path.join(tmp, "neg-4e.json"),
        workDir: workRb,
      }),
    /trusted historical release-record\.json/
  );

  // 4f. Rollback with incorrect historical dist_tree_sha256 committed to a tampered manifests ledger
  const manTampered = cloneAtSha(manRepoDir, path.join(tmp, "manifests-tampered-hash"), shaM4);
  git(manTampered, ["config", "user.name", "LogaLab Release Rehearsal"]);
  git(manTampered, ["config", "user.email", "rehearsal@logalab.invalid"]);
  fs.writeFileSync(
    path.join(manTampered, r1RecRel),
    `${JSON.stringify({ ...recR1A, dist_tree_sha256: recR2.dist_tree_sha256 }, null, 2)}\n`
  );
  const shaMTampered = commitAll(manTampered, "test: tampered historical dist hash in rollback record");
  const workRbBad = cloneAtSha(pubRepo.repoDir, path.join(tmp, "work-rb-bad"), pubRepo.shaP1, { symlinkNodeModules: true });
  assert.throws(
    () =>
      runPinnedRelease({
        pinPath: path.join(manTampered, r1PinRel),
        inputsRoot: inRb,
        manifestsRoot: manTampered,
        trustedRecordPath: path.join(manTampered, r1RecRel),
        environment: "production",
        codeSha: pubRepo.shaP1,
        inputsSha: inRepo.shaC1,
        manifestSha: shaMTampered,
        isRollback: true,
        requireGit: true,
        recordOut: path.join(tmp, "neg-4f.json"),
        workDir: workRbBad,
      }),
    /Dist tree SHA-256 mismatch/
  );

  // Verify direct dist tampering also alters hash
  fs.appendFileSync(path.join(workRb, "dist", "index.html"), "<!-- tampered -->");
  assert.notEqual(computeDistTreeSha256(path.join(workRb, "dist")).treeSha256, recR1A.dist_tree_sha256);

  // Confirm all 8 Bayelsa councils present in coverage report
  assert.equal(covR1.per_council_coverage.length, BAYELSA_CANONICAL_COUNCILS.length);

  console.log(
    JSON.stringify(
      {
        status: "PASSED",
        git_shas: {
          public_code_p1: pubRepo.shaP1,
          public_code_p2_rejected: pubRepo.shaP2,
          inputs_c1: inRepo.shaC1,
          inputs_c2: inRepo.shaC2,
          manifests_m1_r1_pin: shaM1,
          manifests_m2_r1_record: shaM2,
          manifests_m3_r2_pin: shaM3,
          manifests_m4_r2_record: shaM4,
        },
        dist_hashes: {
          r1_build_a: recR1A.dist_tree_sha256,
          r1_build_b: recR1B.dist_tree_sha256,
          r2_build: recR2.dist_tree_sha256,
          rollback_to_r1: recRb.dist_tree_sha256,
          r1_file_count: recR1A.dist_file_count,
          r2_file_count: recR2.dist_file_count,
        },
        pilot_coverage: {
          scope_id: covR1.scope_id,
          national_validation_passed: covR1.national_validation_passed,
          expected_councils: covR1.expected_councils,
          expected_months: covR1.expected_months,
          expected_observations: covR1.expected_observations,
          observed_observations: covR1.observed_observations,
          missing_observations: covR1.missing_observations,
          missing_months: covR1.missing_months,
          excluded_older_months: covR1.excluded_older_months,
          excluded_out_of_scope_councils_count: covR1.excluded_out_of_scope_councils_count,
        },
        negative_checks_passed: [
          "wrong_code_revision",
          "wrong_inputs_revision",
          "altered_inputs_dirty_tree",
          "circular_manifest_inside_inputs",
          "missing_trusted_rollback_record",
          "incorrect_historical_dist_hash",
        ],
      },
      null,
      2
    )
  );
  cleanup();
} catch (err) {
  console.error("[positive-production-build] FAILED:", err);
  cleanup();
  process.exit(1);
}
