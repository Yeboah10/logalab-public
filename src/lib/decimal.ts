/**
 * Exact base-10 decimal arithmetic using BigInt (zero IEEE-754 float math for money).
 */

export interface ExactDecimal {
  readonly sign: -1 | 1;
  readonly digits: bigint; // non-negative integer value of unscaled digits
  readonly scale: number; // number of digits after decimal point
}

const DECIMAL_RE = /^([+-])?(\d+)(?:\.(\d+))?$/;

export function parseDecimal(raw: string): ExactDecimal {
  if (typeof raw !== "string") {
    throw new Error(`Invalid decimal value: expected string, got ${typeof raw}`);
  }
  const trimmed = raw.trim();
  const match = DECIMAL_RE.exec(trimmed);
  if (!match) {
    throw new Error(`Invalid decimal string: "${raw}"`);
  }
  const sign: -1 | 1 = match[1] === "-" ? -1 : 1;
  const intPart = match[2];
  const fracPart = match[3] ?? "";
  const combined = intPart + fracPart;
  const digits = BigInt(combined);
  return {
    sign: digits === 0n ? 1 : sign,
    digits,
    scale: fracPart.length,
  };
}

export function isValidDecimalString(raw: unknown): raw is string {
  if (typeof raw !== "string") return false;
  return DECIMAL_RE.test(raw.trim());
}

function alignScales(a: ExactDecimal, b: ExactDecimal): [bigint, bigint, number] {
  const scale = Math.max(a.scale, b.scale);
  const aScaled = a.digits * 10n ** BigInt(scale - a.scale) * BigInt(a.sign);
  const bScaled = b.digits * 10n ** BigInt(scale - b.scale) * BigInt(b.sign);
  return [aScaled, bScaled, scale];
}

export function decimalToString(dec: ExactDecimal, minFrac = 0, trimTrailingZeros = true): string {
  if (dec.digits === 0n) {
    return minFrac > 0 ? `0.${"0".repeat(minFrac)}` : "0";
  }
  const raw = dec.digits.toString().padStart(dec.scale + 1, "0");
  let intPart = dec.scale === 0 ? raw : raw.slice(0, raw.length - dec.scale);
  let fracPart = dec.scale === 0 ? "" : raw.slice(raw.length - dec.scale);
  if (trimTrailingZeros) {
    fracPart = fracPart.replace(/0+$/, "");
  }
  if (fracPart.length < minFrac) {
    fracPart = fracPart.padEnd(minFrac, "0");
  }
  const prefix = dec.sign < 0 ? "-" : "";
  return fracPart.length > 0 ? `${prefix}${intPart}.${fracPart}` : `${prefix}${intPart}`;
}

export function fromScaledBigInt(value: bigint, scale: number): ExactDecimal {
  if (value === 0n) return { sign: 1, digits: 0n, scale: 0 };
  return {
    sign: value < 0n ? -1 : 1,
    digits: value < 0n ? -value : value,
    scale,
  };
}

export function addDecimal(a: string, b: string): string {
  const [av, bv, scale] = alignScales(parseDecimal(a), parseDecimal(b));
  return decimalToString(fromScaledBigInt(av + bv, scale), 0, true);
}

export function subDecimal(a: string, b: string): string {
  const [av, bv, scale] = alignScales(parseDecimal(a), parseDecimal(b));
  return decimalToString(fromScaledBigInt(av - bv, scale), 0, true);
}

export function absDecimal(a: string): string {
  const parsed = parseDecimal(a);
  return decimalToString({ ...parsed, sign: 1 }, 0, true);
}

export function compareDecimal(a: string, b: string): -1 | 0 | 1 {
  const [av, bv] = alignScales(parseDecimal(a), parseDecimal(b));
  if (av < bv) return -1;
  if (av > bv) return 1;
  return 0;
}

export function isZeroDecimal(a: string): boolean {
  return parseDecimal(a).digits === 0n;
}

export function isNegativeDecimal(a: string): boolean {
  return parseDecimal(a).sign < 0;
}

export function sumDecimals(values: string[]): string {
  let acc = "0";
  for (const v of values) {
    acc = addDecimal(acc, v);
  }
  return acc;
}

/** Round signed BigInt ratio (num / den) * 10^decimals half-away-from-zero. */
function roundRatioScaled(num: bigint, den: bigint, outDecimals: number): bigint {
  const neg = (num < 0n) !== (den < 0n);
  const absNum = num < 0n ? -num : num;
  const absDen = den < 0n ? -den : den;
  const scaled = absNum * 10n ** BigInt(outDecimals);
  const quotient = scaled / absDen;
  const rem = scaled % absDen;
  const rounded = rem * 2n >= absDen ? quotient + 1n : quotient;
  return neg && rounded !== 0n ? -rounded : rounded;
}

function addCommas(intPart: string): string {
  return intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** Format exact naira retaining all significant fractional digits (minimum 2 decimals when non-zero or specified). */
export function formatExactNaira(raw: string | null | undefined, minDecimals = 2): string {
  if (raw === null || raw === undefined || raw.trim() === "") return "—";
  const dec = parseDecimal(raw);
  const str = decimalToString(dec, minDecimals, true);
  const neg = str.startsWith("-");
  const unsigned = neg ? str.slice(1) : str;
  const [intPart, fracPart] = unsigned.split(".");
  const grouped = addCommas(intPart);
  const formatted = fracPart ? `${grouped}.${fracPart}` : grouped;
  return `${neg ? "-" : ""}₦${formatted}`;
}

/** Format display-only compact naira (₦842.5m, ₦1.04bn, ₦0, -₦4.25m). Never used for calculations or citations. */
export function formatCompactNaira(raw: string | null | undefined): string {
  if (raw === null || raw === undefined || raw.trim() === "") return "—";
  const dec = parseDecimal(raw);
  if (dec.digits === 0n) return "₦0";
  const neg = dec.sign < 0;
  const absVal = dec.digits;
  const billionDen = 1_000_000_000n * 10n ** BigInt(dec.scale);
  const millionDen = 1_000_000n * 10n ** BigInt(dec.scale);
  const thousandDen = 1_000n * 10n ** BigInt(dec.scale);

  const prefix = neg ? "-" : "";
  if (absVal >= billionDen) {
    const scaled = roundRatioScaled(absVal, billionDen, 2);
    const out = decimalToString(fromScaledBigInt(scaled, 2), 0, true);
    return `${prefix}₦${out}bn`;
  }
  if (absVal >= millionDen) {
    const scaled = roundRatioScaled(absVal, millionDen, 2);
    const out = decimalToString(fromScaledBigInt(scaled, 2), 0, true);
    return `${prefix}₦${out}m`;
  }
  if (absVal >= thousandDen) {
    const scaled = roundRatioScaled(absVal, thousandDen, 1);
    const out = decimalToString(fromScaledBigInt(scaled, 1), 0, true);
    return `${prefix}₦${out}k`;
  }
  return formatExactNaira(raw, 0);
}

/** Compute compact numeric millions as JS number solely for SVG bar height scaling (never monetary math). */
export function toChartHeightRatio(raw: string | null | undefined, maxRefNgn: string): number {
  if (!raw) return 0;
  const [val, maxVal] = alignScales(parseDecimal(raw), parseDecimal(maxRefNgn));
  if (maxVal <= 0n || val <= 0n) return 0;
  const perMille = (val * 1000n) / maxVal;
  return Math.min(100, Number(perMille) / 10);
}

export function componentStatus(raw: string | null | undefined): {
  kind: "unavailable" | "zero" | "negative" | "positive";
  compact: string;
  exact: string;
} {
  if (raw === null || raw === undefined || raw.trim() === "") {
    return { kind: "unavailable", compact: "—", exact: "Unavailable" };
  }
  const dec = parseDecimal(raw);
  if (dec.digits === 0n) {
    return { kind: "zero", compact: "₦0", exact: "₦0.00" };
  }
  if (dec.sign < 0) {
    return { kind: "negative", compact: formatCompactNaira(raw), exact: formatExactNaira(raw, 2) };
  }
  return { kind: "positive", compact: formatCompactNaira(raw), exact: formatExactNaira(raw, 2) };
}

export interface MonthOverMonthResult {
  available: boolean;
  reason?: string;
  deltaNgn?: string;
  deltaCompact?: string;
  deltaExact?: string;
  percentText?: string;
  direction?: "up" | "down" | "flat";
}

export function computeMonthOverMonth(
  currentNet: string | null | undefined,
  previousNet: string | null | undefined,
  options: {
    previousMonthLabel?: string;
    hasGap?: boolean;
    membershipChanged?: boolean;
    isPartial?: boolean;
  } = {}
): MonthOverMonthResult {
  if (currentNet === null || currentNet === undefined || currentNet.trim() === "") {
    return { available: false, reason: "No published figure for this month." };
  }
  if (options.isPartial) {
    return {
      available: false,
      reason: "Partial coverage — monthly comparison is suppressed until the full roster is published.",
    };
  }
  if (options.membershipChanged) {
    return {
      available: false,
      reason: "Council membership changed between periods, so monthly comparison is suppressed.",
    };
  }
  if (options.hasGap || previousNet === null || previousNet === undefined || previousNet.trim() === "") {
    const label = options.previousMonthLabel ? `${options.previousMonthLabel} is unavailable` : "The previous month is unavailable";
    return {
      available: false,
      reason: `${label}, so there is no monthly comparison.`,
    };
  }
  const prevParsed = parseDecimal(previousNet);
  if (prevParsed.digits === 0n) {
    return {
      available: false,
      reason: "The previous month's figure is ₦0, so a percentage change cannot be calculated.",
    };
  }
  const deltaNgn = subDecimal(currentNet, previousNet);
  const deltaDec = parseDecimal(deltaNgn);
  const [currScaled, prevScaled] = alignScales(parseDecimal(currentNet), prevParsed);
  const pctScaled = roundRatioScaled((currScaled - prevScaled) * 100n, prevScaled, 2);
  const pctStr = decimalToString(fromScaledBigInt(pctScaled, 2), 2, false);
  const direction: "up" | "down" | "flat" =
    deltaDec.digits === 0n ? "flat" : deltaDec.sign > 0 ? "up" : "down";
  const signPrefix = direction === "up" ? "+" : "";
  return {
    available: true,
    deltaNgn,
    deltaCompact: `${signPrefix}${formatCompactNaira(deltaNgn)}`,
    deltaExact: `${signPrefix}${formatExactNaira(deltaNgn, 2)}`,
    percentText: `${signPrefix}${pctStr}%`,
    direction,
  };
}
