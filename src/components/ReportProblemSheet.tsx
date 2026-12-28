import React, { useRef, useState } from "react";
import { DemoNotice } from "./DemoNotice";
import { IconArrowLeft, IconCheckCircle, IconClose, IconCopy, IconShield } from "./Icons";
import { CORRECTIONS_EMAIL, buildCorrectionsMailto } from "../lib/contact";
import { useDialogFocusTrap } from "./useDialogFocusTrap";

interface ReportProblemSheetProps {
  open: boolean;
  onClose: () => void;
  demoNotice: string | null;
  prefilledCitation: string;
}

export const ReportProblemSheet: React.FC<ReportProblemSheetProps> = ({
  open,
  onClose,
  demoNotice,
  prefilledCitation,
}) => {
  const ref = useRef<HTMLElement>(null);
  const [issueType, setIssueType] = useState("Figure differs from published document");
  const [notes, setNotes] = useState("");
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");

  useDialogFocusTrap({
    active: open,
    onClose: () => {
      setCopyState("idle");
      onClose();
    },
    containerRef: ref,
  });

  if (!open) return null;

  const formattedReport = [
    demoNotice ? `[${demoNotice}]` : "LogaLab Public Figure Report",
    `Issue type: ${issueType}`,
    `Citation: ${prefilledCitation}`,
    notes.trim() ? `Details: ${notes.trim()}` : "Details: (none provided)",
  ].join("\n");

  const handleCopyReport = async () => {
    try {
      await navigator.clipboard.writeText(formattedReport);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-on-surface/40 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby="report-sheet-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          setCopyState("idle");
          onClose();
        }
      }}
    >
      <aside
        ref={ref}
        className="w-full sm:max-w-[520px] bg-surface-card border-l border-rule h-full flex flex-col overflow-y-auto"
      >
        <div className="px-page-mobile sm:px-2xl py-md sm:py-lg border-b border-rule flex items-center justify-between gap-sm sticky top-0 bg-surface-card z-10">
          <button
            type="button"
            onClick={() => {
              setCopyState("idle");
              onClose();
            }}
            className="inline-flex items-center gap-xs min-h-[44px] px-sm rounded font-label text-label-md text-primary hover:bg-surface-container"
          >
            <IconArrowLeft className="w-4 h-4" />
            <span>Return</span>
          </button>
          <button
            type="button"
            aria-label="Close report drawer"
            onClick={() => {
              setCopyState("idle");
              onClose();
            }}
            className="w-[44px] h-[44px] inline-flex items-center justify-center rounded text-on-surface hover:bg-surface-container"
          >
            <IconClose className="w-5 h-5" />
          </button>
        </div>

        <div className="p-page-mobile sm:p-2xl flex flex-col gap-lg flex-1">
          {demoNotice && (
            <div className="self-start">
              <DemoNotice notice={demoNotice} compact />
            </div>
          )}
          <h2 id="report-sheet-title" className="font-headline text-headline-md text-on-surface">
            Report a problem with this figure
          </h2>

          <div className="bg-demo-surface/70 text-on-demo-surface border border-rule rounded-lg px-lg py-md flex items-start gap-sm">
            <IconShield className="w-[18px] h-[18px] shrink-0 mt-xs" />
            <p className="font-body text-body-sm">
              Do not include phone numbers, bank details, or private personal details in your report.
            </p>
          </div>

          <div className="flex flex-col gap-xs">
            <label htmlFor="report-citation" className="font-label text-label-sm text-slate">
              Public citation (prefilled)
            </label>
            <textarea
              id="report-citation"
              rows={3}
              readOnly
              value={prefilledCitation}
              className="w-full bg-surface-container border border-rule rounded px-md py-sm font-body text-body-sm text-on-surface"
            />
          </div>

          <div className="flex flex-col gap-xs">
            <label htmlFor="report-issue-type" className="font-label text-label-sm text-slate">
              Issue type
            </label>
            <select
              id="report-issue-type"
              value={issueType}
              onChange={(e) => setIssueType(e.target.value)}
              className="w-full min-h-[44px] bg-surface-card border border-rule rounded px-md font-body text-body-sm text-on-surface"
            >
              <option>Figure differs from published document</option>
              <option>Missing or unreadable month</option>
              <option>Wrong council or state name</option>
              <option>Broken source reference</option>
              <option>Other</option>
            </select>
          </div>

          <div className="flex flex-col gap-xs">
            <label htmlFor="report-notes" className="font-label text-label-sm text-slate">
              Optional explanation
            </label>
            <textarea
              id="report-notes"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Describe the discrepancy and the page or table row if known..."
              className="w-full bg-surface-card border border-rule rounded px-md py-sm font-body text-body-sm text-on-surface placeholder:text-slate"
            />
          </div>

          {copyState === "copied" && (
            <div role="status" className="bg-mint text-on-mint border border-primary/30 rounded-lg px-lg py-md flex items-center gap-sm">
              <IconCheckCircle className="w-[18px] h-[18px] shrink-0" />
              <span className="font-label text-label-sm">
                Report text copied — paste it into an email to the corrections address below.
              </span>
            </div>
          )}

          {copyState === "failed" && (
            <div role="alert" className="bg-demo-surface text-on-demo-surface border border-rule rounded-lg px-lg py-md flex flex-col gap-xs">
              <span className="font-label text-label-sm">Clipboard unavailable — copy this text manually:</span>
              <pre className="whitespace-pre-wrap font-body text-body-sm bg-surface-card p-sm rounded border border-rule">
                {formattedReport}
              </pre>
            </div>
          )}

          <div className="flex flex-col gap-sm pt-xs">
            <button
              type="button"
              onClick={handleCopyReport}
              className="w-full inline-flex items-center justify-center gap-sm min-h-[44px] px-xl rounded bg-primary text-on-primary font-label text-label-md hover:opacity-95"
            >
              <IconCopy className="w-4 h-4" />
              <span>Copy report for contact channel</span>
            </button>
            <a
              href={buildCorrectionsMailto(`LogaLab figure report: ${issueType}`, formattedReport)}
              className="w-full inline-flex items-center justify-center gap-sm min-h-[44px] px-xl rounded bg-surface-card text-primary border border-rule font-label text-label-md hover:bg-surface-container"
            >
              <span>Email report to {CORRECTIONS_EMAIL}</span>
            </a>
            <p className="font-body text-body-sm text-slate text-center">
              Reports are sent by email to {CORRECTIONS_EMAIL}; nothing is submitted automatically.
              {demoNotice ? " This preview concerns illustrative figures only." : ""}
            </p>
          </div>
        </div>
      </aside>
    </div>
  );
};
