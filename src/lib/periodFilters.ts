/**
 * Deterministic period-filter presets (Last 12 months default, 3y, 5y, 10y, Custom range)
 * and exact-decimal cumulative Nominal NGN aggregation helpers.
 *
 * Financial integrity rules:
 * - Zero IEEE-754 floating-point arithmetic for monetary totals (BigInt via sumDecimals).
 * - Missing months are NEVER fabricated or converted to zero.
 * - Incomplete periods are ALWAYS flagged explicitly with observed vs expected counts.
 */

import { sumDecimals } from "./decimal";
import { buildContinuousMonths, isValidYearMonth, previousCalendarMonth } from "./periods";

export type PeriodPreset = "12m" | "3y" | "5y" | "10y" | "custom";

export interface PeriodFilterSelection {
  preset: PeriodPreset;
  customStart?: string;
  customEnd?: string;
}

export interface PeriodPresetOption {
  id: PeriodPreset;
  label: string;
  shortLabel: string;
  monthsCount: number | null;
}

export const PERIOD_PRESET_OPTIONS: readonly PeriodPresetOption[] = Object.freeze([
  { id: "12m", label: "Last 12 months", shortLabel: "12M", monthsCount: 12 },
  { id: "3y", label: "Last 3 years", shortLabel: "3Y", monthsCount: 36 },
  { id: "5y", label: "Last 5 years", shortLabel: "5Y", monthsCount: 60 },
  { id: "10y", label: "Last 10 years", shortLabel: "10Y", monthsCount: 120 },
  { id: "custom", label: "Custom range", shortLabel: "Custom", monthsCount: null },
]);

export const DEFAULT_PERIOD_PRESET: PeriodPreset = "12m";

export const NOMINAL_NGN_LABEL = "Nominal NGN (not inflation-adjusted)";

/** Build an exact consecutive calendar sequence of `count` YYYY-MM months ending at `endYm`. */
export function buildRollingMonthsEndingAt(endYm: string, count: number): string[] {
  if (!isValidYearMonth(endYm) || count <= 0) return [];
  const [y0, m0] = endYm.split("-").map(Number);
  const out: string[] = [];
  let total = y0 * 12 + (m0 - 1) - (count - 1);
  for (let i = 0; i < count; i += 1) {
    const y = Math.floor(total / 12);
    const m = (total % 12) + 1;
    out.push(`${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}`);
    total += 1;
  }
  return out;
}

/** Resolve the exact calendar month window for a period filter preset or custom date range. */
export function resolvePeriodWindowMonths(
  anchorMonth: string,
  selection: PeriodFilterSelection,
  bounds?: { minMonth?: string | null; maxMonth?: string | null }
): string[] {
  if (!isValidYearMonth(anchorMonth)) return [];
  const maxBound = bounds?.maxMonth && isValidYearMonth(bounds.maxMonth) ? bounds.maxMonth : anchorMonth;
  const minBound =
    bounds?.minMonth && isValidYearMonth(bounds.minMonth)
      ? bounds.minMonth
      : buildRollingMonthsEndingAt(maxBound, 120)[0] || maxBound;

  const clampMonth = (ym: string): string => {
    if (ym < minBound) return minBound;
    if (ym > maxBound) return maxBound;
    return ym;
  };

  if (selection.preset === "custom") {
    const rawStart = isValidYearMonth(selection.customStart)
      ? clampMonth(selection.customStart)
      : buildRollingMonthsEndingAt(anchorMonth, 12)[0] || anchorMonth;
    const rawEnd = isValidYearMonth(selection.customEnd) ? clampMonth(selection.customEnd) : anchorMonth;
    const [startYm, endYm] = rawStart <= rawEnd ? [rawStart, rawEnd] : [rawEnd, rawStart];
    return buildContinuousMonths(startYm, endYm);
  }

  const presetDef = PERIOD_PRESET_OPTIONS.find((p) => p.id === selection.preset);
  const count = presetDef?.monthsCount ?? 12;
  return buildRollingMonthsEndingAt(anchorMonth, count);
}

export interface PeriodSummaryStats {
  windowMonths: string[];
  startMonth: string | null;
  endMonth: string | null;
  expectedMonths: number;
  verifiedMonths: number;
  missingMonthsCount: number;
  missingMonths: string[];
  isComplete: boolean;
  /** Exact BigInt decimal sum of verified records only, or null when zero records are verified. */
  totalNominalNgn: string | null;
  coveragePercentText: string;
}

/**
 * Compute exact verified cumulative Nominal NGN total and data availability over a window.
 * Missing months are counted as unavailable and NEVER converted to zero.
 */
export function summarizePeriodTotals(
  windowMonths: string[],
  valueByMonth: (ym: string) => string | null | undefined
): PeriodSummaryStats {
  const verifiedValues: string[] = [];
  const missingMonths: string[] = [];

  for (const ym of windowMonths) {
    const val = valueByMonth(ym);
    if (typeof val === "string" && val.trim() !== "") {
      verifiedValues.push(val);
    } else {
      missingMonths.push(ym);
    }
  }

  const expectedMonths = windowMonths.length;
  const verifiedMonths = verifiedValues.length;
  const missingMonthsCount = missingMonths.length;
  const isComplete = expectedMonths > 0 && verifiedMonths === expectedMonths;
  const pct = expectedMonths > 0 ? Math.round((verifiedMonths / expectedMonths) * 1000) / 10 : 0;

  return {
    windowMonths,
    startMonth: windowMonths[0] ?? null,
    endMonth: windowMonths[windowMonths.length - 1] ?? null,
    expectedMonths,
    verifiedMonths,
    missingMonthsCount,
    missingMonths,
    isComplete,
    totalNominalNgn: verifiedMonths > 0 ? sumDecimals(verifiedValues) : null,
    coveragePercentText: `${pct % 1 === 0 ? pct.toFixed(0) : pct.toFixed(1)}%`,
  };
}

export interface CommonVerifiedComparison {
  windowMonths: string[];
  commonMonths: string[];
  hasUnequalCoverage: boolean;
  verifiedCountA: number;
  verifiedCountB: number;
  commonTotalA: string | null;
  commonTotalB: string | null;
  commonDeltaAminusB: string | null;
}

/**
 * Compute side-by-side cumulative comparison strictly on the common verified-month intersection.
 * Detects unequal coverage so different month counts are never presented as directly comparable cumulative totals.
 */
export function computeCommonVerifiedComparison(
  windowMonths: string[],
  valueA: (ym: string) => string | null | undefined,
  valueB: (ym: string) => string | null | undefined
): CommonVerifiedComparison {
  const monthsA = new Set<string>();
  const monthsB = new Set<string>();
  const commonMonths: string[] = [];
  const valsA: string[] = [];
  const valsB: string[] = [];

  for (const ym of windowMonths) {
    const a = valueA(ym);
    const b = valueB(ym);
    const hasA = typeof a === "string" && a.trim() !== "";
    const hasB = typeof b === "string" && b.trim() !== "";
    if (hasA) monthsA.add(ym);
    if (hasB) monthsB.add(ym);
    if (hasA && hasB) {
      commonMonths.push(ym);
      valsA.push(a);
      valsB.push(b);
    }
  }

  const hasUnequalCoverage =
    monthsA.size !== monthsB.size || commonMonths.length !== monthsA.size || commonMonths.length !== monthsB.size;

  const commonTotalA = commonMonths.length > 0 ? sumDecimals(valsA) : null;
  const commonTotalB = commonMonths.length > 0 ? sumDecimals(valsB) : null;
  const commonDeltaAminusB =
    commonTotalA !== null && commonTotalB !== null
      ? sumDecimals([commonTotalA, commonTotalB.startsWith("-") ? commonTotalB.slice(1) : `-${commonTotalB}`])
      : null;

  return {
    windowMonths,
    commonMonths,
    hasUnequalCoverage,
    verifiedCountA: monthsA.size,
    verifiedCountB: monthsB.size,
    commonTotalA,
    commonTotalB,
    commonDeltaAminusB,
  };
}

export interface JurisdictionPeriodOverview {
  windowMonths: string[];
  expectedMonths: number;
  expectedCouncilCount: number;
  expectedObservations: number;
  verifiedObservations: number;
  missingObservations: number;
  completeMonthsCount: number;
  isComplete: boolean;
  totalNominalNgn: string | null;
  coveragePercentText: string;
  perCouncilTotals: Record<string, PeriodSummaryStats>;
}

/** Compute exact verified state-level cumulative Nominal NGN totals across all councils and months in a window. */
export function summarizeJurisdictionPeriod(
  windowMonths: string[],
  expectedCouncilCount: number,
  councils: Array<{ place_code: string; monthly_totals: Record<string, string | null> }>
): JurisdictionPeriodOverview {
  const allVerifiedValues: string[] = [];
  const perCouncilTotals: Record<string, PeriodSummaryStats> = {};
  let verifiedObservations = 0;

  for (const council of councils) {
    const summary = summarizePeriodTotals(windowMonths, (ym) => council.monthly_totals[ym] ?? null);
    perCouncilTotals[council.place_code] = summary;
    verifiedObservations += summary.verifiedMonths;
    for (const ym of windowMonths) {
      const val = council.monthly_totals[ym];
      if (typeof val === "string" && val.trim() !== "") {
        allVerifiedValues.push(val);
      }
    }
  }

  let completeMonthsCount = 0;
  for (const ym of windowMonths) {
    let observedThisMonth = 0;
    for (const council of councils) {
      const val = council.monthly_totals[ym];
      if (typeof val === "string" && val.trim() !== "") observedThisMonth += 1;
    }
    if (expectedCouncilCount > 0 && observedThisMonth === expectedCouncilCount) {
      completeMonthsCount += 1;
    }
  }

  const expectedObservations = expectedCouncilCount * windowMonths.length;
  const missingObservations = Math.max(0, expectedObservations - verifiedObservations);
  const isComplete = expectedObservations > 0 && verifiedObservations === expectedObservations;
  const pct = expectedObservations > 0 ? Math.round((verifiedObservations / expectedObservations) * 1000) / 10 : 0;

  return {
    windowMonths,
    expectedMonths: windowMonths.length,
    expectedCouncilCount,
    expectedObservations,
    verifiedObservations,
    missingObservations,
    completeMonthsCount,
    isComplete,
    totalNominalNgn: allVerifiedValues.length > 0 ? sumDecimals(allVerifiedValues) : null,
    coveragePercentText: `${pct % 1 === 0 ? pct.toFixed(0) : pct.toFixed(1)}%`,
    perCouncilTotals,
  };
}

/** Return the earliest selectable custom month (10-year window floor or earliest known month, whichever is older). */
export function resolvePeriodBounds(
  latestMonth: string | null,
  availableMonths: string[],
  scopeWindowStart?: string | null
): { minMonth: string; maxMonth: string; selectableMonthsDesc: string[] } {
  const sorted = [...availableMonths].filter(isValidYearMonth).sort();
  const maxMonth =
    (latestMonth && isValidYearMonth(latestMonth) ? latestMonth : sorted[sorted.length - 1]) || "";
  if (!maxMonth) return { minMonth: "", maxMonth: "", selectableMonthsDesc: [] };

  const rolling10yStart = buildRollingMonthsEndingAt(maxMonth, 120)[0] || maxMonth;
  let minMonth = rolling10yStart;
  if (scopeWindowStart && isValidYearMonth(scopeWindowStart) && scopeWindowStart < minMonth) {
    minMonth = scopeWindowStart;
  }
  if (sorted.length > 0 && sorted[0] < minMonth) {
    minMonth = sorted[0];
  }
  // Ensure continuous list stays strictly bounded (<= 180 months)
  const allMonths = buildContinuousMonths(minMonth, maxMonth);
  return {
    minMonth,
    maxMonth,
    selectableMonthsDesc: [...allMonths].reverse(),
  };
}

/** Short month-year label used on dense multi-year chart axes (e.g. "Jan '25"). */
export function formatAxisTickLabel(ym: string, totalBars: number, index: number): string {
  if (!isValidYearMonth(ym)) return ym;
  const yearShort = ym.slice(2, 4);
  const monthNum = Number(ym.slice(5, 7));
  const shortNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const mLabel = shortNames[monthNum - 1] || ym;
  if (totalBars <= 12) {
    return monthNum === 1 || index === 0 ? `${mLabel} '${yearShort}` : mLabel;
  }
  // For multi-year charts (3y/5y/10y), label January of each year plus the first and last bar
  if (monthNum === 1 || index === 0 || index === totalBars - 1) {
    return `${mLabel} '${yearShort}`;
  }
  if (totalBars <= 36 && monthNum === 7) {
    return `Jul '${yearShort}`;
  }
  return "";
}

export { previousCalendarMonth };
