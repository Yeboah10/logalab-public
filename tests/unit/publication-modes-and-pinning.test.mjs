/**
 * Sprint 7 tests:
 * - Configurable publication modes (charts_tables pilot default, filtered_csv, bulk_exports)
 * - Clean output directory removal of stale bulk files & complete monthly row arrays
 * - Download-restriction & private RC1 pack leakage enforcement in audit-dist.mjs
 * - Verified primary workbook source mapping, archive zip_member validation, and supporting PDF rejection
 * - Strict release manifest pinning (owner approval, immutable checkouts, extra-ZIP rejection, mode mismatch,
 *   file/workbook digest checks, mandatory rollback hash verification)
 * - Deterministic fixed release timestamps (zero wall-clock drift)
 * - Public workflow privacy boundary (no genuine-data workflows or private credentials in public repo)
 * - Full 774-council / 37-jurisdiction Admin v1 bundle compatibility & forward-compatible contracts
 */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { buildPublicData } from "../../scripts/build-public-data.mjs";
import { resolvePublicationPolicy } from "../../scripts/pipeline/publication-policy.mjs";
import { buildReleaseRecord, computeDistTreeSha256, sha256File, verifyReleasePin } from "../../scripts/release/release-pin.mjs";
import { defaultRow, makeBundleZip, makeTestRoster, sha256 } from "../helpers/bundle-fixture.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function workspace(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "logalab-s7-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function readJson(p) {
  return JSON.parse(fs.readFileSync(p, "utf8"));
}

function runAudit(distDir, mode = "production") {
  return spawnSync("node", ["scripts/audit-dist.mjs", "--mode", mode, "--dist", distDir], {
    cwd: ROOT,
    encoding: "utf8",
  });
}

function makeVerifiedSources(overrides = {}) {
  return [
    {
      sharing_month: "2026-07",
      release_version: 1,
      role: "primary_workbook",
      document_sha256: "a".repeat(64),
      publisher: "National Bureau of Statistics (NBS)",
      report_title: "FAAC disbursement · July 2026",
      zip_member: "Disbursement July, 2026.xlsx",
      public_url: "https://nigerianstat.gov.ng/resource/faac-july-2026.zip",
      verified: true,
      ...overrides,
    },
  ];
}

test("pilot default publication mode (charts_tables) omits bulk downloads, CSVs, checksums, and monthly row arrays — and cleans stale files", (t) => {
  const out = workspace(t);
  buildPublicData({ mode: "demo_preview", publicationMode: "bulk_exports", outDir: out });
  assert.equal(fs.existsSync(path.join(out, "downloads", "checksums.json")), true);

  buildPublicData({ mode: "demo_preview", outDir: out });
  assert.equal(fs.existsSync(path.join(out, "downloads")), false);

  const idx = readJson(path.join(out, "index.json"));
  assert.equal(idx.publication_mode, "charts_tables");
  assert.deepEqual(idx.publication_policy, {
    mode: "charts_tables",
    charts_and_tables: true,
    branded_png: true,
    copy_links_and_citations: true,
    original_source_links: true,
    filtered_csv: false,
    bulk_exports: false,
  });
  assert.equal(idx.checksums_path, null);
  assert.equal(idx.schema_family, "logalab_fiscal_v1");
  assert.equal(idx.dataset_key, "faac_lga_net_allocation");
  for (const rel of idx.releases) {
    assert.equal(rel.csv_download_path, null);
    assert.equal(rel.json_download_path, null);
    assert.equal(rel.csv_sha256, null);
    assert.equal(rel.json_sha256, null);
  }

  for (const f of fs.readdirSync(path.join(out, "months"))) {
    const m = readJson(path.join(out, "months", f));
    assert.equal(Object.prototype.hasOwnProperty.call(m, "rows"), false, `${f} must not embed rows`);
    assert.equal(m.publication_mode, "charts_tables");
  }

  assert.throws(() => resolvePublicationPolicy("invalid_mode"), /Invalid publication mode/);
});

test("two isolated demo_preview builds at different times produce byte-identical data trees (fixed timestamp)", async (t) => {
  const out1 = workspace(t);
  const out2 = workspace(t);
  buildPublicData({ mode: "demo_preview", outDir: out1 });
  await new Promise((r) => setTimeout(r, 1100));
  buildPublicData({ mode: "demo_preview", outDir: out2 });

  const h1 = computeDistTreeSha256(out1);
  const h2 = computeDistTreeSha256(out2);
  assert.equal(h1.fileCount, h2.fileCount);
  assert.equal(h1.treeSha256, h2.treeSha256);
  assert.equal(readJson(path.join(out1, "index.json")).generated_at, readJson(path.join(out2, "index.json")).generated_at);
});

test("filtered_csv enables per-council CSV policy while still omitting bulk archives and monthly row arrays", (t) => {
  const out = workspace(t);
  buildPublicData({ mode: "demo_preview", publicationMode: "filtered_csv", outDir: out });
  assert.equal(fs.existsSync(path.join(out, "downloads")), false);
  const idx = readJson(path.join(out, "index.json"));
  assert.equal(idx.publication_mode, "filtered_csv");
  assert.equal(idx.publication_policy.filtered_csv, true);
  assert.equal(idx.publication_policy.bulk_exports, false);
  assert.equal(idx.checksums_path, null);
});

test("audit-dist enforces download restrictions and blocks private RC1 roster pack filenames", (t) => {
  const dist = workspace(t);
  buildPublicData({ mode: "demo_preview", publicationMode: "charts_tables", outDir: path.join(dist, "data") });
  fs.writeFileSync(path.join(dist, "index.html"), "<!doctype html><html><body>LogaLab</body></html>");
  assert.equal(runAudit(dist, "demo_preview").status, 0);

  fs.mkdirSync(path.join(dist, "data", "downloads"), { recursive: true });
  fs.writeFileSync(path.join(dist, "data", "downloads", "demo_2026-07_v2.csv"), "a,b\n1,2\n");
  const badBulk = runAudit(dist, "demo_preview");
  assert.notEqual(badBulk.status, 0);
  assert.match(badBulk.stdout + badBulk.stderr, /bulk download or CSV asset present/);
  fs.rmSync(path.join(dist, "data", "downloads"), { recursive: true, force: true });

  const monthPath = path.join(dist, "data", "months", "2026-07.json");
  const mObj = readJson(monthPath);
  fs.writeFileSync(monthPath, JSON.stringify({ ...mObj, rows: [{ place_code: "NG-BAYELSA-EKEREMOR" }] }));
  const badRows = runAudit(dist, "demo_preview");
  assert.notEqual(badRows.status, 0);
  assert.match(badRows.stdout + badRows.stderr, /complete row array embedded/);
  fs.writeFileSync(monthPath, JSON.stringify(mObj));

  fs.writeFileSync(path.join(dist, "leak.js"), 'const x = "reference_review.csv";');
  const badPack = runAudit(dist, "demo_preview");
  assert.notEqual(badPack.status, 0);
  assert.match(badPack.stdout + badPack.stderr, /Private roster review pack artifact/);
});

test("source mapping requires verified primary workbook link, enforces archive zip_member, and rejects supporting_pdf or missing source", (t) => {
  const dir = workspace(t);
  const rosterPath = path.join(dir, "roster.json");
  fs.writeFileSync(rosterPath, JSON.stringify(makeTestRoster()));
  const zipPath = path.join(dir, "bundle.zip");
  fs.writeFileSync(zipPath, makeBundleZip());

  const validMap = makeVerifiedSources();
  const mapPath = path.join(dir, "sources.json");
  fs.writeFileSync(mapPath, JSON.stringify(validMap));
  const out = path.join(dir, "out");
  buildPublicData({
    mode: "production",
    bundles: [zipPath],
    rosterPath,
    sourcesPath: mapPath,
    expectedZipMembersByPath: { [zipPath]: "Disbursement July, 2026.xlsx" },
    releaseTimestamp: "2026-12-28T15:00:00.000Z",
    requireReleaseTimestamp: true,
    outDir: out,
  });

  const idx = readJson(path.join(out, "index.json"));
  assert.equal(idx.generated_at, "2026-12-28T15:00:00.000Z");
  assert.equal(idx.releases[0].zip_member, "Disbursement July, 2026.xlsx");
  const place = readJson(path.join(out, "places", "NG-BAYELSA-EKEREMOR.json"));
  assert.equal(place.records[0].source.zip_member, "Disbursement July, 2026.xlsx");
  assert.match(place.records[0].source.reference_line, /member Disbursement July, 2026\.xlsx/);

  // 1. Supporting PDF role in source map rejected
  const pdfMapPath = path.join(dir, "bad-sources.json");
  fs.writeFileSync(pdfMapPath, JSON.stringify(makeVerifiedSources({ role: "supporting_pdf" })));
  assert.throws(
    () => buildPublicData({ mode: "production", bundles: [zipPath], rosterPath, sourcesPath: pdfMapPath, outDir: path.join(dir, "out2") }),
    /keep supporting PDFs separate/
  );

  // 2. Bundle containing ONLY supporting_pdf (no primary_workbook) rejected
  const pdfOnlyBundle = path.join(dir, "pdf_only.zip");
  fs.writeFileSync(
    pdfOnlyBundle,
    makeBundleZip({
      manifestOverrides: {
        source_evidence_digests: [{ role: "supporting_pdf", filename: "OAGF_July_2026.pdf", sha256: "a".repeat(64), byte_size: 500 }],
      },
    })
  );
  assert.throws(
    () => buildPublicData({ mode: "production", bundles: [pdfOnlyBundle], rosterPath, sourcesPath: mapPath, outDir: path.join(dir, "out3") }),
    /missing primary_workbook/
  );

  // 3. Missing source map or unmapped release rejected (no generic fallback for live figures)
  assert.throws(
    () => buildPublicData({ mode: "production", bundles: [zipPath], rosterPath, sourcesPath: null, outDir: path.join(dir, "out4") }),
    /Reviewed source map.*required/
  );
  const emptyMapPath = path.join(dir, "empty-sources.json");
  fs.writeFileSync(emptyMapPath, JSON.stringify([]));
  assert.throws(
    () => buildPublicData({ mode: "production", bundles: [zipPath], rosterPath, sourcesPath: emptyMapPath, outDir: path.join(dir, "out5") }),
    /Missing verified primary workbook source mapping/
  );

  // 4. .zip URL without zip_member rejected
  const noMemberPath = path.join(dir, "nomember-sources.json");
  fs.writeFileSync(noMemberPath, JSON.stringify(makeVerifiedSources({ zip_member: null })));
  assert.throws(
    () => buildPublicData({ mode: "production", bundles: [zipPath], rosterPath, sourcesPath: noMemberPath, outDir: path.join(dir, "out6") }),
    /zip_member is required/
  );

  // 5. Wrong archive member rejected
  assert.throws(
    () =>
      buildPublicData({
        mode: "production",
        bundles: [zipPath],
        rosterPath,
        sourcesPath: mapPath,
        expectedZipMembersByPath: { [zipPath]: "WRONG_MEMBER.xlsx" },
        outDir: path.join(dir, "out7"),
      }),
    /zip_member mismatch/
  );
});

test("full 774-council / 37-jurisdiction Admin v1 bundle builds cleanly with forward-compatible contracts", (t) => {
  const dir = workspace(t);
  const roster = makeTestRoster();
  const rosterPath = path.join(dir, "roster.json");
  fs.writeFileSync(rosterPath, JSON.stringify(roster));
  const sourcesPath = path.join(dir, "sources.json");
  fs.writeFileSync(sourcesPath, JSON.stringify(makeVerifiedSources()));

  const rows = roster.councils.map((c) =>
    defaultRow({
      place_code: c.place_code,
      jurisdiction_name: c.jurisdiction_name,
      canonical_council_name: c.canonical_council_name,
      total_net_allocation_ngn: "500000000.25",
      net_statutory_ngn: "300000000.25",
      vat_ngn: "200000000.00",
      signed_deduction_ngn: "-1000000.00",
      augmentation_ngn: null,
      net_ecology_ngn: "0.00",
    })
  );
  const zipPath = path.join(dir, "admin_774_v1.zip");
  fs.writeFileSync(
    zipPath,
    makeBundleZip({
      allocOverrides: rows,
      reconcilOverrides: {
        council_count: 774,
        jurisdiction_count: 37,
        council_vs_national_diff_ngn: "+0.04805088",
      },
    })
  );

  const out = path.join(dir, "out");
  buildPublicData({
    mode: "production",
    publicationMode: "charts_tables",
    bundles: [zipPath],
    rosterPath,
    sourcesPath,
    releaseTimestamp: "2026-12-28T15:00:00.000Z",
    outDir: out,
  });

  const idx = readJson(path.join(out, "index.json"));
  assert.equal(idx.is_demo, false);
  assert.equal(idx.published_council_count, 774);
  assert.equal(idx.total_expected_councils, 774);
  assert.equal(idx.releases[0].missing_expected_places.length, 0);
  assert.equal(fs.readdirSync(path.join(out, "places")).length, 774);

  const fctCode = roster.councils.find((c) => c.jurisdiction_name.toLowerCase().includes("fct")).place_code;
  const fctPlace = readJson(path.join(out, "places", `${fctCode}.json`));
  assert.equal(fctPlace.authority_type, "area_council");
  assert.equal(fctPlace.dataset_key, "faac_lga_net_allocation");
  assert.equal(fctPlace.unit, "NGN");
  assert.equal(fctPlace.records[0].time_basis.sharing_month, "2026-07");
  assert.equal(fctPlace.records[0].time_basis.revenue_month, "2026-06");
  assert.equal(fctPlace.records[0].components.signed_deduction_ngn, "-1000000.00");
  assert.equal(fctPlace.records[0].components.augmentation_ngn, null);
});

test("strict release pin enforces approval, checkouts, mode, digests, sources, archive members, zero extra ZIPs, and mandatory rollback hash", (t) => {
  const dir = workspace(t);
  fs.mkdirSync(path.join(dir, "roster"), { recursive: true });
  fs.mkdirSync(path.join(dir, "sources"), { recursive: true });
  fs.mkdirSync(path.join(dir, "bundles"), { recursive: true });
  fs.mkdirSync(path.join(dir, "dist"), { recursive: true });

  const rosterPath = path.join(dir, "roster", "certified_roster.json");
  const sourcesPath = path.join(dir, "sources", "public-sources.json");
  const bundlePath = path.join(dir, "bundles", "2026-07-v1.zip");
  fs.writeFileSync(rosterPath, JSON.stringify(makeTestRoster()));
  fs.writeFileSync(sourcesPath, JSON.stringify(makeVerifiedSources()));
  fs.writeFileSync(bundlePath, makeBundleZip());
  fs.writeFileSync(path.join(dir, "dist", "index.html"), "<html>ok</html>");

  const codeSha = "a".repeat(40);
  const inputsSha = "b".repeat(40);
  const distHash = computeDistTreeSha256(path.join(dir, "dist")).treeSha256;

  const validPin = {
    schema_version: "logalab_release_pin_v1",
    release_id: "2026-12-28-pilot-v1",
    environment: "production",
    public_code_sha: codeSha,
    inputs_repo_sha: inputsSha,
    release_timestamp: "2026-12-28T15:00:00.000Z",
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
    bundles: [
      {
        sharing_month: "2026-07",
        release_version: 1,
        path: "bundles/2026-07-v1.zip",
        bundle_sha256: sha256File(bundlePath),
        workbook_sha256: "a".repeat(64),
        zip_member: "Disbursement July, 2026.xlsx",
      },
    ],
    previous_release_id: null,
    expected_dist_tree_sha256: null,
    owner_approval: {
      approved: true,
      approved_by: "Owner",
      approved_at: "2026-12-28T15:00:00.000Z",
      approval_reference: "OWNER-SIGN-OFF-001",
    },
  };

  // Valid pin succeeds
  const verified = verifyReleasePin(validPin, dir, {
    expectedEnvironment: "production",
    expectedCodeSha: codeSha,
    expectedInputsSha: inputsSha,
    expectedPublicationMode: "charts_tables",
  });
  assert.equal(verified.publicationMode, "charts_tables");
  assert.equal(verified.bundles.length, 1);

  // 1. Missing or incomplete owner approval rejected
  assert.throws(() => verifyReleasePin({ ...validPin, owner_approval: null }, dir), /owner_approval/);
  assert.throws(
    () => verifyReleasePin({ ...validPin, owner_approval: { ...validPin.owner_approval, approved: false } }, dir),
    /owner_approval/
  );
  assert.throws(
    () => verifyReleasePin({ ...validPin, owner_approval: { ...validPin.owner_approval, approval_reference: "" } }, dir),
    /owner_approval/
  );

  // 2. Wrong environment rejected
  assert.throws(
    () => verifyReleasePin(validPin, dir, { expectedEnvironment: "staging", expectedCodeSha: codeSha, expectedInputsSha: inputsSha }),
    /does not match target/
  );

  // 3. Mismatched publication mode rejected
  assert.throws(
    () =>
      verifyReleasePin(validPin, dir, {
        expectedEnvironment: "production",
        expectedCodeSha: codeSha,
        expectedInputsSha: inputsSha,
        expectedPublicationMode: "filtered_csv",
      }),
    /publication_mode.*does not match/
  );

  // 4. Wrong code SHA or mutable/wrong inputs SHA rejected
  assert.throws(() => verifyReleasePin(validPin, dir, { expectedCodeSha: "c".repeat(40) }), /public_code_sha/);
  assert.throws(() => verifyReleasePin(validPin, dir, { expectedInputsSha: "d".repeat(40) }), /inputs_repo_sha/);
  assert.throws(() => verifyReleasePin({ ...validPin, inputs_repo_sha: "v2026.12.28" }, dir), /40-char git commit SHA/);

  // 5. Wrong file digests rejected (roster, sources, bundle, workbook)
  assert.throws(
    () => verifyReleasePin({ ...validPin, roster: { ...validPin.roster, sha256: "0".repeat(64) } }, dir),
    /roster SHA-256 mismatch/
  );
  assert.throws(
    () => verifyReleasePin({ ...validPin, sources: { ...validPin.sources, sha256: "0".repeat(64) } }, dir),
    /sources SHA-256 mismatch/
  );
  assert.throws(
    () => verifyReleasePin({ ...validPin, bundles: [{ ...validPin.bundles[0], bundle_sha256: "0".repeat(64) }] }, dir),
    /SHA-256 mismatch/
  );
  assert.throws(
    () => verifyReleasePin({ ...validPin, bundles: [{ ...validPin.bundles[0], workbook_sha256: "1".repeat(64) }] }, dir),
    /workbook_sha256 mismatch/
  );

  // 6. Missing source map rejected
  assert.throws(() => verifyReleasePin({ ...validPin, sources: null }, dir), /sources.*required/);

  // 7. Wrong archive member rejected
  assert.throws(
    () => verifyReleasePin({ ...validPin, bundles: [{ ...validPin.bundles[0], zip_member: "WRONG.xlsx" }] }, dir),
    /zip_member mismatch/
  );

  // 8. Extra unapproved ZIP file inside inputsRoot rejected
  const extraZip = path.join(dir, "bundles", "extra-unapproved.zip");
  fs.writeFileSync(extraZip, makeBundleZip({ sharingMonth: "2026-06", revenueMonth: "2026-05" }));
  assert.throws(() => verifyReleasePin(validPin, dir), /unapproved extra bundle ZIP/);
  fs.unlinkSync(extraZip);

  // 9. Rollback REQUIRES expected_dist_tree_sha256 and rejects altered output
  assert.throws(() => verifyReleasePin(validPin, dir, { isRollback: true }), /expected_dist_tree_sha256/);
  const rollbackPin = { ...validPin, expected_dist_tree_sha256: distHash };
  const verifiedRb = verifyReleasePin(rollbackPin, dir, { isRollback: true });
  const recOk = buildReleaseRecord({
    releaseId: verifiedRb.releaseId,
    environment: verifiedRb.environment,
    publicCodeSha: verifiedRb.publicCodeSha,
    inputsRepoSha: verifiedRb.inputsRepoSha,
    manifestSha256: sha256(JSON.stringify(rollbackPin)),
    releaseTimestamp: verifiedRb.releaseTimestamp,
    publicationMode: verifiedRb.publicationMode,
    rosterVersion: verifiedRb.rosterVersionCode,
    rosterSha256: verifiedRb.rosterSha256,
    sourcesSha256: verifiedRb.sourcesSha256,
    bundles: verifiedRb.bundles,
    distDir: path.join(dir, "dist"),
    ownerApproval: verifiedRb.ownerApproval,
    expectedDistTreeSha256: verifiedRb.expectedDistTreeSha256,
    isRollback: true,
  });
  assert.equal(recOk.rollback_hash_verified, true);
  assert.equal(recOk.dist_tree_sha256, distHash);

  // Altered dist output fails rollback verification
  fs.writeFileSync(path.join(dir, "dist", "index.html"), "<html>TAMPERED</html>");
  assert.throws(
    () =>
      buildReleaseRecord({
        releaseId: verifiedRb.releaseId,
        environment: verifiedRb.environment,
        publicCodeSha: verifiedRb.publicCodeSha,
        inputsRepoSha: verifiedRb.inputsRepoSha,
        manifestSha256: sha256(JSON.stringify(rollbackPin)),
        releaseTimestamp: verifiedRb.releaseTimestamp,
        publicationMode: verifiedRb.publicationMode,
        rosterVersion: verifiedRb.rosterVersionCode,
        rosterSha256: verifiedRb.rosterSha256,
        sourcesSha256: verifiedRb.sourcesSha256,
        bundles: verifiedRb.bundles,
        distDir: path.join(dir, "dist"),
        ownerApproval: verifiedRb.ownerApproval,
        expectedDistTreeSha256: verifiedRb.expectedDistTreeSha256,
        isRollback: true,
      }),
    /Dist tree SHA-256 mismatch/
  );

  // 10. Public repository workflow boundary: ZERO genuine-data workflows, ZERO private secrets, ZERO staging uploads
  const wfDir = path.join(ROOT, ".github", "workflows");
  const wfFiles = fs.readdirSync(wfDir).sort();
  assert.deepEqual(wfFiles, ["ci.yml", "preview-pages.yml"]);
  for (const wfName of wfFiles) {
    const wfText = fs.readFileSync(path.join(wfDir, wfName), "utf8");
    assert.equal(/RELEASE_INPUTS_TOKEN|RELEASE_INPUTS_REPO|actions\/upload-artifact/i.test(wfText), false, wfName);
  }

  assert.equal(crypto.createHash("sha256").update("x").digest("hex").length, 64);
});
