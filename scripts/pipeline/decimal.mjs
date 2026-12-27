/**
 * Exact base-10 decimal helpers for Node build & verification scripts (zero float math).
 */

const DECIMAL_RE = /^([+-])?(\d+)(?:\.(\d+))?$/;

export function isValidDecimal(raw) {
  return typeof raw === "string" && DECIMAL_RE.test(raw.trim());
}

export function parseDecimal(raw) {
  if (typeof raw !== "string") {
    throw new Error(`Expected decimal string, got ${typeof raw}`);
  }
  const match = DECIMAL_RE.exec(raw.trim());
  if (!match) {
    throw new Error(`Invalid decimal string: "${raw}"`);
  }
  const sign = match[1] === "-" ? -1 : 1;
  const intPart = match[2];
  const fracPart = match[3] ?? "";
  const digits = BigInt(intPart + fracPart);
  return {
    sign: digits === 0n ? 1 : sign,
    digits,
    scale: fracPart.length,
  };
}

function align(a, b) {
  const scale = Math.max(a.scale, b.scale);
  return [
    a.digits * 10n ** BigInt(scale - a.scale) * BigInt(a.sign),
    b.digits * 10n ** BigInt(scale - b.scale) * BigInt(b.sign),
    scale,
  ];
}

export function decimalToString(dec, minFrac = 0) {
  if (dec.digits === 0n) {
    return minFrac > 0 ? `0.${"0".repeat(minFrac)}` : "0";
  }
  const raw = dec.digits.toString().padStart(dec.scale + 1, "0");
  const intPart = dec.scale === 0 ? raw : raw.slice(0, raw.length - dec.scale);
  let fracPart = dec.scale === 0 ? "" : raw.slice(raw.length - dec.scale);
  fracPart = fracPart.replace(/0+$/, "");
  if (fracPart.length < minFrac) fracPart = fracPart.padEnd(minFrac, "0");
  const prefix = dec.sign < 0 ? "-" : "";
  return fracPart.length > 0 ? `${prefix}${intPart}.${fracPart}` : `${prefix}${intPart}`;
}

function fromScaled(value, scale) {
  if (value === 0n) return { sign: 1, digits: 0n, scale: 0 };
  return { sign: value < 0n ? -1 : 1, digits: value < 0n ? -value : value, scale };
}

export function addDecimal(a, b) {
  const [av, bv, scale] = align(parseDecimal(a), parseDecimal(b));
  return decimalToString(fromScaled(av + bv, scale), 0);
}

export function subDecimal(a, b) {
  const [av, bv, scale] = align(parseDecimal(a), parseDecimal(b));
  return decimalToString(fromScaled(av - bv, scale), 0);
}

export function sumDecimals(values) {
  let acc = "0";
  for (const v of values) acc = addDecimal(acc, v);
  return acc;
}

export function isZeroDecimal(raw) {
  return parseDecimal(raw).digits === 0n;
}

export function formatExactNaira(raw, minDecimals = 2) {
  const dec = parseDecimal(raw);
  const str = decimalToString(dec, minDecimals);
  const neg = str.startsWith("-");
  const unsigned = neg ? str.slice(1) : str;
  const [intPart, fracPart] = unsigned.split(".");
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${neg ? "-" : ""}₦${fracPart ? `${grouped}.${fracPart}` : grouped}`;
}

export function formatCompactNaira(raw) {
  const dec = parseDecimal(raw);
  if (dec.digits === 0n) return "₦0";
  const neg = dec.sign < 0;
  const absVal = dec.digits;
  const bn = 1_000_000_000n * 10n ** BigInt(dec.scale);
  const mn = 1_000_000n * 10n ** BigInt(dec.scale);
  const prefix = neg ? "-" : "";

  const round2 = (num, den) => {
    const scaled = num * 100n;
    const q = scaled / den;
    const r = scaled % den;
    return r * 2n >= den ? q + 1n : q;
  };
  if (absVal >= bn) return `${prefix}₦${decimalToString(fromScaled(round2(absVal, bn), 2), 0)}bn`;
  if (absVal >= mn) return `${prefix}₦${decimalToString(fromScaled(round2(absVal, mn), 2), 0)}m`;
  return formatExactNaira(raw, 0);
}

export function computeMoM(currentNet, previousNet) {
  if (!isValidDecimal(currentNet) || !isValidDecimal(previousNet)) {
    return { available: false, delta_ngn: null, percent_text: null };
  }
  const prev = parseDecimal(previousNet);
  if (prev.digits === 0n) {
    return { available: false, delta_ngn: null, percent_text: null };
  }
  const delta = subDecimal(currentNet, previousNet);
  const deltaDec = parseDecimal(delta);
  const [currScaled, prevScaled] = align(parseDecimal(currentNet), prev);
  const num = (currScaled - prevScaled) * 10000n;
  const neg = num < 0n;
  const absNum = neg ? -num : num;
  const q = absNum / prevScaled;
  const r = absNum % prevScaled;
  const rounded = r * 2n >= prevScaled ? q + 1n : q;
  const signed = neg && rounded !== 0n ? -rounded : rounded;
  const pctStr = decimalToString(fromScaled(signed, 2), 2);
  const signPrefix = deltaDec.digits > 0n && deltaDec.sign > 0 ? "+" : "";
  return {
    available: true,
    delta_ngn: delta,
    percent_text: `${signPrefix}${pctStr}%`,
  };
}
