export type CouncilType = "lga" | "area_council";
export type JurisdictionType = "state" | "fct";

export interface PublicSourceReference {
  issuing_body: string;
  report_title: string;
  reference_line: string;
  public_url: string | null;
  document_filename: string | null;
  document_sha256: string | null;
}

export interface PublicCorrectionNotice {
  previous_version: number;
  current_version: number;
  changed_at: string | null;
  summary: string;
  effect_on_total_ngn: string | null;
  effect_percent_text: string | null;
  previous_total_ngn: string | null;
  revised_total_ngn: string | null;
}

export interface PublicNationalNote {
  difference_ngn: string;
  summary: string;
  council_impact: "unaffected" | "affected" | "unclear";
  council_impact_note: string;
}

export interface PublicComponents {
  net_statutory_ngn: string | null;
  gross_statutory_ngn: string | null;
  signed_deduction_ngn: string | null;
  exchange_gain_ngn: string | null;
  emtl_ngn: string | null;
  augmentation_ngn: string | null;
  non_oil_ngn: string | null;
  gross_ecology_ngn: string | null;
  ecology_transfer_ngn: string | null;
  net_ecology_ngn: string | null;
  vat_ngn: string | null;
}

export interface PublicCouncilPeriodRecord {
  sharing_month: string;
  revenue_month: string;
  release_version: number;
  available_versions: number[];
  is_current_version: boolean;
  total_net_allocation_ngn: string;
  components: PublicComponents;
  source: PublicSourceReference;
  correction: PublicCorrectionNotice | null;
  national_note: PublicNationalNote | null;
  status: "published" | "corrected" | "withdrawn";
  withdrawn_note?: string | null;
}

export interface PublicPlaceHistory {
  is_demo: boolean;
  demo_notice: string | null;
  place_code: string;
  canonical_council_name: string;
  jurisdiction_slug: string;
  jurisdiction_name: string;
  jurisdiction_type: JurisdictionType;
  council_type: CouncilType;
  council_type_label: string;
  has_published_data: boolean;
  latest_sharing_month: string | null;
  all_sharing_months: string[];
  records: PublicCouncilPeriodRecord[];
  pinned_versions: Record<string, PublicCouncilPeriodRecord[]>;
}

export interface PublicJurisdictionCouncilEntry {
  place_code: string;
  canonical_council_name: string;
  council_type: CouncilType;
  council_type_label: string;
  has_published_data: boolean;
  latest_sharing_month: string | null;
  latest_net_allocation_ngn: string | null;
  monthly_totals: Record<string, string | null>;
  monthly_revenue: Record<string, string>;
}

export interface PublicJurisdictionSubtotal {
  sharing_month: string;
  revenue_month: string | null;
  published_council_count: number;
  expected_council_count: number | null;
  is_partial: boolean;
  total_allocated_ngn: string | null;
  previous_comparable_month: string | null;
  mom_suppressed_reason: string | null;
  mom_delta_ngn: string | null;
  mom_percent_text: string | null;
}

export interface PublicJurisdictionSummary {
  slug: string;
  name: string;
  jurisdiction_type: JurisdictionType;
  expected_council_count: number;
  council_term: string;
  council_term_plural: string;
  is_demo_subset: boolean;
  roster_certified: boolean;
  councils: PublicJurisdictionCouncilEntry[];
  subtotals_by_month: Record<string, PublicJurisdictionSubtotal>;
}

export interface PublicJurisdictionsPayload {
  is_demo: boolean;
  demo_notice: string | null;
  roster_certified: boolean;
  roster_label: string;
  total_expected_councils: number;
  available_months: string[];
  latest_sharing_month: string | null;
  jurisdictions: PublicJurisdictionSummary[];
}

export interface SearchIndexEntry {
  kind: "jurisdiction" | "council";
  id: string;
  name: string;
  jurisdiction_slug: string;
  jurisdiction_name: string;
  jurisdiction_type: JurisdictionType;
  type_label: string;
  has_published_data: boolean;
  latest_sharing_month: string | null;
  latest_net_allocation_ngn: string | null;
  /** 1-based suggestion order for the empty search panel and home quick links; absent when not suggested. */
  popular_rank?: number;
}

export interface PublicSearchIndex {
  is_demo: boolean;
  demo_notice: string | null;
  entries: SearchIndexEntry[];
}

export interface PublicReleaseSummary {
  id: string;
  sharing_month: string;
  revenue_month: string;
  release_version: number;
  issuing_body: string;
  report_title: string;
  public_url: string | null;
  places_covered_count: number;
  places_covered_codes: string[];
  places_covered_names: string[];
  missing_expected_places: string[];
  limitations: string[];
  correction_summary: string | null;
  national_note: PublicNationalNote | null;
  csv_download_path: string;
  csv_sha256: string;
  json_download_path: string;
  json_sha256: string;
}

export interface PublicSiteIndex {
  contract_version: string;
  build_mode: "demo_preview" | "production";
  is_demo: boolean;
  demo_notice: string | null;
  generated_at: string;
  roster_certified: boolean;
  roster_label: string;
  total_expected_councils: number;
  published_council_count: number;
  latest_sharing_month: string | null;
  available_months: string[];
  featured_place_code: string | null;
  default_compare_pair: [string, string] | null;
  releases: PublicReleaseSummary[];
  corrections_log: Array<{
    sharing_month: string;
    place_code: string | null;
    place_label: string;
    version: number;
    changed_at: string | null;
    summary: string;
    effect_text: string | null;
  }>;
  checksums_path: string;
}

export interface PublicMonthRow {
  place_code: string;
  canonical_council_name: string;
  jurisdiction_slug: string;
  jurisdiction_name: string;
  council_type: CouncilType;
  total_net_allocation_ngn: string;
  components: PublicComponents;
  release_version: number;
  source: PublicSourceReference;
}

export interface PublicMonthPayload {
  is_demo: boolean;
  demo_notice: string | null;
  sharing_month: string;
  revenue_month: string;
  release_version: number;
  issuing_body: string;
  report_title: string;
  national_note: PublicNationalNote | null;
  council_count: number;
  csv_download_path: string;
  csv_sha256: string;
  json_download_path: string;
  json_sha256: string;
  rows: PublicMonthRow[];
}
