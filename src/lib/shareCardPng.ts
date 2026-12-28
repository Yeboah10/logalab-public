/**
 * Deterministic 1080x1080 branded PNG share card builder.
 * Derives every figure, period, source, and caveat from the single approved record
 * rendered on the page and accessible table so figures cannot diverge.
 */

import { formatCompactNaira, formatExactNaira } from "./decimal";
import { formatMonthLong } from "./periods";
import type { CouncilMonthlyRecord, PlaceHistoryPayload } from "../types/publicData";

export interface ShareCardModel {
  placeCode: string;
  placeTitle: string;
  parentLabel: string;
  metricLabel: string;
  sharingMonth: string;
  sharingMonthLabel: string;
  revenueMonthLabel: string;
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

export interface RenderedShareCardPng {
  dataUrl: string;
  width: 1080;
  height: 1080;
  filename: string;
  model: ShareCardModel;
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
    metricLabel: "Net FAAC allocation",
    sharingMonth: record.sharing_month,
    sharingMonthLabel,
    revenueMonthLabel,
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

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines = 3): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  return lines;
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

  const W = 1080;
  const H = 1080;
  const pad = 72;

  // Warm parchment background matching LogaLab Stitch palette
  ctx.fillStyle = "#FAF9F6";
  ctx.fillRect(0, 0, W, H);

  // Outer card surface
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

  // Brand mark (bars) + LogaLab wordmark
  drawRoundedRect(ctx, pad, 96, 52, 52, 12);
  ctx.fillStyle = "#0D5C46";
  ctx.fill();
  ctx.fillStyle = "#FAF9F6";
  ctx.fillRect(pad + 12, 124, 7, 14);
  ctx.fillRect(pad + 23, 114, 7, 24);
  ctx.fillRect(pad + 34, 108, 7, 30);

  ctx.fillStyle = "#1B1E23";
  ctx.font = '700 32px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText("LogaLab", pad + 68, 132);

  // Demo badge if illustrative data
  if (model.demoNotice) {
    ctx.font = '600 20px "Plus Jakarta Sans", system-ui, sans-serif';
    const badgeText = model.demoNotice;
    const bw = Math.min(480, ctx.measureText(badgeText).width + 40);
    const bx = W - pad - bw;
    drawRoundedRect(ctx, bx, 100, bw, 44, 22);
    ctx.fillStyle = "#FEF3C7";
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = "#F59E0B";
    ctx.stroke();
    ctx.fillStyle = "#92400E";
    ctx.fillText(badgeText, bx + 20, 129);
  }

  // Place heading & parent jurisdiction
  ctx.fillStyle = "#0D5C46";
  ctx.font = '600 22px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(model.parentLabel.toUpperCase(), pad, 212);

  ctx.fillStyle = "#1B1E23";
  ctx.font = '700 66px "Fraunces", Georgia, serif';
  const titleLines = wrapText(ctx, model.placeTitle, W - pad * 2, 2);
  let y = 286;
  for (const line of titleLines) {
    ctx.fillText(line, pad, y);
    y += 74;
  }

  // Metric + Sharing / Revenue period card
  const boxY = Math.max(y + 12, 370);
  drawRoundedRect(ctx, pad, boxY, W - pad * 2, 310, 22);
  ctx.fillStyle = "#F4F2EC";
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "#E5E1D8";
  ctx.stroke();

  ctx.fillStyle = "#0D5C46";
  ctx.font = '700 22px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(`${model.metricLabel.toUpperCase()} · ${model.sharingMonthLabel.toUpperCase()}`, pad + 36, boxY + 52);

  ctx.fillStyle = "#1B1E23";
  ctx.font = '700 84px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(model.amountCompact, pad + 36, boxY + 148);

  ctx.fillStyle = "#334155";
  ctx.font = '600 30px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(`Exact figure: ${model.amountExact}`, pad + 36, boxY + 202);

  ctx.fillStyle = "#0D5C46";
  ctx.font = '600 24px "Plus Jakarta Sans", system-ui, sans-serif';
  const cmpLines = wrapText(ctx, model.comparisonBasis, W - pad * 2 - 72, 2);
  let cmpY = boxY + 248;
  for (const line of cmpLines) {
    ctx.fillText(line, pad + 36, cmpY);
    cmpY += 32;
  }

  // Period + Source trail
  const metaY = boxY + 356;
  ctx.fillStyle = "#475569";
  ctx.font = '600 22px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(`Revenue month: ${model.revenueMonthLabel}  ·  Shared: ${model.sharingMonthLabel}  ·  ${model.versionLabel}`, pad, metaY);

  ctx.fillStyle = "#1B1E23";
  ctx.font = '500 22px "Plus Jakarta Sans", system-ui, sans-serif';
  const srcLines = wrapText(ctx, `Source: ${model.sourceLine}`, W - pad * 2, 2);
  let sy = metaY + 40;
  for (const line of srcLines) {
    ctx.fillText(line, pad, sy);
    sy += 30;
  }

  // Caveat banner
  const caveatY = 856;
  drawRoundedRect(ctx, pad, caveatY, W - pad * 2, 86, 14);
  ctx.fillStyle = "#ECFDF5";
  ctx.fill();
  ctx.strokeStyle = "#A7F3D0";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = "#065F46";
  ctx.font = '600 21px "Plus Jakarta Sans", system-ui, sans-serif';
  const cavLines = wrapText(ctx, model.caveat, W - pad * 2 - 48, 2);
  let cy = caveatY + 36;
  for (const line of cavLines) {
    ctx.fillText(line, pad + 24, cy);
    cy += 28;
  }

  // Footer permanent link
  ctx.fillStyle = "#0D5C46";
  ctx.font = '600 20px "Plus Jakarta Sans", system-ui, sans-serif';
  const urlLines = wrapText(ctx, model.permanentUrl, W - pad * 2, 1);
  ctx.fillText(urlLines[0] || model.permanentUrl, pad, 998);

  return {
    dataUrl: canvas.toDataURL("image/png"),
    width: 1080,
    height: 1080,
    filename: model.filename,
    model,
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
