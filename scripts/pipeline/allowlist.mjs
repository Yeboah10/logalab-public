/**
 * Explicit public field allowlist transformer & CSV serializer.
 *
 * Strictly excludes internal bundle fields including:
 *   - printed_council_name
 *   - reconciliation_policy_code / policy_code / reconciliation_policy
 *   - policy_governed_signoff
 *   - policy_rationale
 *   - private_note / staff IDs / emails / Drive URLs or IDs / storage paths
 */

import { formatExactNaira, isValidDecimal, isZeroDecimal } from "./decimal.mjs";

const ALLOWED_COMPONENT_KEYS = [
  "net_statutory_ngn",
  "gross_statutory_ngn",
  "signed_deduction_ngn",
  "exchange_gain_ngn",
  "emtl_ngn",
  "augmentation_ngn",
  "non_oil_ngn",
  "gross_ecology_ngn",
  "ecology_transfer_ngn",
  "net_ecology_ngn",
  "vat_ngn",
];

function cleanOptionalDecimal(value, fieldName, context) {
  if (value === null || value === undefined || value === "") return null;
  const str = String(value).trim();
  if (!isValidDecimal(str)) {
    throw new Error(`Invalid decimal in ${context}.${fieldName}: "${str}"`);
  }
  return str;
}

function cleanRequiredDecimal(value, fieldName, context) {
  if (value === null || value === undefined || String(value).trim() === "") {
    throw new Error(`Missing required decimal ${context}.${fieldName}`);
  }
  const str = String(value).trim();
  if (!isValidDecimal(str)) {
    throw new Error(`Invalid decimal in ${context}.${fieldName}: "${str}"`);
  }
  return str;
}

export function slugifyJurisdiction(name) {
  return String(name)
    .toLowerCase()
    .replace(/\babuja\b/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function canonicalizeJurisdictionSlug(name) {
  const lower = String(name).trim().toLowerCase();
  if (lower === "fct" || lower === "fct-abuja" || lower.includes("federal capital") || lower === "fct abuja") {
    return "fct";
  }
  return slugifyJurisdiction(name);
}

/**
 * Transform one raw allocation record (from logalab_public_release_v1) using an explicit allowlist.
 */
export function allowlistAllocationRecord(raw, { sharingMonth, revenueMonth, releaseVersion, issuingBody, reportTitle, publicUrl, docFilename, docSha256, zipMember = null }) {
  const placeCode = String(raw.place_code || "").trim().toUpperCase();
  const jurisdictionName = String(raw.jurisdiction_name || "").trim();
  const canonicalCouncilName = String(raw.canonical_council_name || "").trim();

  if (!placeCode || !jurisdictionName || !canonicalCouncilName) {
    throw new Error(`Missing canonical place identity in record for ${sharingMonth}`);
  }
  if (!/^[A-Z0-9-]+$/.test(placeCode)) {
    throw new Error(`Invalid place_code format: "${placeCode}"`);
  }

  const context = `${sharingMonth}:${placeCode}`;
  const components = {};
  for (const key of ALLOWED_COMPONENT_KEYS) {
    components[key] = cleanOptionalDecimal(raw[key], key, context);
  }
  const totalNet = cleanRequiredDecimal(raw.total_net_allocation_ngn, "total_net_allocation_ngn", context);

  const sourceSheet = raw.source_sheet ? String(raw.source_sheet).trim() : "";
  const sourceCouncilCell = raw.source_council_cell ? String(raw.source_council_cell).trim() : "";
  const sourceNetCell = raw.source_net_cell ? String(raw.source_net_cell).trim() : "";
  const locationParts = [];
  if (zipMember) locationParts.push(`member ${zipMember}`);
  if (sourceSheet) locationParts.push(sourceSheet);
  if (sourceNetCell) locationParts.push(`cell ${sourceNetCell}`);
  else if (sourceCouncilCell) locationParts.push(`row ${sourceCouncilCell}`);
  const refLine =
    raw.reference_line && typeof raw.reference_line === "string"
      ? raw.reference_line.trim()
      : [reportTitle, sharingMonth, `${canonicalCouncilName} row`, locationParts.join(" · ")].filter(Boolean).join(" · ");

  // Explicit allowlisted return object — NOTHING else passes through.
  return {
    place_code: placeCode,
    canonical_council_name: canonicalCouncilName,
    jurisdiction_slug: canonicalizeJurisdictionSlug(jurisdictionName),
    jurisdiction_name: jurisdictionName,
    council_type: canonicalizeJurisdictionSlug(jurisdictionName) === "fct" ? "area_council" : "lga",
    total_net_allocation_ngn: totalNet,
    components,
    release_version: releaseVersion,
    source: {
      issuing_body: issuingBody,
      report_title: reportTitle,
      reference_line: refLine,
      public_url: publicUrl || null,
      document_filename: docFilename || null,
      document_sha256: docSha256 || null,
      zip_member: zipMember || null,
    },
  };
}

/**
 * Derive a plain-language public national-total difference note without internal policy codes or rationale.
 */
export function buildPublicNationalNote(reconcilSummary) {
  if (!reconcilSummary || typeof reconcilSummary !== "object") return null;
  const rawDiff = reconcilSummary.council_vs_national_diff_ngn ?? reconcilSummary.subtotal_vs_national_diff_ngn;
  if (!rawDiff || !isValidDecimal(String(rawDiff)) || isZeroDecimal(String(rawDiff))) {
    return null;
  }
  const diffStr = String(rawDiff).trim();
  const absDiff = diffStr.startsWith("-") ? diffStr.slice(1) : diffStr;
  return {
    difference_ngn: diffStr,
    summary: `The published national total differs by ${formatExactNaira(absDiff, 2)} (signed difference ${formatExactNaira(diffStr, 2)}) from the sum of published council rows in this schedule.`,
    council_impact: "unclear",
    council_impact_note:
      "Whether this summary difference affects any individual council row cannot be confirmed from the summary total alone; exact published council figures are shown as reported.",
  };
}

function escapeCsvCell(value) {
  if (value === null || value === undefined) return "";
  const str = String(value);
  // Neutralize spreadsheet formula injection while preserving signed numbers verbatim (e.g. -4250000.00).
  const isSignedNumber = /^[+-]?\d+(?:\.\d+)?$/.test(str);
  const safe = !isSignedNumber && /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function serializePublicCsv(rows, { isDemo, demoNotice, sharingMonth, revenueMonth, releaseVersion }) {
  const headers = [
    ...(isDemo ? ["data_notice"] : []),
    "place_code",
    "jurisdiction_name",
    "canonical_council_name",
    "council_type",
    "sharing_month",
    "revenue_month",
    "release_version",
    "currency",
    "net_statutory_ngn",
    "gross_statutory_ngn",
    "signed_deduction_ngn",
    "exchange_gain_ngn",
    "emtl_ngn",
    "augmentation_ngn",
    "non_oil_ngn",
    "gross_ecology_ngn",
    "ecology_transfer_ngn",
    "net_ecology_ngn",
    "vat_ngn",
    "total_net_allocation_ngn",
    "issuing_body",
    "report_title",
    "source_reference",
  ];
  const lines = [headers.join(",")];
  for (const row of rows) {
    const record = {
      data_notice: isDemo ? demoNotice : "",
      place_code: row.place_code,
      jurisdiction_name: row.jurisdiction_name,
      canonical_council_name: row.canonical_council_name,
      council_type: row.council_type,
      sharing_month: sharingMonth,
      revenue_month: revenueMonth,
      release_version: releaseVersion,
      currency: "NGN",
      ...row.components,
      total_net_allocation_ngn: row.total_net_allocation_ngn,
      issuing_body: row.source.issuing_body,
      report_title: row.source.report_title,
      source_reference: row.source.reference_line,
    };
    lines.push(headers.map((h) => escapeCsvCell(record[h] ?? "")).join(","));
  }
  return `${lines.join("\n")}\n`;
}

export function serializePublicJson(rows, { isDemo, demoNotice, sharingMonth, revenueMonth, releaseVersion, issuingBody, reportTitle, nationalNote }) {
  const payload = {
    ...(isDemo ? { is_demo: true, demo_notice: demoNotice } : { is_demo: false }),
    contract_version: "logalab_public_web_v1",
    currency: "NGN",
    sharing_month: sharingMonth,
    revenue_month: revenueMonth,
    release_version: releaseVersion,
    issuing_body: issuingBody,
    report_title: reportTitle,
    national_note: nationalNote,
    council_count: rows.length,
    allocations: rows.map((row) => ({
      place_code: row.place_code,
      jurisdiction_name: row.jurisdiction_name,
      canonical_council_name: row.canonical_council_name,
      council_type: row.council_type,
      release_version: row.release_version,
      net_statutory_ngn: row.components.net_statutory_ngn,
      gross_statutory_ngn: row.components.gross_statutory_ngn,
      signed_deduction_ngn: row.components.signed_deduction_ngn,
      exchange_gain_ngn: row.components.exchange_gain_ngn,
      emtl_ngn: row.components.emtl_ngn,
      augmentation_ngn: row.components.augmentation_ngn,
      non_oil_ngn: row.components.non_oil_ngn,
      gross_ecology_ngn: row.components.gross_ecology_ngn,
      ecology_transfer_ngn: row.components.ecology_transfer_ngn,
      net_ecology_ngn: row.components.net_ecology_ngn,
      vat_ngn: row.components.vat_ngn,
      total_net_allocation_ngn: row.total_net_allocation_ngn,
      source: {
        issuing_body: row.source.issuing_body,
        report_title: row.source.report_title,
        reference_line: row.source.reference_line,
        public_url: row.source.public_url,
      },
    })),
  };
  return `${JSON.stringify(payload, null, 2)}\n`;
}
