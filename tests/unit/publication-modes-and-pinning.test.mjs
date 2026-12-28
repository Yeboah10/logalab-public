/**
 * Sprint 7 tests:
 * - Configurable publication modes (charts_tables pilot default, filtered_csv, bulk_exports)
 * - Clean output directory removal of stale bulk files & complete monthly row arrays
 * - Download-restriction & private RC1 pack leakage enforcement in audit-dist.mjs
 * - ZIP member source mapping & workbook-only role validation
 * - Release pinning, deterministic dist tree hashing, and rollback workflow verification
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

test("pilot default publication mode (charts_tables) omits bulk downloads, CSVs, checksums, and monthly row arrays — and cleans stale files", (t) => {
  const out = workspace(t);
  // 1. First build bulk_exports so downloads/ exists in outDir
  buildPublicData({ mode: "demo_preview", publicationMode: "bulk_exports", outDir: out });
  assert.equal(fs.existsSync(path.join(out, "downloads", "checksums.json")), true);

  // 2. Rebuild default (charts_tables) into the same outDir -> stale bulk files must be removed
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

  // Monthly files contain metadata ONLY — zero complete row arrays
  for (const f of fs.readdirSync(path.join(out, "months"))) {
    const m = readJson(path.join(out, "months", f));
    assert.equal(Object.prototype.hasOwnProperty.call(m, "rows"), false, `${f} must not embed rows`);
    assert.equal(m.publication_mode, "charts_tables");
  }

  // Invalid publication modes fail closed
  assert.throws(() => resolvePublicationPolicy("invalid_mode"), /Invalid publication mode/);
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

  // Injecting a stale CSV or downloads/ file fails audit
  fs.mkdirSync(path.join(dist, "data", "downloads"), { recursive: true });
  fs.writeFileSync(path.join(dist, "data", "downloads", "demo_2026-07_v2.csv"), "a,b\n1,2\n");
  const badBulk = runAudit(dist, "demo_preview");
  assert.notEqual(badBulk.status, 0);
  assert.match(badBulk.stdout + badBulk.stderr, /bulk download or CSV asset present/);
  fs.rmSync(path.join(dist, "data", "downloads"), { recursive: true, force: true });

  // Injecting a complete row array into data/months/*.json fails audit
  const monthPath = path.join(dist, "data", "months", "2026-07.json");
  const mObj = readJson(monthPath);
  fs.writeFileSync(monthPath, JSON.stringify({ ...mObj, rows: [{ place_code: "NG-BAYELSA-EKEREMOR" }] }));
  const badRows = runAudit(dist, "demo_preview");
  assert.notEqual(badRows.status, 0);
  assert.match(badRows.stdout + badRows.stderr, /complete row array embedded/);
  fs.writeFileSync(monthPath, JSON.stringify(mObj));

  // Private RC1 pack artifact reference fails audit
  fs.writeFileSync(path.join(dist, "leak.js"), 'const x = "reference_review.csv";');
  const badPack = runAudit(dist, "demo_preview");
  assert.notEqual(badPack.status, 0);
  assert.match(badPack.stdout + badPack.stderr, /Private roster review pack artifact/);
});

test("source mapping displays ZIP member names and rejects supporting_pdf role entries", (t) => {
  const dir = workspace(t);
  const rosterPath = path.join(dir, "roster.json");
  fs.writeFileSync(rosterPath, JSON.stringify(makeTestRoster()));
  const zipPath = path.join(dir, "bundle.zip");
  fs.writeFileSync(zipPath, makeBundleZip());

  const validMap = [
    {
      sharing_month: "2026-07",
      release_version: 1,
      role: "workbook",
      document_sha256: "a".repeat(64),
      publisher: "National Bureau of Statistics (NBS)",
      report_title: "FAAC disbursement · July 2026",
      zip_member: "Disbursement July, 2026.xlsx",
      public_url: "https://nigerianstat.gov.ng/resource/faac-july-2026.zip",
      verified: true,
    },
  ];
  const mapPath = path.join(dir, "sources.json");
  fs.writeFileSync(mapPath, JSON.stringify(validMap));
  const out = path.join(dir, "out");
  buildPublicData({ mode: "production", bundles: [zipPath], rosterPath, sourcesPath: mapPath, outDir: out });

  const idx = readJson(path.join(out, "index.json"));
  assert.equal(idx.releases[0].zip_member, "Disbursement July, 2026.xlsx");
  const place = readJson(path.join(out, "places", "NG-BAYELSA-EKEREMOR.json"));
  assert.equal(place.records[0].source.zip_member, "Disbursement July, 2026.xlsx");
  assert.match(place.records[0].source.reference_line, /member Disbursement July, 2026\.xlsx/);

  // Supporting PDF role must be rejected from workbook source map
  const pdfMapPath = path.join(dir, "bad-sources.json");
  fs.writeFileSync(pdfMapPath, JSON.stringify([{ ...validMap[0], role: "supporting_pdf" }]));
  assert.throws(
    () => buildPublicData({ mode: "production", bundles: [zipPath], rosterPath, sourcesPath: pdfMapPath, outDir: path.join(dir, "out2") }),
    /keep supporting PDFs separate/
  );
});

test("full 774-council / 37-jurisdiction Admin v1 bundle builds cleanly with forward-compatible contracts", (t) => {
  const dir = workspace(t);
  const roster = makeTestRoster();
  const rosterPath = path.join(dir, "roster.json");
  fs.writeFileSync(rosterPath, JSON.stringify(roster));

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
  buildPublicData({ mode: "production", publicationMode: "charts_tables", bundles: [zipPath], rosterPath, outDir: out });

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

test("release pinning verifies exact input digests, computes deterministic dist hashes, and rollback workflow stays private", (t) => {
  const dir = workspace(t);
  fs.mkdirSync(path.join(dir, "roster"), { recursive: true });
  fs.mkdirSync(path.join(dir, "bundles"), { recursive: true });
  fs.mkdirSync(path.join(dir, "dist"), { recursive: true });

  const rosterPath = path.join(dir, "roster", "certified_roster.json");
  const bundlePath = path.join(dir, "bundles", "2026-07-v1.zip");
  fs.writeFileSync(rosterPath, JSON.stringify(makeTestRoster()));
  fs.writeFileSync(bundlePath, makeBundleZip());
  fs.writeFileSync(path.join(dir, "dist", "index.html"), "<html>ok</html>");

  const codeSha = "a".repeat(40);
  const validPin = {
    schema_version: "logalab_release_pin_v1",
    release_id: "2026-12-28-pilot-v1",
    environment: "production",
    public_code_sha: codeSha,
    inputs_repo_ref: "v2026.12.28",
    publication_mode: "charts_tables",
    roster: {
      version_code: "ng_774_test_v1",
      path: "roster/certified_roster.json",
      sha256: sha256File(rosterPath),
      certified: true,
    },
    sources: null,
    bundles: [
      {
        sharing_month: "2026-07",
        release_version: 1,
        path: "bundles/2026-07-v1.zip",
        bundle_sha256: sha256File(bundlePath),
        workbook_sha256: "a".repeat(64),
      },
    ],
    previous_release_id: null,
    owner_approval: {
      approved_by: "Owner",
      approved_at: "2026-12-28T15:00:00Z",
      ticket_or_note: "Approved pilot release",
    },
  };

  const verified = verifyReleasePin(validPin, dir, { expectedEnvironment: "production", expectedCodeSha: codeSha });
  assert.equal(verified.publicationMode, "charts_tables");

  // Deterministic dist tree hashing & record
  const h1 = computeDistTreeSha256(path.join(dir, "dist"));
  const h2 = computeDistTreeSha256(path.join(dir, "dist"));
  assert.equal(h1.treeSha256, h2.treeSha256);
  const rec = buildReleaseRecord({
    releaseId: validPin.release_id,
    environment: "production",
    publicCodeSha: codeSha,
    inputsRef: validPin.inputs_repo_ref,
    publicationMode: "charts_tables",
    rosterVersion: "ng_774_test_v1",
    rosterSha256: validPin.roster.sha256,
    bundleFiles: [bundlePath],
    distDir: path.join(dir, "dist"),
    isRollback: true,
  });
  assert.equal(rec.is_rollback, true);
  assert.equal(rec.dist_tree_sha256, h1.treeSha256);

  // Tampered digests, wrong environment, wrong code SHA, or uncertified roster fail closed
  assert.throws(
    () => verifyReleasePin({ ...validPin, roster: { ...validPin.roster, sha256: "0".repeat(64) } }, dir),
    /roster SHA-256 mismatch/
  );
  assert.throws(
    () => verifyReleasePin({ ...validPin, roster: { ...validPin.roster, certified: false } }, dir),
    /certified: true/
  );
  assert.throws(
    () => verifyReleasePin(validPin, dir, { expectedEnvironment: "staging" }),
    /does not match target/
  );
  assert.throws(
    () => verifyReleasePin(validPin, dir, { expectedCodeSha: "b".repeat(40) }),
    /does not match pinned public_code_sha/
  );

  // Verify rollback workflow keeps inputs private and never deploys to Pages
  const rbWf = fs.readFileSync(path.join(ROOT, ".github/workflows/rollback-release.yml"), "utf8");
  assert.equal(/deploy-pages|configure-pages|upload-pages-artifact/.test(rbWf), false);
  assert.match(rbWf, /confirm_rollback == 'ROLLBACK'/);
  assert.match(rbWf, /clean-private-inputs/);
  assert.match(rbWf, /release-pin\.mjs verify-pin/);
  assert.match(rbWf, /--rollback/);

  // Silence unused import lint
  assert.equal(sha256("x").length, 64);
  assert.equal(crypto.createHash("sha256").update("x").digest("hex").length, 64);
});
