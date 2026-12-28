import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { strToU8, zipSync } from "fflate";
import { serializePublicCsv, serializePublicJson } from "../../scripts/pipeline/allowlist.mjs";
import { verifyAndIngestBundleBytes } from "../../scripts/pipeline/ingest-bundle.mjs";
import { buildPublicData } from "../../scripts/build-public-data.mjs";

function sha256(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function makeBundleZip({ manifestOverrides = {}, allocOverrides = null, reconcilOverrides = {}, tamperFile = null, extraText = "" } = {}) {
  const folder = "LogaLab_Public_2026-06_shared_2026-07_v1";
  const allocations = allocOverrides || [
    {
      place_code: "NG-BAYELSA-EKEREMOR",
      jurisdiction_name: "Bayelsa",
      canonical_council_name: "Ekeremor",
      printed_council_name: "EKERMOR_RAW_PRINT",
      currency: "NGN",
      net_statutory_ngn: "510000000.00",
      signed_deduction_ngn: "-4294900.662245",
      augmentation_ngn: "",
      net_ecology_ngn: "0",
      vat_ngn: "310000000.00",
      total_net_allocation_ngn: "815705099.337755",
      source_sheet: "LGCs Details",
      source_council_cell: "D123",
      source_net_cell: "L123",
    },
  ];
  const reconcil = {
    contract_version: "logalab_public_release_v1",
    revenue_month: "2026-06",
    sharing_month: "2026-07",
    currency: "NGN",
    council_count: allocations.length,
    jurisdiction_count: 1,
    council_vs_national_diff_ngn: "0.04805088",
    reconciliation_policy_code: "SECRET_INTERNAL_POLICY_V1",
    policy_governed_signoff: true,
    policy_rationale: "Internal staff rationale that must never appear publicly",
    ...reconcilOverrides,
  };

  const allocJsonBuf = Buffer.from(`${JSON.stringify(allocations, null, 2)}${extraText}\n`, "utf8");
  const allocCsvBuf = Buffer.from("place_code,total_net_allocation_ngn\nNG-BAYELSA-EKEREMOR,815705099.337755\n", "utf8");
  const reconcilBuf = Buffer.from(`${JSON.stringify(reconcil, null, 2)}\n`, "utf8");

  const manifest = {
    contract_version: "logalab_public_release_v1",
    release_status: "PUBLIC_RELEASE_READY",
    target_consumer: "logalab.egberi.com",
    release_version: 1,
    periods: { revenue_month: "2026-06", sharing_month: "2026-07" },
    roster: {
      version_code: "NBS_2026_V1",
      display_name: "Certified 774 LGA Roster",
      certified: true,
      expected_jurisdictions: 37,
      expected_councils: 774,
    },
    source_evidence_digests: [
      { role: "primary_workbook", filename: "FAAC_July_2026.xlsx", sha256: "a".repeat(64), byte_size: 1000 },
    ],
    sanitization_gate: { passed: true, checked_files: 4, zero_pii_verified: true },
    files: {
      "allocations.json": { sha256: sha256(allocJsonBuf), bytes: allocJsonBuf.length },
      "allocations.csv": { sha256: sha256(allocCsvBuf), bytes: allocCsvBuf.length },
      "reconciliation_summary.json": { sha256: sha256(reconcilBuf), bytes: reconcilBuf.length },
    },
    ...manifestOverrides,
  };

  const finalAllocJson = tamperFile === "allocations.json" ? Buffer.from(`${allocJsonBuf.toString("utf8")} `) : allocJsonBuf;

  return zipSync({
    [`${folder}/release_manifest.json`]: strToU8(JSON.stringify(manifest)),
    [`${folder}/allocations.json`]: new Uint8Array(finalAllocJson),
    [`${folder}/allocations.csv`]: new Uint8Array(allocCsvBuf),
    [`${folder}/reconciliation_summary.json`]: new Uint8Array(reconcilBuf),
  });
}

test("valid logalab_public_release_v1 bundle strips internal fields and preserves exact values", () => {
  const zip = makeBundleZip();
  const result = verifyAndIngestBundleBytes(zip, { sourceLabel: "valid.zip" });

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
    buildPublicData({ mode: "demo_preview", outDir: tmpDir });
    const idx = JSON.parse(fs.readFileSync(path.join(tmpDir, "index.json"), "utf8"));
    assert.equal(idx.is_demo, true);
    assert.equal(idx.demo_notice, "Demo data · Illustrative figures");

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
