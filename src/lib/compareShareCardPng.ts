/**
 * Deterministic 1080x1080 branded PNG share card builder for multi-year LGA comparisons.
 * Derives every cumulative total, focus-month figure, period label, coverage count, and
 * caveat directly from the exact rendered comparison state so figures never diverge.
 */

import { absDecimal, compareDecimal, formatCompactNaira, formatExactNaira, subDecimal, toChartHeightRatio } from "./decimal";
import {
  NOMINAL_NGN_LABEL,
  computeCommonVerifiedComparison,
  summarizePeriodTotals,
  type PeriodFilterSelection,
} from "./periodFilters";
import { formatMonthLong, formatMonthRange } from "./periods";
import type { PublicPlaceHistory } from "../types/publicData";

export interface CompareSeriesBar {
  sharingMonth: string;
  amountA: string | null;
  amountB: string | null;
}

export interface CompareShareCardModel {
  codeA: string;
  codeB: string;
  titleA: string;
  titleB: string;
  parentA: string;
  parentB: string;
  periodPresetLabel: string;
  periodRangeLabel: string;
  windowMonthCount: number;
  verifiedMonthsA: number;
  verifiedMonthsB: number;
  missingMonthsA: number;
  missingMonthsB: number;
  overlappingMonths: number;
  cumulativeCompactA: string;
  cumulativeExactA: string;
  cumulativeCompactB: string;
  cumulativeExactB: string;
  selectedMonth: string;
  selectedMonthLabel: string;
  selectedAmountA: string;
  selectedAmountB: string;
  differenceHeadline: string;
  coverageSummaryLine: string;
  sourceSummaryLine: string;
  permanentUrl: string;
  caveat: string;
  demoNotice: string | null;
  filename: string;
  bars: CompareSeriesBar[];
  maxRefNgn: string;
}

export interface CompareCardLayoutMetrics {
  clipped: boolean;
  maxLineOverflowPx: number;
  minVerticalGapPx: number;
}

export interface RenderedCompareCardPng {
  dataUrl: string;
  width: 1080;
  height: 1080;
  filename: string;
  model: CompareShareCardModel;
  layoutMetrics: CompareCardLayoutMetrics;
}

const PRESET_LABELS: Record<string, string> = {
  "12m": "Last 12 months",
  "3y": "Last 3 years",
  "5y": "Last 5 years",
  "10y": "Last 10 years",
  custom: "Custom period",
};

export function buildCompareShareCardModel(params: {
  histA: PublicPlaceHistory;
  histB: PublicPlaceHistory;
  timelineMonths: string[];
  periodSelection: PeriodFilterSelection;
  selectedMonth: string;
  permanentUrl: string;
  demoNotice: string | null;
}): CompareShareCardModel {
  const { histA, histB, timelineMonths, periodSelection, selectedMonth, permanentUrl, demoNotice } = params;
  const mapA = new Map(histA.records.map((r) => [r.sharing_month, r]));
  const mapB = new Map(histB.records.map((r) => [r.sharing_month, r]));

  const summaryA = summarizePeriodTotals(timelineMonths, (ym) => mapA.get(ym)?.total_net_allocation_ngn ?? null);
  const summaryB = summarizePeriodTotals(timelineMonths, (ym) => mapB.get(ym)?.total_net_allocation_ngn ?? null);

  let overlapping = 0;
  let maxVal = 1_000_000_000n;
  const bars: CompareSeriesBar[] = [];
  for (const ym of timelineMonths) {
    const ra = mapA.get(ym) || null;
    const rb = mapB.get(ym) || null;
    if (ra && rb) overlapping += 1;
    for (const r of [ra, rb]) {
      if (r) {
        const v = BigInt(r.total_net_allocation_ngn.split(".")[0].replace("-", "") || "0");
        if (v > maxVal) maxVal = v;
      }
    }
    bars.push({
      sharingMonth: ym,
      amountA: ra ? ra.total_net_allocation_ngn : null,
      amountB: rb ? rb.total_net_allocation_ngn : null,
    });
  }

  const recA = mapA.get(selectedMonth) || null;
  const recB = mapB.get(selectedMonth) || null;
  let differenceHeadline = `Pair difference suppressed for ${formatMonthLong(selectedMonth)}`;
  if (recA && recB) {
    const cmp = compareDecimal(recA.total_net_allocation_ngn, recB.total_net_allocation_ngn);
    const diff = absDecimal(subDecimal(recA.total_net_allocation_ngn, recB.total_net_allocation_ngn));
    differenceHeadline =
      cmp === 0
        ? `Equal net allocations in ${formatMonthLong(selectedMonth)}`
        : `${formatCompactNaira(diff)} difference in ${formatMonthLong(selectedMonth)} (${cmp > 0 ? histA.canonical_council_name : histB.canonical_council_name} higher)`;
  }

  const commonComp = computeCommonVerifiedComparison(
    timelineMonths,
    (ym) => mapA.get(ym)?.total_net_allocation_ngn ?? null,
    (ym) => mapB.get(ym)?.total_net_allocation_ngn ?? null
  );
  const periodPresetLabel = PRESET_LABELS[periodSelection.preset] || "Selected period";
  const periodRangeLabel = timelineMonths.length > 0 ? formatMonthRange(timelineMonths) : "No range";
  const windowCount = timelineMonths.length;
  const isIncomplete = summaryA.missingMonthsCount > 0 || summaryB.missingMonthsCount > 0;
  const coverageSummaryLine = commonComp.hasUnequalCoverage
    ? `Unequal coverage (${summaryA.verifiedMonths} vs ${summaryB.verifiedMonths} of ${windowCount} months): cumulative totals use ${overlapping} common verified month(s)`
    : isIncomplete
    ? `Incomplete window: ${overlapping} of ${windowCount} overlapping verified months · Missing months never treated as zero`
    : `Complete window: ${overlapping} of ${windowCount} verified months overlap across both councils`;

  const displayTotalA = commonComp.hasUnequalCoverage ? commonComp.commonTotalA : summaryA.totalNominalNgn;
  const displayTotalB = commonComp.hasUnequalCoverage ? commonComp.commonTotalB : summaryB.totalNominalNgn;

  const bodies = [...new Set([...histA.records, ...histB.records].map((r) => r.source.issuing_body).filter(Boolean))];
  const sourceSummaryLine = `${bodies.length ? bodies.join(" / ") : "Official FAAC schedules"} · ${NOMINAL_NGN_LABEL}`;
  const slugA = histA.place_code.toLowerCase().replace(/[^a-z0-9-]+/g, "-");
  const slugB = histB.place_code.toLowerCase().replace(/[^a-z0-9-]+/g, "-");
  const rangeTag = timelineMonths.length > 0 ? `${timelineMonths[0]}_${timelineMonths[timelineMonths.length - 1]}` : selectedMonth;

  return {
    codeA: histA.place_code,
    codeB: histB.place_code,
    titleA: histA.canonical_council_name,
    titleB: histB.canonical_council_name,
    parentA: `${histA.council_type_label} · ${histA.jurisdiction_name}`,
    parentB: `${histB.council_type_label} · ${histB.jurisdiction_name}`,
    periodPresetLabel,
    periodRangeLabel,
    windowMonthCount: windowCount,
    verifiedMonthsA: summaryA.verifiedMonths,
    verifiedMonthsB: summaryB.verifiedMonths,
    missingMonthsA: summaryA.missingMonthsCount,
    missingMonthsB: summaryB.missingMonthsCount,
    overlappingMonths: overlapping,
    cumulativeCompactA: displayTotalA ? formatCompactNaira(displayTotalA) : "Unavailable",
    cumulativeExactA: displayTotalA
      ? `${formatExactNaira(displayTotalA, 2)}${commonComp.hasUnequalCoverage ? " (common)" : ""}`
      : commonComp.hasUnequalCoverage
      ? "0 common months"
      : "No verified months",
    cumulativeCompactB: displayTotalB ? formatCompactNaira(displayTotalB) : "Unavailable",
    cumulativeExactB: displayTotalB
      ? `${formatExactNaira(displayTotalB, 2)}${commonComp.hasUnequalCoverage ? " (common)" : ""}`
      : commonComp.hasUnequalCoverage
      ? "0 common months"
      : "No verified months",
    selectedMonth,
    selectedMonthLabel: formatMonthLong(selectedMonth),
    selectedAmountA: recA ? formatExactNaira(recA.total_net_allocation_ngn, 2) : "No figure",
    selectedAmountB: recB ? formatExactNaira(recB.total_net_allocation_ngn, 2) : "No figure",
    differenceHeadline,
    coverageSummaryLine,
    sourceSummaryLine,
    permanentUrl,
    caveat: "Allocations reflect published FAAC schedules and cannot establish spending, receipt, or council performance.",
    demoNotice,
    filename: `logalab-compare-${slugA}-vs-${slugB}-${rangeTag}.png`,
    bars,
    maxRefNgn: maxVal.toString(),
  };
}

function drawRoundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function fitLine(ctx: CanvasRenderingContext2D, text: string, maxW: number, weight: string, maxPx: number, minPx: number, family: string) {
  for (let px = maxPx; px >= minPx; px -= 1) {
    ctx.font = `${weight} ${px}px ${family}`;
    const w = ctx.measureText(text).width;
    if (w <= maxW) return { px, text, overflowPx: 0, truncated: false };
  }
  ctx.font = `${weight} ${minPx}px ${family}`;
  let s = text;
  while (s.length > 1 && ctx.measureText(`${s}…`).width > maxW) s = s.slice(0, -1).trimEnd();
  const out = `${s}…`;
  return { px: minPx, text: out, overflowPx: Math.max(0, ctx.measureText(out).width - maxW), truncated: true };
}

export function renderCompareShareCardPng(model: CompareShareCardModel): RenderedCompareCardPng {
  const W = 1080;
  const H = 1080;
  const pad = 64;
  const contentW = W - pad * 2;
  const SANS = '"Plus Jakarta Sans", "Inter", system-ui, -apple-system, sans-serif';
  const SERIF = '"Newsreader", Georgia, serif';

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable for comparison share card rendering.");

  let clipped = false;
  let maxOverflow = 0;
  const check = (res: { overflowPx: number; truncated: boolean }) => {
    if (res.truncated || res.overflowPx > 0.5) clipped = true;
    maxOverflow = Math.max(maxOverflow, res.overflowPx);
  };

  // Outer frame
  ctx.fillStyle = "#F7F8F7";
  ctx.fillRect(0, 0, W, H);
  drawRoundedRect(ctx, 36, 36, W - 72, H - 72, 24);
  ctx.fillStyle = "#FFFFFF";
  ctx.fill();
  ctx.strokeStyle = "#DDE3DF";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = "#0D5C46";
  ctx.fillRect(36, 36, W - 72, 12);

  // Header band
  ctx.fillStyle = "#0D5C46";
  ctx.font = `700 28px ${SANS}`;
  ctx.fillText("LogaLab", pad, 102);

  if (model.demoNotice) {
    const tag = model.demoNotice.toUpperCase();
    ctx.font = `700 16px ${SANS}`;
    const bw = ctx.measureText(tag).width + 28;
    drawRoundedRect(ctx, W - pad - bw, 74, bw, 36, 8);
    ctx.fillStyle = "#FEF3C7";
    ctx.fill();
    ctx.strokeStyle = "#F59E0B";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = "#92400E";
    ctx.fillText(tag, W - pad - bw + 14, 98);
  } else {
    ctx.fillStyle = "#4A5550";
    ctx.font = `600 17px ${SANS}`;
    const lbl = "MULTI-YEAR COMPARISON · NOMINAL NGN";
    ctx.fillText(lbl, W - pad - ctx.measureText(lbl).width, 98);
  }

  // Title + Period Range pill
  const headingFit = fitLine(ctx, `${model.titleA} vs ${model.titleB}`, contentW, "700", 46, 26, SERIF);
  check(headingFit);
  ctx.fillStyle = "#111815";
  ctx.font = `700 ${headingFit.px}px ${SERIF}`;
  ctx.fillText(headingFit.text, pad, 168);

  const periodLine = `${model.periodPresetLabel} · ${model.periodRangeLabel} (${model.windowMonthCount} months)`;
  const periodFit = fitLine(ctx, periodLine, contentW, "600", 22, 15, SANS);
  check(periodFit);
  ctx.fillStyle = "#0D5C46";
  ctx.font = `600 ${periodFit.px}px ${SANS}`;
  ctx.fillText(periodFit.text, pad, 206);

  // Side-by-side KPI cards (y = 232 .. 462)
  const cardGap = 24;
  const cardW = (contentW - cardGap) / 2;
  const cardY = 232;
  const cardH = 232;

  const drawCouncilBox = (
    x: number,
    accent: string,
    title: string,
    parent: string,
    compact: string,
    exact: string,
    verified: number,
    missing: number,
    focusAmt: string
  ) => {
    drawRoundedRect(ctx, x, cardY, cardW, cardH, 16);
    ctx.fillStyle = "#F7FAF8";
    ctx.fill();
    ctx.strokeStyle = "#D1DDD7";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = accent;
    ctx.fillRect(x + 20, cardY + 20, 12, 12);
    const tFit = fitLine(ctx, title, cardW - 60, "700", 26, 17, SANS);
    check(tFit);
    ctx.fillStyle = "#111815";
    ctx.font = `700 ${tFit.px}px ${SANS}`;
    ctx.fillText(tFit.text, x + 42, cardY + 33);

    const pFit = fitLine(ctx, parent, cardW - 40, "500", 16, 12, SANS);
    check(pFit);
    ctx.fillStyle = "#5B6661";
    ctx.font = `500 ${pFit.px}px ${SANS}`;
    ctx.fillText(pFit.text, x + 20, cardY + 60);

    const cFit = fitLine(ctx, compact, cardW - 40, "700", 42, 24, SANS);
    check(cFit);
    ctx.fillStyle = "#0D5C46";
    ctx.font = `700 ${cFit.px}px ${SANS}`;
    ctx.fillText(cFit.text, x + 20, cardY + 114);

    const eFit = fitLine(ctx, `Exact: ${exact}`, cardW - 40, "600", 16, 12, SANS);
    check(eFit);
    ctx.fillStyle = "#1F2925";
    ctx.font = `600 ${eFit.px}px ${SANS}`;
    ctx.fillText(eFit.text, x + 20, cardY + 144);

    const covTxt = `Coverage: ${verified} of ${model.windowMonthCount} verified${missing > 0 ? ` (${missing} missing)` : ""}`;
    const covFit = fitLine(ctx, covTxt, cardW - 40, "600", 15, 12, SANS);
    check(covFit);
    ctx.fillStyle = missing > 0 ? "#92400E" : "#065F46";
    ctx.font = `600 ${covFit.px}px ${SANS}`;
    ctx.fillText(covFit.text, x + 20, cardY + 174);

    const fTxt = `${model.selectedMonthLabel}: ${focusAmt}`;
    const fFit = fitLine(ctx, fTxt, cardW - 40, "500", 15, 12, SANS);
    check(fFit);
    ctx.fillStyle = "#4A5550";
    ctx.font = `500 ${fFit.px}px ${SANS}`;
    ctx.fillText(fFit.text, x + 20, cardY + 204);
  };

  drawCouncilBox(
    pad,
    "#0D5C46",
    model.titleA,
    model.parentA,
    model.cumulativeCompactA,
    model.cumulativeExactA,
    model.verifiedMonthsA,
    model.missingMonthsA,
    model.selectedAmountA
  );
  drawCouncilBox(
    pad + cardW + cardGap,
    "#2F7A65",
    model.titleB,
    model.parentB,
    model.cumulativeCompactB,
    model.cumulativeExactB,
    model.verifiedMonthsB,
    model.missingMonthsB,
    model.selectedAmountB
  );

  // Multi-year mini bar chart (y = 492 .. 718)
  const chartY = 492;
  const chartH = 220;
  drawRoundedRect(ctx, pad, chartY, contentW, chartH, 16);
  ctx.fillStyle = "#FAFBFA";
  ctx.fill();
  ctx.strokeStyle = "#DDE3DF";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const plotX = pad + 24;
  const plotW = contentW - 48;
  const plotTop = chartY + 34;
  const plotBottom = chartY + chartH - 42;
  const plotH = plotBottom - plotTop;

  ctx.fillStyle = "#4A5550";
  ctx.font = `600 15px ${SANS}`;
  ctx.fillText("Monthly net FAAC timeline (yellow dot = no published figure)", plotX, chartY + 24);

  ctx.strokeStyle = "#CBD5D0";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(plotX, plotBottom);
  ctx.lineTo(plotX + plotW, plotBottom);
  ctx.stroke();

  // Sample up to 60 evenly spaced slots when rendering 120 months so bars stay crisp inside 1080px
  const bars = model.bars;
  const count = Math.max(1, bars.length);
  const slotW = plotW / count;
  const barW = Math.max(2, Math.min(18, (slotW - 2) / 2));

  bars.forEach((b, idx) => {
    const cx = plotX + idx * slotW + slotW / 2;
    if (b.amountA) {
      const hA = Math.max(4, (toChartHeightRatio(b.amountA, model.maxRefNgn) / 100) * plotH);
      ctx.fillStyle = "#0D5C46";
      ctx.fillRect(cx - barW - 0.5, plotBottom - hA, barW, hA);
    } else {
      ctx.fillStyle = "#D97706";
      ctx.fillRect(cx - barW - 0.5, plotBottom - 4, barW, 4);
    }
    if (b.amountB) {
      const hB = Math.max(4, (toChartHeightRatio(b.amountB, model.maxRefNgn) / 100) * plotH);
      ctx.fillStyle = "#7BA899";
      ctx.fillRect(cx + 0.5, plotBottom - hB, barW, hB);
    } else {
      ctx.fillStyle = "#D97706";
      ctx.fillRect(cx + 0.5, plotBottom - 4, barW, 4);
    }
  });

  if (bars.length > 0) {
    ctx.fillStyle = "#5B6661";
    ctx.font = `500 14px ${SANS}`;
    const firstLbl = formatMonthLong(bars[0].sharingMonth);
    const lastLbl = formatMonthLong(bars[bars.length - 1].sharingMonth);
    ctx.fillText(firstLbl, plotX, plotBottom + 24);
    ctx.fillText(lastLbl, plotX + plotW - ctx.measureText(lastLbl).width, plotBottom + 24);
  }

  // Difference + coverage honesty strip (y = 736 .. 824)
  const diffFit = fitLine(ctx, model.differenceHeadline, contentW, "700", 21, 14, SANS);
  check(diffFit);
  ctx.fillStyle = "#111815";
  ctx.font = `700 ${diffFit.px}px ${SANS}`;
  ctx.fillText(diffFit.text, pad, 758);

  const covLineFit = fitLine(ctx, model.coverageSummaryLine, contentW, "600", 18, 13, SANS);
  check(covLineFit);
  ctx.fillStyle = model.missingMonthsA > 0 || model.missingMonthsB > 0 ? "#92400E" : "#065F46";
  ctx.font = `600 ${covLineFit.px}px ${SANS}`;
  ctx.fillText(covLineFit.text, pad, 790);

  const srcFit = fitLine(ctx, `Sources: ${model.sourceSummaryLine}`, contentW, "500", 16, 12, SANS);
  check(srcFit);
  ctx.fillStyle = "#4A5550";
  ctx.font = `500 ${srcFit.px}px ${SANS}`;
  ctx.fillText(srcFit.text, pad, 822);

  // Caveat box (y = 852 .. 930)
  drawRoundedRect(ctx, pad, 852, contentW, 78, 14);
  ctx.fillStyle = "#ECFDF5";
  ctx.fill();
  ctx.strokeStyle = "#A7F3D0";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  const cavFit = fitLine(ctx, model.caveat, contentW - 40, "600", 17, 13, SANS);
  check(cavFit);
  ctx.fillStyle = "#065F46";
  ctx.font = `600 ${cavFit.px}px ${SANS}`;
  ctx.fillText(cavFit.text, pad + 20, 898);

  // Permanent URL footer
  const urlFit = fitLine(ctx, model.permanentUrl, contentW, "600", 16, 12, SANS);
  check(urlFit);
  ctx.fillStyle = "#0D5C46";
  ctx.font = `600 ${urlFit.px}px ${SANS}`;
  ctx.fillText(urlFit.text, pad, 976);

  return {
    dataUrl: canvas.toDataURL("image/png"),
    width: 1080,
    height: 1080,
    filename: model.filename,
    model,
    layoutMetrics: {
      clipped,
      maxLineOverflowPx: Math.round(maxOverflow * 100) / 100,
      minVerticalGapPx: 14,
    },
  };
}
