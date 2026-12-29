import React from "react";
import { formatCompactNaira, formatExactNaira } from "../lib/decimal";
import {
  NOMINAL_NGN_LABEL,
  PERIOD_PRESET_OPTIONS,
  type PeriodFilterSelection,
  type PeriodPreset,
} from "../lib/periodFilters";
import { formatMonthLong, formatMonthRange } from "../lib/periods";

interface PeriodFilterBarProps {
  selection: PeriodFilterSelection;
  onChange: (next: PeriodFilterSelection) => void;
  selectableMonthsDesc: string[];
  windowMonths: string[];
  /** Verified cumulative Nominal NGN total (or null if 0 verified records in window). */
  totalNominalNgn?: string | null;
  verifiedCount?: number;
  expectedCount?: number;
  unitLabel?: string;
  coveragePercentText?: string;
  isComplete?: boolean;
  /** Optional heading prefix for the period total banner. */
  summaryHeading?: string;
  idPrefix: string;
}

export const PeriodFilterBar: React.FC<PeriodFilterBarProps> = ({
  selection,
  onChange,
  selectableMonthsDesc,
  windowMonths,
  totalNominalNgn,
  verifiedCount,
  expectedCount,
  unitLabel = "months",
  coveragePercentText,
  isComplete,
  summaryHeading = "Period total",
  idPrefix,
}) => {
  const effectiveStart = selection.customStart || windowMonths[0] || selectableMonthsDesc[selectableMonthsDesc.length - 1] || "";
  const effectiveEnd = selection.customEnd || windowMonths[windowMonths.length - 1] || selectableMonthsDesc[0] || "";

  const handlePresetClick = (preset: PeriodPreset) => {
    if (preset === "custom") {
      onChange({
        preset: "custom",
        customStart: selection.customStart || windowMonths[0] || selectableMonthsDesc[selectableMonthsDesc.length - 1],
        customEnd: selection.customEnd || windowMonths[windowMonths.length - 1] || selectableMonthsDesc[0],
      });
    } else {
      onChange({ ...selection, preset });
    }
  };

  const showSummary = typeof verifiedCount === "number" && typeof expectedCount === "number";

  return (
    <div className="flex flex-col gap-md">
      {/* Preset Buttons + Custom Date Range Pickers */}
      <div className="flex flex-col gap-sm">
        <div
          role="group"
          aria-label="Period filter"
          className="flex flex-wrap items-center gap-xs p-xs rounded-lg bg-surface-container border border-rule"
        >
          {PERIOD_PRESET_OPTIONS.map((opt) => {
            const active = selection.preset === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => handlePresetClick(opt.id)}
                className={`min-h-[40px] sm:min-h-[36px] px-md py-xs rounded font-label text-label-sm transition-colors duration-state-change ${
                  active
                    ? "bg-surface-card text-primary border border-rule shadow-xs"
                    : "text-slate hover:text-primary border border-transparent"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {selection.preset === "custom" && selectableMonthsDesc.length > 0 && (
          <div className="flex flex-wrap items-end gap-sm p-md rounded-lg bg-surface-container/70 border border-rule">
            <label htmlFor={`${idPrefix}-start`} className="flex flex-col gap-xs min-w-[140px] flex-1 sm:flex-initial">
              <span className="font-label text-label-sm text-slate">From month</span>
              <select
                id={`${idPrefix}-start`}
                value={effectiveStart}
                onChange={(e) =>
                  onChange({
                    preset: "custom",
                    customStart: e.target.value,
                    customEnd: effectiveEnd,
                  })
                }
                className="min-h-[44px] px-sm rounded border border-rule bg-surface-card font-label text-label-sm text-on-surface"
              >
                {[...selectableMonthsDesc].reverse().map((ym) => (
                  <option key={ym} value={ym}>
                    {formatMonthLong(ym)}
                  </option>
                ))}
              </select>
            </label>

            <label htmlFor={`${idPrefix}-end`} className="flex flex-col gap-xs min-w-[140px] flex-1 sm:flex-initial">
              <span className="font-label text-label-sm text-slate">To month</span>
              <select
                id={`${idPrefix}-end`}
                value={effectiveEnd}
                onChange={(e) =>
                  onChange({
                    preset: "custom",
                    customStart: effectiveStart,
                    customEnd: e.target.value,
                  })
                }
                className="min-h-[44px] px-sm rounded border border-rule bg-surface-card font-label text-label-sm text-on-surface"
              >
                {selectableMonthsDesc.map((ym) => (
                  <option key={ym} value={ym}>
                    {formatMonthLong(ym)}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
      </div>

      {/* Period Cumulative Total (Nominal NGN) + Data Availability Indicator */}
      {showSummary && (
        <div
          data-period-summary={idPrefix}
          data-period-complete={isComplete ? "true" : "false"}
          className={`rounded-xl border border-rule p-md flex flex-col gap-xs ${
            isComplete ? "bg-surface-container/60" : "bg-demo-surface/40"
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-sm">
            <div className="flex flex-wrap items-center gap-xs">
              <span className="font-label text-label-sm text-on-surface">
                {summaryHeading} · {formatMonthRange(windowMonths)}
              </span>
              <span
                className={`inline-flex items-center gap-xs px-sm py-[2px] rounded-full font-label text-[11px] ${
                  isComplete
                    ? "bg-mint text-on-mint"
                    : "bg-demo-surface text-on-demo-surface border border-rule"
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${isComplete ? "bg-primary" : "bg-sun"}`}
                  aria-hidden="true"
                />
                <span>{isComplete ? "Complete period" : "Incomplete period"}</span>
              </span>
            </div>

            <div className="flex flex-col sm:items-end shrink-0">
              <span className="font-amount text-title-lg text-primary tabular-nums">
                {totalNominalNgn ? formatCompactNaira(totalNominalNgn) : "No verified data"}
              </span>
              {totalNominalNgn && (
                <span className="font-body text-[12px] text-slate tabular-nums select-text">
                  {formatExactNaira(totalNominalNgn, 2)} · Nominal NGN
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-xs text-[12px] font-body text-slate">
            <span>
              Verified coverage:{" "}
              <strong className="text-on-surface">
                {verifiedCount} of {expectedCount} {unitLabel}
              </strong>
              {coveragePercentText ? ` (${coveragePercentText})` : ""}
              {!isComplete ? " · Missing months are excluded and never treated as zero." : ""}
            </span>
            <span className="font-label text-[11px] text-slate">{NOMINAL_NGN_LABEL}</span>
          </div>
        </div>
      )}
    </div>
  );
};
