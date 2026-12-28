/**
 * Single-council, selected-months labelled CSV generator for the optional "filtered_csv" publication mode.
 * Preserves exact decimal strings, negative signed deductions, blank unavailable fields, and clear source notes.
 */

import type { CouncilMonthlyRecord, PlaceHistoryPayload } from "../types/publicData";

const CSV_COLUMNS = [
  "place_code",
  "jurisdiction_name",
  "canonical_council_name",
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
] as const;

function csvEscape(v: string | number | null | undefined): string {
  if (v === null || v === undefined) return "";
  const s = String(v);
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function buildFilteredCouncilCsv(params: {
  place: PlaceHistoryPayload;
  records: CouncilMonthlyRecord[];
  demoNotice: string | null;
}): { filename: string; csv: string } {
  const { place, records, demoNotice } = params;
  const headerLines = [
    `# LogaLab Filtered Council Export (${place.canonical_council_name}, ${place.jurisdiction_name} · ${place.place_code})`,
    ...(demoNotice ? [`# NOTICE: ${demoNotice}`] : []),
    `# Units: Nigerian Naira (NGN), exact decimal strings`,
    `# Missing values: blank cells mean the component was not published in that schedule layout (distinct from 0).`,
    `# Caveat: An allocation alone cannot establish spending, receipt in a bank account, or project delivery.`,
  ];

  const rows = records.map((rec) =>
    [
      place.place_code,
      place.jurisdiction_name,
      place.canonical_council_name,
      rec.sharing_month,
      rec.revenue_month,
      rec.release_version,
      "NGN",
      rec.components.net_statutory_ngn,
      rec.components.gross_statutory_ngn,
      rec.components.signed_deduction_ngn,
      rec.components.exchange_gain_ngn,
      rec.components.emtl_ngn,
      rec.components.augmentation_ngn,
      rec.components.non_oil_ngn,
      rec.components.gross_ecology_ngn,
      rec.components.ecology_transfer_ngn,
      rec.components.net_ecology_ngn,
      rec.components.vat_ngn,
      rec.total_net_allocation_ngn,
      rec.source.issuing_body,
      rec.source.report_title,
      rec.source.reference_line,
    ]
      .map(csvEscape)
      .join(",")
  );

  const safeSlug = place.place_code.toLowerCase().replace(/[^a-z0-9-]+/g, "-");
  return {
    filename: `logalab-${safeSlug}-filtered.csv`,
    csv: `${[...headerLines, CSV_COLUMNS.join(","), ...rows].join("\n")}\n`,
  };
}

export function downloadFilteredCouncilCsv(result: { filename: string; csv: string }): void {
  const blob = new Blob([result.csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = result.filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
