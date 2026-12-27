import assert from "node:assert/strict";
import test from "node:test";
import {
  addDecimal,
  computeMoM,
  formatCompactNaira,
  formatExactNaira,
  isValidDecimal,
  sumDecimals,
  subDecimal,
} from "../../scripts/pipeline/decimal.mjs";

test("exact decimal addition and subtraction avoid floating-point drift", () => {
  assert.equal(addDecimal("0.1", "0.2"), "0.3");
  assert.equal(addDecimal("680852391.47", "252888054.77"), "933740446.24");
  assert.equal(subDecimal("842500000.00", "800000000.00"), "42500000");
  assert.equal(addDecimal("440000000.00", "-4250000.00"), "435750000");
  assert.equal(sumDecimals(["0.04805088", "0.00912052"]), "0.0571714");
});

test("invalid decimal inputs are rejected cleanly", () => {
  assert.equal(isValidDecimal("842500000.00"), true);
  assert.equal(isValidDecimal("-4294900.662245"), true);
  assert.equal(isValidDecimal("0"), true);
  assert.equal(isValidDecimal("NaN"), false);
  assert.equal(isValidDecimal("1e9"), false);
  assert.equal(isValidDecimal(""), false);
});

test("exact and compact naira formatting preserve signs, zeros, and high precision", () => {
  assert.equal(formatExactNaira("842500000.00", 2), "₦842,500,000.00");
  assert.equal(formatExactNaira("-4294900.662245", 2), "-₦4,294,900.662245");
  assert.equal(formatExactNaira("0", 2), "₦0.00");
  assert.equal(formatCompactNaira("842500000.00"), "₦842.5m");
  assert.equal(formatCompactNaira("0"), "₦0");
  assert.equal(formatCompactNaira("-4250000.00"), "-₦4.25m");
  assert.equal(formatCompactNaira("1043093434.64"), "₦1.04bn");
});

test("computeMoM suppresses zero denominator and computes exact percentage", () => {
  const july = computeMoM("842500000.00", "800000000.00");
  assert.equal(july.available, true);
  assert.equal(july.delta_ngn, "42500000");
  assert.equal(july.percent_text, "+5.31%");

  const zeroBase = computeMoM("1000000.00", "0.00");
  assert.equal(zeroBase.available, false);
  assert.equal(zeroBase.percent_text, null);

  const down = computeMoM("780000000.00", "800000000.00");
  assert.equal(down.available, true);
  assert.equal(down.delta_ngn, "-20000000");
  assert.equal(down.percent_text, "-2.50%");
});
