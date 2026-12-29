/**
 * Fail-closed verifier and allowlist ingester for private logalab_public_release_v1 ZIP bundles.
 * Run ONLY in private build pipelines — never imported by browser code.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import { unzipSync } from "fflate";
import { allowlistAllocationRecord, buildPublicNationalNote } from "./allowlist.mjs";
import { isValidDecimal, subDecimal, sumDecimals } from "./decimal.mjs";
import { resolveSource } from "./source-map.mjs";

const FORBIDDEN_PATTERNS = [
  /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/,
  /SUPABASE_SERVICE_ROLE_KEY/i,
  /SESSION_SECRET_KEY/i,
  /GOOGLE_APPLICATION_CREDENTIALS/i,
  /DRIVE_ALLOWED_ROOT_IDS/i,
  /sb_secret_[A-Za-z0-9_-]+/,
  /postgresql(?:\+psycopg)?:\/\//i,
  /drive\.google\.com/i,
  /docs\.google\.com/i,
  /gserviceaccount\.com/i,
  /(?:^|[\s"'/])(?:sources|backups|exports|evidence)\/[a-z0-9._/-]+/i,
  /private_note/i,
  /logalab-admin/i,
];

function sha256Hex(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function findEntry(entries, suffix) {
  const keys = Object.keys(entries).filter((k) => k === suffix || k.endsWith(`/${suffix}`));
  if (keys.length === 0) return null;
  if (keys.length > 1) {
    throw new Error(`Ambiguous bundle archive: multiple entries ending in "${suffix}"`);
  }
  return { name: keys[0], bytes: Buffer.from(entries[keys[0]]) };
}

function assertNoLeakInText(text, label) {
  for (const pat of FORBIDDEN_PATTERNS) {
    if (pat.test(text)) {
      throw new Error(`Leak scan failed in ${label}: matched forbidden pattern ${pat}`);
    }
  }
}

/** Cross-check manifest, reconciliation summary and actual rows so contradictory inputs fail closed. */
function validateInternalConsistency({ manifest, reconcilSummary, allocRecords, transformedRows, sharingMonth, revenueMonth, sourceLabel }) {
  const fail = (msg) => {
    throw new Error(`${sourceLabel}: ${msg}`);
  };
  if (reconcilSummary.sharing_month !== sharingMonth) {
    fail(`reconciliation_summary sharing_month "${reconcilSummary.sharing_month}" contradicts manifest period "${sharingMonth}"`);
  }
  if (reconcilSummary.revenue_month !== revenueMonth) {
    fail(`reconciliation_summary revenue_month "${reconcilSummary.revenue_month}" contradicts manifest period "${revenueMonth}"`);
  }
  const currency = reconcilSummary.currency || manifest.currency;
  if (currency !== "NGN") fail(`currency must be NGN (got "${currency}")`);
  for (const r of allocRecords) {
    if (r.currency !== undefined && r.currency !== "NGN") fail(`row ${r.place_code} currency must be NGN`);
  }
  const rowCount = transformedRows.length;
  if (reconcilSummary.council_count !== rowCount) {
    fail(`council_count ${reconcilSummary.council_count} does not match ${rowCount} allocation rows`);
  }
  const jurCount = new Set(transformedRows.map((r) => r.jurisdiction_slug)).size;
  if (reconcilSummary.jurisdiction_count !== jurCount) {
    fail(`jurisdiction_count ${reconcilSummary.jurisdiction_count} does not match ${jurCount} jurisdictions in rows`);
  }
  const expectedCouncils = manifest.roster.expected_councils;
  if (!Number.isInteger(expectedCouncils)) fail("manifest roster.expected_councils missing");
  const cov = manifest.coverage;
  if (rowCount !== expectedCouncils) {
    if (!cov || cov.partial !== true || cov.published_council_count !== rowCount || !String(cov.reason || "").trim()) {
      fail(`${rowCount} of ${expectedCouncils} councils present without documented partial coverage (manifest.coverage)`);
    }
  } else if (cov && cov.partial === true) {
    fail("manifest declares partial coverage but all expected councils are present");
  }
  const councilTotal = sumDecimals(transformedRows.map((r) => r.total_net_allocation_ngn));
  // Match the Admin v1 reconciliation summary. Keep the sign even for sub-kobo differences.
  const decimalField = (key) => {
    const value = reconcilSummary[key];
    if (!isValidDecimal(value)) fail(key + " must be an exact decimal string");
    return sumDecimals([value]);
  };
  if (decimalField("council_sum_net_ngn") !== councilTotal) {
    fail("council_sum_net_ngn does not equal the sum of allocation rows");
  }
  const nat = reconcilSummary.national_published_net_ngn;
  const diff = reconcilSummary.council_vs_national_diff_ngn;
  // A documented partial release may have no comparable national figure.
  if (cov?.partial === true && nat == null && diff == null) return;
  const national = decimalField("national_published_net_ngn");
  if (subDecimal(councilTotal, national) !== decimalField("council_vs_national_diff_ngn")) {
    fail("published difference must equal council sum minus published national amount, including its sign");
  }
}

export function verifyAndIngestBundleBytes(
  zipBytes,
  {
    sourceLabel = "bundle.zip",
    sourceMap = [],
    requireVerifiedSources = true,
    expectedZipMember = null,
  } = {}
) {
  let entries;
  try {
    entries = unzipSync(new Uint8Array(zipBytes));
  } catch (err) {
    throw new Error(`${sourceLabel}: invalid ZIP archive (${err.message})`);
  }

  const manifestEntry = findEntry(entries, "release_manifest.json");
  const allocJsonEntry = findEntry(entries, "allocations.json");
  const allocCsvEntry = findEntry(entries, "allocations.csv");
  const reconcilEntry = findEntry(entries, "reconciliation_summary.json");

  if (!manifestEntry || !allocJsonEntry || !allocCsvEntry || !reconcilEntry) {
    throw new Error(
      `${sourceLabel}: missing required contract file(s) (release_manifest.json, allocations.json, allocations.csv, reconciliation_summary.json)`
    );
  }

  const manifestText = manifestEntry.bytes.toString("utf8");
  const allocJsonText = allocJsonEntry.bytes.toString("utf8");
  const allocCsvText = allocCsvEntry.bytes.toString("utf8");
  const reconcilText = reconcilEntry.bytes.toString("utf8");

  let manifest;
  let allocRecords;
  let reconcilSummary;
  try {
    manifest = JSON.parse(manifestText);
    allocRecords = JSON.parse(allocJsonText);
    reconcilSummary = JSON.parse(reconcilText);
  } catch (err) {
    throw new Error(`${sourceLabel}: malformed JSON payload (${err.message})`);
  }

  // 1. Contract & readiness gates (fail closed)
  if (manifest.contract_version !== "logalab_public_release_v1") {
    throw new Error(`${sourceLabel}: unsupported contract_version "${manifest.contract_version}"`);
  }
  if (manifest.release_status !== "PUBLIC_RELEASE_READY") {
    throw new Error(`${sourceLabel}: release_status "${manifest.release_status}" is not PUBLIC_RELEASE_READY`);
  }
  if (manifest.is_demo === true || manifest.is_synthetic === true) {
    throw new Error(`${sourceLabel}: demo/synthetic bundle cannot be ingested as a production release`);
  }
  if (!manifest.roster || manifest.roster.certified !== true) {
    throw new Error(`${sourceLabel}: roster is not certified`);
  }
  if (!Number.isInteger(manifest.release_version) || manifest.release_version < 1) {
    throw new Error(`${sourceLabel}: invalid release_version "${manifest.release_version}"`);
  }
  if (
    !manifest.sanitization_gate ||
    manifest.sanitization_gate.passed !== true ||
    manifest.sanitization_gate.zero_pii_verified !== true
  ) {
    throw new Error(`${sourceLabel}: sanitization_gate attestation missing or failed`);
  }

  const sharingMonth = manifest.periods?.sharing_month;
  const revenueMonth = manifest.periods?.revenue_month;
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(sharingMonth || "") || !/^\d{4}-(0[1-9]|1[0-2])$/.test(revenueMonth || "")) {
    throw new Error(`${sourceLabel}: invalid sharing/revenue month period metadata`);
  }

  // 2. Verify SHA-256 digests of every payload file listed in release_manifest.json
  const filesMeta = manifest.files || {};
  for (const [fname, buf] of [
    ["allocations.json", allocJsonEntry.bytes],
    ["allocations.csv", allocCsvEntry.bytes],
    ["reconciliation_summary.json", reconcilEntry.bytes],
  ]) {
    const expected = filesMeta[fname]?.sha256;
    if (!expected || typeof expected !== "string") {
      throw new Error(`${sourceLabel}: manifest missing SHA-256 checksum for ${fname}`);
    }
    const actual = sha256Hex(buf);
    if (actual !== expected.toLowerCase()) {
      throw new Error(`${sourceLabel}: SHA-256 mismatch for ${fname} (expected ${expected}, got ${actual})`);
    }
  }

  // 3. Leak scan on raw inputs before transforming
  assertNoLeakInText(manifestText, `${sourceLabel}:release_manifest.json`);
  assertNoLeakInText(allocJsonText, `${sourceLabel}:allocations.json`);
  assertNoLeakInText(allocCsvText, `${sourceLabel}:allocations.csv`);
  assertNoLeakInText(reconcilText, `${sourceLabel}:reconciliation_summary.json`);

  if (!Array.isArray(allocRecords) || allocRecords.length === 0) {
    throw new Error(`${sourceLabel}: allocations.json must be a non-empty array`);
  }

  // 4. Explicit allowlist transformation — strictly require primary_workbook digest (never substitute supporting_pdf)
  const primaryDigest = Array.isArray(manifest.source_evidence_digests)
    ? manifest.source_evidence_digests.find((d) => d && d.role === "primary_workbook") || null
    : null;
  if (requireVerifiedSources && (!primaryDigest || !/^[a-f0-9]{64}$/i.test(primaryDigest.sha256 || ""))) {
    throw new Error(`${sourceLabel}: missing primary_workbook entry in source_evidence_digests (supporting PDFs are separate)`);
  }

  const bundleExpectedMember = primaryDigest?.zip_member ? String(primaryDigest.zip_member).trim() : null;
  const pinExpectedMember = expectedZipMember ? String(expectedZipMember).trim() : null;
  if (bundleExpectedMember && pinExpectedMember && bundleExpectedMember !== pinExpectedMember) {
    throw new Error(
      `${sourceLabel}: release pin zip_member "${pinExpectedMember}" contradicts bundle primary_workbook zip_member "${bundleExpectedMember}"`
    );
  }
  const effectiveExpectedZipMember = pinExpectedMember || bundleExpectedMember || null;

  const { issuingBody, reportTitle, publicUrl, zipMember } = resolveSource(sourceMap, {
    sharingMonth,
    releaseVersion: manifest.release_version,
    documentSha256: primaryDigest?.sha256 || null,
    expectedZipMember: effectiveExpectedZipMember,
    requireVerified: requireVerifiedSources,
  });

  const transformedRows = allocRecords.map((raw) =>
    allowlistAllocationRecord(raw, {
      sharingMonth,
      revenueMonth,
      releaseVersion: manifest.release_version,
      issuingBody,
      reportTitle,
      publicUrl,
      docFilename: primaryDigest?.filename || null,
      docSha256: primaryDigest?.sha256 || null,
      zipMember,
    })
  );

  // Deduplicate check: never double count canonical place codes in one release.
  const seenCodes = new Set();
  for (const row of transformedRows) {
    if (seenCodes.has(row.place_code)) {
      throw new Error(`${sourceLabel}: duplicate canonical place_code "${row.place_code}"`);
    }
    seenCodes.add(row.place_code);
  }

  validateInternalConsistency({ manifest, reconcilSummary, allocRecords, transformedRows, sharingMonth, revenueMonth, sourceLabel });

  const contentDigest = sha256Hex(Buffer.from(JSON.stringify({ rows: transformedRows, note: buildPublicNationalNote(reconcilSummary) })));
  const rawPublishedAt = manifest.published_at || manifest.published_timestamp || null;
  const publishedAt =
    typeof rawPublishedAt === "string" &&
    (/^\d{4}-\d{2}-\d{2}$/.test(rawPublishedAt) || /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(rawPublishedAt))
      ? rawPublishedAt
      : null;
  const manifestLimitations = Array.isArray(manifest.limitations)
    ? manifest.limitations.filter((item) => typeof item === "string" && item.trim()).map((item) => item.trim())
    : [];

  return {
    contentDigest,
    publishedAt,
    manifestLimitations,
    rosterVersionCode: manifest.roster.version_code || null,
    coverage: manifest.coverage || null,
    sharingMonth,
    revenueMonth,
    releaseVersion: manifest.release_version,
    rosterCertified: true,
    rosterLabel: manifest.roster.display_name || manifest.roster.version_code || "Certified roster",
    expectedJurisdictions: manifest.roster.expected_jurisdictions || 37,
    expectedCouncils: manifest.roster.expected_councils || 774,
    issuingBody,
    reportTitle,
    publicUrl,
    zipMember: zipMember || null,
    documentSha256: primaryDigest?.sha256 || null,
    nationalNote: buildPublicNationalNote(reconcilSummary),
    rows: transformedRows.sort((a, b) => {
      const j = a.jurisdiction_name.localeCompare(b.jurisdiction_name);
      if (j !== 0) return j;
      return a.canonical_council_name.localeCompare(b.canonical_council_name);
    }),
  };
}

export function verifyAndIngestBundleFile(filePath, options = {}) {
  const bytes = fs.readFileSync(filePath);
  return verifyAndIngestBundleBytes(bytes, { sourceLabel: filePath, ...options });
}
