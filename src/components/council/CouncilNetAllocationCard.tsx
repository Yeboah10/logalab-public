import React from "react";
import {
  IconArrowLeft,
  IconArrowRight,
  IconCalendar,
  IconDocument,
  IconShare,
  IconTrendDown,
  IconTrendUp,
} from "../Icons";
import { formatCompactNaira, formatExactNaira, type MonthOverMonthResult } from "../../lib/decimal";
import { formatIsoDateHuman, formatMonthLong } from "../../lib/periods";
import type { PublicCouncilPeriodRecord, PublicPlaceHistory } from "../../types/publicData";

interface CouncilNetAllocationCardProps {
  data: PublicPlaceHistory;
  selectedMonth: string;
  allMonthsSorted: string[];
  activeRecord: PublicCouncilPeriodRecord | null;
  mom: MonthOverMonthResult | null;
  prevYm: string;
  nextYm: string;
  hasPrevPublishedInSchedule: boolean;
  hasNextPublishedInSchedule: boolean;
  publishedAtHuman: string | null;
  onSelectMonth: (ym: string) => void;
  onOpenSource: () => void;
  onOpenShare: () => void;
}

export const CouncilNetAllocationCard: React.FC<CouncilNetAllocationCardProps> = ({
  data,
  selectedMonth,
  allMonthsSorted,
  activeRecord,
  mom,
  prevYm,
  nextYm,
  hasPrevPublishedInSchedule,
  hasNextPublishedInSchedule,
  publishedAtHuman,
  onSelectMonth,
  onOpenSource,
  onOpenShare,
}) => (
  <article className="bg-surface-card border border-rule rounded-xl card-elevation overflow-hidden">
    <div className="bg-surface-container/70 border-b border-rule px-lg sm:px-2xl py-md flex items-center justify-between gap-sm">
      <span className="font-label text-label-sm uppercase text-primary">Net allocation · Nominal NGN</span>
      <div className="lg:hidden">
        <label className="relative inline-flex items-center bg-surface-card border border-rule rounded px-sm min-h-[36px]">
          <IconCalendar className="w-3.5 h-3.5 text-primary mr-xs shrink-0" />
          <span className="sr-only">Sharing month</span>
          <select
            value={selectedMonth}
            onChange={(e) => onSelectMonth(e.target.value)}
            className="bg-transparent border-0 font-label text-label-sm text-on-surface focus:outline-none"
          >
            {[...allMonthsSorted].reverse().map((ym) => (
              <option key={ym} value={ym}>
                {formatMonthLong(ym)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <span className="hidden lg:inline font-body text-body-sm text-slate">
        {formatMonthLong(selectedMonth)} schedule
      </span>
    </div>

    <div className="p-lg sm:p-2xl flex flex-col gap-lg">
      {activeRecord ? (
        <>
          <div className="flex flex-col gap-xs">
            <p className="font-amount text-amount-lg-mobile sm:text-amount-lg text-on-surface-card tabular-nums">
              {formatCompactNaira(activeRecord.total_net_allocation_ngn)}
            </p>
            <p className="font-body text-body-md text-slate tabular-nums select-text">
              {formatExactNaira(activeRecord.total_net_allocation_ngn, 2)}
            </p>
          </div>

          {mom?.available ? (
            <div className="flex flex-wrap items-center gap-sm">
              <span className="inline-flex items-center gap-xs px-md py-xs rounded-full bg-mint text-on-mint font-label text-label-sm tabular-nums">
                {mom.direction === "down" ? (
                  <IconTrendDown className="w-4 h-4" />
                ) : (
                  <IconTrendUp className="w-4 h-4" />
                )}
                <span>{mom.percentText}</span>
              </span>
              <span className="font-body text-body-sm text-slate tabular-nums">
                {mom.deltaCompact} {mom.direction === "down" ? "less" : "more"} than {formatMonthLong(prevYm)}
              </span>
            </div>
          ) : (
            <p className="font-body text-body-sm text-on-demo-surface bg-demo-surface/60 border border-rule rounded-lg px-md py-sm">
              {mom?.reason}
            </p>
          )}

          {activeRecord.correction && (
            <p className="font-body text-body-sm text-slate bg-surface-container border border-rule rounded-lg px-md py-sm">
              <strong className="text-on-surface">Version {activeRecord.release_version}:</strong> Revised
              {activeRecord.correction.changed_at ? ` ${formatIsoDateHuman(activeRecord.correction.changed_at)}` : ""}
              {activeRecord.correction.effect_on_total_ngn
                ? ` (${activeRecord.correction.effect_on_total_ngn.startsWith("-") ? "" : "+"}${formatCompactNaira(activeRecord.correction.effect_on_total_ngn)})`
                : ""}
              .{" "}
              <button
                type="button"
                onClick={onOpenSource}
                className="text-primary font-label hover:underline"
              >
                See details
              </button>
            </p>
          )}

          <hr className="border-rule" />
          <div className="flex flex-col gap-xs">
            <p className="font-body text-body-sm text-slate">
              {formatMonthLong(activeRecord.revenue_month)} revenue · Shared in{" "}
              {formatMonthLong(activeRecord.sharing_month)}
              {publishedAtHuman ? ` · Published ${publishedAtHuman}` : ""}
            </p>
            <p className="font-body text-body-sm text-on-surface-card">
              An allocation alone cannot establish spending, receipt in a bank account, or project delivery.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-sm lg:hidden">
            <button
              type="button"
              onClick={onOpenSource}
              className="inline-flex items-center justify-center gap-xs min-h-[44px] px-md rounded bg-primary text-on-primary font-label text-label-md"
            >
              <IconDocument className="w-4 h-4" />
              <span>See source</span>
            </button>
            <button
              type="button"
              onClick={onOpenShare}
              className="inline-flex items-center justify-center gap-xs min-h-[44px] px-md rounded bg-surface-container text-primary border border-rule font-label text-label-md"
            >
              <IconShare className="w-4 h-4" />
              <span>Share</span>
            </button>
          </div>
        </>
      ) : (
        <div className="flex flex-col gap-md">
          <span className="inline-flex items-center gap-xs px-md py-xs rounded-full bg-demo-surface text-on-demo-surface font-label text-label-sm self-start">
            <span className="w-2 h-2 rounded-full bg-sun inline-block shrink-0" aria-hidden="true" />
            <span>No published figure for this month</span>
          </span>
          <p className="font-body text-body-md text-slate">
            {data.canonical_council_name} has no published allocation for {formatMonthLong(selectedMonth)}. Missing figures are never replaced with zero.
          </p>
          <div className="flex flex-wrap gap-sm">
            {hasPrevPublishedInSchedule && (
              <button
                type="button"
                onClick={() => onSelectMonth(prevYm)}
                className="inline-flex items-center gap-xs min-h-[44px] px-md rounded bg-surface-container text-primary border border-rule font-label text-label-sm hover:bg-mint"
              >
                <IconArrowLeft className="w-4 h-4" />
                <span>View {formatMonthLong(prevYm)}</span>
              </button>
            )}
            {hasNextPublishedInSchedule && (
              <button
                type="button"
                onClick={() => onSelectMonth(nextYm)}
                className="inline-flex items-center gap-xs min-h-[44px] px-md rounded bg-surface-container text-primary border border-rule font-label text-label-sm hover:bg-mint"
              >
                <span>View {formatMonthLong(nextYm)}</span>
                <IconArrowRight className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  </article>
);
