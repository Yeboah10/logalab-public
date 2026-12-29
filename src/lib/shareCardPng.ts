/**
 * Deterministic 1080x1080 branded PNG share card builder.
 * Derives every figure, period, source, and caveat from the single approved record
 * rendered on the page and accessible table so figures cannot diverge.
 * Uses adaptive font sizing and token/URL-safe wrapping within fixed vertical bands
 * so long council names, long source trails, and pinned URLs never clip or overlap.
 */

import { formatCompactNaira, formatExactNaira } from "./decimal";
import { formatIsoDateHuman, formatMonthLong } from "./periods";
import type { CouncilMonthlyRecord, PlaceHistoryPayload } from "../types/publicData";

export interface ShareCardModel {
  placeCode: string;
  placeTitle: string;
  parentLabel: string;
  metricLabel: string;
  sharingMonth: string;
  revenueMonth: string;
  sharingMonthLabel: string;
  revenueMonthLabel: string;
  publishedAt: string | null;
  publishedAtLabel: string | null;
  amountCompact: string;
  amountExact: string;
  comparisonBasis: string;
  versionLabel: string;
  sourceLine: string;
  permanentUrl: string;
  caveat: string;
  demoNotice: string | null;
  filename: string;
}

export interface ShareCardLayoutMetrics {
  clipped: boolean;
  maxLineOverflowPx: number;
  minVerticalGapPx: number;
}

export interface RenderedShareCardPng {
  dataUrl: string;
  width: 1080;
  height: 1080;
  filename: string;
  model: ShareCardModel;
  layoutMetrics: ShareCardLayoutMetrics;
}

export function buildShareCardModel(params: {
  place: PlaceHistoryPayload;
  record: CouncilMonthlyRecord;
  comparisonBasis: string;
  permanentUrl: string;
  demoNotice: string | null;
}): ShareCardModel {
  const { place, record, comparisonBasis, permanentUrl, demoNotice } = params;
  const sharingMonthLabel = formatMonthLong(record.sharing_month);
  const revenueMonthLabel = formatMonthLong(record.revenue_month);
  const publishedAt = record.published_at || record.time_basis?.published_at || null;
  const publishedAtLabel = publishedAt ? formatIsoDateHuman(publishedAt.slice(0, 10)) : null;
  const amountCompact = formatCompactNaira(record.total_net_allocation_ngn);
  const amountExact = formatExactNaira(record.total_net_allocation_ngn, 2);
  const versionLabel = `Version ${record.release_version}${record.is_current_version ? " · Current" : " · Prior version"}`;
  const sourceParts = [
    record.source.issuing_body,
    record.source.report_title,
    record.source.zip_member ? `File: ${record.source.zip_member}` : null,
  ].filter(Boolean);
  const safeSlug = place.place_code.toLowerCase().replace(/[^a-z0-9-]+/g, "-");

  return {
    placeCode: place.place_code,
    placeTitle: place.canonical_council_name,
    parentLabel: `${place.council_type_label} · ${place.jurisdiction_name}`,
    metricLabel: "Net FAAC allocation · Nominal NGN",
    sharingMonth: record.sharing_month,
    revenueMonth: record.revenue_month,
    sharingMonthLabel,
    revenueMonthLabel,
    publishedAt,
    publishedAtLabel,
    amountCompact,
    amountExact,
    comparisonBasis,
    versionLabel,
    sourceLine: sourceParts.join(" · "),
    permanentUrl,
    caveat: "An allocation alone cannot establish spending, receipt in a bank account, or project delivery.",
    demoNotice,
    filename: `logalab-${safeSlug}-${record.sharing_month}-v${record.release_version}.png`,
  };
}

interface FontSpec {
  weight: string;
  family: string;
  maxPx: number;
  minPx: number;
  lineHeightRatio?: number;
}

function makeFont(weight: string, px: number, family: string): string {
  return `${weight} ${px}px ${family}`;
}

/** Break a single overly long token (e.g. URL or long hyphenated name) into width-safe chunks. */
function splitLongToken(ctx: CanvasRenderingContext2D, token: string, maxWidth: number): string[] {
  if (ctx.measureText(token).width <= maxWidth) return [token];
  // Prefer breaking after URL/punctuation delimiters first
  const parts = token.split(/(?<=[/?&=_-])/).filter(Boolean);
  const chunks: string[] = [];
  let acc = "";
  const flushAcc = () => {
    if (acc) {
      chunks.push(acc);
      acc = "";
    }
  };

  for (const part of parts) {
    if (ctx.measureText(acc + part).width <= maxWidth) {
      acc += part;
      continue;
    }
    flushAcc();
    if (ctx.measureText(part).width <= maxWidth) {
      acc = part;
      continue;
    }
    // Character-level fallback for unbroken long segments
    for (const ch of part) {
      if (acc && ctx.measureText(acc + ch).width > maxWidth) {
        chunks.push(acc);
        acc = ch;
      } else {
        acc += ch;
      }
    }
  }
  flushAcc();
  return chunks.length ? chunks : [token];
}

function wrapTextSafe(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): { lines: string[]; truncated: boolean; maxOverflowPx: number } {
  const rawWords = text.trim().split(/\s+/).filter(Boolean);
  if (rawWords.length === 0) return { lines: [], truncated: false, maxOverflowPx: 0 };

  const tokens: Array<{ text: string; joinWithSpace: boolean }> = [];
  for (const w of rawWords) {
    const pieces = splitLongToken(ctx, w, maxWidth);
    pieces.forEach((p, idx) => tokens.push({ text: p, joinWithSpace: idx === 0 }));
  }

  const lines: string[] = [];
  let current = "";
  let truncated = false;

  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    const sep = current && tok.joinWithSpace ? " " : "";
    const candidate = `${current}${sep}${tok.text}`;
    if (!current || ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      if (lines.length >= maxLines) {
        truncated = true;
        current = "";
        break;
      }
      current = tok.text;
    }
  }
  if (current) {
    if (lines.length < maxLines) {
      lines.push(current);
    } else {
      truncated = true;
    }
  }

  // If still truncated at the minimum font size, add ellipsis inside maxWidth on the last line
  if (truncated && lines.length > 0) {
    let last = lines[lines.length - 1];
    while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) {
      last = last.slice(0, -1).trimEnd();
    }
    lines[lines.length - 1] = `${last}…`;
  }

  let maxOverflowPx = 0;
  for (const line of lines) {
    maxOverflowPx = Math.max(maxOverflowPx, Math.max(0, ctx.measureText(line).width - maxWidth));
  }
  return { lines, truncated, maxOverflowPx };
}

function fitSingleLine(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  spec: FontSpec
): { px: number; text: string; width: number; truncated: boolean; overflowPx: number } {
  for (let px = spec.maxPx; px >= spec.minPx; px -= 1) {
    ctx.font = makeFont(spec.weight, px, spec.family);
    const width = ctx.measureText(text).width;
    if (width <= maxWidth) {
      return { px, text, width, truncated: false, overflowPx: 0 };
    }
  }
  ctx.font = makeFont(spec.weight, spec.minPx, spec.family);
  const wrapped = wrapTextSafe(ctx, text, maxWidth, 1);
  const line = wrapped.lines[0] || text;
  const width = ctx.measureText(line).width;
  return {
    px: spec.minPx,
    text: line,
    width,
    truncated: wrapped.truncated,
    overflowPx: Math.max(0, width - maxWidth),
  };
}

function fitWrappedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
  spec: FontSpec,
  maxBlockHeight?: number
): { px: number; lineHeight: number; lines: string[]; truncated: boolean; overflowPx: number } {
  const ratio = spec.lineHeightRatio ?? 1.28;
  for (let px = spec.maxPx; px >= spec.minPx; px -= 1) {
    ctx.font = makeFont(spec.weight, px, spec.family);
    const wrapped = wrapTextSafe(ctx, text, maxWidth, maxLines);
    const lineHeight = Math.round(px * ratio);
    const blockHeight = wrapped.lines.length > 0 ? px + (wrapped.lines.length - 1) * lineHeight : 0;
    const fitsHeight = maxBlockHeight === undefined || blockHeight <= maxBlockHeight;
    if (!wrapped.truncated && wrapped.maxOverflowPx <= 0.5 && fitsHeight) {
      return { px, lineHeight, lines: wrapped.lines, truncated: wrapped.truncated, overflowPx: wrapped.maxOverflowPx };
    }
  }
  ctx.font = makeFont(spec.weight, spec.minPx, spec.family);
  const wrapped = wrapTextSafe(ctx, text, maxWidth, maxLines);
  const lineHeight = Math.round(spec.minPx * ratio);
  return { px: spec.minPx, lineHeight, lines: wrapped.lines, truncated: wrapped.truncated, overflowPx: wrapped.maxOverflowPx };
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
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

export function renderShareCardPng(model: ShareCardModel): RenderedShareCardPng | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1080;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const SANS = '"Plus Jakarta Sans", system-ui, sans-serif';
  const SERIF = '"Fraunces", Georgia, serif';
  const W = 1080;
  const H = 1080;
  const pad = 72;
  const contentWidth = W - pad * 2; // 936px

  let clipped = false;
  let maxLineOverflowPx = 0;
  let minVerticalGapPx = Number.POSITIVE_INFINITY;
  const recordTextCheck = (truncated: boolean, overflowPx: number) => {
    if (truncated || overflowPx > 0.5) clipped = true;
    maxLineOverflowPx = Math.max(maxLineOverflowPx, overflowPx);
  };
  const recordVerticalGap = (upperBottom: number, lowerTop: number) => {
    const gap = lowerTop - upperBottom;
    minVerticalGapPx = Math.min(minVerticalGapPx, gap);
    if (gap < 4) clipped = true;
  };

  // Warm parchment background matching LogaLab Stitch palette
  ctx.fillStyle = "#FAF9F6";
  ctx.fillRect(0, 0, W, H);

  // Outer card surface (40..1040)
  drawRoundedRect(ctx, 40, 40, W - 80, H - 80, 28);
  ctx.fillStyle = "#FFFFFF";
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#E5E1D8";
  ctx.stroke();

  // Top forest-green accent strip
  drawRoundedRect(ctx, 40, 40, W - 80, 18, 18);
  ctx.fillStyle = "#0D5C46";
  ctx.fill();

  // Brand mark (bars) + LogaLab wordmark (y = 92..144)
  drawRoundedRect(ctx, pad, 92, 52, 52, 12);
  ctx.fillStyle = "#0D5C46";
  ctx.fill();
  ctx.fillStyle = "#FAF9F6";
  ctx.fillRect(pad + 12, 120, 7, 14);
  ctx.fillRect(pad + 23, 110, 7, 24);
  ctx.fillRect(pad + 34, 104, 7, 30);

  ctx.fillStyle = "#1B1E23";
  ctx.font = makeFont("700", 32, SANS);
  ctx.fillText("LogaLab", pad + 68, 128);
  const brandRight = pad + 68 + ctx.measureText("LogaLab").width;

  // Demo badge if illustrative data (strictly right of wordmark, never clipped)
  if (model.demoNotice) {
    const maxBadgeOuter = Math.max(240, W - pad - (brandRight + 24));
    const badgeFit = fitSingleLine(ctx, model.demoNotice, maxBadgeOuter - 40, {
      weight: "600",
      family: SANS,
      maxPx: 20,
      minPx: 14,
    });
    recordTextCheck(badgeFit.truncated, badgeFit.overflowPx);
    const bw = Math.min(maxBadgeOuter, Math.ceil(badgeFit.width) + 40);
    const bx = W - pad - bw;
    drawRoundedRect(ctx, bx, 96, bw, 44, 22);
    ctx.fillStyle = "#FEF3C7";
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = "#F59E0B";
    ctx.stroke();
    ctx.fillStyle = "#92400E";
    ctx.font = makeFont("600", badgeFit.px, SANS);
    ctx.fillText(badgeFit.text, bx + 20, 118 + Math.round(badgeFit.px * 0.36));
  }

  // Place heading & parent jurisdiction (y = 176..358)
  const parentFit = fitSingleLine(ctx, model.parentLabel.toUpperCase(), contentWidth, {
    weight: "600",
    family: SANS,
    maxPx: 21,
    minPx: 14,
  });
  recordTextCheck(parentFit.truncated, parentFit.overflowPx);
  ctx.fillStyle = "#0D5C46";
  ctx.font = makeFont("600", parentFit.px, SANS);
  ctx.fillText(parentFit.text, pad, 198);

  const titleMaxLines = model.placeTitle.length > 48 ? 3 : 2;
  const titleFit = fitWrappedText(
    ctx,
    model.placeTitle,
    contentWidth,
    titleMaxLines,
    { weight: "700", family: SERIF, maxPx: 62, minPx: 28, lineHeightRatio: 1.15 },
    142
  );
  recordTextCheck(titleFit.truncated, titleFit.overflowPx);
  ctx.fillStyle = "#1B1E23";
  ctx.font = makeFont("700", titleFit.px, SERIF);
  const titleStartY = titleFit.lines.length === 1 ? 276 : titleFit.lines.length === 2 ? 256 : 244;
  let titleBottomY = titleStartY;
  titleFit.lines.forEach((line, idx) => {
    const baseline = titleStartY + idx * titleFit.lineHeight;
    ctx.fillText(line, pad, baseline);
    titleBottomY = baseline + Math.round(titleFit.px * 0.22);
  });

  // Metric + Sharing / Revenue period card (fixed band: boxY = 374 .. 668)
  const boxY = 374;
  const boxH = 294;
  recordVerticalGap(titleBottomY, boxY);

  drawRoundedRect(ctx, pad, boxY, contentWidth, boxH, 22);
  ctx.fillStyle = "#F4F2EC";
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "#E5E1D8";
  ctx.stroke();

  const innerX = pad + 36;
  const innerW = contentWidth - 72; // 864px

  const metricHeader = `${model.metricLabel.toUpperCase()} · ${model.sharingMonthLabel.toUpperCase()}`;
  const mhFit = fitSingleLine(ctx, metricHeader, innerW, { weight: "700", family: SANS, maxPx: 21, minPx: 14 });
  recordTextCheck(mhFit.truncated, mhFit.overflowPx);
  ctx.fillStyle = "#0D5C46";
  ctx.font = makeFont("700", mhFit.px, SANS);
  ctx.fillText(mhFit.text, innerX, boxY + 46);

  const compactFit = fitSingleLine(ctx, model.amountCompact, innerW, { weight: "700", family: SANS, maxPx: 80, minPx: 48 });
  recordTextCheck(compactFit.truncated, compactFit.overflowPx);
  ctx.fillStyle = "#1B1E23";
  ctx.font = makeFont("700", compactFit.px, SANS);
  ctx.fillText(compactFit.text, innerX, boxY + 136);

  const exactFit = fitSingleLine(ctx, `Exact figure: ${model.amountExact}`, innerW, {
    weight: "600",
    family: SANS,
    maxPx: 29,
    minPx: 19,
  });
  recordTextCheck(exactFit.truncated, exactFit.overflowPx);
  ctx.fillStyle = "#334155";
  ctx.font = makeFont("600", exactFit.px, SANS);
  ctx.fillText(exactFit.text, innerX, boxY + 188);

  const cmpFit = fitWrappedText(
    ctx,
    model.comparisonBasis,
    innerW,
    2,
    { weight: "600", family: SANS, maxPx: 22, minPx: 15, lineHeightRatio: 1.28 },
    64
  );
  recordTextCheck(cmpFit.truncated, cmpFit.overflowPx);
  ctx.fillStyle = "#0D5C46";
  ctx.font = makeFont("600", cmpFit.px, SANS);
  let cmpBottomY = boxY + 228;
  cmpFit.lines.forEach((line, idx) => {
    const baseline = boxY + 228 + idx * cmpFit.lineHeight;
    ctx.fillText(line, innerX, baseline);
    cmpBottomY = baseline + Math.round(cmpFit.px * 0.22);
  });
  recordVerticalGap(cmpBottomY, boxY + boxH);

  // Period + Version + Source trail (fixed band: y = 696 .. 834, strictly above caveatY = 848)
  const metaTopY = 702;
  const caveatY = 848;
  const publishedSuffix = model.publishedAtLabel ? ` · Published ${model.publishedAtLabel}` : "";
  const periodText = `Revenue month: ${model.revenueMonthLabel} · Shared: ${model.sharingMonthLabel} · ${model.versionLabel}${publishedSuffix}`;
  const periodFit = fitWrappedText(
    ctx,
    periodText,
    contentWidth,
    2,
    { weight: "600", family: SANS, maxPx: 20, minPx: 14, lineHeightRatio: 1.25 },
    48
  );
  recordTextCheck(periodFit.truncated, periodFit.overflowPx);
  ctx.fillStyle = "#475569";
  ctx.font = makeFont("600", periodFit.px, SANS);
  let periodBottomY = metaTopY;
  periodFit.lines.forEach((line, idx) => {
    const baseline = metaTopY + idx * periodFit.lineHeight;
    ctx.fillText(line, pad, baseline);
    periodBottomY = baseline + Math.round(periodFit.px * 0.25);
  });

  const srcStartY = periodBottomY + 24;
  const maxSrcHeight = Math.max(40, caveatY - 14 - (srcStartY - 14));
  const srcFit = fitWrappedText(
    ctx,
    `Source: ${model.sourceLine}`,
    contentWidth,
    3,
    { weight: "500", family: SANS, maxPx: 19, minPx: 13, lineHeightRatio: 1.26 },
    maxSrcHeight
  );
  recordTextCheck(srcFit.truncated, srcFit.overflowPx);
  ctx.fillStyle = "#1B1E23";
  ctx.font = makeFont("500", srcFit.px, SANS);
  let srcBottomY = srcStartY;
  srcFit.lines.forEach((line, idx) => {
    const baseline = srcStartY + idx * srcFit.lineHeight;
    ctx.fillText(line, pad, baseline);
    srcBottomY = baseline + Math.round(srcFit.px * 0.25);
  });
  recordVerticalGap(srcBottomY, caveatY);

  // Caveat banner (y = 848 .. 932)
  const caveatH = 84;
  drawRoundedRect(ctx, pad, caveatY, contentWidth, caveatH, 14);
  ctx.fillStyle = "#ECFDF5";
  ctx.fill();
  ctx.strokeStyle = "#A7F3D0";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const cavFit = fitWrappedText(
    ctx,
    model.caveat,
    contentWidth - 48,
    2,
    { weight: "600", family: SANS, maxPx: 20, minPx: 14, lineHeightRatio: 1.3 },
    caveatH - 20
  );
  recordTextCheck(cavFit.truncated, cavFit.overflowPx);
  ctx.fillStyle = "#065F46";
  ctx.font = makeFont("600", cavFit.px, SANS);
  const cavBlockH = cavFit.px + (cavFit.lines.length - 1) * cavFit.lineHeight;
  const cavStartY = caveatY + Math.round((caveatH - cavBlockH) / 2) + Math.round(cavFit.px * 0.82);
  cavFit.lines.forEach((line, idx) => {
    ctx.fillText(line, pad + 24, cavStartY + idx * cavFit.lineHeight);
  });

  // Footer permanent link (y = 958 .. 1018, strictly inside outer card bottom y = 1040)
  const footerTopY = 964;
  const urlFit = fitWrappedText(
    ctx,
    model.permanentUrl,
    contentWidth,
    2,
    { weight: "600", family: SANS, maxPx: 19, minPx: 12, lineHeightRatio: 1.28 },
    56
  );
  recordTextCheck(urlFit.truncated, urlFit.overflowPx);
  ctx.fillStyle = "#0D5C46";
  ctx.font = makeFont("600", urlFit.px, SANS);
  let urlBottomY = footerTopY;
  urlFit.lines.forEach((line, idx) => {
    const baseline = footerTopY + idx * urlFit.lineHeight;
    ctx.fillText(line, pad, baseline);
    urlBottomY = baseline + Math.round(urlFit.px * 0.25);
  });
  recordVerticalGap(caveatY + caveatH, footerTopY - urlFit.px);
  recordVerticalGap(urlBottomY, H - 44);

  return {
    dataUrl: canvas.toDataURL("image/png"),
    width: 1080,
    height: 1080,
    filename: model.filename,
    model,
    layoutMetrics: {
      clipped,
      maxLineOverflowPx: Math.round(maxLineOverflowPx * 100) / 100,
      minVerticalGapPx: Number.isFinite(minVerticalGapPx) ? Math.round(minVerticalGapPx * 100) / 100 : 0,
    },
  };
}

export function downloadShareCardPng(rendered: RenderedShareCardPng): void {
  const link = document.createElement("a");
  link.href = rendered.dataUrl;
  link.download = rendered.filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export async function dataUrlToPngFile(dataUrl: string, filename: string): Promise<File | null> {
  try {
    const res = await fetch(dataUrl);
    const blob = await res.blob();
    return new File([blob], filename, { type: "image/png" });
  } catch {
    return null;
  }
}
