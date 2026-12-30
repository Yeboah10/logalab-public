import React from "react";
import { formatCompactNaira, formatExactNaira } from "../../lib/decimal";
import { formatMonthLong } from "../../lib/periods";
import type { PublicCouncilPeriodRecord, PublicPlaceHistory } from "../../types/publicData";

interface CompareCouncilCardProps {
  hist: PublicPlaceHistory;
  rec: PublicCouncilPeriodRecord | null;
  selectedMonth: string;
  swatchClass: string;
  onChangeCouncil: () => void;
  onOpenSource: () => void;
}

export const CompareCouncilCard: React.FC<CompareCouncilCardProps> = ({
  hist,
  rec,
  selectedMonth,
  swatchClass,
  onChangeCouncil,
  onOpenSource,
}) => (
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
        onClick={onChangeCouncil}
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
          onClick={onOpenSource}
          className="font-label text-label-sm text-primary hover:underline min-h-[36px] shrink-0"
        >
          See source
        </button>
      )}
    </div>
  </article>
);
