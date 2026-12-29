import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { buildPublicData } from "../../scripts/build-public-data.mjs";
import { validateCertifiedRoster } from "../../scripts/pipeline/roster.mjs";
import { defaultRow, makeBundleZip, makeTestRoster } from "../helpers/bundle-fixture.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const EKE = "NG-BAYELSA-EKEREMOR";

function workspace(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "logalab-prod-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const DEFAULT_TEST_SOURCES = [
  {
    sharing_month: "2026-06",
    release_version: 1,
    role: "primary_workbook",
    document_sha256: "a".repeat(64),
    publisher: "Example Public Publisher",
    report_title: "Example June 2026 Schedule",
    public_url: "https://example.gov.ng/reports/faac-2026-06-v1.xlsx",
    verified: true,
  },
  {
    sharing_month: "2026-07",
    release_version: 1,
    role: "primary_workbook",
    document_sha256: "a".repeat(64),
    publisher: "Example Public Publisher",
    report_title: "Example July 2026 Schedule v1",
    public_url: "https://example.gov.ng/reports/faac-2026-07-v1.xlsx",
    verified: true,
  },
  {
    sharing_month: "2026-07",
    release_version: 2,
    role: "primary_workbook",
    document_sha256: "a".repeat(64),
    publisher: "Example Public Publisher",
    report_title: "Example July 2026 Schedule v2",
    public_url: "https://example.gov.ng/reports/faac-2026-07-v2.xlsx",
    verified: true,
  },
];

function setup(t, { bundles, roster = makeTestRoster(), sources = DEFAULT_TEST_SOURCES }) {
  const dir = workspace(t);
  const bdir = path.join(dir, "bundles");
  fs.mkdirSync(bdir);
  bundles.forEach((zip, i) => fs.writeFileSync(path.join(bdir, `b${i}.zip`), zip));
  const rosterPath = path.join(dir, "roster.json");
  fs.writeFileSync(rosterPath, JSON.stringify(roster));
  let sourcesPath = null;
  if (sources !== null) {
    sourcesPath = path.join(dir, "sources.json");
    fs.writeFileSync(sourcesPath, JSON.stringify(sources));
  }
  const outDir = path.join(dir, "out");
  return { bdir, rosterPath, sourcesPath, outDir };
}

function build(t, opts) {
  const s = setup(t, opts);
  buildPublicData({
    mode: "production",
    publicationScope: opts.publicationScope || "national_774",
    bundles: [s.bdir],
    rosterPath: s.rosterPath,
    sourcesPath: s.sourcesPath,
    outDir: s.outDir,
  });
  return s.outDir;
}

const readJson = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const allRoster = (overrides = (r) => r) => makeTestRoster().councils.map((c, i) => overrides(defaultRow({
  place_code: c.place_code,
  jurisdiction_name: c.jurisdiction_name,
  canonical_council_name: c.canonical_council_name,
  total_net_allocation_ngn: `${1000 + i}.00`,
  net_statutory_ngn: `${1000 + i}.00`,
  signed_deduction_ngn: "0",
  vat_ngn: "0",
}), c, i));

test("production builds from a certified roster alone (demo fixtures never read) and lists absent councils", (t) => {
  const out = build(t, { bundles: [makeBundleZip()] });
  const idx = readJson(path.join(out, "index.json"));
  assert.equal(idx.is_demo, false);
  assert.equal(idx.demo_notice, null);
  assert.equal(idx.total_expected_councils, 774);
  assert.equal(idx.published_council_count, 1);
  const jurs = readJson(path.join(out, "jurisdictions.json"));
  assert.equal(jurs.jurisdictions.length, 37);
  assert.equal(jurs.jurisdictions.find((j) => j.slug === "fct").expected_council_count, 6);
  const rel = idx.releases[0];
  assert.equal(rel.missing_expected_places.length, 773);
  const search = readJson(path.join(out, "search-index.json"));
  assert.equal(search.entries.filter((e) => e.kind === "council").length, 774);
  const absent = readJson(path.join(out, "places", "NG-FCT-C01.json"));
  assert.equal(absent.has_published_data, false);
  assert.equal(JSON.stringify(idx).includes("Demo data"), false);
  assert.equal(search.entries.some((e) => e.popular_rank !== undefined), true);
});

test("a council absent from every bundle stays on the missing list across all periods", (t) => {
  const out = build(t, {
    bundles: [makeBundleZip({ sharingMonth: "2026-06", revenueMonth: "2026-05" }), makeBundleZip({ sharingMonth: "2026-07", revenueMonth: "2026-06" })],
  });
  const idx = readJson(path.join(out, "index.json"));
  for (const rel of idx.releases) assert.equal(rel.missing_expected_places.includes("Brass"), true);
});

test("full 774-council coverage needs no partial declaration and leaves nothing missing", (t) => {
  const out = build(t, {
    bundles: [makeBundleZip({ allocOverrides: allRoster(), reconcilOverrides: { council_count: 774, jurisdiction_count: 37, council_vs_national_diff_ngn: "0" } })],
  });
  const idx = readJson(path.join(out, "index.json"));
  assert.equal(idx.releases[0].missing_expected_places.length, 0);
  assert.equal(idx.published_council_count, 774);
});

test("contradictory inputs are rejected: counts, periods, coverage, currency, totals", (t) => {
  const fails = (opts, re) => assert.throws(() => build(t, { bundles: [makeBundleZip(opts)] }), re);
  // QA reproduction: single row but council_count 774 / jurisdiction_count 37 / contradictory sharing_month.
  fails({ reconcilOverrides: { council_count: 774, jurisdiction_count: 37, sharing_month: "2026-03" } }, /contradicts manifest period/);
  fails({ reconcilOverrides: { council_count: 774, jurisdiction_count: 37 } }, /council_count 774 does not match 1/);
  fails({ reconcilOverrides: { jurisdiction_count: 37 } }, /jurisdiction_count 37/);
  fails({ reconcilOverrides: { revenue_month: "2026-01" } }, /revenue_month/);
  fails({ coverageOverride: null }, /without documented partial coverage/);
  fails({ coverageOverride: { partial: true, published_council_count: 5, reason: "x" } }, /without documented partial coverage/);
  fails({ reconcilOverrides: { currency: "USD" } }, /currency must be NGN/);
  fails({ allocOverrides: [defaultRow({ currency: "USD" })] }, /currency must be NGN/);
  fails({ reconcilOverrides: { council_sum_net_ngn: "1.00" } }, /council_sum_net_ngn/);
  fails({ reconcilOverrides: { national_published_net_ngn: "815705100.00", council_vs_national_diff_ngn: "0.5" } }, /published difference/);
  assert.throws(
    () => build(t, { bundles: [makeBundleZip({ allocOverrides: allRoster(), coverageOverride: { partial: true, published_council_count: 774, reason: "bogus" }, reconcilOverrides: { council_count: 774, jurisdiction_count: 37 } })] }),
    /partial coverage but all expected councils/
  );
});

test("documented differences from the national total are preserved, never forced to zero", (t) => {
  const out = build(t, { bundles: [makeBundleZip({ reconcilOverrides: { national_published_net_ngn: "815705099.289704", council_vs_national_diff_ngn: "0.048051" } })] });
  const idx = readJson(path.join(out, "index.json"));
  assert.equal(idx.releases[0].national_note.difference_ngn, "0.048051");
});

test("Admin v1 totals and signed differences are checked on a full national release", (t) => {
  const rows = allRoster((r) => ({ ...r, total_net_allocation_ngn: "100", net_statutory_ngn: "100" }));
  const release = (changes) => build(t, {
    bundles: [makeBundleZip({ allocOverrides: rows, reconcilOverrides: {
      council_sum_net_ngn: "77400.00",
      national_published_net_ngn: "77399",
      council_vs_national_diff_ngn: "+1.00",
      ...changes,
    } })],
  });
  assert.doesNotThrow(() => release({}));
  assert.doesNotThrow(() => release({ national_published_net_ngn: "77400.00000001", council_vs_national_diff_ngn: "-0.00000001" }));
  assert.throws(() => release({ council_sum_net_ngn: "1" }), /council_sum_net_ngn/);
  assert.throws(() => release({ council_sum_net_ngn: undefined }), /council_sum_net_ngn/);
  assert.throws(() => release({ national_published_net_ngn: null }), /national_published_net_ngn/);
  assert.throws(() => release({ council_vs_national_diff_ngn: "-1" }), /published difference/);
  assert.throws(() => release({ council_vs_national_diff_ngn: "0" }), /published difference/);
});

test("documented partial release can omit both national fields but cannot assert an unsupported gap", (t) => {
  const partial = (diff) => build(t, { bundles: [makeBundleZip({ reconcilOverrides: {
    national_published_net_ngn: null, council_vs_national_diff_ngn: diff,
  } })] });
  assert.doesNotThrow(() => partial(null));
  assert.throws(() => partial("1"), /national_published_net_ngn/);
});

test("a self-consistent subset cannot certify itself as the national roster", () => {
  const roster = makeTestRoster();
  roster.jurisdictions = roster.jurisdictions.slice(0, 2);
  roster.councils = roster.councils.slice(0, 14);
  roster.expected_councils = 14;
  roster.expected_jurisdictions = 2;
  assert.throws(() => validateCertifiedRoster(roster), /national roster/);
});

test("unknown place codes and identity mismatches are rejected against the certified roster", (t) => {
  assert.throws(() => build(t, { bundles: [makeBundleZip({ allocOverrides: [defaultRow({ place_code: "NG-NOWHERE-X" })] })] }), /not in the certified roster/);
  assert.throws(() => build(t, { bundles: [makeBundleZip({ allocOverrides: [defaultRow({ jurisdiction_name: "Teststate 01" })] })] }), /contradicts the certified roster/);
  assert.throws(() => build(t, { bundles: [makeBundleZip({ manifestOverrides: { roster: { version_code: "OTHER", display_name: "x", certified: true, expected_jurisdictions: 37, expected_councils: 774 } } })] }), /roster version/);
});

test("identical duplicate bundles are deduplicated; conflicting copies of one month and version are rejected", (t) => {
  const zip = makeBundleZip();
  const out = build(t, { bundles: [zip, zip] });
  assert.equal(readJson(path.join(out, "index.json")).releases.length, 1);
  const conflicting = makeBundleZip({ allocOverrides: [defaultRow({ total_net_allocation_ngn: "999.00" })] });
  assert.throws(() => build(t, { bundles: [zip, conflicting] }), /Conflicting bundles supplied for 2026-07 version 1/);
});

test("two versions of one month yield exact public corrections only when the figure changed", (t) => {
  const v1 = makeBundleZip({ releaseVersion: 1 });
  const v2 = makeBundleZip({
    releaseVersion: 2,
    manifestOverrides: { published_at: "2026-08-02" },
    allocOverrides: [defaultRow({ total_net_allocation_ngn: "820000000.00" })],
  });
  const out = build(t, { bundles: [v2, v1] });
  const place = readJson(path.join(out, "places", `${EKE}.json`));
  const rec = place.records.find((r) => r.sharing_month === "2026-07");
  assert.equal(rec.release_version, 2);
  assert.deepEqual(
    {
      previous_version: rec.correction.previous_version,
      current_version: rec.correction.current_version,
      previous_total_ngn: rec.correction.previous_total_ngn,
      revised_total_ngn: rec.correction.revised_total_ngn,
      effect_on_total_ngn: rec.correction.effect_on_total_ngn,
      changed_at: rec.correction.changed_at,
    },
    { previous_version: 1, current_version: 2, previous_total_ngn: "815705099.337755", revised_total_ngn: "820000000.00", effect_on_total_ngn: "4294900.662245", changed_at: "2026-08-02" }
  );
  assert.match(rec.correction.summary, /815,705,099\.337755.*820,000,000\.00/);
  assert.equal(place.pinned_versions["2026-07"][0].total_net_allocation_ngn, "815705099.337755");
  assert.equal(place.pinned_versions["2026-07"][0].release_version, 1);
  const log = readJson(path.join(out, "index.json")).corrections_log;
  assert.equal(log.length, 1);
  assert.equal(log[0].effect_text.startsWith("+"), true);

  // No revision date unless supplied.
  const noDate = build(t, { bundles: [v1, makeBundleZip({ releaseVersion: 2, allocOverrides: [defaultRow({ total_net_allocation_ngn: "820000000.00" })] })] });
  assert.equal(readJson(path.join(noDate, "places", `${EKE}.json`)).records[0].correction.changed_at, null);

  // Unchanged total (component-only revision) is not presented as a figure correction.
  const same = build(t, { bundles: [v1, makeBundleZip({ releaseVersion: 2, allocOverrides: [defaultRow({ vat_ngn: "310000001.00" })] })] });
  assert.equal(readJson(path.join(same, "places", `${EKE}.json`)).records[0].correction, null);
});

test("certified roster validation fails closed", () => {
  const ok = makeTestRoster();
  assert.doesNotThrow(() => validateCertifiedRoster(ok));
  assert.throws(() => validateCertifiedRoster({ ...ok, certified: false }), /not certified/);
  assert.throws(() => validateCertifiedRoster({ ...ok, is_demo: true }), /demo/);
  assert.throws(() => validateCertifiedRoster({ ...ok, councils: ok.councils.slice(1) }), /council count 773/);
  assert.throws(() => validateCertifiedRoster({ ...ok, councils: [ok.councils[0], ...ok.councils.slice(0, -1)] }), /duplicate place_code/);
  const badFct = makeTestRoster();
  badFct.jurisdictions.find((j) => j.slug === "fct").expected_council_count = 5;
  assert.throws(() => validateCertifiedRoster(badFct), /FCT must have/);
  assert.throws(() => build({ after() {} }, { bundles: [makeBundleZip()], roster: { ...ok, certified: false } }), /not certified/);
  assert.throws(() => buildPublicData({ mode: "production", bundles: ["x"], outDir: os.tmpdir() }), /no certified roster supplied|not found/);
});

test("reviewed source mapping supplies publisher, title and verified link keyed to document and version", (t) => {
  const good = [{ sharing_month: "2026-07", release_version: 1, document_sha256: "a".repeat(64), publisher: "Example Publisher", report_title: "Example July Schedule", public_url: "https://example.gov.ng/reports/july", verified: true }];
  const out = build(t, { bundles: [makeBundleZip()], sources: good });
  const place = readJson(path.join(out, "places", `${EKE}.json`));
  assert.equal(place.records[0].source.public_url, "https://example.gov.ng/reports/july");
  assert.equal(place.records[0].source.issuing_body, "Example Publisher");
  assert.match(place.records[0].source.reference_line, /Example July Schedule/);

  // Live production releases must fail closed when source map is missing or unmapped (no generic fallback)
  assert.throws(() => build(t, { bundles: [makeBundleZip()], sources: null }), /Reviewed source map.*required/);
  assert.throws(() => build(t, { bundles: [makeBundleZip()], sources: [] }), /Missing verified primary workbook source mapping/);

  // Demo behavior remains preserved without a source map
  const demoOut = workspace(t);
  buildPublicData({ mode: "demo_preview", outDir: demoOut });
  assert.equal(readJson(path.join(demoOut, "index.json")).is_demo, true);

  const bad = (patch, re) => assert.throws(() => build(t, { bundles: [makeBundleZip()], sources: [{ ...good[0], ...patch }] }), re);
  bad({ verified: false }, /verified/);
  bad({ public_url: null }, /verified primary workbook public_url/);
  bad({ public_url: "http://example.gov.ng/x" }, /plain https/);
  bad({ public_url: "https://drive.google.com/file/d/abc" }, /approved public publisher/);
  bad({ public_url: "https://logalab-admin.onrender.com/x" }, /approved public publisher/);
  bad({ publisher: "someone@example.com" }, /email/);
  bad({ document_sha256: "b".repeat(64) }, /document digest/);
});

function auditDist(t, { mode, files }) {
  const dir = workspace(t);
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), content);
  }
  return spawnSync("node", ["scripts/audit-dist.mjs", "--mode", mode, "--dist", dir], { cwd: ROOT, encoding: "utf8" });
}
const idxFile = (o) =>
  JSON.stringify({
    is_demo: false,
    demo_notice: null,
    publication_mode: "charts_tables",
    publication_policy: {
      mode: "charts_tables",
      charts_and_tables: true,
      branded_png: true,
      copy_links_and_citations: true,
      original_source_links: true,
      filtered_csv: false,
      bulk_exports: false,
    },
    checksums_path: null,
    releases: [],
    ...o,
  });

test("dist audit: approved corrections address passes, temporary personal and other emails and CNAME fail", (t) => {
  const base = { "data/index.json": idxFile({}) };
  const pass = auditDist(t, { mode: "production", files: { ...base, "index.html": "mailto:corrections@egberi.com" } });
  assert.equal(pass.status, 0, pass.stdout + pass.stderr);
  const oldTemp = auditDist(t, { mode: "production", files: { ...base, "index.html": "mailto:legacy-temp@gmail.com" } });
  assert.notEqual(oldTemp.status, 0);
  assert.match(oldTemp.stdout + oldTemp.stderr, /unapproved email/);
  const other = auditDist(t, { mode: "production", files: { ...base, "index.html": "someone.else@gmail.com" } });
  assert.notEqual(other.status, 0);
  assert.match(other.stdout + other.stderr, /unapproved email/);
  const cname = auditDist(t, { mode: "production", files: { ...base, CNAME: "logalab.egberi.com" } });
  assert.notEqual(cname.status, 0);
  assert.match(cname.stdout + cname.stderr, /CNAME/);
});

test("historical release metadata is independently preserved across versions with deliberately different metadata", (t) => {
  const shaV1 = "1".repeat(64);
  const shaV2 = "2".repeat(64);
  const shaV3 = "3".repeat(64);
  const v1 = makeBundleZip({
    sharingMonth: "2026-07",
    revenueMonth: "2026-05",
    releaseVersion: 1,
    documentSha: shaV1,
    manifestOverrides: {
      published_at: "2026-07-10T09:00:00Z",
      limitations: ["Original v1 provisional table limitation", "Single-council test fixture v1"],
    },
    reconcilOverrides: {
      national_published_net_ngn: "815705099.214299",
      council_vs_national_diff_ngn: "0.123456",
    },
    allocOverrides: [defaultRow({ total_net_allocation_ngn: "815705099.337755" })],
  });
  const v2 = makeBundleZip({
    sharingMonth: "2026-07",
    revenueMonth: "2026-06",
    releaseVersion: 2,
    documentSha: shaV2,
    manifestOverrides: {
      published_at: "2026-07-18T14:30:00Z",
      limitations: ["Revised v2 reconciliation adjustment"],
    },
    reconcilOverrides: {
      national_published_net_ngn: "820000000.00",
      council_vs_national_diff_ngn: "0",
    },
    allocOverrides: [defaultRow({ total_net_allocation_ngn: "820000000.00" })],
  });
  const v3 = makeBundleZip({
    sharingMonth: "2026-07",
    revenueMonth: "2026-06",
    releaseVersion: 3,
    documentSha: shaV3,
    manifestOverrides: {
      published_at: "2026-07-25T16:45:00Z",
      limitations: ["Final v3 audited settlement schedule"],
    },
    reconcilOverrides: {
      national_published_net_ngn: "821000000.05",
      council_vs_national_diff_ngn: "-0.05",
    },
    allocOverrides: [defaultRow({ total_net_allocation_ngn: "821000000.00" })],
  });

  const sources = [
    {
      sharing_month: "2026-07",
      release_version: 1,
      role: "primary_workbook",
      document_sha256: shaV1,
      publisher: "Original NBS Release Office",
      report_title: "FAAC July 2026 Original Release (v1)",
      zip_member: "FAAC_July_2026_v1.xlsx",
      public_url: "https://nigerianstat.gov.ng/resource/faac-2026-07-v1.zip",
      verified: true,
    },
    {
      sharing_month: "2026-07",
      release_version: 2,
      role: "primary_workbook",
      document_sha256: shaV2,
      publisher: "Revised OAGF Reconciliation Desk",
      report_title: "FAAC July 2026 Revised Release (v2)",
      zip_member: "FAAC_July_2026_v2.xlsx",
      public_url: "https://nigerianstat.gov.ng/resource/faac-2026-07-v2.zip",
      verified: true,
    },
    {
      sharing_month: "2026-07",
      release_version: 3,
      role: "primary_workbook",
      document_sha256: shaV3,
      publisher: "Final FAAC Settlement Office",
      report_title: "FAAC July 2026 Final Release (v3)",
      zip_member: "FAAC_July_2026_v3.xlsx",
      public_url: "https://nigerianstat.gov.ng/resource/faac-2026-07-v3.zip",
      verified: true,
    },
  ];

  const out = build(t, { bundles: [v3, v1, v2], sources });
  const place = readJson(path.join(out, "places", `${EKE}.json`));
  const cur = place.records.find((r) => r.sharing_month === "2026-07");
  const pinned = place.pinned_versions["2026-07"];
  assert.equal(pinned.length, 2);
  const p1 = pinned.find((r) => r.release_version === 1);
  const p2 = pinned.find((r) => r.release_version === 2);

  // Version 1 keeps ALL of its own original metadata — nothing overwritten by v2 or v3!
  assert.equal(p1.revenue_month, "2026-05");
  assert.equal(p1.sharing_month, "2026-07");
  assert.equal(p1.published_at, "2026-07-10T09:00:00Z");
  assert.equal(p1.time_basis.published_at, "2026-07-10T09:00:00Z");
  assert.equal(p1.time_basis.revenue_month, "2026-05");
  assert.equal(p1.source.issuing_body, "Original NBS Release Office");
  assert.equal(p1.source.report_title, "FAAC July 2026 Original Release (v1)");
  assert.equal(p1.source.public_url, "https://nigerianstat.gov.ng/resource/faac-2026-07-v1.zip");
  assert.equal(p1.source.zip_member, "FAAC_July_2026_v1.xlsx");
  assert.equal(p1.national_note.difference_ngn, "0.123456");
  assert.equal(p1.limitations.includes("Original v1 provisional table limitation"), true);
  assert.equal(p1.limitations.includes("Single-council test fixture v1"), true);
  assert.equal(p1.limitations.some((l) => /0\.123456/.test(l)), true);
  assert.equal(p1.limitations.includes("Revised v2 reconciliation adjustment"), false);
  assert.equal(p1.correction, null);
  assert.equal(p1.superseded_by.latest_version, 3);
  assert.equal(p1.superseded_by.latest_published_at, "2026-07-25T16:45:00Z");

  // Version 2 keeps its own metadata AND its own v1 -> v2 correction while pointing to superseding v3!
  assert.equal(p2.revenue_month, "2026-06");
  assert.equal(p2.published_at, "2026-07-18T14:30:00Z");
  assert.equal(p2.source.issuing_body, "Revised OAGF Reconciliation Desk");
  assert.equal(p2.source.report_title, "FAAC July 2026 Revised Release (v2)");
  assert.equal(p2.national_note, null);
  assert.equal(p2.limitations.includes("Revised v2 reconciliation adjustment"), true);
  assert.equal(p2.limitations.includes("Original v1 provisional table limitation"), false);
  assert.equal(p2.limitations.some((l) => /0\.123456/.test(l)), false);
  assert.equal(p2.correction.previous_version, 1);
  assert.equal(p2.correction.current_version, 2);
  assert.equal(p2.correction.changed_at, "2026-07-18T14:30:00Z");
  assert.equal(p2.superseded_by.latest_version, 3);

  // Version 3 (current) has its own metadata AND its v2 -> v3 correction!
  assert.equal(cur.release_version, 3);
  assert.equal(cur.published_at, "2026-07-25T16:45:00Z");
  assert.equal(cur.source.issuing_body, "Final FAAC Settlement Office");
  assert.equal(cur.national_note.difference_ngn, "-0.05");
  assert.equal(cur.limitations.includes("Final v3 audited settlement schedule"), true);
  assert.equal(cur.limitations.includes("Original v1 provisional table limitation"), false);
  assert.equal(cur.limitations.some((l) => /0\.05/.test(l)), true);
  assert.equal(cur.correction.previous_version, 2);
  assert.equal(cur.correction.current_version, 3);
  assert.equal(cur.superseded_by, null);

  // index.json exposes historical_versions with each version's own preserved metadata
  const idx = readJson(path.join(out, "index.json"));
  assert.equal(idx.releases[0].historical_versions.length, 2);
  assert.equal(idx.releases[0].historical_versions[0].release_version, 1);
  assert.equal(idx.releases[0].historical_versions[0].revenue_month, "2026-05");
  assert.equal(idx.releases[0].historical_versions[0].published_at, "2026-07-10T09:00:00Z");
  assert.equal(idx.releases[0].historical_versions[0].issuing_body, "Original NBS Release Office");
});

test("dist audit: demo label is mandatory in demo builds and forbidden in production builds", (t) => {
  const noLabel = auditDist(t, { mode: "demo_preview", files: { "data/index.json": idxFile({ is_demo: true, demo_notice: null }) } });
  assert.notEqual(noLabel.status, 0);
  assert.match(noLabel.stdout + noLabel.stderr, /missing its demo label/);
  const demoOk = auditDist(t, { mode: "demo_preview", files: { "data/index.json": idxFile({ is_demo: true, demo_notice: "Demo data · Illustrative figures" }) } });
  assert.equal(demoOk.status, 0, demoOk.stdout + demoOk.stderr);
  const leaked = auditDist(t, { mode: "production", files: { "data/index.json": idxFile({}), "a.js": "Demo data · Illustrative figures" } });
  assert.notEqual(leaked.status, 0);
});

test("public repository workflows stay strictly limited to demo preview and synthetic CI (no genuine staging/production uploads)", () => {
  const wfDir = path.join(ROOT, ".github", "workflows");
  const wfFiles = fs.readdirSync(wfDir).sort();
  assert.deepEqual(wfFiles, ["ci.yml", "preview-pages.yml"]);
  for (const name of wfFiles) {
    const content = fs.readFileSync(path.join(wfDir, name), "utf8");
    assert.equal(/RELEASE_INPUTS_TOKEN|RELEASE_INPUTS_REPO|actions\/upload-artifact/i.test(content), false, name);
  }
  const ignore = fs.readFileSync(path.join(ROOT, ".gitignore"), "utf8");
  for (const needle of ["_private_inputs/", "*.zip", "dist/", "public/data/"]) assert.equal(ignore.includes(needle), true, needle);
  const preview = fs.readFileSync(path.join(ROOT, ".github/workflows/preview-pages.yml"), "utf8");
  const previewCode = preview.split("\n").filter((l) => !l.trim().startsWith("#")).join("\n");
  assert.match(previewCode, /LOGALAB_BUILD_MODE:\s*demo_preview/);
  assert.match(previewCode, /test ! -e dist\/CNAME/);
  assert.equal(/egberi\.com/.test(previewCode), false);
  assert.equal(/cname\s*:/i.test(previewCode), false);
});
