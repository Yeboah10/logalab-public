/**
 * TEST-ONLY synthetic release bundles and certified roster. Never real data; never deployed.
 * The synthetic roster uses real-shaped counts (37 jurisdictions, 774 councils, FCT = 6 area councils).
 */
import { sumDecimals, subDecimal } from "../../scripts/pipeline/decimal.mjs";
import crypto from "node:crypto";
import { strToU8, zipSync } from "fflate";

export function sha256(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

export function defaultRow(overrides = {}) {
  return {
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
    ...overrides,
  };
}

export const BAYELSA_CANONICAL_COUNCILS = [
  { code: "NG-BAYELSA-BRASS", name: "Brass" },
  { code: "NG-BAYELSA-EKEREMOR", name: "Ekeremor" },
  { code: "NG-BAYELSA-KOLOKUMA-OPOKUMA", name: "Kolokuma/Opokuma" },
  { code: "NG-BAYELSA-NEMBE", name: "Nembe" },
  { code: "NG-BAYELSA-OGBIA", name: "Ogbia" },
  { code: "NG-BAYELSA-SAGBAMA", name: "Sagbama" },
  { code: "NG-BAYELSA-SOUTHERN-IJAW", name: "Southern Ijaw" },
  { code: "NG-BAYELSA-YENAGOA", name: "Yenagoa" },
];

export function makeTestRoster(overrides = {}) {
  const jurisdictions = [];
  const councils = [];
  const push = (name, slug, type, count, namedList = null) => {
    jurisdictions.push({ slug, name, jurisdiction_type: type, expected_council_count: count });
    for (let i = 1; i <= count; i += 1) {
      const named = namedList ? namedList[i - 1] : null;
      const code = named ? named.code : `NG-${slug.toUpperCase()}-C${String(i).padStart(2, "0")}`;
      councils.push({
        place_code: code,
        canonical_council_name: named ? named.name : `${name} Council ${i}`,
        jurisdiction_name: name,
      });
    }
  };
  push("Bayelsa", "bayelsa", "state", 8, BAYELSA_CANONICAL_COUNCILS);
  push("FCT Abuja", "fct", "fct", 6);
  for (let n = 1; n <= 35; n += 1) {
    const slug = `teststate-${String(n).padStart(2, "0")}`;
    push(`Teststate ${String(n).padStart(2, "0")}`, slug, "state", n <= 25 ? 22 : 21);
  }
  return {
    roster_version: "NBS_2026_V1",
    display_name: "Certified 774 LGA Roster (test)",
    certified: true,
    expected_jurisdictions: 37,
    expected_councils: 774,
    jurisdictions,
    councils,
    ...overrides,
  };
}

/** Build one logalab_public_release_v1 ZIP. Defaults to a single documented-partial row. */
export function makeBundleZip({
  sharingMonth = "2026-07",
  revenueMonth = "2026-06",
  releaseVersion = 1,
  manifestOverrides = {},
  allocOverrides = null,
  reconcilOverrides = {},
  coverageOverride,
  tamperFile = null,
  extraText = "",
  documentSha = "a".repeat(64),
} = {}) {
  const folder = `LogaLab_Public_${revenueMonth}_shared_${sharingMonth}_v${releaseVersion}`;
  const allocations = allocOverrides || [defaultRow()];
  const total = sumDecimals(allocations.map((row) => row.total_net_allocation_ngn));
  const diff = reconcilOverrides.council_vs_national_diff_ngn ?? "0.04805088";
  const jurCount = new Set(allocations.map((r) => r.jurisdiction_name)).size;
  const reconcil = {
    contract_version: "logalab_public_release_v1",
    revenue_month: revenueMonth,
    sharing_month: sharingMonth,
    currency: "NGN",
    council_count: allocations.length,
    jurisdiction_count: jurCount,
    council_sum_net_ngn: total,
    national_published_net_ngn: subDecimal(total, diff),
    council_vs_national_diff_ngn: diff,
    reconciliation_policy_code: "SECRET_INTERNAL_POLICY_V1",
    policy_governed_signoff: true,
    policy_rationale: "Internal staff rationale that must never appear publicly",
    ...reconcilOverrides,
  };

  const allocJsonBuf = Buffer.from(`${JSON.stringify(allocations, null, 2)}${extraText}\n`, "utf8");
  const allocCsvBuf = Buffer.from("place_code,total_net_allocation_ngn\nNG-BAYELSA-EKEREMOR,815705099.337755\n", "utf8");
  const reconcilBuf = Buffer.from(`${JSON.stringify(reconcil, null, 2)}\n`, "utf8");

  const coverage =
    coverageOverride !== undefined
      ? coverageOverride
      : allocations.length === 774
      ? undefined
      : { partial: true, published_council_count: allocations.length, reason: "Test fixture publishes a documented subset." };

  const manifest = {
    contract_version: "logalab_public_release_v1",
    release_status: "PUBLIC_RELEASE_READY",
    target_consumer: "logalab.egberi.com",
    release_version: releaseVersion,
    periods: { revenue_month: revenueMonth, sharing_month: sharingMonth },
    roster: {
      version_code: "NBS_2026_V1",
      display_name: "Certified 774 LGA Roster",
      certified: true,
      expected_jurisdictions: 37,
      expected_councils: 774,
    },
    ...(coverage ? { coverage } : {}),
    source_evidence_digests: [{ role: "primary_workbook", filename: "FAAC_July_2026.xlsx", sha256: documentSha, byte_size: 1000 }],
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
