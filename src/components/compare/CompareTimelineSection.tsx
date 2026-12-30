import React, { useEffect, useRef } from "react";
import { absDecimal, formatCompactNaira, formatExactNaira, subDecimal, toChartHeightRatio } from "../../lib/decimal";
import {
  NOMINAL_NGN_LABEL,
  computeCommonVerifiedComparison,
  formatAxisTickLabel,
  summarizePeriodTotals,
  type PeriodFilterSelection,
} from "../../lib/periodFilters";
import { formatMonthLong, formatMonthRange } from "../../lib/periods";
import type { PublicPlaceHistory } from "../../types/publicData";
import { PeriodFilterBar } from "../PeriodFilterBar";

interface CompareTimelineSectionProps {
  histA: PublicPlaceHistory;
  histB: PublicPlaceHistory;
  timelineMonths: string[];
  selectedMonth: string;
  viewMode: "chart" | "table";
  onViewModeChange: (mode: "chart" | "table") => void;
  periodSelection: PeriodFilterSelection;
  onPeriodChange: (next: PeriodFilterSelection) => void;
  selectableMonthsDesc: string[];
  maxRefStr: string;
  halfRefStr: string;
  onSelectMonth: (ym: string) => void;
}

export const CompareTimelineSection: React.FC<CompareTimelineSectionProps> = ({
  histA,
  histB,
  timelineMonths,
  selectedMonth,
  viewMode,
  onViewModeChange,
  periodSelection,
  onPeriodChange,
  selectableMonthsDesc,
  maxRefStr,
  halfRefStr,
  onSelectMonth,
}) => {
  const compareScrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (viewMode === "chart" && compareScrollRef.current) {
      compareScrollRef.current.scrollLeft = compareScrollRef.current.scrollWidth;
    }
  }, [viewMode, timelineMonths]);

  const mapA = new Map(histA.records.map((r) => [r.sharing_month, r]));
  const mapB = new Map(histB.records.map((r) => [r.sharing_month, r]));
  const summaryA = summarizePeriodTotals(timelineMonths, (ym) => mapA.get(ym)?.total_net_allocation_ngn ?? null);
  const summaryB = summarizePeriodTotals(timelineMonths, (ym) => mapB.get(ym)?.total_net_allocation_ngn ?? null);
  const commonComp = computeCommonVerifiedComparison(
    timelineMonths,
    (ym) => mapA.get(ym)?.total_net_allocation_ngn ?? null,
    (ym) => mapB.get(ym)?.total_net_allocation_ngn ?? null
  );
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
              onClick={() => onViewModeChange("chart")}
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
              onClick={() => onViewModeChange("table")}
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
        onChange={onPeriodChange}
        selectableMonthsDesc={selectableMonthsDesc}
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

      {commonComp.hasUnequalCoverage && (
        <div
          role="note"
          data-unequal-coverage-notice="true"
          className="rounded-xl border border-rule bg-demo-surface/50 px-lg py-md flex flex-col gap-xs"
        >
          <span className="font-label text-label-sm text-on-demo-surface uppercase">
            Unequal coverage detected — compare on common verified months
          </span>
          <p className="font-body text-body-sm text-on-surface">
            {histA.canonical_council_name} ({commonComp.verifiedCountA} of {timelineMonths.length} months) and{" "}
            {histB.canonical_council_name} ({commonComp.verifiedCountB} of {timelineMonths.length} months) do not cover
            the same months, so raw period totals above are not directly comparable.
            {commonComp.commonMonths.length > 0 && commonComp.commonTotalA && commonComp.commonTotalB ? (
              <>
                {" "}On their <strong>{commonComp.commonMonths.length} common verified month(s)</strong>:{" "}
                {histA.canonical_council_name} = <strong>{formatExactNaira(commonComp.commonTotalA, 2)}</strong> vs{" "}
                {histB.canonical_council_name} = <strong>{formatExactNaira(commonComp.commonTotalB, 2)}</strong> (Nominal NGN).
              </>
            ) : (
              " There are 0 common verified months in this window, so a cumulative comparison is suppressed."
            )}
          </p>
        </div>
      )}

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
                          onClick={() => onSelectMonth(ym)}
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
};
