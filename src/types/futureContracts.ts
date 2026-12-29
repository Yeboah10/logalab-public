/**
 * Forward-compatible data contract extension points for future LogaLab programmes.
 *
 * These types establish stable architectural boundaries WITHOUT implementing future
 * features during Sprint 7. Core FAAC public reading remains anonymous, static, and free.
 */

/** Distinct fiscal authorities — strictly separate from geographic rollups of councils inside a state. */
export type FiscalAuthorityType =
  | "federal_government"
  | "state_government"
  | "local_government"
  | "area_council";

/** Dataset catalog keys allowing FAAC, IGR, budgets, implementation reports, and audited actuals to coexist. */
export type FiscalDatasetKey =
  | "faac_lga_net_allocation"
  | "faac_state_net_allocation"
  | "state_igr"
  | "lga_igr"
  | "budget_approved"
  | "budget_supplementary"
  | "budget_implementation"
  | "audited_financial_statement";

/** Explicit time dimensions so revenue, sharing, fiscal period, and publication date are never conflated. */
export interface FiscalTimeBasis {
  revenue_month: string | null;
  sharing_month: string | null;
  fiscal_period: string | null; // e.g. "2026", "2026-Q2"
  published_at: string | null;  // ISO YYYY-MM-DD when officially supplied
}

/** Dated display-name history keyed to a frozen permanent place_code (supports renames & local languages). */
export interface PlaceNameHistoryEntry {
  label: string;
  locale?: string; // e.g. "en-NG", "pcm", "ha", "ig", "yo"
  valid_from: string | null;
  valid_to: string | null;
  source: string | null;
}

/** Geographic boundary reference decoupled from financial fact records (maps load GeoJSON/TopoJSON separately). */
export interface PlaceGeometryReference {
  place_code: string;
  pcode?: string | null;
  boundary_version: string;
  geometry_source_credit: string;
}

/** Dated external denominator series required before any per-capita or inflation-adjusted view can be computed. */
export interface DenominatorSeriesContract {
  series_key: "population_estimate" | "cpi_deflator";
  place_code_or_scope: string;
  reference_date: string;
  value_decimal: string;
  unit: string;
  source_citation: string;
  version: string;
}

/**
 * Optional account, saved places, and alert consent contracts.
 * Strictly separated so public reading stays anonymous, auth never implies newsletter consent,
 * and sending a correction NEVER subscribes a resident.
 */
export interface OptionalUserSavedPlace {
  place_code: string;
  saved_at: string;
}

export interface SeparateNotificationConsent {
  consent_id: string;
  channel: "email";
  place_codes: string[];
  explicit_opt_in_at: string;
  source: "subscription_form"; // Never "corrections_inbox" or "google_sign_in"
  unsubscribed_at: string | null;
}

/**
 * Future field reporting & community verification domain — strictly isolated from verified financial facts.
 * Requires moderation, consent, safety review, and independent corroboration before display.
 */
export interface CommunityObservationContract {
  observation_id: string;
  place_code: string;
  linked_fiscal_period: string | null;
  claim_type: "project_claim" | "corroborated_observation";
  verification_status: "submitted" | "under_review" | "corroborated" | "withheld";
  evidence_summary: string;
  moderation_reviewed: boolean;
}
