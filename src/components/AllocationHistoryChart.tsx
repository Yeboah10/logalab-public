import React, { useMemo, useState } from "react";
import { computeMonthOverMonth, formatCompactNaira, formatExactNaira, toChartHeightRatio } from "../lib/decimal";
import { buildContinuousMonths, formatMonthLong, formatMonthRange, formatMonthShort, previousCalendarMonth } from "../lib/periods";
import type { PublicCouncilPeriodRecord } from "../types/publicData";

interface AllocationHistoryChartProps {
  records: PublicCouncilPeriodRecord[];
  allSharingMonths: string[];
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
  selectedMonth,
  selectedRecord,
  onSelectMonth,
  onOpenSource,
  compact = false,
  showPeriodButtons = true,
  title = "Allocation history",
}) => {
  const [viewMode, setViewMode] = useState<"chart" | "table">("chart");
  const [range, setRange] = useState<"6" | "all">("6");
  const [expandedRow, setExpandedRow] = useState<string | null>(null);

  const byMonth = useMemo(() => {
    const map = new Map<string, PublicCouncilPeriodRecord>();
    for (const r of records) map.set(r.sharing_month, r);
    return map;
  }, [records]);

  const recFor = (ym: string) =>
    selectedRecord && selectedRecord.sharing_month === ym ? selectedRecord : byMonth.get(ym);

  const continuousMonths = useMemo(() => {
    const sorted = [...allSharingMonths].sort();
    if (sorted.length === 0) return [];
    return buildContinuousMonths(sorted[0], sorted[sorted.length - 1]);
  }, [allSharingMonths]);

  const timelineMonths = useMemo(() => {
    if (range === "6" && continuousMonths.length > 6) {
      return continuousMonths.slice(-6);
    }
    return continuousMonths;
  }, [continuousMonths, range]);

  const totalMonthsAvailable = continuousMonths.length;
  const maxRefNgn = useMemo(() => {
    let maxVal = 1_000_000_000n;
    for (const r of records) {
      const intPart = r.total_net_allocation_ngn.split(".")[0].replace("-", "");
      const v = BigInt(intPart || "0");
      if (v > maxVal) {
        // Round up to nearest 250m step cleanly in BigInt
        const step = 250_000_000n;
        maxVal = ((v + step - 1n) / step) * step;
      }
    }
    return maxVal.toString();
  }, [records]);

  const halfRefNgn = (BigInt(maxRefNgn) / 2n).toString();
  const missingMonths = timelineMonths.filter((m) => !byMonth.has(m));
  const tableMonthsDesc = [...timelineMonths].reverse();

  return (
    <div className="flex flex-col gap-lg">
      <div className="flex flex-wrap items-center justify-between gap-md">
        <div className="flex flex-col gap-xs">
          <h3 className="font-title text-title-lg text-on-surface-card">{title}</h3>
          <span className="font-body text-body-sm text-slate">{formatMonthRange(timelineMonths)}</span>
        </div>

        <div className="flex flex-wrap items-center gap-sm">
          {showPeriodButtons && (
            <div
              role="group"
              aria-label="History period"
              className="inline-flex items-center p-xs rounded-md bg-surface-container border border-rule"
            >
              <button
                type="button"
                aria-pressed={range === "6"}
                onClick={() => setRange("6")}
                className={`min-h-[36px] px-md py-xs rounded font-label text-label-sm ${
                  range === "6"
                    ? "bg-surface-card text-primary border border-rule"
                    : "text-slate hover:text-primary"
                }`}
              >
                6 months
              </button>
              <button
                type="button"
                disabled={totalMonthsAvailable < 12}
                title={totalMonthsAvailable < 12 ? "Available once 12 months of history are published" : undefined}
                onClick={() => setRange("all")}
                className={`min-h-[36px] px-md py-xs rounded font-label text-label-sm ${
                  totalMonthsAvailable < 12
                    ? "text-slate/50 cursor-not-allowed"
                    : "text-slate hover:text-primary"
                }`}
              >
                12 months
              </button>
              <button
                type="button"
                aria-pressed={range === "all"}
                onClick={() => setRange("all")}
                className={`min-h-[36px] px-md py-xs rounded font-label text-label-sm ${
                  range === "all"
                    ? "bg-surface-card text-primary border border-rule"
                    : "text-slate hover:text-primary"
                }`}
              >
                All
              </button>
            </div>
          )}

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
      </div>

      {viewMode === "chart" ? (
        <div role="tabpanel" aria-label="Allocation history bar chart" className="flex flex-col gap-sm">
          <div className="relative pl-[46px] pt-lg">
            <div
              className={`relative ${compact ? "h-[180px]" : "h-[220px]"} flex flex-col justify-between border-b border-rule`}
            >
              <div className="relative border-t border-dashed border-rule">
                <span className="absolute -left-[46px] -top-sm font-body text-label-sm text-slate tabular-nums">
                  {formatCompactNaira(maxRefNgn)}
                </span>
              </div>
              <div className="relative border-t border-dashed border-rule">
                <span className="absolute -left-[46px] -top-sm font-body text-label-sm text-slate tabular-nums">
                  {formatCompactNaira(halfRefNgn).replace("₦", "")}
                </span>
              </div>
              <div className="relative">
                <span className="absolute -left-[46px] -top-sm font-body text-label-sm text-slate tabular-nums">
                  0
                </span>
              </div>

              <div
                className="absolute inset-0 grid gap-sm sm:gap-lg items-end px-xs sm:px-md"
                style={{ gridTemplateColumns: `repeat(${timelineMonths.length}, minmax(0, 1fr))` }}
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
                        aria-label={`${formatMonthLong(ym)}: No published figure`}
                        aria-pressed={isSelected}
                        className="flex flex-col items-center justify-end h-full gap-xs rounded-sm pb-[1px] hover:opacity-80"
                      >
                        <span className="font-label text-[11px] sm:text-label-sm text-on-demo-surface">N/A</span>
                        <span
                          className={`w-full max-w-[44px] h-[5px] rounded-full ${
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
                      aria-label={`${formatMonthLong(ym)}: ${formatExactNaira(rec.total_net_allocation_ngn, 2)}`}
                      aria-pressed={isSelected}
                      className="flex flex-col items-center justify-end h-full gap-xs rounded-sm group"
                    >
                      <span
                        className={`text-[11px] sm:text-label-sm tabular-nums whitespace-nowrap ${
                          isSelected ? "font-label text-primary" : "font-body text-slate"
                        }`}
                      >
                        {barLabel}
                      </span>
                      <span
                        style={{ height: `${heightPct}%` }}
                        className={`w-full max-w-[44px] rounded-t-sm transition-colors duration-state-change ${
                          isSelected ? "bg-primary" : "bg-chart-muted group-hover:bg-primary/80"
                        }`}
                      />
                    </button>
                  );
                })}
              </div>
            </div>

            <div
              className="grid gap-sm sm:gap-lg px-xs sm:px-md pt-sm text-center"
              style={{ gridTemplateColumns: `repeat(${timelineMonths.length}, minmax(0, 1fr))` }}
            >
              {timelineMonths.map((ym) => (
                <span
                  key={ym}
                  className={`text-label-sm ${
                    ym === selectedMonth ? "font-label text-primary" : "font-body text-slate"
                  }`}
                >
                  {formatMonthShort(ym)}
                </span>
              ))}
            </div>
          </div>

          {missingMonths.length > 0 && (
            <div className="flex items-center gap-sm pt-xs">
              <span className="w-md h-[4px] bg-sun rounded-full inline-block shrink-0" aria-hidden="true" />
              <span className="font-body text-body-sm text-slate">
                {missingMonths.map((m) => formatMonthShort(m)).join(", ")} · No published figure (genuine gap, not zero)
              </span>
            </div>
          )}
        </div>
      ) : (
        <div role="tabpanel" aria-label="Allocation history data table" className="border border-rule rounded-lg overflow-hidden">
          <div className="hidden sm:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-surface-container border-b border-rule">
                  <th scope="col" className="py-md px-md font-label text-label-sm text-slate">Sharing month</th>
                  <th scope="col" className="py-md px-md font-label text-label-sm text-slate">Revenue month</th>
                  <th scope="col" className="py-md px-md font-label text-label-sm text-slate text-right">Net allocation</th>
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
          <div className="sm:hidden divide-y divide-rule bg-surface-card">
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
                          <div className="flex justify-between">
                            <span className="text-slate">Exact amount</span>
                            <span className="tabular-nums text-on-surface font-label">
                              {formatExactNaira(rec.total_net_allocation_ngn, 2)}
                            </span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-slate">Revenue month</span>
                            <span className="text-on-surface">{formatMonthLong(rec.revenue_month)}</span>
                          </div>
                          <div className="flex justify-between">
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
