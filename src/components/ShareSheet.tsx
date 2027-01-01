import React, { useMemo, useRef, useState } from "react";
import { trackEvent } from "../lib/analytics";
import {
  renderCompareShareCardPng,
  type CompareShareCardModel,
} from "../lib/compareShareCardPng";
import {
  dataUrlToPngFile,
  downloadShareCardPng,
  renderShareCardPng,
  type ShareCardModel,
} from "../lib/shareCardPng";
import { DemoNotice } from "./DemoNotice";
import { IconArrowLeft, IconCheckCircle, IconClose, IconCopy, IconDownload, IconLink, IconShare, IconWarning, LogaLabMark } from "./Icons";
import { useDialogFocusTrap } from "./useDialogFocusTrap";

interface ShareSheetProps {
  open: boolean;
  onClose: () => void;
  demoNotice: string | null;
  heading: string;
  placeLabel: string;
  monthLabel: string;
  amountExact: string;
  versionLabel: string;
  shareUrl: string;
  citationText: string;
  cardModel?: ShareCardModel | null;
  compareCardModel?: CompareShareCardModel | null;
}

export const ShareSheet: React.FC<ShareSheetProps> = ({
  open,
  onClose,
  demoNotice,
  heading,
  placeLabel,
  monthLabel,
  amountExact,
  versionLabel,
  shareUrl,
  citationText,
  cardModel = null,
  compareCardModel = null,
}) => {
  const sheetRef = useRef<HTMLElement>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [showFallback, setShowFallback] = useState(false);

  const renderedPng = useMemo(() => {
    if (!open || !cardModel) return null;
    return renderShareCardPng(cardModel);
  }, [open, cardModel]);

  const renderedComparePng = useMemo(() => {
    if (!open || !compareCardModel) return null;
    return renderCompareShareCardPng(compareCardModel);
  }, [open, compareCardModel]);

  const activePng = renderedPng || renderedComparePng;

  useDialogFocusTrap({
    active: open,
    onClose: () => {
      setStatusMessage(null);
      setShowFallback(false);
      onClose();
    },
    containerRef: sheetRef,
  });

  if (!open) return null;

  const canNativeShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  const copyText = async (value: string, successLabel: string, action: "copy_link" | "copy_citation") => {
    setShowFallback(false);
    trackEvent("share_attempt", {
      action,
      place_code: cardModel?.placeCode || compareCardModel?.codeA,
      sharing_month: cardModel?.sharingMonth || compareCardModel?.selectedMonth,
    });
    try {
      await navigator.clipboard.writeText(value);
      setStatusMessage(successLabel);
    } catch {
      setStatusMessage(null);
      setShowFallback(true);
    }
  };

  const handleDownloadPng = () => {
    if (!activePng) return;
    if (renderedPng) {
      downloadShareCardPng(renderedPng);
    } else if (renderedComparePng) {
      const link = document.createElement("a");
      link.href = renderedComparePng.dataUrl;
      link.download = renderedComparePng.filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    }
    trackEvent("chart_download", {
      place_code: cardModel?.placeCode || compareCardModel?.codeA,
      sharing_month: cardModel?.sharingMonth || compareCardModel?.selectedMonth,
    });
    setStatusMessage(`Saved ${activePng.filename} (1080 × 1080 PNG)`);
  };

  const handleNativeShare = async () => {
    setShowFallback(false);
    trackEvent("share_attempt", {
      action: "native_share",
      place_code: cardModel?.placeCode || compareCardModel?.codeA,
      sharing_month: cardModel?.sharingMonth || compareCardModel?.selectedMonth,
    });
    if (!canNativeShare) {
      setShowFallback(true);
      return;
    }
    const shareText = `${demoNotice ? `[${demoNotice}] ` : ""}${placeLabel} · ${monthLabel}: ${amountExact} (${versionLabel}). Spending and payment unconfirmed.`;
    try {
      if (activePng && typeof navigator.canShare === "function") {
        const pngFile = await dataUrlToPngFile(activePng.dataUrl, activePng.filename);
        if (pngFile && navigator.canShare({ files: [pngFile] })) {
          await navigator.share({
            title: `${placeLabel} — LogaLab`,
            text: shareText,
            url: shareUrl,
            files: [pngFile],
          });
          setStatusMessage("Share sheet opened.");
          return;
        }
      }
      await navigator.share({
        title: `${placeLabel} — LogaLab`,
        text: shareText,
        url: shareUrl,
      });
      setStatusMessage("Share sheet opened.");
    } catch {
      setShowFallback(true);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-on-surface/40 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-sheet-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          setStatusMessage(null);
          setShowFallback(false);
          onClose();
        }
      }}
    >
      <aside
        ref={sheetRef}
        className="w-full sm:max-w-[520px] bg-surface-card border-l border-rule h-full flex flex-col overflow-y-auto"
      >
        <div className="px-page-mobile sm:px-2xl py-md sm:py-lg border-b border-rule flex items-center justify-between gap-sm sticky top-0 bg-surface-card z-10">
          <button
            type="button"
            onClick={() => {
              setStatusMessage(null);
              setShowFallback(false);
              onClose();
            }}
            className="inline-flex items-center gap-xs min-h-[44px] px-sm rounded font-label text-label-md text-primary hover:bg-surface-container"
          >
            <IconArrowLeft className="w-4 h-4" />
            <span>Return</span>
          </button>
          <button
            type="button"
            aria-label="Close share sheet"
            onClick={() => {
              setStatusMessage(null);
              setShowFallback(false);
              onClose();
            }}
            className="w-[44px] h-[44px] inline-flex items-center justify-center rounded text-on-surface hover:bg-surface-container"
          >
            <IconClose className="w-5 h-5" />
          </button>
        </div>

        <div className="p-page-mobile sm:p-2xl flex flex-col gap-xl flex-1">
          <div className="flex flex-col gap-sm">
            {demoNotice && (
              <div className="self-start">
                <DemoNotice notice={demoNotice} compact />
              </div>
            )}
            <h2 id="share-sheet-title" className="font-headline text-headline-md text-on-surface">
              {heading}
            </h2>
            <p className="font-body text-body-sm text-slate">
              Preview before sharing or saving. Shared links reopen this exact view and month without sign-in. Nothing is sent automatically.
            </p>
          </div>

          <section aria-label="Share preview card" className="bg-surface border border-rule rounded-xl p-lg flex flex-col gap-md">
            {renderedPng ? (
              <div className="flex flex-col gap-sm">
                <img
                  src={renderedPng.dataUrl}
                  alt={`${renderedPng.model.placeTitle} (${renderedPng.model.parentLabel}) — ${renderedPng.model.sharingMonthLabel} net allocation ${renderedPng.model.amountExact}`}
                  data-png-dimensions={`${renderedPng.width}x${renderedPng.height}`}
                  data-png-exact-amount={renderedPng.model.amountExact}
                  data-png-compact-amount={renderedPng.model.amountCompact}
                  data-png-month={renderedPng.model.sharingMonth}
                  data-png-revenue-month={renderedPng.model.revenueMonth}
                  data-png-published-at={renderedPng.model.publishedAt || ""}
                  data-png-version={renderedPng.model.versionLabel}
                  data-png-filename={renderedPng.filename}
                  data-png-clipped={String(renderedPng.layoutMetrics.clipped)}
                  data-png-place={renderedPng.model.placeTitle}
                  data-png-source={renderedPng.model.sourceLine}
                  data-png-caveat={renderedPng.model.caveat}
                  data-png-url={renderedPng.model.permanentUrl}
                  data-png-demo={renderedPng.model.demoNotice || ""}
                  className="w-full aspect-square rounded-lg border border-rule bg-surface-card"
                />
                <div className="flex flex-col gap-xs pt-xs border-t border-rule">
                  <p className="font-amount text-title-md text-on-surface tabular-nums select-text">
                    {renderedPng.model.amountExact}
                  </p>
                  <p className="font-body text-body-sm text-slate">
                    1080 × 1080 PNG · {renderedPng.model.versionLabel}
                    {renderedPng.model.publishedAtLabel ? ` · Published ${renderedPng.model.publishedAtLabel}` : ""} ·{" "}
                    {renderedPng.model.caveat}
                  </p>
                  <span className="font-body text-body-sm text-primary select-all break-all">{shareUrl}</span>
                </div>
              </div>
            ) : renderedComparePng ? (
              <div className="flex flex-col gap-sm">
                <img
                  src={renderedComparePng.dataUrl}
                  alt={`${renderedComparePng.model.titleA} vs ${renderedComparePng.model.titleB} — ${renderedComparePng.model.periodPresetLabel} (${renderedComparePng.model.periodRangeLabel})`}
                  data-png-kind="compare"
                  data-png-dimensions={`${renderedComparePng.width}x${renderedComparePng.height}`}
                  data-png-period={`${renderedComparePng.model.periodPresetLabel} · ${renderedComparePng.model.periodRangeLabel}`}
                  data-png-window-months={String(renderedComparePng.model.windowMonthCount)}
                  data-png-verified-a={String(renderedComparePng.model.verifiedMonthsA)}
                  data-png-verified-b={String(renderedComparePng.model.verifiedMonthsB)}
                  data-png-overlap={String(renderedComparePng.model.overlappingMonths)}
                  data-png-exact-a={renderedComparePng.model.cumulativeExactA}
                  data-png-exact-b={renderedComparePng.model.cumulativeExactB}
                  data-png-coverage={renderedComparePng.model.coverageSummaryLine}
                  data-png-filename={renderedComparePng.filename}
                  data-png-clipped={String(renderedComparePng.layoutMetrics.clipped)}
                  data-png-url={renderedComparePng.model.permanentUrl}
                  className="w-full aspect-square rounded-lg border border-rule bg-surface-card"
                />
                <div className="flex flex-col gap-xs pt-xs border-t border-rule">
                  <p className="font-label text-label-md text-on-surface">
                    {renderedComparePng.model.periodPresetLabel} · {renderedComparePng.model.periodRangeLabel}
                  </p>
                  <p className="font-body text-body-sm text-slate">
                    1080 × 1080 PNG · {renderedComparePng.model.coverageSummaryLine}
                  </p>
                  <span className="font-body text-body-sm text-primary select-all break-all">{shareUrl}</span>
                </div>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between gap-sm">
                  <div className="inline-flex items-center gap-sm">
                    <LogaLabMark className="w-6 h-6" />
                    <span className="font-title text-title-md text-on-surface">LogaLab</span>
                  </div>
                  {demoNotice && <DemoNotice notice="Demo data" compact />}
                </div>

                <div className="flex flex-col gap-xs">
                  <p className="font-headline text-title-lg text-on-surface">{placeLabel}</p>
                  <p className="font-label text-label-sm text-primary uppercase">{monthLabel} · Net allocation</p>
                  <p className="font-amount text-headline-md text-on-surface tabular-nums select-text">{amountExact}</p>
                  <p className="font-body text-body-sm text-slate">
                    {versionLabel} · Spending and payment unconfirmed.
                  </p>
                </div>

                <div className="pt-sm border-t border-rule">
                  <span className="font-body text-body-sm text-primary select-all break-all">{shareUrl}</span>
                </div>
              </>
            )}
          </section>

          {statusMessage && (
            <div role="status" className="bg-mint text-on-mint border border-primary/30 rounded-lg px-lg py-md flex items-center gap-sm">
              <IconCheckCircle className="w-[18px] h-[18px] shrink-0" />
              <span className="font-label text-label-md">{statusMessage}</span>
            </div>
          )}

          {showFallback && (
            <div role="alert" className="bg-demo-surface text-on-demo-surface border border-rule rounded-lg px-lg py-md flex flex-col gap-xs">
              <div className="flex items-center gap-xs font-label text-label-md">
                <IconWarning className="w-[18px] h-[18px] shrink-0" />
                <span>Automatic sharing unavailable on this browser</span>
              </div>
              <p className="font-body text-body-sm">
                Save the 1080 × 1080 PNG or copy the link and citation above, then paste into WhatsApp or your messaging app.
              </p>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-md">
            {activePng && (
              <button
                type="button"
                onClick={handleDownloadPng}
                className="inline-flex items-center justify-center gap-sm min-h-[44px] px-xl rounded bg-primary text-on-primary font-label text-label-md hover:opacity-95"
              >
                <IconDownload className="w-4 h-4" />
                <span>Download PNG</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => copyText(shareUrl, `Link copied — reopens ${monthLabel}`, "copy_link")}
              className={`inline-flex items-center justify-center gap-sm min-h-[44px] px-xl rounded font-label text-label-md ${
                activePng
                  ? "bg-surface-card text-primary border border-rule hover:bg-surface-container"
                  : "bg-primary text-on-primary hover:opacity-95"
              }`}
            >
              <IconLink className="w-4 h-4" />
              <span>Copy link</span>
            </button>
            <button
              type="button"
              onClick={() => copyText(citationText, "Citation copied", "copy_citation")}
              className="inline-flex items-center justify-center gap-sm min-h-[44px] px-xl rounded bg-surface-card text-primary border border-rule font-label text-label-md hover:bg-surface-container"
            >
              <IconCopy className="w-4 h-4" />
              <span>Copy citation</span>
            </button>
            {canNativeShare && (
              <button
                type="button"
                onClick={handleNativeShare}
                className="inline-flex items-center justify-center gap-sm min-h-[44px] px-lg rounded bg-surface-container text-primary border border-rule font-label text-label-md hover:bg-mint"
              >
                <IconShare className="w-4 h-4" />
                <span>Share…</span>
              </button>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
};
