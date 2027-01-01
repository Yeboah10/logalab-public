import React, { useMemo, useState } from "react";
import { formatMonthLong, formatMonthShort } from "../lib/periods";
import type { PublicScopeCoverageReport } from "../types/publicData";

interface CoverageAvailabilityPanelProps {
  report: PublicScopeCoverageReport;
}

export const CoverageAvailabilityPanel: React.FC<CoverageAvailabilityPanelProps> = ({ report }) => {
  const [showAllMissing, setShowAllMissing] = useState(false);

  const missingByYear = useMemo(() => {
    const groups = new Map<string, string[]>();
    for (const ym of [...report.missing_months].sort().reverse()) {
      const year = ym.slice(0, 4);
      const list = groups.get(year) || [];
      list.push(ym);
      groups.set(year, list);
    }
    return [...groups.entries()];
  }, [report.missing_months]);

  const pct =
    report.expected_observations > 0
      ? ((report.observed_observations / report.expected_observations) * 100).toFixed(1)
      : "0.0";

  const visibleMissingGroups = showAllMissing ? missingByYear : missingByYear.slice(0, 4);

  return (
    <section
      aria-labelledby="coverage-availability-heading"
      data-testid="coverage-availability-panel"
      className="bg-surface-card border border-rule rounded-xl card-elevation p-lg sm:p-2xl flex flex-col gap-lg"
    >
      <div className="flex flex-wrap items-start justify-between gap-md">
        <div className="flex flex-col gap-xs max-w-prose">
          <span className="font-label text-label-sm uppercase text-primary">
            Data availability &amp; coverage
          </span>
          <h2 id="coverage-availability-heading" className="font-title text-title-lg text-on-surface">
            {report.label}
          </h2>
          <p className="font-body text-body-sm text-slate">
            {report.window_start_month && report.window_end_month
              ? `Coverage window: ${formatMonthLong(report.window_start_month)} to ${formatMonthLong(report.window_end_month)} (${report.expected_months} expected sharing months). `
              : ""}
            Missing or unverified months remain transparently unavailable and are never fabricated or converted to zero.
          </p>
        </div>

        <div className="inline-flex items-center gap-xs px-md py-xs rounded-full bg-surface-container border border-rule font-label text-label-sm text-primary tabular-nums">
          <span>
            {report.observed_observations} of {report.expected_observations} council-months ({pct}%)
          </span>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-md">
        <div className="bg-surface-container border border-rule rounded-xl p-md flex flex-col gap-xs">
          <span className="font-label text-label-sm text-slate">Published months</span>
          <span className="font-amount text-title-lg text-primary tabular-nums">
            {report.published_months.length} / {report.expected_months}
          </span>
        </div>
        <div className="bg-surface-container border border-rule rounded-xl p-md flex flex-col gap-xs">
          <span className="font-label text-label-sm text-slate">Unavailable months</span>
          <span className="font-amount text-title-lg text-on-surface tabular-nums">
            {report.missing_months.length}
          </span>
        </div>
        <div className="bg-surface-container border border-rule rounded-xl p-md flex flex-col gap-xs">
          <span className="font-label text-label-sm text-slate">Councils in scope</span>
          <span className="font-amount text-title-lg text-on-surface tabular-nums">
            {report.expected_councils}
          </span>
        </div>
        <div className="bg-surface-container border border-rule rounded-xl p-md flex flex-col gap-xs">
          <span className="font-label text-label-sm text-slate">National pre-check</span>
          <span className="font-label text-title-md text-primary">
            {report.national_validation_passed
              ? `${report.national_roster_councils} validated`
              : "Demo subset"}
          </span>
        </div>
      </div>

      {report.missing_months.length > 0 && (
        <div className="bg-demo-surface/60 border border-rule rounded-xl p-md sm:p-lg flex flex-col gap-sm">
          <div className="flex flex-wrap items-center justify-between gap-sm">
            <h3 className="font-label text-label-md text-on-demo-surface">
              Unavailable sharing months in window ({report.missing_months.length})
            </h3>
            {missingByYear.length > 4 && (
              <button
                type="button"
                onClick={() => setShowAllMissing((v) => !v)}
                className="font-label text-label-sm text-primary hover:underline min-h-[36px]"
              >
                {showAllMissing ? "Show fewer years" : `Show all ${missingByYear.length} years`}
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-sm">
            {visibleMissingGroups.map(([year, months]) => (
              <div key={year} className="bg-surface-card border border-rule rounded-lg px-md py-sm">
                <span className="font-label text-label-sm text-on-surface">{year}</span>
                <p className="mt-xs font-body text-body-sm text-slate">
                  {months.map((m) => formatMonthShort(m)).join(", ")}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {report.per_council_coverage && report.per_council_coverage.length > 0 && (
        <div className="flex flex-col gap-sm">
          <h3 className="font-label text-label-md text-on-surface">
            Council-level coverage ({report.per_council_coverage.length} councils)
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-sm">
            {report.per_council_coverage.map((c) => (
              <div
                key={c.place_code}
                className="bg-surface-container border border-rule rounded-lg px-md py-sm flex items-baseline justify-between gap-sm"
              >
                <span className="font-label text-label-sm text-on-surface truncate">
                  {c.canonical_council_name}
                </span>
                <span className="font-body text-[12px] text-slate tabular-nums shrink-0">
                  {c.observed_months_count}/{c.expected_months_count} mo
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};
