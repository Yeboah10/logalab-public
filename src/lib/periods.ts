/**
 * Period formatting and calendar adjacency helpers (YYYY-MM).
 */

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const SHORT_MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const YM_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

export function isValidYearMonth(ym: string | null | undefined): ym is string {
  return typeof ym === "string" && YM_RE.test(ym);
}

export function formatMonthLong(ym: string | null | undefined): string {
  if (!ym || !YM_RE.test(ym)) return ym ?? "—";
  const [year, month] = ym.split("-");
  return `${MONTH_NAMES[Number(month) - 1]} ${year}`;
}

export function formatMonthNameOnly(ym: string | null | undefined): string {
  if (!ym || !YM_RE.test(ym)) return ym ?? "—";
  return MONTH_NAMES[Number(ym.split("-")[1]) - 1];
}

export function formatMonthShort(ym: string | null | undefined): string {
  if (!ym || !YM_RE.test(ym)) return ym ?? "—";
  return SHORT_MONTH_NAMES[Number(ym.split("-")[1]) - 1];
}

export function formatMonthRange(months: string[]): string {
  if (months.length === 0) return "";
  const sorted = [...months].sort();
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  if (first === last) return formatMonthLong(first);
  const fy = first.slice(0, 4);
  const ly = last.slice(0, 4);
  if (fy === ly) {
    return `${formatMonthNameOnly(first)} – ${formatMonthNameOnly(last)} ${ly}`;
  }
  return `${formatMonthLong(first)} – ${formatMonthLong(last)}`;
}

export function previousCalendarMonth(ym: string): string {
  const [yStr, mStr] = ym.split("-");
  let year = Number(yStr);
  let month = Number(mStr) - 1;
  if (month === 0) {
    month = 12;
    year -= 1;
  }
  return `${year}-${String(month).padStart(2, "0")}`;
}

export function nextCalendarMonth(ym: string): string {
  const [yStr, mStr] = ym.split("-");
  let year = Number(yStr);
  let month = Number(mStr) + 1;
  if (month === 13) {
    month = 1;
    year += 1;
  }
  return `${year}-${String(month).padStart(2, "0")}`;
}

export function buildContinuousMonths(minYm: string, maxYm: string): string[] {
  if (!isValidYearMonth(minYm) || !isValidYearMonth(maxYm) || minYm > maxYm) return [];
  const out: string[] = [];
  let cursor = minYm;
  let guard = 0;
  while (cursor <= maxYm && guard < 240) {
    out.push(cursor);
    if (cursor === maxYm) break;
    cursor = nextCalendarMonth(cursor);
    guard += 1;
  }
  return out;
}

export function formatIsoDateHuman(isoDate: string | null | undefined): string {
  if (!isoDate) return "";
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  if (!match) return isoDate;
  const [, year, month, day] = match;
  const idx = Number(month) - 1;
  if (idx < 0 || idx > 11) return isoDate;
  return `${Number(day)} ${MONTH_NAMES[idx]} ${year}`;
}
