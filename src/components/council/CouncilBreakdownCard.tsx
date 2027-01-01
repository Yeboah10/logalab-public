import React from "react";
import { IconArrowRight } from "../Icons";
import { componentStatus, toChartHeightRatio } from "../../lib/decimal";
import type { PublicCouncilPeriodRecord } from "../../types/publicData";

interface CouncilBreakdownCardProps {
  activeRecord: PublicCouncilPeriodRecord;
  onOpenSource: () => void;
}

export const CouncilBreakdownCard: React.FC<CouncilBreakdownCardProps> = ({
  activeRecord,
  onOpenSource,
}) => {
  const breakdownItems: Array<{ label: string; raw: string | null; dotClass: string }> = [
    { label: "Net statutory allocation", raw: activeRecord.components.net_statutory_ngn, dotClass: "bg-primary" },
    { label: "VAT", raw: activeRecord.components.vat_ngn, dotClass: "bg-chart-muted" },
    { label: "Augmentation", raw: activeRecord.components.augmentation_ngn, dotClass: "bg-sun" },
    {
      label: "Net ecology",
      raw: activeRecord.components.net_ecology_ngn,
      dotClass: "bg-surface-container border border-rule",
    },
  ];
  const dedStatus = componentStatus(activeRecord.components.signed_deduction_ngn);

  return (
    <article className="bg-surface-card border border-rule rounded-xl card-elevation p-lg sm:p-2xl flex flex-col gap-lg">
      <h2 className="font-title text-title-lg text-on-surface-card">What makes up this amount?</h2>

      <div className="w-full h-sm flex gap-xs rounded-sm overflow-hidden bg-surface-container" aria-hidden="true">
        {breakdownItems.map((item) => {
          const st = componentStatus(item.raw);
          if (st.kind !== "positive") return null;
          const pct = Math.max(2, toChartHeightRatio(item.raw, activeRecord.total_net_allocation_ngn));
          return <div key={item.label} style={{ width: `${pct}%` }} className={`h-full ${item.dotClass} rounded-sm`} />;
        })}
      </div>

      <div className="flex flex-col divide-y divide-rule">
        {breakdownItems.map((item) => {
          const st = componentStatus(item.raw);
          return (
            <div key={item.label} className="py-md flex items-center justify-between gap-md">
              <div className="flex items-center gap-sm min-w-0">
                <span className={`w-3 h-3 rounded-sm shrink-0 ${item.dotClass}`} aria-hidden="true" />
                <span className="font-body text-body-md text-on-surface-card">{item.label}</span>
              </div>
              {st.kind === "unavailable" ? (
                <div className="flex items-center gap-xs shrink-0">
                  <span className="font-label text-label-md text-slate">—</span>
                  <span className="px-sm py-xs rounded-full bg-surface-container border border-rule font-label text-label-sm text-slate">
                    Unavailable
                  </span>
                </div>
              ) : (
                <span
                  className={`font-label text-label-md tabular-nums shrink-0 ${
                    st.kind === "negative" ? "text-error" : "text-on-surface-card"
                  }`}
                >
                  {st.compact}
                </span>
              )}
            </div>
          );
        })}
      </div>

      <p
        className={`font-body text-body-sm ${
          dedStatus.kind === "negative" ? "text-error font-label" : "text-slate"
        }`}
      >
        {dedStatus.kind === "unavailable"
          ? "Signed deductions: Unavailable."
          : dedStatus.kind === "zero"
          ? "Signed deductions were ₦0."
          : `Signed deductions applied: ${dedStatus.exact} (${dedStatus.compact}).`}
      </p>

      <button
        type="button"
        onClick={onOpenSource}
        className="inline-flex items-center gap-xs font-label text-label-md text-primary hover:underline self-start min-h-[44px]"
      >
        <span>See all source values</span>
        <IconArrowRight className="w-4 h-4" />
      </button>
    </article>
  );
};
