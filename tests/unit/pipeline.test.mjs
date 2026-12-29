import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { makeBundleZip, sha256 } from "../helpers/bundle-fixture.mjs";
import { serializePublicCsv, serializePublicJson } from "../../scripts/pipeline/allowlist.mjs";
import { verifyAndIngestBundleBytes } from "../../scripts/pipeline/ingest-bundle.mjs";
import { buildPublicData } from "../../scripts/build-public-data.mjs";

test("valid logalab_public_release_v1 bundle strips internal fields and preserves exact values", () => {
  const zip = makeBundleZip();
  const result = verifyAndIngestBundleBytes(zip, {
    sourceLabel: "valid.zip",
    sourceMap: [
      {
        sharing_month: "2026-07",
        release_version: 1,
        role: "primary_workbook",
        document_sha256: "a".repeat(64),
        publisher: "Example Public Publisher",
        report_title: "Example July 2026 Schedule",
        public_url: "https://example.gov.ng/reports/faac-2026-07-v1.xlsx",
        verified: true,
      },
    ],
  });

  assert.equal(result.sharingMonth, "2026-07");
  assert.equal(result.revenueMonth, "2026-06");
  assert.equal(result.rows.length, 1);

  const row = result.rows[0];
  assert.equal(row.canonical_council_name, "Ekeremor");
  assert.equal(row.components.signed_deduction_ngn, "-4294900.662245");
  assert.equal(row.components.augmentation_ngn, null); // blank -> unavailable
  assert.equal(row.components.net_ecology_ngn, "0"); // real zero preserved
  assert.equal("printed_council_name" in row, false);

  const publicJson = serializePublicJson(result.rows, {
    isDemo: false,
    demoNotice: null,
    sharingMonth: result.sharingMonth,
    revenueMonth: result.revenueMonth,
    releaseVersion: result.releaseVersion,
    issuingBody: result.issuingBody,
    reportTitle: result.reportTitle,
    nationalNote: result.nationalNote,
  });
  const publicCsv = serializePublicCsv(result.rows, {
    isDemo: false,
    demoNotice: null,
    sharingMonth: result.sharingMonth,
    revenueMonth: result.revenueMonth,
    releaseVersion: result.releaseVersion,
  });

  for (const forbidden of [
    "EKERMOR_RAW_PRINT",
    "printed_council_name",
    "SECRET_INTERNAL_POLICY_V1",
    "reconciliation_policy_code",
    "policy_rationale",
    "Internal staff rationale",
    "policy_governed_signoff",
  ]) {
    assert.equal(publicJson.includes(forbidden), false, `JSON leaked ${forbidden}`);
    assert.equal(publicCsv.includes(forbidden), false, `CSV leaked ${forbidden}`);
  }
  // Signed number preserved verbatim in CSV without apostrophe injection prefix
  assert.equal(publicCsv.includes("-4294900.662245"), true);
  // Plain-language national difference preserved verbatim
  assert.equal(result.nationalNote.difference_ngn, "0.04805088");
});

test("invalid bundles and uncertified inputs fail closed", () => {
  assert.throws(
    () => verifyAndIngestBundleBytes(makeBundleZip({ manifestOverrides: { contract_version: "bad_v0" } })),
    /unsupported contract_version/
  );
  assert.throws(
    () => verifyAndIngestBundleBytes(makeBundleZip({ manifestOverrides: { release_status: "HOLD" } })),
    /not PUBLIC_RELEASE_READY/
  );
  assert.throws(
    () => verifyAndIngestBundleBytes(makeBundleZip({ manifestOverrides: { is_synthetic: true } })),
    /demo\/synthetic/
  );
  assert.throws(
    () => verifyAndIngestBundleBytes(makeBundleZip({ manifestOverrides: { roster: { certified: false } } })),
    /roster is not certified/
  );
  assert.throws(
    () => verifyAndIngestBundleBytes(makeBundleZip({ manifestOverrides: { sanitization_gate: { passed: false, zero_pii_verified: false } } })),
    /sanitization_gate/
  );
  assert.throws(
    () => verifyAndIngestBundleBytes(makeBundleZip({ tamperFile: "allocations.json" })),
    /SHA-256 mismatch/
  );
  assert.throws(
    () => verifyAndIngestBundleBytes(makeBundleZip({ reconcilOverrides: { note: "contact leak@example.com" } })),
    /Leak scan failed/
  );
  assert.throws(
    () => buildPublicData({ mode: "production", bundles: [] }),
    /failed closed/
  );
});

test("demo dataset generates checksummed demo-labelled CSV and JSON with partial jurisdiction MoM suppressed", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "logalab-pub-test-"));
  try {
    buildPublicData({ mode: "demo_preview", publicationMode: "bulk_exports", outDir: tmpDir });
    const idx = JSON.parse(fs.readFileSync(path.join(tmpDir, "index.json"), "utf8"));
    assert.equal(idx.is_demo, true);
    assert.equal(idx.demo_notice, "Demo data · Illustrative figures");
    assert.equal(idx.publication_mode, "bulk_exports");

    const jurs = JSON.parse(fs.readFileSync(path.join(tmpDir, "jurisdictions.json"), "utf8"));
    assert.equal(jurs.jurisdictions.length, 37);
    assert.equal(jurs.total_expected_councils, 774);
    const bayelsa = jurs.jurisdictions.find((j) => j.slug === "bayelsa");
    assert.equal(bayelsa.subtotals_by_month["2026-07"].is_partial, true);
    assert.match(bayelsa.subtotals_by_month["2026-07"].mom_suppressed_reason, /Partial coverage/);

    const fct = jurs.jurisdictions.find((j) => j.slug === "fct");
    assert.equal(fct.jurisdiction_type, "fct");
    assert.equal(fct.expected_council_count, 6);
    assert.equal(fct.council_term, "Area council");

    const checksums = JSON.parse(fs.readFileSync(path.join(tmpDir, "downloads/checksums.json"), "utf8"));
    assert.equal(checksums.is_demo, true);
    const csvFile = "demo_2026-07_v2.csv";
    const csvBytes = fs.readFileSync(path.join(tmpDir, "downloads", csvFile));
    assert.equal(sha256(csvBytes), checksums.files[csvFile].sha256);
    assert.equal(csvBytes.toString("utf8").includes("Demo data · Illustrative figures"), true);
    assert.equal(csvBytes.toString("utf8").includes("-5000000.00"), true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
