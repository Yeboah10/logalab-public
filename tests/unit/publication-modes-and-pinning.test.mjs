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
import {
  buildReleaseRecord,
  computeDistTreeSha256,
  sha256File,
  verifyReleasePin,
  verifyTrustedRollbackRecord,
} from "../../scripts/release/release-pin.mjs";
import { BAYELSA_CANONICAL_COUNCILS, defaultRow, makeBundleZip, makeTestRoster, sha256 } from "../helpers/bundle-fixture.mjs";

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
    publicationScope: "national_774",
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
  assert.equal(idx.publication_scope.scope_id, "national_774");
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

test("approved Bayelsa 8-LGA rolling 10-year (120-month) pilot scope validates full 774 national inputs first, strips out-of-scope records, excludes 121st older month, never fabricates gaps, and passes audit-dist", (t) => {
  const dir = workspace(t);
  const roster = makeTestRoster();
  const rosterPath = path.join(dir, "roster.json");
  fs.writeFileSync(rosterPath, JSON.stringify(roster));

  // Supply national 774-council bundles spanning outside and inside the rolling 120-month window (2016-08 .. 2026-07):
  // - 2016-07 sits OUTSIDE the rolling 120-month window -> MUST be excluded!
  // - 2016-08 sits INSIDE the rolling 120-month window (earliest allowed month) -> MUST be included!
  // - 2025-11 sits INSIDE the rolling 120-month window and is omitted -> MUST remain missing (never zero)!
  // - All 766 non-Bayelsa councils MUST be validated nationally first, then stripped from all public outputs!
  const suppliedMonths = [
    ["2016-07", "2016-06"], // 121st older month -> MUST be excluded!
    ["2016-08", "2016-07"], // Earliest month inside rolling 120m window
    ["2020-07", "2020-06"],
    ["2025-07", "2025-06"],
    ["2025-08", "2025-07"],
    ["2025-09", "2025-08"],
    ["2025-10", "2025-09"],
    // 2025-11 deliberately omitted!
    ["2025-12", "2025-11"],
    ["2026-01", "2025-12"],
    ["2026-02", "2026-01"],
    ["2026-03", "2026-02"],
    ["2026-04", "2026-03"],
    ["2026-05", "2026-04"],
    ["2026-06", "2026-05"],
    ["2026-07", "2026-06"],
  ];

  const bdir = path.join(dir, "bundles");
  fs.mkdirSync(bdir);
  const sources = [];
  for (let mIdx = 0; mIdx < suppliedMonths.length; mIdx += 1) {
    const [sharingMonth, revenueMonth] = suppliedMonths[mIdx];
    const docSha = crypto.createHash("sha256").update(`doc-${sharingMonth}`).digest("hex");
    const rows = roster.councils.map((c, idx) =>
      defaultRow({
        place_code: c.place_code,
        jurisdiction_name: c.jurisdiction_name,
        canonical_council_name: c.canonical_council_name,
        total_net_allocation_ngn: `${500000000 + mIdx * 1000000 + idx}.00`,
        net_statutory_ngn: `${300000000 + mIdx * 1000000 + idx}.00`,
        vat_ngn: "200000000.00",
        signed_deduction_ngn: "0.00",
        net_ecology_ngn: "0.00",
      })
    );
    const zipBytes = makeBundleZip({
      sharingMonth,
      revenueMonth,
      releaseVersion: 1,
      documentSha: docSha,
      manifestOverrides: { published_at: `${sharingMonth}-15` },
      allocOverrides: rows,
      reconcilOverrides: {
        council_count: 774,
        jurisdiction_count: 37,
        council_vs_national_diff_ngn: "0",
      },
    });
    fs.writeFileSync(path.join(bdir, `${sharingMonth}-v1.zip`), zipBytes);
    sources.push({
      sharing_month: sharingMonth,
      release_version: 1,
      role: "primary_workbook",
      document_sha256: docSha,
      publisher: "National Bureau of Statistics (NBS)",
      report_title: `FAAC ${sharingMonth} Schedule`,
      zip_member: `FAAC_${sharingMonth}.xlsx`,
      public_url: `https://nigerianstat.gov.ng/resource/faac-${sharingMonth}.zip`,
      verified: true,
    });
  }
  const sourcesPath = path.join(dir, "sources.json");
  fs.writeFileSync(sourcesPath, JSON.stringify(sources, null, 2));

  // Default production scope MUST be bayelsa_pilot_120m (10 years = 960 expected max observations)!
  const distDir = path.join(dir, "dist");
  const dataDir = path.join(distDir, "data");
  buildPublicData({
    mode: "production",
    bundles: [bdir],
    rosterPath,
    sourcesPath,
    releaseTimestamp: "2026-07-20T12:00:00.000Z",
    outDir: dataDir,
  });

  const idx = readJson(path.join(dataDir, "index.json"));
  const jurs = readJson(path.join(dataDir, "jurisdictions.json"));
  const search = readJson(path.join(dataDir, "search-index.json"));
  const cov = readJson(path.join(dataDir, "coverage-report.json"));

  // Exact scope metadata & coverage report checks (8 Bayelsa LGAs x 120 rolling months = 960 expected; 14 published -> 112 observed, 848 missing!)
  assert.equal(idx.publication_scope.scope_id, "bayelsa_pilot_120m");
  assert.equal(idx.publication_scope.scope_kind, "pilot_subset");
  assert.equal(idx.publication_scope.national_validation_passed, true);
  assert.equal(idx.publication_scope.expected_jurisdictions, 1);
  assert.equal(idx.publication_scope.expected_councils, 8);
  assert.equal(idx.publication_scope.expected_months, 120);
  assert.equal(idx.publication_scope.expected_observations, 960);
  assert.equal(idx.publication_scope.observed_observations, 112);
  assert.equal(idx.publication_scope.missing_observations, 848);
  assert.equal(idx.publication_scope.window_start_month, "2016-08");
  assert.equal(idx.publication_scope.window_end_month, "2026-07");
  assert.equal(idx.publication_scope.missing_months.includes("2025-11"), true);
  assert.equal(idx.available_months.includes("2016-07"), false, "121st older month must be excluded");
  assert.equal(idx.available_months.includes("2016-08"), true, "120th month inside 10-year window must be included");
  assert.equal(idx.available_months.includes("2025-11"), false, "Missing month must never be fabricated");
  assert.equal(idx.available_months.length, 14);

  assert.equal(cov.expected_observations, 960);
  assert.equal(cov.observed_observations, 112);
  assert.equal(cov.missing_observations, 848);
  assert.equal(cov.missing_months.includes("2025-11"), true);
  assert.deepEqual(cov.excluded_older_months, ["2016-07"]);
  assert.equal(cov.excluded_out_of_scope_councils_count, 766);
  assert.equal(cov.per_council_coverage.length, 8);
  assert.deepEqual(
    cov.per_council_coverage.map((c) => c.canonical_council_name).sort(),
    BAYELSA_CANONICAL_COUNCILS.map((c) => c.name).sort()
  );
  for (const row of cov.per_council_coverage) {
    assert.equal(row.observed_months_count, 14);
    assert.equal(row.expected_months_count, 120);
    assert.equal(row.missing_months.includes("2025-11"), true);
  }

  // Zero out-of-scope places, jurisdictions, search entries, or months on disk!
  const placeFiles = fs.readdirSync(path.join(dataDir, "places")).sort();
  assert.deepEqual(
    placeFiles,
    BAYELSA_CANONICAL_COUNCILS.map((c) => `${c.code}.json`).sort()
  );
  assert.equal(jurs.jurisdictions.length, 1);
  assert.equal(jurs.jurisdictions[0].slug, "bayelsa");
  assert.equal(jurs.jurisdictions[0].councils.length, 8);
  assert.equal(search.entries.length, 9); // 1 Bayelsa jurisdiction + 8 Bayelsa councils
  assert.equal(fs.readdirSync(path.join(dataDir, "months")).length, 14);
  assert.equal(fs.existsSync(path.join(dataDir, "months", "2016-07.json")), false);
  assert.equal(fs.existsSync(path.join(dataDir, "months", "2025-11.json")), false);

  // Check council history never fabricates or converts 2025-11 to zero
  const yenagoa = readJson(path.join(dataDir, "places", "NG-BAYELSA-YENAGOA.json"));
  assert.equal(yenagoa.records.length, 14);
  assert.equal(yenagoa.records.some((r) => r.sharing_month === "2025-11"), false);
  assert.equal(yenagoa.records.some((r) => r.sharing_month === "2016-07"), false);
  assert.equal(yenagoa.records.some((r) => r.sharing_month === "2016-08"), true);

  // Legacy bayelsa_pilot_12m scope remains supported for historical releases & rollbacks!
  const legacyDist = path.join(dir, "dist-legacy-12m");
  buildPublicData({
    mode: "production",
    publicationScope: "bayelsa_pilot_12m",
    bundles: [bdir],
    rosterPath,
    sourcesPath,
    releaseTimestamp: "2026-07-20T12:00:00.000Z",
    outDir: path.join(legacyDist, "data"),
  });
  const legacyCov = readJson(path.join(legacyDist, "data", "coverage-report.json"));
  assert.equal(legacyCov.scope_id, "bayelsa_pilot_12m");
  assert.equal(legacyCov.expected_months, 12);
  assert.equal(legacyCov.expected_observations, 96);
  assert.equal(legacyCov.observed_observations, 88);
  fs.writeFileSync(path.join(legacyDist, "index.html"), "<!doctype html><html><body>Legacy 12m</body></html>");
  assert.equal(runAudit(legacyDist, "production").status, 0);

  // Audit passes on clean 10-year pilot dist with sitemap
  fs.writeFileSync(path.join(distDir, "index.html"), "<!doctype html><html><body>Bayelsa Pilot</body></html>");
  fs.writeFileSync(
    path.join(distDir, "sitemap.xml"),
    '<?xml version="1.0" encoding="UTF-8"?><urlset><url><loc>https://logalab.egberi.com/places/NG-BAYELSA-YENAGOA/</loc></url></urlset>'
  );
  assert.equal(runAudit(distDir, "production").status, 0);

  // Injecting an out-of-scope council JSON file -> audit-dist MUST FAIL CLOSED!
  fs.writeFileSync(path.join(dataDir, "places", "NG-FCT-C01.json"), JSON.stringify({ place_code: "NG-FCT-C01" }));
  const leakPlace = runAudit(distDir, "production");
  assert.notEqual(leakPlace.status, 0);
  assert.match(leakPlace.stdout + leakPlace.stderr, /out-of-scope council/);
  fs.unlinkSync(path.join(dataDir, "places", "NG-FCT-C01.json"));

  // Injecting an out-of-scope prerendered HTML route -> audit-dist MUST FAIL CLOSED!
  fs.mkdirSync(path.join(distDir, "jurisdictions", "fct"), { recursive: true });
  fs.writeFileSync(path.join(distDir, "jurisdictions", "fct", "index.html"), "<html>FCT</html>");
  const leakRoute = runAudit(distDir, "production");
  assert.notEqual(leakRoute.status, 0);
  assert.match(leakRoute.stdout + leakRoute.stderr, /out-of-scope prerendered jurisdiction/);
  fs.rmSync(path.join(distDir, "jurisdictions"), { recursive: true, force: true });

  // Injecting an out-of-scope sitemap URL -> audit-dist MUST FAIL CLOSED!
  fs.writeFileSync(
    path.join(distDir, "sitemap.xml"),
    '<?xml version="1.0" encoding="UTF-8"?><urlset><url><loc>https://logalab.egberi.com/places/NG-FCT-C01/</loc></url></urlset>'
  );
  const leakMap = runAudit(distDir, "production");
  assert.notEqual(leakMap.status, 0);
  assert.match(leakMap.stdout + leakMap.stderr, /sitemap\.xml/);

  // National validation MUST STILL RUN before pilot subsetting: bad non-Bayelsa council MUST fail!
  const badRows = roster.councils.map((c) =>
    defaultRow({
      place_code: c.place_code === "NG-FCT-C01" ? "NG-BOGUS-UNKNOWN" : c.place_code,
      jurisdiction_name: c.jurisdiction_name,
      canonical_council_name: c.canonical_council_name,
      total_net_allocation_ngn: "100.00",
      net_statutory_ngn: "100.00",
      vat_ngn: "0",
      signed_deduction_ngn: "0",
      net_ecology_ngn: "0",
    })
  );
  const badDir = path.join(dir, "bad_bundles");
  fs.mkdirSync(badDir);
  const badSha = "e".repeat(64);
  fs.writeFileSync(
    path.join(badDir, "bad.zip"),
    makeBundleZip({
      documentSha: badSha,
      allocOverrides: badRows,
      reconcilOverrides: { council_count: 774, jurisdiction_count: 37, council_vs_national_diff_ngn: "0" },
    })
  );
  const badSrcPath = path.join(dir, "bad_sources.json");
  fs.writeFileSync(badSrcPath, JSON.stringify(makeVerifiedSources({ document_sha256: badSha })));
  assert.throws(
    () =>
      buildPublicData({
        mode: "production",
        publicationScope: "bayelsa_pilot_12m",
        bundles: [badDir],
        rosterPath,
        sourcesPath: badSrcPath,
        outDir: path.join(dir, "bad_out"),
      }),
    /not in the certified roster/
  );
});

test("non-circular release pin & append-only rollback ledger enforce separation, approval, scope, digests, and historical hashes", (t) => {
  const dir = workspace(t);
  const inputsDir = path.join(dir, "private-inputs");
  const manifestsDir = path.join(dir, "private-manifests");
  const distDir = path.join(dir, "dist");
  fs.mkdirSync(path.join(inputsDir, "roster"), { recursive: true });
  fs.mkdirSync(path.join(inputsDir, "sources"), { recursive: true });
  fs.mkdirSync(path.join(inputsDir, "bundles"), { recursive: true });
  fs.mkdirSync(path.join(manifestsDir, "releases", "2026-12-28-pilot-v1"), { recursive: true });
  fs.mkdirSync(distDir, { recursive: true });

  const rosterPath = path.join(inputsDir, "roster", "certified_roster.json");
  const sourcesPath = path.join(inputsDir, "sources", "public-sources.json");
  const bundlePath = path.join(inputsDir, "bundles", "2026-07-v1.zip");
  fs.writeFileSync(rosterPath, JSON.stringify(makeTestRoster()));
  fs.writeFileSync(sourcesPath, JSON.stringify(makeVerifiedSources()));
  fs.writeFileSync(bundlePath, makeBundleZip());
  fs.writeFileSync(path.join(distDir, "index.html"), "<html>ok</html>");

  const codeSha = "a".repeat(40);
  const inputsSha = "b".repeat(40);
  const manifestCommitSha = "c".repeat(40);
  const distHash = computeDistTreeSha256(distDir).treeSha256;

  const validPin = {
    schema_version: "logalab_release_pin_v1",
    release_id: "2026-12-28-pilot-v1",
    environment: "production",
    public_code_sha: codeSha,
    inputs_repo_sha: inputsSha,
    release_timestamp: "2026-12-28T15:00:00.000Z",
    publication_mode: "charts_tables",
    publication_scope: "bayelsa_pilot_12m",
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
    deployment: {
      deployment_stage: "protected_production",
      target_origin: "https://logalab-public-production.pages.dev",
      cloudflare_pages_project: "logalab-public-production",
      deploy_branch: "main",
      cloudflare_access_required: true,
      corrections_email: "corrections@egberi.com",
    },
    owner_approval: {
      approved: true,
      approved_by: "Owner",
      approved_at: "2026-12-28T15:00:00.000Z",
      approval_reference: "OWNER-SIGN-OFF-001",
    },
  };

  const pinPath = path.join(manifestsDir, "releases", "2026-12-28-pilot-v1", "release-pin.json");
  fs.writeFileSync(pinPath, `${JSON.stringify(validPin, null, 2)}\n`);
  const manifestSha = sha256File(pinPath);

  // Valid non-circular pin succeeds
  const verified = verifyReleasePin(validPin, inputsDir, {
    pinPath,
    expectedEnvironment: "production",
    expectedCodeSha: codeSha,
    expectedInputsSha: inputsSha,
    expectedPublicationMode: "charts_tables",
    expectedPublicationScope: "bayelsa_pilot_12m",
  });
  assert.equal(verified.publicationMode, "charts_tables");
  assert.equal(verified.publicationScope, "bayelsa_pilot_12m");
  assert.equal(verified.bundles.length, 1);

  // 0. Circular placement (release-pin.json inside inputsRoot) MUST be rejected!
  const circularPinPath = path.join(inputsDir, "releases", "release-pin.json");
  assert.throws(
    () => verifyReleasePin(validPin, inputsDir, { pinPath: circularPinPath }),
    /MUST live outside inputsRoot/
  );

  // 1. Missing or incomplete owner approval rejected
  assert.throws(() => verifyReleasePin({ ...validPin, owner_approval: null }, inputsDir, { pinPath }), /owner_approval/);
  assert.throws(
    () => verifyReleasePin({ ...validPin, owner_approval: { ...validPin.owner_approval, approved: false } }, inputsDir, { pinPath }),
    /owner_approval/
  );
  assert.throws(
    () => verifyReleasePin({ ...validPin, owner_approval: { ...validPin.owner_approval, approval_reference: "" } }, inputsDir, { pinPath }),
    /owner_approval/
  );

  // 2. Wrong environment, mode, or scope rejected
  assert.throws(
    () => verifyReleasePin(validPin, inputsDir, { pinPath, expectedEnvironment: "staging", expectedCodeSha: codeSha, expectedInputsSha: inputsSha }),
    /does not match target/
  );
  assert.throws(
    () => verifyReleasePin(validPin, inputsDir, { pinPath, expectedPublicationMode: "filtered_csv" }),
    /publication_mode.*does not match/
  );
  assert.throws(
    () => verifyReleasePin(validPin, inputsDir, { pinPath, expectedPublicationScope: "national_774" }),
    /publication_scope.*does not match/
  );
  assert.throws(
    () => verifyReleasePin({ ...validPin, publication_scope: "" }, inputsDir, { pinPath }),
    /publication_scope/
  );

  // 3. Wrong code SHA or mutable/wrong inputs SHA rejected
  assert.throws(() => verifyReleasePin(validPin, inputsDir, { pinPath, expectedCodeSha: "d".repeat(40) }), /public_code_sha/);
  assert.throws(() => verifyReleasePin(validPin, inputsDir, { pinPath, expectedInputsSha: "e".repeat(40) }), /inputs_repo_sha/);
  assert.throws(() => verifyReleasePin({ ...validPin, inputs_repo_sha: "v2026.12.28" }, inputsDir, { pinPath }), /40-char git commit SHA/);

  // 4. Wrong file digests, missing sources, wrong zip_member, extra ZIP rejected
  assert.throws(
    () => verifyReleasePin({ ...validPin, roster: { ...validPin.roster, sha256: "0".repeat(64) } }, inputsDir, { pinPath }),
    /roster SHA-256 mismatch/
  );
  assert.throws(
    () => verifyReleasePin({ ...validPin, sources: { ...validPin.sources, sha256: "0".repeat(64) } }, inputsDir, { pinPath }),
    /sources SHA-256 mismatch/
  );
  assert.throws(
    () => verifyReleasePin({ ...validPin, bundles: [{ ...validPin.bundles[0], bundle_sha256: "0".repeat(64) }] }, inputsDir, { pinPath }),
    /SHA-256 mismatch/
  );
  assert.throws(
    () => verifyReleasePin({ ...validPin, bundles: [{ ...validPin.bundles[0], workbook_sha256: "1".repeat(64) }] }, inputsDir, { pinPath }),
    /workbook_sha256 mismatch/
  );
  assert.throws(() => verifyReleasePin({ ...validPin, sources: null }, inputsDir, { pinPath }), /sources.*required/);
  assert.throws(
    () => verifyReleasePin({ ...validPin, bundles: [{ ...validPin.bundles[0], zip_member: "WRONG.xlsx" }] }, inputsDir, { pinPath }),
    /zip_member mismatch/
  );
  const extraZip = path.join(inputsDir, "bundles", "extra-unapproved.zip");
  fs.writeFileSync(extraZip, makeBundleZip({ sharingMonth: "2026-06", revenueMonth: "2026-05" }));
  assert.throws(() => verifyReleasePin(validPin, inputsDir, { pinPath }), /unapproved extra bundle ZIP/);
  fs.unlinkSync(extraZip);

  // 5. Append-only release-record.json trusted rollback ledger (never mutates release-pin.json or private-inputs!)
  const trustedRec = buildReleaseRecord({
    releaseId: verified.releaseId,
    environment: verified.environment,
    publicCodeSha: verified.publicCodeSha,
    inputsRepoSha: verified.inputsRepoSha,
    manifestCommitSha,
    manifestSha256: manifestSha,
    releaseTimestamp: verified.releaseTimestamp,
    publicationMode: verified.publicationMode,
    publicationScope: verified.publicationScope,
    rosterVersion: verified.rosterVersionCode,
    rosterSha256: verified.rosterSha256,
    sourcesSha256: verified.sourcesSha256,
    bundles: verified.bundles,
    distDir,
    ownerApproval: verified.ownerApproval,
  });
  const recordPath = path.join(manifestsDir, "releases", "2026-12-28-pilot-v1", "release-record.json");
  fs.writeFileSync(recordPath, `${JSON.stringify(trustedRec, null, 2)}\n`);

  const checkedDistHash = verifyTrustedRollbackRecord(trustedRec, {
    verifiedPin: verified,
    manifestSha256: manifestSha,
  });
  assert.equal(checkedDistHash, distHash);

  // verifyReleasePin with isRollback: true verifies trustedRecordPath cleanly AND rejects circular record inside inputsDir!
  const verifiedRb = verifyReleasePin(validPin, inputsDir, {
    pinPath,
    manifestSha256: manifestSha,
    trustedRecordPath: recordPath,
    isRollback: true,
  });
  assert.equal(verifiedRb.expectedDistTreeSha256, distHash);

  assert.throws(
    () =>
      verifyReleasePin(validPin, inputsDir, {
        pinPath,
        manifestSha256: manifestSha,
        trustedRecordPath: path.join(inputsDir, "release-record.json"),
        isRollback: true,
      }),
    /MUST live outside inputsRoot/
  );

  // Mismatched manifest_sha256 or altered dist output rejected on rollback
  assert.throws(
    () =>
      verifyTrustedRollbackRecord(
        { ...trustedRec, manifest_sha256: "f".repeat(64) },
        { verifiedPin: verified, manifestSha256: manifestSha }
      ),
    /manifest_sha256/
  );
  fs.writeFileSync(path.join(distDir, "index.html"), "<html>TAMPERED</html>");
  assert.throws(
    () =>
      buildReleaseRecord({
        releaseId: verified.releaseId,
        environment: verified.environment,
        publicCodeSha: verified.publicCodeSha,
        inputsRepoSha: verified.inputsRepoSha,
        manifestCommitSha,
        manifestSha256: manifestSha,
        releaseTimestamp: verified.releaseTimestamp,
        publicationMode: verified.publicationMode,
        publicationScope: verified.publicationScope,
        rosterVersion: verified.rosterVersionCode,
        rosterSha256: verified.rosterSha256,
        sourcesSha256: verified.sourcesSha256,
        bundles: verified.bundles,
        distDir,
        ownerApproval: verified.ownerApproval,
        expectedDistTreeSha256: checkedDistHash,
        isRollback: true,
      }),
    /Dist tree SHA-256 mismatch/
  );

  // 6. Public repository workflow boundary: ZERO genuine-data workflows, ZERO private secrets, ZERO staging uploads
  const wfDir = path.join(ROOT, ".github", "workflows");
  const wfFiles = fs.readdirSync(wfDir).sort();
  assert.deepEqual(wfFiles, ["ci.yml", "preview-pages.yml"]);
  for (const wfName of wfFiles) {
    const wfText = fs.readFileSync(path.join(wfDir, wfName), "utf8");
    assert.equal(/RELEASE_INPUTS_TOKEN|RELEASE_INPUTS_REPO|actions\/upload-artifact/i.test(wfText), false, wfName);
  }

  assert.equal(crypto.createHash("sha256").update("x").digest("hex").length, 64);
});
