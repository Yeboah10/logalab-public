import React, { useEffect, useMemo, useRef, useState } from "react";
import { trackEvent } from "../lib/analytics";
import { IconCalendar, IconChevronRight, IconClose, IconShare, IconSwap } from "../components/Icons";
import { PeriodFilterBar } from "../components/PeriodFilterBar";
import { PlaceSearch } from "../components/PlaceSearch";
import { ReportProblemSheet } from "../components/ReportProblemSheet";
import { ShareSheet } from "../components/ShareSheet";
import { SourceDrawer } from "../components/SourceDrawer";
import { useDialogFocusTrap } from "../components/useDialogFocusTrap";
import { loadPlaceHistory } from "../lib/dataLoader";
import { absDecimal, compareDecimal, formatCompactNaira, formatExactNaira, subDecimal, toChartHeightRatio } from "../lib/decimal";
import {
  DEFAULT_PERIOD_PRESET,
  NOMINAL_NGN_LABEL,
  formatAxisTickLabel,
  resolvePeriodBounds,
  resolvePeriodWindowMonths,
  summarizePeriodTotals,
  type PeriodFilterSelection,
} from "../lib/periodFilters";
import { buildContinuousMonths, formatMonthLong, formatMonthRange } from "../lib/periods";
import { buildAbsoluteUrl, buildHref, navigateTo } from "../lib/router";
import type { PublicPlaceHistory, SearchIndexEntry } from "../types/publicData";

interface ComparePageProps {
  defaultPair: [string, string] | null;
  codeA?: string;
  codeB?: string;
  month?: string;
  searchEntries: SearchIndexEntry[];
  demoNotice: string | null;
}

export const ComparePage: React.FC<ComparePageProps> = ({
  defaultPair,
  codeA,
  codeB,
  month,
  searchEntries,
  demoNotice,
}) => {
  const pairA = codeA || defaultPair?.[0] || "";
  const pairB = codeB || defaultPair?.[1] || "";

  const [histA, setHistA] = useState<PublicPlaceHistory | null>(null);
  const [histB, setHistB] = useState<PublicPlaceHistory | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<"chart" | "table">("chart");
  const [periodSelection, setPeriodSelection] = useState<PeriodFilterSelection>({
    preset: DEFAULT_PERIOD_PRESET,
  });
  const [pickerSlot, setPickerSlot] = useState<"a" | "b" | null>(null);
  const [sourceSlot, setSourceSlot] = useState<"a" | "b" | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [reportCitation, setReportCitation] = useState<string | null>(null);
  const pickerRef = useRef<HTMLDivElement>(null);
  const compareScrollRef = useRef<HTMLDivElement>(null);

  useDialogFocusTrap({
    active: pickerSlot !== null,
    onClose: () => setPickerSlot(null),
    containerRef: pickerRef,
  });

  useEffect(() => {
    if (!pairA || !pairB) return undefined;
    let active = true;
    setLoadError(null);
    Promise.all([loadPlaceHistory(pairA), loadPlaceHistory(pairB)])
      .then(([a, b]) => {
        if (!active) return;
        setHistA(a);
        setHistB(b);
        trackEvent("comparison_view", {
          place_code: a.place_code,
          secondary_place_code: b.place_code,
          sharing_month: month,
        });
      })
      .catch(() => {
        if (active) {
          setHistA(null);
          setHistB(null);
          setLoadError(
            `One or both requested councils (${pairA}, ${pairB}) are not available in the current publication scope.`
          );
        }
      });
    return () => {
      active = false;
    };
  }, [pairA, pairB]);

  const unionMonthsSorted = useMemo(() => {
    if (!histA || !histB) return [];
    return [...new Set([...histA.all_sharing_months, ...histB.all_sharing_months])].sort();
  }, [histA, histB]);

  const publishedTimelineMonths = useMemo(() => {
    if (unionMonthsSorted.length === 0) return [];
    return buildContinuousMonths(unionMonthsSorted[0], unionMonthsSorted[unionMonthsSorted.length - 1]);
  }, [unionMonthsSorted]);

  const latestUnionMonth = unionMonthsSorted[unionMonthsSorted.length - 1] || "";
  const periodBounds = useMemo(
    () => resolvePeriodBounds(latestUnionMonth, unionMonthsSorted),
    [latestUnionMonth, unionMonthsSorted]
  );

  const timelineMonths = useMemo(
    () =>
      latestUnionMonth
        ? resolvePeriodWindowMonths(latestUnionMonth, periodSelection, {
            minMonth: periodBounds.minMonth,
            maxMonth: periodBounds.maxMonth,
          })
        : [],
    [latestUnionMonth, periodSelection, periodBounds.minMonth, periodBounds.maxMonth]
  );

  useEffect(() => {
    if (viewMode === "chart" && compareScrollRef.current) {
      compareScrollRef.current.scrollLeft = compareScrollRef.current.scrollWidth;
    }
  }, [viewMode, timelineMonths]);

  const overlappingMonths = useMemo(() => {
    if (!histA || !histB) return [];
    const setA = new Set(histA.records.map((r) => r.sharing_month));
    return histB.records.map((r) => r.sharing_month).filter((m) => setA.has(m)).sort();
  }, [histA, histB]);

  const selectedMonth =
    month && publishedTimelineMonths.includes(month)
      ? month
      : overlappingMonths.length > 0
      ? overlappingMonths[overlappingMonths.length - 1]
      : publishedTimelineMonths[publishedTimelineMonths.length - 1] || "";

  const councilEntriesOnly = useMemo(
    () => searchEntries.filter((e) => e.kind === "council"),
    [searchEntries]
  );

  if (loadError) {
    return (
      <div role="alert" className="bg-surface-card border border-rule rounded-xl p-2xl flex flex-col gap-md max-w-xl">
        <span className="font-label text-label-sm uppercase text-primary">Comparison unavailable</span>
        <h1 className="font-headline text-headline-md text-on-surface">Council outside current publication scope</h1>
        <p className="font-body text-body-md text-slate">{loadError}</p>
        <div className="flex flex-wrap gap-sm">
          {defaultPair && (
            <a
              href={buildHref({ name: "compare", a: defaultPair[0], b: defaultPair[1] })}
              onClick={(e) => {
                e.preventDefault();
                navigateTo({ name: "compare", a: defaultPair[0], b: defaultPair[1] });
              }}
              className="inline-flex items-center gap-xs min-h-[44px] px-lg rounded bg-primary text-on-primary font-label text-label-md"
            >
              Compare available councils
            </a>
          )}
          <a
            href={buildHref({ name: "places" })}
            onClick={(e) => {
              e.preventDefault();
              navigateTo({ name: "places" });
            }}
            className="inline-flex items-center gap-xs min-h-[44px] px-lg rounded bg-surface-container border border-rule text-primary font-label text-label-md"
          >
            Browse available places
          </a>
        </div>
      </div>
    );
  }

  if (!histA || !histB) {
    return (
      <div className="flex flex-col gap-lg" role="status" aria-label="Loading comparison">
        <div className="h-10 w-64 rounded bg-surface-container animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-lg">
          <div className="h-48 rounded-xl bg-surface-container animate-pulse" />
          <div className="h-48 rounded-xl bg-surface-container animate-pulse" />
        </div>
      </div>
    );
  }

  const recA = histA.records.find((r) => r.sharing_month === selectedMonth) || null;
  const recB = histB.records.find((r) => r.sharing_month === selectedMonth) || null;
  const hasNoOverlap = overlappingMonths.length === 0;

  let differenceCard: { heading: string; body: string; suppressed: boolean } = {
    heading: "No overlapping sharing months",
    body: `${histA.canonical_council_name} (${histA.jurisdiction_name}) and ${histB.canonical_council_name} (${histB.jurisdiction_name}) share no common published month in this dataset, so a side-by-side difference is suppressed.`,
    suppressed: true,
  };

  if (!hasNoOverlap && (!recA || !recB)) {
    const missingName = !recA ? histA.canonical_council_name : histB.canonical_council_name;
    differenceCard = {
      heading: `Pair difference unavailable for ${formatMonthLong(selectedMonth)}`,
      body: `${missingName} has no published figure for ${formatMonthLong(selectedMonth)}, so the monetary difference is suppressed.`,
      suppressed: true,
    };
  } else if (recA && recB) {
    const cmp = compareDecimal(recA.total_net_allocation_ngn, recB.total_net_allocation_ngn);
    const absDiff = absDecimal(subDecimal(recA.total_net_allocation_ngn, recB.total_net_allocation_ngn));
    if (cmp === 0) {
      differenceCard = {
        heading: `Equal net allocations in ${formatMonthLong(selectedMonth)}`,
        body: `Both ${histA.canonical_council_name} and ${histB.canonical_council_name} list ${formatExactNaira(recA.total_net_allocation_ngn, 2)}. Allocations reflect published schedules and do not rank council performance.`,
        suppressed: false,
      };
    } else {
      const higher = cmp > 0 ? histA : histB;
      const lower = cmp > 0 ? histB : histA;
      differenceCard = {
        heading: `${formatCompactNaira(absDiff)} difference in ${formatMonthLong(selectedMonth)}`,
        body: `${higher.canonical_council_name}’s published ${formatMonthLong(selectedMonth)} net allocation is ${formatExactNaira(absDiff, 2)} higher than ${lower.canonical_council_name}’s. Allocations reflect published schedules and do not rank council performance.`,
        suppressed: false,
      };
    }
  }

  let maxRefNgn = 1_000_000_000n;
  for (const r of [...histA.records, ...histB.records]) {
    const intPart = r.total_net_allocation_ngn.split(".")[0].replace("-", "");
    const v = BigInt(intPart || "0");
    if (v > maxRefNgn) {
      const step = 250_000_000n;
      maxRefNgn = ((v + step - 1n) / step) * step;
    }
  }
  const maxRefStr = maxRefNgn.toString();
  const halfRefStr = (maxRefNgn / 2n).toString();

  const updateRoute = (nextA: string, nextB: string, nextMonth?: string) => {
    navigateTo({ name: "compare", a: nextA, b: nextB, month: nextMonth || selectedMonth }, { replace: false });
  };

  const shareUrl = buildAbsoluteUrl({ name: "compare", a: pairA, b: pairB, month: selectedMonth });
  const shareCitation = `${demoNotice ? `[${demoNotice}] ` : ""}Comparison: ${histA.canonical_council_name} (${histA.jurisdiction_name}) ${recA ? formatExactNaira(recA.total_net_allocation_ngn, 2) : "No figure"} vs ${histB.canonical_council_name} (${histB.jurisdiction_name}) ${recB ? formatExactNaira(recB.total_net_allocation_ngn, 2) : "No figure"} · ${formatMonthLong(selectedMonth)}. URL: ${shareUrl}`;

  const renderCard = (
    hist: PublicPlaceHistory,
    rec: typeof recA,
    slot: "a" | "b",
    swatchClass: string
  ) => (
    <article className="lg:col-span-5 bg-surface-card border border-rule rounded-xl card-elevation p-lg sm:p-2xl flex flex-col justify-between gap-lg">
      <div className="flex items-start justify-between gap-sm">
        <div className="flex items-center gap-sm min-w-0">
          <span className={`w-4 h-4 rounded-sm shrink-0 ${swatchClass}`} aria-hidden="true" />
          <div className="min-w-0">
            <h2 className="font-headline text-headline-md text-on-surface truncate">
              {hist.canonical_council_name}
            </h2>
            <p className="font-body text-body-sm text-slate">
              {hist.jurisdiction_name} · {hist.council_type_label}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setPickerSlot(slot)}
          className="min-h-[44px] sm:min-h-[36px] px-md rounded bg-surface-container border border-rule font-label text-label-sm text-primary hover:bg-mint shrink-0"
        >
          Change
        </button>
      </div>

      {rec ? (
        <div className="flex flex-col gap-xs">
          <span className="font-label text-label-sm uppercase text-slate">Net allocation</span>
          <p className="font-amount text-amount-lg-mobile sm:text-amount-lg text-on-surface tabular-nums">
            {formatCompactNaira(rec.total_net_allocation_ngn)}
          </p>
          <p className="font-body text-body-sm text-slate tabular-nums select-text">
            {formatExactNaira(rec.total_net_allocation_ngn, 2)}
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-xs">
          <span className="inline-flex items-center gap-xs px-md py-xs rounded-full bg-demo-surface text-on-demo-surface font-label text-label-sm self-start">
            No published figure
          </span>
          <p className="font-body text-body-sm text-slate">
            {hist.canonical_council_name} has no published figure for {formatMonthLong(selectedMonth)}.
          </p>
        </div>
      )}

      <div className="pt-sm border-t border-rule flex flex-wrap items-center justify-between gap-sm">
        <span className="font-body text-body-sm text-slate">
          {rec
            ? `${formatMonthLong(rec.revenue_month)} revenue · Shared ${formatMonthLong(rec.sharing_month)}`
            : `Shared ${formatMonthLong(selectedMonth)}`}
        </span>
        {rec && (
          <button
            type="button"
            onClick={() => setSourceSlot(slot)}
            className="font-label text-label-sm text-primary hover:underline min-h-[36px] shrink-0"
          >
            See source
          </button>
        )}
      </div>
    </article>
  );

  return (
    <div className="flex flex-col gap-xl lg:gap-2xl">
      <section className="flex flex-col gap-md">
        <nav aria-label="Breadcrumb">
          <ol className="flex flex-wrap items-center gap-xs sm:gap-sm text-primary">
            <li className="inline-flex items-center gap-xs">
              <a
                href={buildHref({ name: "place", placeCode: histA.place_code, month: selectedMonth })}
                onClick={(e) => {
                  e.preventDefault();
                  navigateTo({ name: "place", placeCode: histA.place_code, month: selectedMonth });
                }}
                className="font-label text-label-md text-primary hover:underline"
              >
                {histA.canonical_council_name}
              </a>
              <IconChevronRight className="w-4 h-4 text-slate" />
            </li>
            <li aria-current="page">
              <span className="font-label text-label-md text-on-surface">Compare councils</span>
            </li>
          </ol>
        </nav>

        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-lg">
          <div className="flex flex-col gap-xs">
            <h1 className="font-headline text-headline-lg-mobile sm:text-headline-lg text-on-surface">
              Compare two councils
            </h1>
            <p className="font-body text-body-md sm:text-body-lg text-slate">
              Side-by-side published allocations for the same sharing month.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-sm">
            <label className="relative inline-flex items-center bg-surface-card border border-rule rounded px-md min-h-[44px]">
              <IconCalendar className="w-4 h-4 text-primary mr-sm shrink-0" />
              <span className="sr-only">Shared month</span>
              <select
                value={selectedMonth}
                onChange={(e) => updateRoute(pairA, pairB, e.target.value)}
                className="bg-transparent border-0 font-label text-label-md text-on-surface pr-sm focus:outline-none"
              >
                {[...publishedTimelineMonths].reverse().map((ym) => (
                  <option key={ym} value={ym}>
                    {formatMonthLong(ym)}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={() => setShareOpen(true)}
              className="inline-flex items-center justify-center gap-sm min-h-[44px] px-xl rounded bg-primary text-on-primary font-label text-label-md hover:opacity-95"
            >
              <IconShare className="w-4 h-4" />
              <span>Share comparison</span>
            </button>
          </div>
        </div>
      </section>

      <section aria-label="Selected councils" className="grid grid-cols-1 lg:grid-cols-11 gap-md lg:gap-lg items-stretch">
        {renderCard(histA, recA, "a", "bg-primary")}
        <div className="lg:col-span-1 flex items-center justify-center">
          <button
            type="button"
            aria-label="Swap councils"
            onClick={() => updateRoute(pairB, pairA, selectedMonth)}
            className="w-[48px] h-[48px] rounded-full bg-surface-card border border-rule text-primary card-elevation inline-flex items-center justify-center hover:bg-mint"
          >
            <IconSwap className="w-5 h-5" />
          </button>
        </div>
        {renderCard(histB, recB, "b", "pattern-hatched")}
      </section>

      <section
        aria-live="polite"
        className={`border border-rule rounded-xl p-lg sm:p-xl flex flex-col gap-xs ${
          differenceCard.suppressed ? "bg-demo-surface/70 text-on-demo-surface" : "bg-surface-card text-on-surface"
        }`}
      >
        <span className="font-label text-label-sm uppercase">
          {differenceCard.suppressed ? "Comparison notice" : "Monetary difference · Nominal NGN"}
        </span>
        <h2 className="font-title text-title-lg">{differenceCard.heading}</h2>
        <p className={`font-body text-body-sm ${differenceCard.suppressed ? "" : "text-slate"}`}>
          {differenceCard.body}
        </p>
      </section>

      {/* Paired Chart & Table */}
      {(() => {
        const mapA = new Map(histA.records.map((r) => [r.sharing_month, r]));
        const mapB = new Map(histB.records.map((r) => [r.sharing_month, r]));
        const summaryA = summarizePeriodTotals(timelineMonths, (ym) => mapA.get(ym)?.total_net_allocation_ngn ?? null);
        const summaryB = summarizePeriodTotals(timelineMonths, (ym) => mapB.get(ym)?.total_net_allocation_ngn ?? null);
        const barCount = timelineMonths.length;
        const isDense = barCount > 12;
        const plotMinWidthPx = barCount > 60 ? barCount * 18 : barCount > 12 ? barCount * 28 : barCount > 6 ? barCount * 46 : 0;

        return (
          <section className="bg-surface-card border border-rule rounded-xl card-elevation p-lg sm:p-2xl flex flex-col gap-lg">
            <div className="flex flex-wrap items-center justify-between gap-md">
              <div className="flex flex-col gap-xs">
                <h2 className="font-title text-title-lg text-on-surface">Multi-month comparison</h2>
                <p className="font-body text-body-sm text-slate">
                  {formatMonthRange(timelineMonths)} · {NOMINAL_NGN_LABEL}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-md">
                <div className="flex items-center gap-md text-label-sm font-label">
                  <span className="inline-flex items-center gap-xs">
                    <span className="w-3 h-3 rounded-sm bg-primary" aria-hidden="true" />
                    {histA.canonical_council_name}
                  </span>
                  <span className="inline-flex items-center gap-xs">
                    <span className="w-3 h-3 rounded-sm pattern-hatched" aria-hidden="true" />
                    {histB.canonical_council_name}
                  </span>
                </div>
                <div
                  role="tablist"
                  aria-label="Comparison view"
                  className="inline-flex p-xs rounded-md bg-surface-container border border-rule"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={viewMode === "chart"}
                    onClick={() => setViewMode("chart")}
                    className={`min-h-[36px] px-md rounded font-label text-label-sm ${
                      viewMode === "chart" ? "bg-surface-card text-primary border border-rule" : "text-slate"
                    }`}
                  >
                    Chart
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={viewMode === "table"}
                    onClick={() => setViewMode("table")}
                    className={`min-h-[36px] px-md rounded font-label text-label-sm ${
                      viewMode === "table" ? "bg-surface-card text-primary border border-rule" : "text-slate"
                    }`}
                  >
                    Table
                  </button>
                </div>
              </div>
            </div>

            <PeriodFilterBar
              idPrefix="compare-period"
              selection={periodSelection}
              onChange={setPeriodSelection}
              selectableMonthsDesc={periodBounds.selectableMonthsDesc}
              windowMonths={timelineMonths}
            />

            {/* Side-by-side verified cumulative period totals */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-md">
              {[
                { hist: histA, summary: summaryA, swatch: "bg-primary" },
                { hist: histB, summary: summaryB, swatch: "pattern-hatched" },
              ].map(({ hist, summary, swatch }) => (
                <div
                  key={hist.place_code}
                  data-compare-period-total={hist.place_code}
                  className={`rounded-xl border border-rule p-md flex flex-col gap-xs ${
                    summary.isComplete ? "bg-surface-container/60" : "bg-demo-surface/40"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-xs">
                    <span className="inline-flex items-center gap-xs font-label text-label-sm text-on-surface">
                      <span className={`w-3 h-3 rounded-sm shrink-0 ${swatch}`} aria-hidden="true" />
                      {hist.canonical_council_name}
                    </span>
                    <span
                      className={`inline-flex items-center gap-xs px-sm py-[2px] rounded-full font-label text-[11px] ${
                        summary.isComplete ? "bg-mint text-on-mint" : "bg-demo-surface text-on-demo-surface border border-rule"
                      }`}
                    >
                      {summary.isComplete ? "Complete period" : "Incomplete period"}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-baseline justify-between gap-xs">
                    <span className="font-amount text-title-lg text-primary tabular-nums">
                      {summary.totalNominalNgn ? formatCompactNaira(summary.totalNominalNgn) : "No verified data"}
                    </span>
                    {summary.totalNominalNgn && (
                      <span className="font-body text-[12px] text-slate tabular-nums">
                        {formatExactNaira(summary.totalNominalNgn, 2)} · Nominal NGN
                      </span>
                    )}
                  </div>
                  <span className="font-body text-[12px] text-slate">
                    Verified: <strong>{summary.verifiedMonths} of {summary.expectedMonths} months</strong> ({summary.coveragePercentText})
                  </span>
                </div>
              ))}
            </div>

            {viewMode === "chart" ? (
              <div className="flex flex-col gap-sm">
                <div className="relative pl-[52px] pt-md">
                  <div
                    className="pointer-events-none absolute left-0 top-md w-[46px] h-[220px] flex flex-col justify-between text-right pr-xs"
                    aria-hidden="true"
                  >
                    <span className="font-body text-label-sm text-slate tabular-nums leading-none">
                      {formatCompactNaira(maxRefStr)}
                    </span>
                    <span className="font-body text-label-sm text-slate tabular-nums leading-none">
                      {formatCompactNaira(halfRefStr).replace("₦", "")}
                    </span>
                    <span className="font-body text-label-sm text-slate tabular-nums leading-none">0</span>
                  </div>

                  <div ref={compareScrollRef} className="overflow-x-auto pb-xs">
                    <div style={plotMinWidthPx > 0 ? { minWidth: `${plotMinWidthPx}px` } : undefined}>
                      <div className="relative h-[220px] flex flex-col justify-between border-b border-rule">
                        <div className="border-t border-dashed border-rule" />
                        <div className="border-t border-dashed border-rule" />
                        <div />

                        <div
                          className={`absolute inset-0 grid items-end ${isDense ? "gap-[2px] px-xs" : "gap-xs sm:gap-sm px-xs"}`}
                          style={{ gridTemplateColumns: `repeat(${Math.max(1, barCount)}, minmax(0, 1fr))` }}
                        >
                          {timelineMonths.map((ym) => {
                            const ra = mapA.get(ym);
                            const rb = mapB.get(ym);
                            return (
                              <button
                                key={ym}
                                type="button"
                                onClick={() => updateRoute(pairA, pairB, ym)}
                                title={`${formatMonthLong(ym)}: ${histA.canonical_council_name} ${ra ? formatExactNaira(ra.total_net_allocation_ngn, 2) : "Unavailable"} vs ${histB.canonical_council_name} ${rb ? formatExactNaira(rb.total_net_allocation_ngn, 2) : "Unavailable"}`}
                                aria-label={`${formatMonthLong(ym)}: ${histA.canonical_council_name} ${ra ? formatExactNaira(ra.total_net_allocation_ngn, 2) : "Unavailable"}, ${histB.canonical_council_name} ${rb ? formatExactNaira(rb.total_net_allocation_ngn, 2) : "Unavailable"}`}
                                className="flex items-end justify-center gap-[2px] sm:gap-xs h-full pb-[1px] rounded-sm"
                              >
                                {ra ? (
                                  <span
                                    style={{ height: `${Math.max(4, toChartHeightRatio(ra.total_net_allocation_ngn, maxRefStr))}%` }}
                                    className="w-1/2 max-w-[24px] bg-primary rounded-t-sm"
                                  />
                                ) : (
                                  <span className="w-1/2 max-w-[24px] h-[5px] bg-sun rounded-full" title="No published figure" />
                                )}
                                {rb ? (
                                  <span
                                    style={{ height: `${Math.max(4, toChartHeightRatio(rb.total_net_allocation_ngn, maxRefStr))}%` }}
                                    className="w-1/2 max-w-[24px] pattern-hatched rounded-t-sm"
                                  />
                                ) : (
                                  <span className="w-1/2 max-w-[24px] h-[5px] bg-sun rounded-full" title="No published figure" />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                      <div
                        className={`grid pt-sm text-center ${isDense ? "gap-[2px] px-xs" : "gap-xs sm:gap-sm px-xs"}`}
                        style={{ gridTemplateColumns: `repeat(${Math.max(1, barCount)}, minmax(0, 1fr))` }}
                      >
                        {timelineMonths.map((ym, idx) => (
                          <span
                            key={ym}
                            className={`text-[11px] whitespace-nowrap ${
                              ym === selectedMonth ? "font-label text-primary" : "font-body text-slate"
                            }`}
                          >
                            {formatAxisTickLabel(ym, barCount, idx)}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-sm pt-xs">
                  <span className="w-md h-[4px] bg-sun rounded-full inline-block shrink-0" aria-hidden="true" />
                  <span className="font-body text-body-sm text-slate">
                    Yellow baseline mark = No published figure (pair difference suppressed). All figures in {NOMINAL_NGN_LABEL}.
                  </span>
                </div>
              </div>
            ) : (
              <div className="overflow-x-auto max-h-[520px] overflow-y-auto border border-rule rounded-lg">
                <table className="w-full text-left border-collapse text-body-sm">
                  <thead className="sticky top-0 z-10">
                    <tr className="bg-surface-container border-b border-rule">
                      <th scope="col" className="py-md px-md font-label text-label-sm text-slate">Sharing month</th>
                      <th scope="col" className="py-md px-md font-label text-label-sm text-slate text-right">
                        {histA.canonical_council_name} (Nominal NGN)
                      </th>
                      <th scope="col" className="py-md px-md font-label text-label-sm text-slate text-right">
                        {histB.canonical_council_name} (Nominal NGN)
                      </th>
                      <th scope="col" className="py-md px-md font-label text-label-sm text-slate text-right">Difference</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-rule">
                    {[...timelineMonths].reverse().map((ym) => {
                      const ra = mapA.get(ym);
                      const rb = mapB.get(ym);
                      const diff =
                        ra && rb
                          ? formatExactNaira(absDecimal(subDecimal(ra.total_net_allocation_ngn, rb.total_net_allocation_ngn)), 2)
                          : "Suppressed";
                      return (
                        <tr key={ym} className={ym === selectedMonth ? "bg-mint/40" : "bg-surface-card"}>
                          <td className="py-md px-md font-label text-primary">{formatMonthLong(ym)}</td>
                          <td className="py-md px-md text-right tabular-nums">
                            {ra ? formatExactNaira(ra.total_net_allocation_ngn, 2) : "No figure"}
                          </td>
                          <td className="py-md px-md text-right tabular-nums">
                            {rb ? formatExactNaira(rb.total_net_allocation_ngn, 2) : "No figure"}
                          </td>
                          <td className={`py-md px-md text-right tabular-nums ${ra && rb ? "font-label" : "text-on-demo-surface"}`}>
                            {diff}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        );
      })()}

      {/* Council Picker Dialog */}
      {pickerSlot && (
        <div
          className="fixed inset-0 z-50 bg-on-surface/40 flex items-center justify-center p-page-mobile"
          role="dialog"
          aria-modal="true"
          aria-label="Choose a council to compare"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPickerSlot(null);
          }}
        >
          <div ref={pickerRef} className="w-full max-w-lg bg-surface-card border border-rule rounded-xl p-lg sm:p-xl flex flex-col gap-md">
            <div className="flex items-center justify-between gap-sm">
              <h2 className="font-title text-title-lg text-on-surface">
                Choose council {pickerSlot === "a" ? "A" : "B"}
              </h2>
              <button
                type="button"
                aria-label="Close picker"
                onClick={() => setPickerSlot(null)}
                className="w-[44px] h-[44px] inline-flex items-center justify-center rounded hover:bg-surface-container"
              >
                <IconClose className="w-5 h-5" />
              </button>
            </div>
            <PlaceSearch
              entries={councilEntriesOnly}
              placeholder="Search for a council (e.g. Burutu, Obi, Abuja Municipal)"
              submitLabel="Select"
              autoFocus
              alwaysShowResults
              idPrefix="compare-picker"
              onSelectEntry={(entry) => {
                setPickerSlot(null);
                if (pickerSlot === "a") updateRoute(entry.id, pairB);
                else updateRoute(pairA, entry.id);
              }}
            />
          </div>
        </div>
      )}

      <SourceDrawer
        open={sourceSlot !== null}
        onClose={() => setSourceSlot(null)}
        onReportProblem={(c) => {
          setSourceSlot(null);
          setReportCitation(c);
        }}
        placeCode={sourceSlot === "b" ? histB.place_code : histA.place_code}
        councilName={sourceSlot === "b" ? histB.canonical_council_name : histA.canonical_council_name}
        jurisdictionName={sourceSlot === "b" ? histB.jurisdiction_name : histA.jurisdiction_name}
        record={sourceSlot === "b" ? recB : recA}
        demoNotice={demoNotice}
      />

      <ShareSheet
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        demoNotice={demoNotice}
        heading="Share this comparison"
        placeLabel={`${histA.canonical_council_name} vs ${histB.canonical_council_name}`}
        monthLabel={formatMonthLong(selectedMonth)}
        amountExact={differenceCard.suppressed ? "Difference suppressed" : differenceCard.heading}
        versionLabel={`v${recA?.release_version || 1} / v${recB?.release_version || 1}`}
        shareUrl={shareUrl}
        citationText={shareCitation}
      />

      <ReportProblemSheet
        open={reportCitation !== null}
        onClose={() => setReportCitation(null)}
        demoNotice={demoNotice}
        prefilledCitation={reportCitation || shareCitation}
      />
    </div>
  );
};
