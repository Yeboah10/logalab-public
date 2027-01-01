import React, { useEffect, useMemo, useRef, useState } from "react";
import { computeMonthOverMonth, formatCompactNaira, formatExactNaira, toChartHeightRatio } from "../lib/decimal";
import {
  DEFAULT_PERIOD_PRESET,
  NOMINAL_NGN_LABEL,
  formatAxisTickLabel,
  resolvePeriodBounds,
  resolvePeriodWindowMonths,
  summarizePeriodTotals,
  type PeriodFilterSelection,
} from "../lib/periodFilters";
import { buildContinuousMonths, formatMonthLong, formatMonthRange, formatMonthShort, previousCalendarMonth } from "../lib/periods";
import type { PublicCouncilPeriodRecord } from "../types/publicData";
import { PeriodFilterBar } from "./PeriodFilterBar";

interface AllocationHistoryChartProps {
  records: PublicCouncilPeriodRecord[];
  allSharingMonths: string[];
  officialWindowEnd?: string | null;
  selectedMonth: string;
  /** The single release selected for the page; overrides the current release for the selected month only. */
  selectedRecord?: PublicCouncilPeriodRecord | null;
  onSelectMonth: (ym: string) => void;
  onOpenSource?: (ym: string) => void;
  compact?: boolean;
  showPeriodButtons?: boolean;
  title?: string;
}

export const AllocationHistoryChart: React.FC<AllocationHistoryChartProps> = ({
  records,
  allSharingMonths,
  officialWindowEnd,
  selectedMonth,
  selectedRecord,
  onSelectMonth,
  onOpenSource,
  compact = false,
  showPeriodButtons = true,
  title = "Allocation history",
}) => {
  const [viewMode, setViewMode] = useState<"chart" | "table">("chart");
  const [periodSelection, setPeriodSelection] = useState<PeriodFilterSelection>({
    preset: DEFAULT_PERIOD_PRESET,
  });
  const [expandedRow, setExpandedRow] = useState<string | null>(null);
  const chartScrollRef = useRef<HTMLDivElement>(null);

  const byMonth = useMemo(() => {
    const map = new Map<string, PublicCouncilPeriodRecord>();
    for (const r of records) map.set(r.sharing_month, r);
    return map;
  }, [records]);

  const recFor = (ym: string) =>
    selectedRecord && selectedRecord.sharing_month === ym ? selectedRecord : byMonth.get(ym);

  const sortedAvailableMonths = useMemo(() => [...allSharingMonths].sort(), [allSharingMonths]);
  const latestMonth = officialWindowEnd || sortedAvailableMonths[sortedAvailableMonths.length - 1] || selectedMonth || "";

  const bounds = useMemo(
    () => resolvePeriodBounds(latestMonth, sortedAvailableMonths),
    [latestMonth, sortedAvailableMonths]
  );

  const timelineMonths = useMemo(() => {
    if (!latestMonth) return [];
    if (!showPeriodButtons && !officialWindowEnd) {
      // Compact Home card preserves the clean published span (capped at 12 months)
      const earliest = sortedAvailableMonths[0] || latestMonth;
      const continuous = buildContinuousMonths(earliest, latestMonth);
      return continuous.length > 12 ? continuous.slice(-12) : continuous;
    }
    return resolvePeriodWindowMonths(latestMonth, periodSelection, {
      minMonth: bounds.minMonth,
      maxMonth: bounds.maxMonth,
    });
  }, [latestMonth, officialWindowEnd, showPeriodButtons, sortedAvailableMonths, periodSelection, bounds.minMonth, bounds.maxMonth]);

  useEffect(() => {
    if (viewMode === "chart" && chartScrollRef.current) {
      chartScrollRef.current.scrollLeft = chartScrollRef.current.scrollWidth;
    }
  }, [viewMode, timelineMonths]);

  const periodSummary = useMemo(
    () => summarizePeriodTotals(timelineMonths, (ym) => recFor(ym)?.total_net_allocation_ngn ?? null),
    [timelineMonths, byMonth, selectedRecord]
  );

  const maxRefNgn = useMemo(() => {
    let maxVal = 1_000_000_000n;
    for (const ym of timelineMonths) {
      const r = recFor(ym);
      if (!r) continue;
      const intPart = r.total_net_allocation_ngn.split(".")[0].replace("-", "");
      const v = BigInt(intPart || "0");
      if (v > maxVal) {
        const step = 250_000_000n;
        maxVal = ((v + step - 1n) / step) * step;
      }
    }
    return maxVal.toString();
  }, [timelineMonths, byMonth, selectedRecord]);

  const halfRefNgn = (BigInt(maxRefNgn) / 2n).toString();
  const missingMonths = periodSummary.missingMonths;
  const tableMonthsDesc = [...timelineMonths].reverse();

  const barCount = timelineMonths.length;
  const isDense = barCount > 12;
  const showValueLabels = barCount <= 12;
  // Inner horizontal scroll track ensures 12–120 bars remain readable without ever overflowing mobile viewports
  const plotMinWidthPx = barCount > 60 ? barCount * 16 : barCount > 12 ? barCount * 24 : barCount > 6 ? barCount * 44 : 0;

  return (
    <div className="flex flex-col gap-lg">
      <div className="flex flex-wrap items-center justify-between gap-md">
        <div className="flex flex-col gap-xs">
          <h3 className="font-title text-title-lg text-on-surface-card">{title}</h3>
          <span className="font-body text-body-sm text-slate">
            {formatMonthRange(timelineMonths)} · {NOMINAL_NGN_LABEL}
          </span>
        </div>

        <div
          role="tablist"
          aria-label={`${title} view`}
          className="inline-flex items-center p-xs rounded-md bg-surface-container border border-rule"
        >
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "chart"}
            onClick={() => setViewMode("chart")}
            className={`min-h-[36px] px-lg py-xs rounded font-label text-label-sm transition-colors duration-state-change ${
              viewMode === "chart"
                ? "bg-surface-card text-primary border border-rule"
                : "text-slate hover:text-primary"
            }`}
          >
            Chart
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "table"}
            onClick={() => setViewMode("table")}
            className={`min-h-[36px] px-lg py-xs rounded font-label text-label-sm transition-colors duration-state-change ${
              viewMode === "table"
                ? "bg-surface-card text-primary border border-rule"
                : "text-slate hover:text-primary"
            }`}
          >
            Table
          </button>
        </div>
      </div>

      {showPeriodButtons && (
        <PeriodFilterBar
          idPrefix="council-history"
          selection={periodSelection}
          onChange={setPeriodSelection}
          selectableMonthsDesc={bounds.selectableMonthsDesc}
          windowMonths={timelineMonths}
          totalNominalNgn={periodSummary.totalNominalNgn}
          verifiedCount={periodSummary.verifiedMonths}
          expectedCount={periodSummary.expectedMonths}
          unitLabel="months"
          coveragePercentText={periodSummary.coveragePercentText}
          isComplete={periodSummary.isComplete}
          summaryHeading="Verified period total"
        />
      )}

      {viewMode === "chart" ? (
        <div role="tabpanel" aria-label="Allocation history bar chart" className="flex flex-col gap-sm">
          <div className="relative pl-[52px] pt-md">
            {/* Fixed Y-axis labels */}
            <div
              className={`pointer-events-none absolute left-0 top-md w-[46px] ${
                compact ? "h-[180px]" : "h-[220px]"
              } flex flex-col justify-between text-right pr-xs`}
              aria-hidden="true"
            >
              <span className="font-body text-label-sm text-slate tabular-nums leading-none">
                {formatCompactNaira(maxRefNgn)}
              </span>
              <span className="font-body text-label-sm text-slate tabular-nums leading-none">
                {formatCompactNaira(halfRefNgn).replace("₦", "")}
              </span>
              <span className="font-body text-label-sm text-slate tabular-nums leading-none">0</span>
            </div>

            {/* Horizontally scrollable plot container (zero page-level overflow at 320px/390px or 120 bars) */}
            <div ref={chartScrollRef} className="overflow-x-auto pb-xs">
              <div style={plotMinWidthPx > 0 ? { minWidth: `${plotMinWidthPx}px` } : undefined}>
                <div
                  className={`relative ${compact ? "h-[180px]" : "h-[220px]"} flex flex-col justify-between border-b border-rule`}
                >
                  <div className="border-t border-dashed border-rule" />
                  <div className="border-t border-dashed border-rule" />
                  <div />

                  <div
                    className={`absolute inset-0 grid items-end ${isDense ? "gap-[2px] px-xs" : "gap-xs sm:gap-sm px-xs"}`}
                    style={{ gridTemplateColumns: `repeat(${Math.max(1, barCount)}, minmax(0, 1fr))` }}
                  >
                    {timelineMonths.map((ym) => {
                      const rec = recFor(ym);
                      const isSelected = ym === selectedMonth;
                      if (!rec) {
                        return (
                          <button
                            key={ym}
                            type="button"
                            onClick={() => onSelectMonth(ym)}
                            title={`${formatMonthLong(ym)}: No published figure`}
                            aria-label={`${formatMonthLong(ym)}: No published figure`}
                            aria-pressed={isSelected}
                            className="flex flex-col items-center justify-end h-full gap-xs rounded-sm pb-[1px] hover:opacity-80"
                          >
                            {showValueLabels && (
                              <span className="font-label text-[10px] sm:text-[11px] text-on-demo-surface">N/A</span>
                            )}
                            <span
                              className={`w-full max-w-[36px] h-[5px] rounded-full ${
                                isSelected ? "bg-on-demo-surface" : "bg-sun"
                              }`}
                            />
                          </button>
                        );
                      }
                      const heightPct = Math.max(4, toChartHeightRatio(rec.total_net_allocation_ngn, maxRefNgn));
                      const barLabel = formatCompactNaira(rec.total_net_allocation_ngn).replace("₦", "");
                      return (
                        <button
                          key={ym}
                          type="button"
                          onClick={() => onSelectMonth(ym)}
                          title={`${formatMonthLong(ym)}: ${formatExactNaira(rec.total_net_allocation_ngn, 2)} (Nominal NGN)`}
                          aria-label={`${formatMonthLong(ym)}: ${formatExactNaira(rec.total_net_allocation_ngn, 2)}`}
                          aria-pressed={isSelected}
                          className="flex flex-col items-center justify-end h-full gap-xs rounded-sm group"
                        >
                          {showValueLabels && (
                            <span
                              className={`text-[10px] sm:text-[11px] tabular-nums whitespace-nowrap ${
                                isSelected ? "font-label text-primary" : "font-body text-slate"
                              }`}
                            >
                              {barLabel}
                            </span>
                          )}
                          <span
                            style={{ height: `${heightPct}%` }}
                            className={`w-full max-w-[36px] rounded-t-sm transition-colors duration-state-change ${
                              isSelected ? "bg-primary" : "bg-chart-muted group-hover:bg-primary/80"
                            }`}
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div
                  className={`grid pt-sm text-center ${isDense ? "gap-[2px] px-xs" : "gap-xs sm:gap-sm px-xs"}`}
                  style={{ gridTemplateColumns: `repeat(${Math.max(1, barCount)}, minmax(0, 1fr))` }}
                >
                  {timelineMonths.map((ym, idx) => {
                    const tick = showPeriodButtons
                      ? formatAxisTickLabel(ym, barCount, idx)
                      : formatMonthShort(ym);
                    return (
                      <span
                        key={ym}
                        className={`text-[11px] whitespace-nowrap ${
                          ym === selectedMonth ? "font-label text-primary" : "font-body text-slate"
                        }`}
                      >
                        {tick}
                      </span>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {missingMonths.length > 0 && (
            <div className="flex items-start gap-sm pt-xs">
              <span className="w-md h-[4px] bg-sun rounded-full inline-block shrink-0 mt-2" aria-hidden="true" />
              <span className="font-body text-body-sm text-slate">
                {missingMonths.length <= 6
                  ? `${missingMonths.map((m) => formatMonthLong(m)).join(", ")} · No published figure (genuine gap, not zero).`
                  : `${missingMonths.length} of ${barCount} months in this window have no published figure yet (genuine gaps, never treated as zero).`}
              </span>
            </div>
          )}
        </div>
      ) : (
        <div role="tabpanel" aria-label="Allocation history data table" className="border border-rule rounded-lg overflow-hidden">
          <div className="hidden sm:block overflow-x-auto max-h-[520px] overflow-y-auto">
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 z-10">
                <tr className="bg-surface-container border-b border-rule">
                  <th scope="col" className="py-md px-md font-label text-label-sm text-slate">Sharing month</th>
                  <th scope="col" className="py-md px-md font-label text-label-sm text-slate">Revenue month</th>
                  <th scope="col" className="py-md px-md font-label text-label-sm text-slate text-right">
                    Net allocation (Nominal NGN)
                  </th>
                  <th scope="col" className="py-md px-md font-label text-label-sm text-slate text-right">Change</th>
                  <th scope="col" className="py-md px-md font-label text-label-sm text-slate text-right">Source</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule">
                {tableMonthsDesc.map((ym) => {
                  const rec = recFor(ym);
                  const prevYm = previousCalendarMonth(ym);
                  const prevRec = byMonth.get(prevYm);
                  const mom = rec
                    ? computeMonthOverMonth(rec.total_net_allocation_ngn, prevRec?.total_net_allocation_ngn, {
                        previousMonthLabel: formatMonthLong(prevYm),
                        hasGap: !prevRec && allSharingMonths.includes(prevYm),
                      })
                    : null;
                  const isSelected = ym === selectedMonth;
                  return (
                    <tr key={ym} className={isSelected ? "bg-mint/40" : "bg-surface-card"}>
                      <td className="py-md px-md font-label text-body-sm text-on-surface">
                        <button
                          type="button"
                          onClick={() => onSelectMonth(ym)}
                          className="text-left hover:underline text-primary min-h-[36px]"
                        >
                          {formatMonthLong(ym)}
                        </button>
                      </td>
                      <td className="py-md px-md font-body text-body-sm text-slate">
                        {rec ? formatMonthLong(rec.revenue_month) : "—"}
                      </td>
                      <td
                        className={`py-md px-md text-right text-body-sm tabular-nums ${
                          rec ? "font-label text-on-surface" : "font-body text-on-demo-surface"
                        }`}
                      >
                        {rec ? formatExactNaira(rec.total_net_allocation_ngn, 2) : "No published figure"}
                      </td>
                      <td className="py-md px-md text-right font-body text-body-sm text-slate tabular-nums">
                        {!rec
                          ? "—"
                          : !mom?.available
                          ? allSharingMonths.includes(prevYm)
                            ? "No comparison"
                            : "—"
                          : `${mom.deltaCompact} (${mom.percentText})`}
                      </td>
                      <td className="py-md px-md text-right">
                        {rec && onOpenSource ? (
                          <button
                            type="button"
                            onClick={() => {
                              onSelectMonth(ym);
                              onOpenSource(ym);
                            }}
                            className="font-label text-label-sm text-primary hover:underline min-h-[36px]"
                          >
                            See source
                          </button>
                        ) : rec ? (
                          <span className="font-body text-label-sm text-slate">v{rec.release_version}</span>
                        ) : (
                          <span className="font-body text-label-sm text-slate">Unavailable</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile compact disclosure rows */}
          <div className="sm:hidden divide-y divide-rule bg-surface-card max-h-[520px] overflow-y-auto">
            {tableMonthsDesc.map((ym) => {
              const rec = recFor(ym);
              const prevYm = previousCalendarMonth(ym);
              const prevRec = byMonth.get(prevYm);
              const mom = rec
                ? computeMonthOverMonth(rec.total_net_allocation_ngn, prevRec?.total_net_allocation_ngn, {
                    previousMonthLabel: formatMonthLong(prevYm),
                    hasGap: !prevRec && allSharingMonths.includes(prevYm),
                  })
                : null;
              const isExpanded = expandedRow === ym;
              return (
                <div key={ym} className={ym === selectedMonth ? "bg-mint/30" : ""}>
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    onClick={() => {
                      setExpandedRow(isExpanded ? null : ym);
                      onSelectMonth(ym);
                    }}
                    className="w-full min-h-[48px] px-md py-md flex items-center justify-between gap-sm text-left"
                  >
                    <span className="font-label text-body-sm text-primary">{formatMonthLong(ym)}</span>
                    <span
                      className={`text-body-sm tabular-nums ${
                        rec ? "font-label text-on-surface" : "font-body text-on-demo-surface"
                      }`}
                    >
                      {rec ? formatCompactNaira(rec.total_net_allocation_ngn) : "No figure"}
                    </span>
                  </button>
                  {isExpanded && (
                    <div className="px-md pb-md pt-xs flex flex-col gap-xs text-body-sm border-t border-rule/60">
                      {rec ? (
                        <>
                          <div className="flex justify-between gap-sm">
                            <span className="text-slate">Exact amount (Nominal NGN)</span>
                            <span className="tabular-nums text-on-surface font-label">
                              {formatExactNaira(rec.total_net_allocation_ngn, 2)}
                            </span>
                          </div>
                          <div className="flex justify-between gap-sm">
                            <span className="text-slate">Revenue month</span>
                            <span className="text-on-surface">{formatMonthLong(rec.revenue_month)}</span>
                          </div>
                          <div className="flex justify-between gap-sm">
                            <span className="text-slate">Monthly change</span>
                            <span className="text-on-surface tabular-nums">
                              {mom?.available ? `${mom.deltaCompact} (${mom.percentText})` : "No comparison"}
                            </span>
                          </div>
                          {onOpenSource && (
                            <button
                              type="button"
                              onClick={() => onOpenSource(ym)}
                              className="mt-xs self-start font-label text-label-sm text-primary hover:underline min-h-[44px] inline-flex items-center"
                            >
                              See source →
                            </button>
                          )}
                        </>
                      ) : (
                        <p className="text-on-demo-surface">
                          No published figure for {formatMonthLong(ym)}. Missing figures are never treated as zero.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
