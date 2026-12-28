/**
 * Versioned certified roster loader. Production geography comes ONLY from here — never from demo fixtures
 * and never from observed bundle rows — so a council absent from every bundle still appears as "not in release".
 */
import fs from "node:fs";
import { canonicalizeJurisdictionSlug } from "./allowlist.mjs";

export function validateCertifiedRoster(raw, label = "roster") {
  const fail = (msg) => {
    throw new Error(`${label}: ${msg}`);
  };
  if (!raw || typeof raw !== "object") fail("not a JSON object");
  if (raw.certified !== true) fail("roster is not certified (certified must be true)");
  if (!raw.roster_version || typeof raw.roster_version !== "string") fail("roster_version missing");
  if (raw.is_demo === true || raw.is_synthetic === true) fail("demo/synthetic roster cannot be used in production");
  if (!Number.isInteger(raw.expected_jurisdictions) || !Number.isInteger(raw.expected_councils)) {
    fail("expected_jurisdictions and expected_councils must be integers");
  }
  // A release can be partial. The national directory must still be complete.
  if (raw.expected_jurisdictions !== 37 || raw.expected_councils !== 774) {
    fail("national roster requires 37 jurisdictions and 774 councils");
  }
  if (!Array.isArray(raw.jurisdictions) || !Array.isArray(raw.councils)) fail("jurisdictions and councils arrays required");
  if (raw.jurisdictions.length !== raw.expected_jurisdictions) {
    fail(`jurisdiction count ${raw.jurisdictions.length} does not match expected_jurisdictions ${raw.expected_jurisdictions}`);
  }
  if (raw.councils.length !== raw.expected_councils) {
    fail(`council count ${raw.councils.length} does not match expected_councils ${raw.expected_councils}`);
  }

  const jurSlugs = new Set();
  let sum = 0;
  let fctCount = 0;
  for (const j of raw.jurisdictions) {
    if (!j.slug || !j.name || !Number.isInteger(j.expected_council_count) || j.expected_council_count < 1) {
      fail(`invalid jurisdiction entry ${JSON.stringify(j)}`);
    }
    if (canonicalizeJurisdictionSlug(j.name) !== j.slug) fail(`jurisdiction slug "${j.slug}" does not match name "${j.name}"`);
    if (jurSlugs.has(j.slug)) fail(`duplicate jurisdiction slug "${j.slug}"`);
    jurSlugs.add(j.slug);
    sum += j.expected_council_count;
    if (j.jurisdiction_type === "fct") {
      fctCount += 1;
      if (j.slug !== "fct" || j.expected_council_count !== 6) fail("FCT must have slug \"fct\" and exactly 6 area councils");
    } else if (j.jurisdiction_type !== "state") {
      fail(`jurisdiction "${j.slug}" has invalid jurisdiction_type`);
    }
  }
  if (fctCount !== 1) fail("exactly one FCT jurisdiction is required");
  if (sum !== raw.expected_councils) fail(`jurisdiction council counts sum to ${sum}, expected ${raw.expected_councils}`);

  const codes = new Set();
  const perJur = new Map();
  for (const c of raw.councils) {
    if (!/^[A-Z0-9-]+$/.test(c.place_code || "")) fail(`invalid place_code "${c.place_code}"`);
    if (!c.canonical_council_name || !c.jurisdiction_name) fail(`incomplete council entry ${c.place_code}`);
    if (codes.has(c.place_code)) fail(`duplicate place_code "${c.place_code}"`);
    codes.add(c.place_code);
    const slug = canonicalizeJurisdictionSlug(c.jurisdiction_name);
    if (!jurSlugs.has(slug)) fail(`council ${c.place_code} references unknown jurisdiction "${c.jurisdiction_name}"`);
    perJur.set(slug, (perJur.get(slug) || 0) + 1);
  }
  for (const j of raw.jurisdictions) {
    if ((perJur.get(j.slug) || 0) !== j.expected_council_count) {
      fail(`jurisdiction "${j.slug}" lists ${perJur.get(j.slug) || 0} councils, expected ${j.expected_council_count}`);
    }
  }
  return raw;
}

export function loadCertifiedRoster(filePath) {
  if (!filePath) {
    throw new Error("Production build failed closed: no certified roster supplied (--roster <file>).");
  }
  if (!fs.existsSync(filePath)) {
    throw new Error(`Production build failed closed: certified roster not found at ${filePath}`);
  }
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (err) {
    throw new Error(`${filePath}: malformed roster JSON (${err.message})`);
  }
  return validateCertifiedRoster(raw, filePath);
}
