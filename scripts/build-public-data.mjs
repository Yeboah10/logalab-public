/**
 * Precompute sanitized static JSON & CSV assets into public/data/.
 *
 * Modes:
 *   --mode demo_preview : reads fixtures/demo/demo_dataset.json and stamps "Demo data · Illustrative figures".
 *   --mode production   : consumes verified private logalab_public_release_v1 ZIP bundles via --bundles <dir|zip...>.
 *                         FAILS CLOSED if bundles are missing, invalid, demo, or uncertified.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  allowlistAllocationRecord,
  canonicalizeJurisdictionSlug,
  serializePublicCsv,
  serializePublicJson,
} from "./pipeline/allowlist.mjs";
import { computeMoM, formatExactNaira, sumDecimals } from "./pipeline/decimal.mjs";
import { verifyAndIngestBundleFile } from "./pipeline/ingest-bundle.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const OUT_DIR = path.join(ROOT, "public", "data");
const DEMO_NOTICE = "Demo data · Illustrative figures";

function parseArgs(argv) {
  const args = { mode: process.env.LOGALAB_BUILD_MODE || "", bundles: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--mode" && argv[i + 1]) {
      args.mode = argv[i + 1];
      i += 1;
    } else if (token === "--bundles" && argv[i + 1]) {
      args.bundles.push(argv[i + 1]);
      i += 1;
    }
  }
  return args;
}

function sha256Hex(content) {
  return crypto.createHash("sha256").update(content).digest("hex");
}

function writeJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

function prevMonth(ym) {
  const [yStr, mStr] = ym.split("-");
  let y = Number(yStr);
  let m = Number(mStr) - 1;
  if (m === 0) {
    m = 12;
    y -= 1;
  }
  return `${y}-${String(m).padStart(2, "0")}`;
}

function loadDemoSource() {
  const fixturePath = path.join(ROOT, "fixtures", "demo", "demo_dataset.json");
  const raw = JSON.parse(fs.readFileSync(fixturePath, "utf8"));
  if (raw.is_demo !== true) {
    throw new Error("Demo fixture must explicitly set is_demo: true");
  }
  const councilsByCode = new Map(raw.councils.map((c) => [c.place_code, c]));
  const schedules = raw.schedules.map((sched) => {
    const rows = sched.rows.map((r) => {
      const meta = councilsByCode.get(r.place_code);
      if (!meta) throw new Error(`Demo schedule references unknown place_code ${r.place_code}`);
      const allowlisted = allowlistAllocationRecord(
        {
          ...r,
          jurisdiction_name: meta.jurisdiction_name,
          canonical_council_name: meta.canonical_council_name,
        },
        {
          sharingMonth: sched.sharing_month,
          revenueMonth: sched.revenue_month,
          releaseVersion: sched.release_version,
          issuingBody: sched.issuing_body,
          reportTitle: sched.report_title,
          publicUrl: sched.public_url,
          docFilename: null,
          docSha256: null,
        }
      );
      return {
        ...allowlisted,
        correction: r.correction || null,
        prior_versions: (r.prior_versions || []).map((pv) =>
          allowlistAllocationRecord(
            {
              ...pv,
              place_code: r.place_code,
              jurisdiction_name: meta.jurisdiction_name,
              canonical_council_name: meta.canonical_council_name,
            },
            {
              sharingMonth: sched.sharing_month,
              revenueMonth: sched.revenue_month,
              releaseVersion: pv.release_version,
              issuingBody: sched.issuing_body,
              reportTitle: sched.report_title,
              publicUrl: sched.public_url,
              docFilename: null,
              docSha256: null,
            }
          )
        ),
      };
    });
    return {
      sharingMonth: sched.sharing_month,
      revenueMonth: sched.revenue_month,
      releaseVersion: sched.release_version,
      issuingBody: sched.issuing_body,
      reportTitle: sched.report_title,
      publicUrl: sched.public_url,
      limitations: sched.limitations || [],
      correctionSummary: sched.correction_summary || null,
      nationalNote: sched.national_note || null,
      rows,
    };
  });

  return {
    isDemo: true,
    demoNotice: DEMO_NOTICE,
    rosterCertified: false,
    rosterLabel: raw.roster_label,
    jurisdictionsMeta: raw.jurisdictions,
    allCouncilsMeta: raw.councils,
    schedules,
    featuredPlaceCode: "NG-BAYELSA-EKEREMOR",
    defaultComparePair: ["NG-BAYELSA-EKEREMOR", "NG-DELTA-BURUTU"],
  };
}

function resolveBundlePaths(inputs) {
  const files = [];
  for (const input of inputs) {
    const abs = path.resolve(input);
    if (!fs.existsSync(abs)) {
      throw new Error(`Bundle path not found: ${abs}`);
    }
    const stat = fs.statSync(abs);
    if (stat.isDirectory()) {
      for (const name of fs.readdirSync(abs).sort()) {
        if (name.toLowerCase().endsWith(".zip")) {
          files.push(path.join(abs, name));
        }
      }
    } else {
      files.push(abs);
    }
  }
  return files;
}

function loadProductionSource(bundleInputs) {
  if (!bundleInputs.length) {
    throw new Error(
      "Production build failed closed: no verified logalab_public_release_v1 bundle path supplied (--bundles)."
    );
  }
  const bundleFiles = resolveBundlePaths(bundleInputs);
  if (!bundleFiles.length) {
    throw new Error("Production build failed closed: supplied bundle directory contains zero .zip files.");
  }

  const ingested = bundleFiles.map((fp) => verifyAndIngestBundleFile(fp));
  // Group by sharing_month, picking latest version as current and retaining older versions as pinned history.
  const byMonth = new Map();
  for (const bundle of ingested) {
    if (!byMonth.has(bundle.sharingMonth)) byMonth.set(bundle.sharingMonth, []);
    byMonth.get(bundle.sharingMonth).push(bundle);
  }

  const demoJurs = JSON.parse(
    fs.readFileSync(path.join(ROOT, "fixtures", "demo", "demo_dataset.json"), "utf8")
  ).jurisdictions;

  const councilsMap = new Map();
  const schedules = [];
  let rosterLabel = "Certified 774-council roster";
  for (const [, versions] of [...byMonth.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    versions.sort((a, b) => a.releaseVersion - b.releaseVersion);
    const latest = versions[versions.length - 1];
    rosterLabel = latest.rosterLabel;
    const priorVersions = versions.slice(0, -1);

    const rows = latest.rows.map((row) => {
      councilsMap.set(row.place_code, {
        place_code: row.place_code,
        canonical_council_name: row.canonical_council_name,
        jurisdiction_slug: row.jurisdiction_slug,
        jurisdiction_name: row.jurisdiction_name,
        council_type: row.council_type,
      });
      const older = priorVersions
        .map((pv) => pv.rows.find((pr) => pr.place_code === row.place_code))
        .filter(Boolean);
      return { ...row, correction: null, prior_versions: older };
    });

    schedules.push({
      sharingMonth: latest.sharingMonth,
      revenueMonth: latest.revenueMonth,
      releaseVersion: latest.releaseVersion,
      issuingBody: latest.issuingBody,
      reportTitle: latest.reportTitle,
      publicUrl: latest.publicUrl,
      limitations: latest.nationalNote ? [latest.nationalNote.summary] : [],
      correctionSummary: priorVersions.length > 0 ? `Updated to release v${latest.releaseVersion}.` : null,
      nationalNote: latest.nationalNote,
      rows,
    });
  }

  const allCouncils = [...councilsMap.values()];
  const firstPlace = allCouncils[0]?.place_code || null;
  const secondPlace = allCouncils[1]?.place_code || null;

  return {
    isDemo: false,
    demoNotice: null,
    rosterCertified: true,
    rosterLabel,
    jurisdictionsMeta: demoJurs,
    allCouncilsMeta: allCouncils,
    schedules,
    featuredPlaceCode: firstPlace,
    defaultComparePair: firstPlace && secondPlace ? [firstPlace, secondPlace] : null,
  };
}

export function buildPublicData({ mode, bundles = [], outDir = OUT_DIR }) {
  if (mode !== "demo_preview" && mode !== "production") {
    throw new Error(`Invalid build mode "${mode}". Expected "demo_preview" or "production".`);
  }

  const src = mode === "demo_preview" ? loadDemoSource() : loadProductionSource(bundles);
  if (mode === "production" && src.isDemo) {
    throw new Error("Production build failed closed: demo data cannot be emitted in production mode.");
  }

  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(outDir, "places"), { recursive: true });
  fs.mkdirSync(path.join(outDir, "months"), { recursive: true });
  fs.mkdirSync(path.join(outDir, "downloads"), { recursive: true });

  const sortedSchedules = [...src.schedules].sort((a, b) => a.sharingMonth.localeCompare(b.sharingMonth));
  const availableMonths = sortedSchedules.map((s) => s.sharingMonth);
  const latestSharingMonth = availableMonths[availableMonths.length - 1] || null;
  const totalExpectedCouncils = src.jurisdictionsMeta.reduce((acc, j) => acc + j.expected_council_count, 0);

  const checksums = {};
  const releases = [];
  const correctionsLog = [];
  const recordsByPlace = new Map();
  const pinnedByPlace = new Map();

  for (const sched of sortedSchedules) {
    const filePrefix = `${src.isDemo ? "demo" : "faac"}_${sched.sharingMonth}_v${sched.releaseVersion}`;
    const csvName = `${filePrefix}.csv`;
    const jsonName = `${filePrefix}.json`;

    const csvText = serializePublicCsv(sched.rows, {
      isDemo: src.isDemo,
      demoNotice: src.demoNotice,
      sharingMonth: sched.sharingMonth,
      revenueMonth: sched.revenueMonth,
      releaseVersion: sched.releaseVersion,
    });
    const jsonText = serializePublicJson(sched.rows, {
      isDemo: src.isDemo,
      demoNotice: src.demoNotice,
      sharingMonth: sched.sharingMonth,
      revenueMonth: sched.revenueMonth,
      releaseVersion: sched.releaseVersion,
      issuingBody: sched.issuingBody,
      reportTitle: sched.reportTitle,
      nationalNote: sched.nationalNote,
    });

    const csvPath = path.join(outDir, "downloads", csvName);
    const jsonPath = path.join(outDir, "downloads", jsonName);
    fs.writeFileSync(csvPath, csvText, "utf8");
    fs.writeFileSync(jsonPath, jsonText, "utf8");

    const csvSha = sha256Hex(csvText);
    const jsonSha = sha256Hex(jsonText);
    checksums[csvName] = { sha256: csvSha, bytes: Buffer.byteLength(csvText, "utf8") };
    checksums[jsonName] = { sha256: jsonSha, bytes: Buffer.byteLength(jsonText, "utf8") };

    const nameCounts = new Map();
    for (const c of src.allCouncilsMeta) {
      nameCounts.set(c.canonical_council_name, (nameCounts.get(c.canonical_council_name) || 0) + 1);
    }
    const formatCouncilLabel = (c) =>
      nameCounts.get(c.canonical_council_name) > 1
        ? `${c.canonical_council_name} (${c.jurisdiction_name})`
        : c.canonical_council_name;
    const coveredCodes = new Set(sched.rows.map((r) => r.place_code));
    const missingExpected = src.allCouncilsMeta
      .filter((c) => !coveredCodes.has(c.place_code))
      .map(formatCouncilLabel);

    releases.push({
      id: `${sched.sharingMonth}-v${sched.releaseVersion}`,
      sharing_month: sched.sharingMonth,
      revenue_month: sched.revenueMonth,
      release_version: sched.releaseVersion,
      issuing_body: sched.issuingBody,
      report_title: sched.reportTitle,
      public_url: sched.publicUrl,
      places_covered_count: sched.rows.length,
      places_covered_codes: sched.rows.map((r) => r.place_code),
      places_covered_names: sched.rows.map(formatCouncilLabel),
      missing_expected_places: missingExpected,
      limitations: sched.limitations,
      correction_summary: sched.correctionSummary,
      national_note: sched.nationalNote,
      csv_download_path: `downloads/${csvName}`,
      csv_sha256: csvSha,
      json_download_path: `downloads/${jsonName}`,
      json_sha256: jsonSha,
    });

    writeJson(path.join(outDir, "months", `${sched.sharingMonth}.json`), {
      is_demo: src.isDemo,
      demo_notice: src.demoNotice,
      sharing_month: sched.sharingMonth,
      revenue_month: sched.revenueMonth,
      release_version: sched.releaseVersion,
      issuing_body: sched.issuingBody,
      report_title: sched.reportTitle,
      national_note: sched.nationalNote,
      council_count: sched.rows.length,
      csv_download_path: `downloads/${csvName}`,
      csv_sha256: csvSha,
      json_download_path: `downloads/${jsonName}`,
      json_sha256: jsonSha,
      rows: sched.rows.map(({ correction: _c, prior_versions: _p, ...clean }) => clean),
    });

    for (const row of sched.rows) {
      const priorList = row.prior_versions || [];
      const versionNums = [...new Set([...priorList.map((pv) => pv.release_version), row.release_version])].sort(
        (a, b) => a - b
      );
      const currentRec = {
        sharing_month: sched.sharingMonth,
        revenue_month: sched.revenueMonth,
        release_version: row.release_version,
        available_versions: versionNums,
        is_current_version: true,
        total_net_allocation_ngn: row.total_net_allocation_ngn,
        components: row.components,
        source: row.source,
        correction: row.correction || null,
        national_note: sched.nationalNote,
        status: row.correction ? "corrected" : "published",
        withdrawn_note: null,
      };
      if (!recordsByPlace.has(row.place_code)) recordsByPlace.set(row.place_code, []);
      recordsByPlace.get(row.place_code).push(currentRec);

      if (priorList.length > 0) {
        if (!pinnedByPlace.has(row.place_code)) pinnedByPlace.set(row.place_code, {});
        pinnedByPlace.get(row.place_code)[sched.sharingMonth] = priorList.map((pv) => ({
          sharing_month: sched.sharingMonth,
          revenue_month: sched.revenueMonth,
          release_version: pv.release_version,
          available_versions: versionNums,
          is_current_version: false,
          total_net_allocation_ngn: pv.total_net_allocation_ngn,
          components: pv.components,
          source: pv.source,
          correction: row.correction || null,
          national_note: sched.nationalNote,
          status: "published",
          withdrawn_note: null,
        }));
      }

      if (row.correction) {
        correctionsLog.push({
          sharing_month: sched.sharingMonth,
          place_code: row.place_code,
          place_label: `${row.canonical_council_name}, ${row.jurisdiction_name}`,
          version: row.correction.current_version,
          changed_at: row.correction.changed_at,
          summary: row.correction.summary,
          effect_text: row.correction.effect_on_total_ngn
            ? `${row.correction.effect_on_total_ngn.startsWith("-") ? "" : "+"}${formatExactNaira(row.correction.effect_on_total_ngn, 2)}${row.correction.effect_percent_text ? ` (${row.correction.effect_percent_text})` : ""}`
            : null,
        });
      }
    }
  }

  writeJson(path.join(outDir, "downloads", "checksums.json"), {
    is_demo: src.isDemo,
    demo_notice: src.demoNotice,
    algorithm: "SHA-256",
    generated_for_contract: "logalab_public_web_v1",
    files: checksums,
  });

  // Per-place histories
  const publishedPlaceCodes = new Set();
  for (const council of src.allCouncilsMeta) {
    const recs = (recordsByPlace.get(council.place_code) || []).sort((a, b) =>
      a.sharing_month.localeCompare(b.sharing_month)
    );
    const hasPublished = recs.length > 0;
    if (hasPublished) publishedPlaceCodes.add(council.place_code);
    const jurSlug = canonicalizeJurisdictionSlug(council.jurisdiction_name);
    const councilType = jurSlug === "fct" ? "area_council" : "lga";
    writeJson(path.join(outDir, "places", `${council.place_code}.json`), {
      is_demo: src.isDemo,
      demo_notice: src.demoNotice,
      place_code: council.place_code,
      canonical_council_name: council.canonical_council_name,
      jurisdiction_slug: jurSlug,
      jurisdiction_name: council.jurisdiction_name,
      jurisdiction_type: jurSlug === "fct" ? "fct" : "state",
      council_type: councilType,
      council_type_label: councilType === "area_council" ? "Area council" : "Local government area",
      has_published_data: hasPublished,
      latest_sharing_month: hasPublished ? recs[recs.length - 1].sharing_month : null,
      all_sharing_months: availableMonths,
      records: recs,
      pinned_versions: pinnedByPlace.get(council.place_code) || {},
    });
  }

  // Jurisdictions directory + exact subtotal calculations with strict partial/membership MoM suppression
  const jurisdictions = src.jurisdictionsMeta.map((jur) => {
    const isFct = jur.jurisdiction_type === "fct";
    const jurCouncils = src.allCouncilsMeta
      .filter((c) => canonicalizeJurisdictionSlug(c.jurisdiction_name) === jur.slug)
      .sort((a, b) => a.canonical_council_name.localeCompare(b.canonical_council_name));

    const councilEntries = jurCouncils.map((c) => {
      const recs = recordsByPlace.get(c.place_code) || [];
      const monthlyTotals = {};
      const monthlyRevenue = {};
      for (const m of availableMonths) {
        const hit = recs.find((r) => r.sharing_month === m);
        monthlyTotals[m] = hit ? hit.total_net_allocation_ngn : null;
        if (hit) monthlyRevenue[m] = hit.revenue_month;
      }
      const latest = recs.length > 0 ? recs[recs.length - 1] : null;
      return {
        place_code: c.place_code,
        canonical_council_name: c.canonical_council_name,
        council_type: isFct ? "area_council" : "lga",
        council_type_label: isFct ? "Area council" : "Local government area",
        has_published_data: recs.length > 0,
        latest_sharing_month: latest ? latest.sharing_month : null,
        latest_net_allocation_ngn: latest ? latest.total_net_allocation_ngn : null,
        monthly_totals: monthlyTotals,
        monthly_revenue: monthlyRevenue,
      };
    });

    const subtotalsByMonth = {};
    for (const m of availableMonths) {
      const sched = sortedSchedules.find((s) => s.sharingMonth === m);
      const mRows = (sched?.rows || []).filter((r) => r.jurisdiction_slug === jur.slug);
      const count = mRows.length;
      const isPartial = count > 0 && count < jur.expected_council_count;
      const totalNgn = count > 0 ? sumDecimals(mRows.map((r) => r.total_net_allocation_ngn)) : null;

      let prevComparable = null;
      let momSuppressedReason = null;
      let momDelta = null;
      let momPct = null;

      if (count > 0) {
        if (isPartial) {
          momSuppressedReason = `Partial coverage (${count} of ${jur.expected_council_count} councils published), so monthly comparison is suppressed.`;
        } else {
          const pm = prevMonth(m);
          const pSched = sortedSchedules.find((s) => s.sharingMonth === pm);
          const pRows = (pSched?.rows || []).filter((r) => r.jurisdiction_slug === jur.slug);
          const curCodes = mRows.map((r) => r.place_code).sort().join(",");
          const prevCodes = pRows.map((r) => r.place_code).sort().join(",");
          if (pRows.length === 0) {
            momSuppressedReason = `Previous sharing month (${pm}) is unavailable.`;
          } else if (curCodes !== prevCodes) {
            momSuppressedReason = "Council membership changed between periods, so monthly comparison is suppressed.";
          } else {
            const pTotal = sumDecimals(pRows.map((r) => r.total_net_allocation_ngn));
            const res = computeMoM(totalNgn, pTotal);
            if (res.available) {
              prevComparable = pm;
              momDelta = res.delta_ngn;
              momPct = res.percent_text;
            } else {
              momSuppressedReason = "Previous month total is ₦0, so percentage change is suppressed.";
            }
          }
        }
      }

      subtotalsByMonth[m] = {
        sharing_month: m,
        revenue_month: sched?.revenueMonth || null,
        published_council_count: count,
        expected_council_count: jur.expected_council_count,
        is_partial: isPartial,
        total_allocated_ngn: totalNgn,
        previous_comparable_month: prevComparable,
        mom_suppressed_reason: momSuppressedReason,
        mom_delta_ngn: momDelta,
        mom_percent_text: momPct,
      };
    }

    return {
      slug: jur.slug,
      name: jur.name,
      jurisdiction_type: jur.jurisdiction_type,
      expected_council_count: jur.expected_council_count,
      council_term: isFct ? "Area council" : "LGA",
      council_term_plural: isFct ? "area councils" : "local government areas",
      is_demo_subset: src.isDemo,
      roster_certified: src.rosterCertified,
      councils: councilEntries,
      subtotals_by_month: subtotalsByMonth,
    };
  });

  writeJson(path.join(outDir, "jurisdictions.json"), {
    is_demo: src.isDemo,
    demo_notice: src.demoNotice,
    roster_certified: src.rosterCertified,
    roster_label: src.rosterLabel,
    total_expected_councils: totalExpectedCouncils,
    available_months: availableMonths,
    latest_sharing_month: latestSharingMonth,
    jurisdictions,
  });

  // Search index (canonical names only — ZERO printed_council_name)
  const searchEntries = [
    ...jurisdictions.map((j) => {
      const hasAny = j.councils.some((c) => c.has_published_data);
      return {
        kind: "jurisdiction",
        id: j.slug,
        name: j.name,
        jurisdiction_slug: j.slug,
        jurisdiction_name: j.name,
        jurisdiction_type: j.jurisdiction_type,
        type_label: j.jurisdiction_type === "fct" ? "FCT · 6 area councils" : `State · ${j.expected_council_count} LGAs`,
        has_published_data: hasAny,
        latest_sharing_month: hasAny ? latestSharingMonth : null,
        latest_net_allocation_ngn: null,
      };
    }),
    ...src.allCouncilsMeta.map((c) => {
      const recs = recordsByPlace.get(c.place_code) || [];
      const latest = recs.length > 0 ? recs[recs.length - 1] : null;
      const slug = canonicalizeJurisdictionSlug(c.jurisdiction_name);
      const isFct = slug === "fct";
      return {
        kind: "council",
        id: c.place_code,
        name: c.canonical_council_name,
        jurisdiction_slug: slug,
        jurisdiction_name: c.jurisdiction_name,
        jurisdiction_type: isFct ? "fct" : "state",
        type_label: isFct ? "Area council" : "Local government area",
        has_published_data: recs.length > 0,
        latest_sharing_month: latest ? latest.sharing_month : null,
        latest_net_allocation_ngn: latest ? latest.total_net_allocation_ngn : null,
      };
    }),
  ];

  writeJson(path.join(outDir, "search-index.json"), {
    is_demo: src.isDemo,
    demo_notice: src.demoNotice,
    entries: searchEntries,
  });

  writeJson(path.join(outDir, "index.json"), {
    contract_version: "logalab_public_web_v1",
    build_mode: mode,
    is_demo: src.isDemo,
    demo_notice: src.demoNotice,
    generated_at: new Date().toISOString(),
    roster_certified: src.rosterCertified,
    roster_label: src.rosterLabel,
    total_expected_councils: totalExpectedCouncils,
    published_council_count: publishedPlaceCodes.size,
    latest_sharing_month: latestSharingMonth,
    available_months: [...availableMonths].reverse(),
    featured_place_code: src.featuredPlaceCode,
    default_compare_pair: src.defaultComparePair,
    releases: [...releases].reverse(),
    corrections_log: [...correctionsLog].reverse(),
    checksums_path: "downloads/checksums.json",
  });

  console.log(
    `[build-public-data] mode=${mode} is_demo=${src.isDemo} months=${availableMonths.length} councils=${publishedPlaceCodes.size}/${src.allCouncilsMeta.length} total_expected=${totalExpectedCouncils}`
  );
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = parseArgs(process.argv.slice(2));
  try {
    buildPublicData(args);
  } catch (err) {
    console.error(`[build-public-data] ERROR: ${err.message}`);
    process.exit(1);
  }
}
