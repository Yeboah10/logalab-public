import React, { useRef, useState } from "react";
import { trackEvent } from "../lib/analytics";
import { componentStatus, formatExactNaira } from "../lib/decimal";
import { formatIsoDateHuman, formatMonthLong } from "../lib/periods";
import { buildAbsoluteUrl } from "../lib/router";
import type { PublicCouncilPeriodRecord } from "../types/publicData";
import { DemoNotice } from "./DemoNotice";
import { IconArrowLeft, IconCheckCircle, IconClose, IconCopy, IconFlag, IconInfo } from "./Icons";
import { useDialogFocusTrap } from "./useDialogFocusTrap";

interface SourceDrawerProps {
  open: boolean;
  onClose: () => void;
  onReportProblem: (citation: string) => void;
  placeCode: string;
  councilName: string;
  jurisdictionName: string;
  record: PublicCouncilPeriodRecord | null;
  demoNotice: string | null;
}

const COMPONENT_LABELS: Array<{ key: keyof PublicCouncilPeriodRecord["components"]; label: string }> = [
  { key: "net_statutory_ngn", label: "Net statutory allocation" },
  { key: "gross_statutory_ngn", label: "Gross statutory allocation" },
  { key: "signed_deduction_ngn", label: "Signed deductions" },
  { key: "exchange_gain_ngn", label: "Exchange gain" },
  { key: "emtl_ngn", label: "Electronic money transfer levy (EMTL)" },
  { key: "augmentation_ngn", label: "Augmentation" },
  { key: "non_oil_ngn", label: "Non-oil revenue" },
  { key: "gross_ecology_ngn", label: "Gross ecology" },
  { key: "ecology_transfer_ngn", label: "Ecology transfer" },
  { key: "net_ecology_ngn", label: "Net ecology" },
  { key: "vat_ngn", label: "VAT" },
];

export const SourceDrawer: React.FC<SourceDrawerProps> = ({
  open,
  onClose,
  onReportProblem,
  placeCode,
  councilName,
  jurisdictionName,
  record,
  demoNotice,
}) => {
  const drawerRef = useRef<HTMLElement>(null);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");

  useDialogFocusTrap({
    active: open,
    onClose: () => {
      setCopyState("idle");
      onClose();
    },
    containerRef: drawerRef,
  });

  if (!open || !record) return null;

  const pinnedUrl = buildAbsoluteUrl({
    name: "place",
    placeCode,
    month: record.sharing_month,
    version: record.release_version,
  });

  const publishedAtRaw = record.published_at || record.time_basis?.published_at || null;
  const publishedAtHuman = publishedAtRaw ? formatIsoDateHuman(publishedAtRaw) : null;

  const citationText = [
    demoNotice ? `[${demoNotice}] ` : "",
    `${councilName}, ${jurisdictionName} — `,
    `${formatExactNaira(record.total_net_allocation_ngn, 2)} net allocation `,
    `(${formatMonthLong(record.revenue_month)} revenue, shared in ${formatMonthLong(record.sharing_month)}). `,
    `Source: ${record.source.reference_line} · Version ${record.release_version}`,
    publishedAtHuman ? ` (published ${publishedAtHuman})` : "",
    ". ",
    `URL: ${pinnedUrl}`,
  ].join("");

  const handleCopyCitation = async () => {
    try {
      await navigator.clipboard.writeText(citationText);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
  };

  const visibleComponents = COMPONENT_LABELS.filter((item) => {
    const val = record.components[item.key];
    return val !== null || item.key === "augmentation_ngn" || item.key === "net_ecology_ngn" || item.key === "signed_deduction_ngn";
  });

  return (
    <div
      className="fixed inset-0 z-50 bg-on-surface/40 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby="source-drawer-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          setCopyState("idle");
          onClose();
        }
      }}
    >
      <aside
        ref={drawerRef}
        className="w-full sm:max-w-[540px] bg-surface-card border-l border-rule h-full flex flex-col overflow-y-auto"
      >
        <div className="px-page-mobile sm:px-2xl py-md sm:py-lg border-b border-rule flex items-center justify-between gap-sm sticky top-0 bg-surface-card z-10">
          <button
            type="button"
            onClick={() => {
              setCopyState("idle");
              onClose();
            }}
            className="inline-flex items-center gap-xs min-h-[44px] px-sm rounded text-primary font-label text-label-md hover:bg-surface-container"
          >
            <IconArrowLeft className="w-4 h-4" />
            <span>Back to {councilName}</span>
          </button>
          <button
            type="button"
            aria-label="Close source drawer"
            onClick={() => {
              setCopyState("idle");
              onClose();
            }}
            className="w-[44px] h-[44px] inline-flex items-center justify-center rounded text-on-surface hover:bg-surface-container shrink-0"
          >
            <IconClose className="w-5 h-5" />
          </button>
        </div>

        <div className="p-page-mobile sm:p-2xl flex flex-col gap-xl flex-1">
          {demoNotice && (
            <div className="self-start">
              <DemoNotice notice={demoNotice} compact />
            </div>
          )}

          <div className="flex flex-col gap-xs">
            <span className="font-label text-label-sm uppercase text-primary">Public source &amp; citation</span>
            <h2 id="source-drawer-title" className="font-headline text-headline-md text-on-surface">
              {councilName}, {jurisdictionName}
            </h2>
            <p className="font-body text-body-md text-slate">
              Net allocation:{" "}
              <strong className="font-label text-on-surface tabular-nums select-text">
                {formatExactNaira(record.total_net_allocation_ngn, 2)}
              </strong>{" "}
              · {formatMonthLong(record.revenue_month)} revenue shared in {formatMonthLong(record.sharing_month)}
            </p>
          </div>

          {!record.is_current_version && record.superseded_by && (
            <section
              aria-label="Historical release notice"
              className="bg-demo-surface/70 border border-rule rounded-xl p-lg flex flex-col gap-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-sm">
                <span className="font-label text-label-sm text-on-demo-surface">Superseded historical snapshot</span>
                <span className="px-sm py-xs rounded-full bg-surface-card border border-rule font-label text-label-sm text-on-surface">
                  Version {record.release_version} · Historical
                </span>
              </div>
              <p className="font-body text-body-sm text-on-surface">
                {record.superseded_by.summary ||
                  `This snapshot was later superseded by Version ${record.superseded_by.latest_version}.`}
              </p>
              <p className="font-body text-body-sm text-slate">
                Superseded by <strong>Version {record.superseded_by.latest_version}</strong>
                {record.superseded_by.latest_published_at
                  ? ` (${formatIsoDateHuman(record.superseded_by.latest_published_at)})`
                  : ""}
                . The metadata below reflects Version {record.release_version} as originally published.
              </p>
            </section>
          )}

          {record.correction && (
            <section className="bg-demo-surface/70 border border-rule rounded-xl p-lg flex flex-col gap-sm">
              <div className="flex flex-wrap items-center justify-between gap-sm">
                <span className="font-label text-label-sm text-on-demo-surface">Source correction logged</span>
                <span className="px-sm py-xs rounded-full bg-surface-card border border-rule font-label text-label-sm text-on-surface">
                  Version {record.release_version} {record.is_current_version ? "· Current" : "· Earlier snapshot"}
                </span>
              </div>
              <p className="font-body text-body-sm text-on-surface">{record.correction.summary}</p>
              <p className="font-body text-body-sm text-slate">
                {record.correction.changed_at && (
                  <>
                    <strong>Updated:</strong> {formatIsoDateHuman(record.correction.changed_at)}
                  </>
                )}
                {record.correction.previous_total_ngn && record.correction.revised_total_ngn && (
                  <>
                    {record.correction.changed_at ? " · " : ""}
                    <strong>Prior v{record.correction.previous_version}:</strong>{" "}
                    {formatExactNaira(record.correction.previous_total_ngn, 2)} →{" "}
                    <strong>v{record.correction.current_version}:</strong>{" "}
                    {formatExactNaira(record.correction.revised_total_ngn, 2)}
                  </>
                )}
                {record.correction.effect_on_total_ngn && (
                  <>
                    {" "}· <strong>Exact change:</strong>{" "}
                    {record.correction.effect_on_total_ngn.startsWith("-") ? "" : "+"}
                    {formatExactNaira(record.correction.effect_on_total_ngn, 2)}
                    {record.correction.effect_percent_text ? ` (${record.correction.effect_percent_text})` : ""}
                  </>
                )}
              </p>
            </section>
          )}

          {record.national_note && (
            <section className="bg-surface-container border border-rule rounded-xl p-lg flex flex-col gap-sm">
              <div className="flex items-center gap-xs font-label text-label-sm text-on-surface">
                <IconInfo className="w-4 h-4 text-primary shrink-0" />
                <span>Published national total note</span>
              </div>
              <p className="font-body text-body-sm text-on-surface">{record.national_note.summary}</p>
              <p className="font-body text-body-sm text-slate">
                <strong>Council impact:</strong> {record.national_note.council_impact_note}
              </p>
            </section>
          )}

          {record.limitations && record.limitations.length > 0 && (
            <section
              aria-label="Release limitations"
              className="bg-surface-container/80 border border-rule rounded-xl p-lg flex flex-col gap-xs"
            >
              <span className="font-label text-label-sm text-on-surface">
                Release limitations (Version {record.release_version})
              </span>
              <ul className="list-disc pl-lg flex flex-col gap-xs font-body text-body-sm text-slate">
                {record.limitations.map((lim) => (
                  <li key={lim}>{lim}</li>
                ))}
              </ul>
            </section>
          )}

          <section className="bg-surface-container/60 border border-rule rounded-xl p-lg sm:p-xl flex flex-col gap-md">
            <div className="flex items-center justify-between gap-sm flex-wrap">
              <span className="font-label text-label-sm uppercase text-slate">Citation details</span>
              <span className="font-label text-label-sm text-primary">
                Version {record.release_version} {record.is_current_version ? "· Current" : "· Historical"}
              </span>
            </div>
            <dl className="divide-y divide-rule text-body-sm">
              <div className="py-sm flex flex-col gap-xs">
                <dt className="font-label text-label-sm text-slate">Issuing body</dt>
                <dd className="text-on-surface">{record.source.issuing_body}</dd>
              </div>
              <div className="py-sm flex flex-col gap-xs">
                <dt className="font-label text-label-sm text-slate">Report title</dt>
                <dd className="text-on-surface">
                  {record.source.report_title}
                  {record.source.zip_member && (
                    <span className="block text-[12px] text-slate">Archive file: {record.source.zip_member}</span>
                  )}
                </dd>
              </div>
              <div className="py-sm flex flex-col gap-xs">
                <dt className="font-label text-label-sm text-slate">Period</dt>
                <dd className="text-on-surface">
                  {formatMonthLong(record.revenue_month)} revenue · Shared in {formatMonthLong(record.sharing_month)}
                </dd>
              </div>
              {publishedAtHuman && (
                <div className="py-sm flex flex-col gap-xs">
                  <dt className="font-label text-label-sm text-slate">Published</dt>
                  <dd className="text-on-surface" data-published-at={publishedAtRaw || ""}>
                    {publishedAtHuman}
                  </dd>
                </div>
              )}
              <div className="py-sm flex flex-col gap-xs">
                <dt className="font-label text-label-sm text-slate">Reference to figure</dt>
                <dd className="font-label text-on-surface select-text break-words">{record.source.reference_line}</dd>
              </div>
              <div className="py-sm flex flex-col gap-xs">
                <dt className="font-label text-label-sm text-slate">Pinned citation URL</dt>
                <dd className="font-body text-primary select-all break-all">{pinnedUrl}</dd>
              </div>
              <div className="py-sm flex flex-col gap-xs">
                <dt className="font-label text-label-sm text-slate">Original public document</dt>
                <dd className="text-slate">
                  {record.source.public_url ? (
                    <a
                      href={record.source.public_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() =>
                        trackEvent("source_open", {
                          action: "open_official_url",
                          place_code: placeCode,
                          sharing_month: record.sharing_month,
                          version: record.release_version,
                        })
                      }
                      className="font-label text-primary hover:underline min-h-[44px] inline-flex items-center"
                    >
                      Open original document ↗
                    </a>
                  ) : (
                    "No confirmed public document URL is attached to this record."
                  )}
                </dd>
              </div>
            </dl>
          </section>

          <section className="flex flex-col gap-sm">
            <h3 className="font-title text-title-md text-on-surface">Exact source values (NGN)</h3>
            <div className="border border-rule rounded-xl overflow-hidden">
              <table className="w-full text-left border-collapse text-body-sm">
                <tbody className="divide-y divide-rule">
                  {visibleComponents.map((item) => {
                    const status = componentStatus(record.components[item.key]);
                    return (
                      <tr key={item.key} className="bg-surface-card">
                        <td className="py-sm px-md text-on-surface">{item.label}</td>
                        <td
                          className={`py-sm px-md text-right tabular-nums select-text ${
                            status.kind === "unavailable"
                              ? "text-slate italic"
                              : status.kind === "negative"
                              ? "font-label text-error"
                              : "font-label text-on-surface"
                          }`}
                        >
                          {status.kind === "unavailable" ? "— Unavailable" : status.exact}
                        </td>
                      </tr>
                    );
                  })}
                  <tr className="bg-surface-container">
                    <td className="py-md px-md font-label text-on-surface">Total net allocation</td>
                    <td className="py-md px-md text-right font-label text-primary tabular-nums select-text">
                      {formatExactNaira(record.total_net_allocation_ngn, 2)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          {copyState === "copied" && (
            <div role="status" className="bg-mint text-on-mint border border-primary/30 rounded-lg px-lg py-md flex items-center gap-sm">
              <IconCheckCircle className="w-[18px] h-[18px] shrink-0" />
              <span className="font-label text-label-md">Citation copied</span>
            </div>
          )}
          {copyState === "failed" && (
            <div role="alert" className="bg-demo-surface text-on-demo-surface border border-rule rounded-lg px-lg py-md flex flex-col gap-xs">
              <span className="font-label text-label-md">Clipboard unavailable</span>
              <p className="font-body text-body-sm">Select and copy the reference line or pinned URL above manually.</p>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-md pt-xs">
            <button
              type="button"
              onClick={handleCopyCitation}
              className="inline-flex items-center justify-center gap-sm min-h-[44px] px-xl rounded bg-primary text-on-primary font-label text-label-md hover:opacity-95"
            >
              <IconCopy className="w-4 h-4" />
              <span>Copy citation</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setCopyState("idle");
                onReportProblem(citationText);
              }}
              className="inline-flex items-center justify-center gap-sm min-h-[44px] px-xl rounded bg-surface-card text-primary border border-rule font-label text-label-md hover:bg-surface-container"
            >
              <IconFlag className="w-4 h-4" />
              <span>Report a problem</span>
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
};
