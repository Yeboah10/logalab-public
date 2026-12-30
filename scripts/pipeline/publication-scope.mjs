/**
 * Explicit, configurable public publication scopes applied AFTER full national 774-council validation.
 *
 * Approved 10-year public pilot scope (`bayelsa_pilot_120m`, default):
 * - Bayelsa State only (8 exact canonical LGAs: Brass, Ekeremor, Kolokuma/Opokuma, Nembe,
 *   Ogbia, Sagbama, Southern Ijaw, Yenagoa)
 * - Rolling 120 consecutive sharing months ending with the latest confirmed official sharing month
 * - Monthly FAAC allocations -> 960 expected max council-month observations (8 x 120)
 * - Never fabricates missing months or converts missing data to zero
 *
 * Legacy 12-month pilot scope (`bayelsa_pilot_12m`):
 * - Preserved for historical release manifests & deterministic rollback verification (8 x 12 = 96)
 *
 * Future national expansion (`national_774`):
 * - All 37 jurisdictions / 774 councils / all approved sharing months
 */

import { canonicalizeJurisdictionSlug } from "./allowlist.mjs";

export const BAYELSA_PILOT_COUNCIL_NAMES = Object.freeze([
  "Brass",
  "Ekeremor",
  "Kolokuma/Opokuma",
  "Nembe",
  "Ogbia",
  "Sagbama",
  "Southern Ijaw",
  "Yenagoa",
]);

export const PUBLICATION_SCOPES = Object.freeze({
  bayelsa_pilot_120m: Object.freeze({
    scope_id: "bayelsa_pilot_120m",
    scope_kind: "pilot_subset",
    label: "Bayelsa State Pilot (8 LGAs · Rolling 10 Years)",
    allowed_jurisdiction_slugs: Object.freeze(["bayelsa"]),
    allowed_council_names: BAYELSA_PILOT_COUNCIL_NAMES,
    rolling_months: 120,
    expected_jurisdictions: 1,
    expected_councils: 8,
    expected_months: 120,
    expected_observations: 960,
  }),
  bayelsa_pilot_12m: Object.freeze({
    scope_id: "bayelsa_pilot_12m",
    scope_kind: "pilot_subset",
    label: "Bayelsa State Pilot (8 LGAs · Rolling 12 Months)",
    allowed_jurisdiction_slugs: Object.freeze(["bayelsa"]),
    allowed_council_names: BAYELSA_PILOT_COUNCIL_NAMES,
    rolling_months: 12,
    expected_jurisdictions: 1,
    expected_councils: 8,
    expected_months: 12,
    expected_observations: 96,
  }),
  national_774: Object.freeze({
    scope_id: "national_774",
    scope_kind: "national",
    label: "Nigeria National (37 Jurisdictions · 774 Councils)",
    allowed_jurisdiction_slugs: null,
    allowed_council_names: null,
    rolling_months: null,
    expected_jurisdictions: 37,
    expected_councils: 774,
    expected_months: null,
    expected_observations: null,
  }),
});

export const VALID_PUBLICATION_SCOPES = new Set(Object.keys(PUBLICATION_SCOPES));
export const DEFAULT_PILOT_SCOPE = "bayelsa_pilot_120m";

function normalizeCouncilKey(name) {
  return String(name || "")
    .trim()
    .replace(/\s*\/\s*/g, "/")
    .replace(/\s+/g, " ")
    .toLowerCase();
}

export function resolvePublicationScope(rawScope, { mode = "production" } = {}) {
  const chosen =
    rawScope && String(rawScope).trim()
      ? String(rawScope).trim()
      : mode === "production"
      ? DEFAULT_PILOT_SCOPE
      : "national_774";
  if (!VALID_PUBLICATION_SCOPES.has(chosen)) {
    throw new Error(
      `Invalid publication_scope "${chosen}". Expected one of: ${[...VALID_PUBLICATION_SCOPES].join(", ")}`
    );
  }
  return PUBLICATION_SCOPES[chosen];
}

/** Build an exact consecutive calendar sequence of `count` YYYY-MM months ending at `endYm`. */
export function buildRollingWindowMonths(endYm, count = 12) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(endYm || "")) {
    throw new Error(`Invalid end sharing month "${endYm}" for rolling window`);
  }
  const [y0, m0] = endYm.split("-").map(Number);
  const out = [];
  let totalMonths = y0 * 12 + (m0 - 1) - (count - 1);
  for (let i = 0; i < count; i += 1) {
    const y = Math.floor(totalMonths / 12);
    const m = (totalMonths % 12) + 1;
    out.push(`${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}`);
    totalMonths += 1;
  }
  return out;
}

/**
 * Apply an approved public publication scope AFTER national validation has already succeeded.
 * Returns filtered jurisdictionsMeta, allCouncilsMeta, schedules, publicationScopeMetadata, and coverageReport.
 */
export function applyPublicationScope({
  scope,
  isDemo,
  rosterJurisdictions,
  rosterCouncils,
  schedules,
  nationalValidationPassed,
  officialWindowEndMonth = null,
  withdrawals = [],
}) {
  const sortedAllSchedules = [...schedules].sort((a, b) => a.sharingMonth.localeCompare(b.sharingMonth));
  const latestPublishedSharingMonth =
    sortedAllSchedules.length > 0 ? sortedAllSchedules[sortedAllSchedules.length - 1].sharingMonth : null;
  const effectiveWindowEnd = officialWindowEndMonth || latestPublishedSharingMonth;

  // Index explicit public withdrawal notices as ARRAYS by (sharing_month, release_version)
  // so multiple independent council withdrawals in the same edition are all honored.
  const withdrawalsByMonthVer = new Map();
  for (const w of Array.isArray(withdrawals) ? withdrawals : []) {
    if (w && w.sharing_month && Number.isInteger(Number(w.release_version))) {
      const k = `${w.sharing_month}|${Number(w.release_version)}`;
      if (!withdrawalsByMonthVer.has(k)) withdrawalsByMonthVer.set(k, []);
      withdrawalsByMonthVer.get(k).push(w);
    }
  }
  const isZeroDecimal = (raw) => typeof raw === "string" && /^-?0+(?:\.0+)?$/.test(raw.trim());

  if (scope.scope_kind === "national") {
    const publishedMonths = sortedAllSchedules.map((s) => s.sharingMonth);
    const observedCount = sortedAllSchedules.reduce((acc, s) => acc + s.rows.length, 0);
    const scopeMeta = {
      scope_id: scope.scope_id,
      scope_kind: scope.scope_kind,
      label: scope.label,
      allowed_jurisdiction_slugs: null,
      allowed_councils: null,
      rolling_months: null,
      window_start_month: publishedMonths[0] || null,
      window_end_month: effectiveWindowEnd,
      latest_confirmed_official_sharing_month: officialWindowEndMonth || null,
      latest_approved_published_sharing_month: latestPublishedSharingMonth,
      window_months: publishedMonths,
      expected_jurisdictions: rosterJurisdictions.length,
      expected_councils: rosterCouncils.length,
      expected_months: publishedMonths.length,
      expected_observations: rosterCouncils.length * publishedMonths.length,
      observed_observations: observedCount,
      missing_observations: Math.max(0, rosterCouncils.length * publishedMonths.length - observedCount),
      published_months: publishedMonths,
      missing_months: [],
      national_validation_passed: Boolean(nationalValidationPassed),
      coverage_report_path: "coverage-report.json",
    };
    const coverageReport = {
      schema_version: "logalab_scope_coverage_v1",
      is_demo: Boolean(isDemo),
      national_validation_passed: Boolean(nationalValidationPassed),
      national_roster_jurisdictions: rosterJurisdictions.length,
      national_roster_councils: rosterCouncils.length,
      ...scopeMeta,
      excluded_out_of_scope_councils_count: 0,
      excluded_older_months: [],
    };
    return {
      jurisdictionsMeta: rosterJurisdictions,
      allCouncilsMeta: rosterCouncils,
      schedules: sortedAllSchedules,
      publicationScopeMeta: scopeMeta,
      coverageReport,
    };
  }

  // Pilot subset enforcement (bayelsa_pilot_120m / bayelsa_pilot_12m)
  const allowedJurSet = new Set(scope.allowed_jurisdiction_slugs);
  const filteredJurisdictions = rosterJurisdictions.filter((j) => allowedJurSet.has(j.slug));
  if (filteredJurisdictions.length !== scope.expected_jurisdictions) {
    throw new Error(
      `Publication scope "${scope.scope_id}": expected ${scope.expected_jurisdictions} jurisdiction(s) (${scope.allowed_jurisdiction_slugs.join(", ")}), found ${filteredJurisdictions.length} in validated roster`
    );
  }

  const allowedNameKeys = new Set(scope.allowed_council_names.map(normalizeCouncilKey));
  const bayelsaCouncils = rosterCouncils.filter(
    (c) => allowedJurSet.has(canonicalizeJurisdictionSlug(c.jurisdiction_name))
  );
  const filteredCouncils = bayelsaCouncils.filter((c) => allowedNameKeys.has(normalizeCouncilKey(c.canonical_council_name)));

  const matchedKeys = new Set(filteredCouncils.map((c) => normalizeCouncilKey(c.canonical_council_name)));
  const missingApproved = scope.allowed_council_names.filter((name) => !matchedKeys.has(normalizeCouncilKey(name)));
  if (missingApproved.length > 0 || filteredCouncils.length !== scope.expected_councils) {
    throw new Error(
      `Publication scope "${scope.scope_id}": certified national roster is missing approved Bayelsa council(s): ${missingApproved.join(", ") || `expected ${scope.expected_councils}, found ${filteredCouncils.length}`}`
    );
  }

  const allowedCodeSet = new Set(filteredCouncils.map((c) => c.place_code));
  const windowMonths = effectiveWindowEnd ? buildRollingWindowMonths(effectiveWindowEnd, scope.rolling_months) : [];
  const windowSet = new Set(windowMonths);

  const excludedOlderMonths = [];
  const scopedSchedules = [];
  const withdrawnWholeByMonth = new Set();
  const withdrawnCouncilsByMonth = new Map();

  for (const sched of sortedAllSchedules) {
    if (!windowSet.has(sched.sharingMonth)) {
      excludedOlderMonths.push(sched.sharingMonth);
      continue;
    }
    const wList = withdrawalsByMonthVer.get(`${sched.sharingMonth}|${sched.releaseVersion}`) || [];
    if (wList.some((w) => !w.place_code)) {
      // Only mark the CURRENT version's whole-edition withdrawal; older withdrawn editions do not suppress a valid replacement.
      withdrawnWholeByMonth.add(sched.sharingMonth);
      continue;
    }
    const withdrawnCodes = new Set(wList.filter((w) => w.place_code).map((w) => String(w.place_code).toUpperCase()));
    if (withdrawnCodes.size > 0) {
      withdrawnCouncilsByMonth.set(sched.sharingMonth, withdrawnCodes);
    }
    const scopedRows = sched.rows.filter((r) => {
      if (!allowedCodeSet.has(r.place_code)) return false;
      if (withdrawnCodes.has(String(r.place_code).toUpperCase())) return false;
      return true;
    });
    const scopedVersions = Array.isArray(sched.versions)
      ? sched.versions.map((v) => ({
          ...v,
          rows: v.rows.filter((r) => allowedCodeSet.has(r.place_code)),
        }))
      : null;
    scopedSchedules.push({
      ...sched,
      rows: scopedRows,
      ...(scopedVersions ? { versions: scopedVersions } : {}),
    });
  }

  const publishedMonths = scopedSchedules.map((s) => s.sharingMonth);
  const publishedSet = new Set(publishedMonths);
  const missingMonths = windowMonths.filter((m) => !publishedSet.has(m));
  const latestScopedPublishedMonth =
    publishedMonths.length > 0 ? publishedMonths[publishedMonths.length - 1] : null;

  const schedByMonth = new Map(scopedSchedules.map((s) => [s.sharingMonth, s]));

  const perCouncilCoverage = filteredCouncils
    .slice()
    .sort((a, b) => a.canonical_council_name.localeCompare(b.canonical_council_name))
    .map((c) => {
      const presentMonths = [];
      const missingForCouncil = [];
      const statusByMonth = {};
      for (const ym of windowMonths) {
        if (withdrawnWholeByMonth.has(ym)) {
          statusByMonth[ym] = "withdrawn";
          missingForCouncil.push(ym);
          continue;
        }
        const wc = withdrawnCouncilsByMonth.get(ym);
        if (wc && wc.has(String(c.place_code).toUpperCase())) {
          statusByMonth[ym] = "withdrawn";
          missingForCouncil.push(ym);
          continue;
        }
        const s = schedByMonth.get(ym);
        if (!s) {
          statusByMonth[ym] = "source_missing";
          missingForCouncil.push(ym);
          continue;
        }
        const row = s.rows.find((r) => r.place_code === c.place_code);
        if (!row) {
          statusByMonth[ym] = "council_record_missing";
          missingForCouncil.push(ym);
          continue;
        }
        presentMonths.push(ym);
        statusByMonth[ym] = isZeroDecimal(String(row.total_net_allocation_ngn)) ? "verified_zero" : "verified_published";
      }
      return {
        place_code: c.place_code,
        canonical_council_name: c.canonical_council_name,
        jurisdiction_name: c.jurisdiction_name,
        expected_months_count: scope.expected_months,
        observed_months_count: presentMonths.length,
        missing_months_count: missingForCouncil.length,
        published_months: presentMonths,
        missing_months: missingForCouncil,
        status_by_month: statusByMonth,
      };
    });

  const observedObservations = perCouncilCoverage.reduce((acc, c) => acc + c.observed_months_count, 0);
  const missingObservations = scope.expected_observations - observedObservations;

  const scopeMeta = {
    scope_id: scope.scope_id,
    scope_kind: scope.scope_kind,
    label: scope.label,
    allowed_jurisdiction_slugs: [...scope.allowed_jurisdiction_slugs],
    allowed_councils: [...scope.allowed_council_names],
    rolling_months: scope.rolling_months,
    window_start_month: windowMonths[0] || null,
    window_end_month: windowMonths[windowMonths.length - 1] || null,
    latest_confirmed_official_sharing_month: officialWindowEndMonth || null,
    latest_approved_published_sharing_month: latestScopedPublishedMonth,
    window_months: windowMonths,
    expected_jurisdictions: scope.expected_jurisdictions,
    expected_councils: scope.expected_councils,
    expected_months: scope.expected_months,
    expected_observations: scope.expected_observations,
    observed_observations: observedObservations,
    missing_observations: missingObservations,
    published_months: publishedMonths,
    missing_months: missingMonths,
    national_validation_passed: Boolean(nationalValidationPassed),
    coverage_report_path: "coverage-report.json",
  };

  const coverageReport = {
    schema_version: "logalab_scope_coverage_v1",
    is_demo: Boolean(isDemo),
    national_validation_passed: Boolean(nationalValidationPassed),
    national_roster_jurisdictions: rosterJurisdictions.length,
    national_roster_councils: rosterCouncils.length,
    ...scopeMeta,
    excluded_out_of_scope_councils_count: rosterCouncils.length - filteredCouncils.length,
    excluded_older_months: excludedOlderMonths,
    per_council_coverage: perCouncilCoverage,
    withdrawals: Array.isArray(withdrawals) ? withdrawals : [],
  };

  return {
    jurisdictionsMeta: filteredJurisdictions,
    allCouncilsMeta: filteredCouncils,
    schedules: scopedSchedules,
    publicationScopeMeta: scopeMeta,
    coverageReport,
  };
}
