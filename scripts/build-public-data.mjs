/**
 * Precompute sanitized static JSON & CSV assets into public/data/.
 *
 * Modes:
 *   --mode demo_preview : reads fixtures/demo/demo_dataset.json and stamps "Demo data · Illustrative figures".
 *   --mode production   : consumes verified private logalab_public_release_v1 ZIP bundles via --bundles <dir|zip...>.
 *                         Validates FULL national 37-jurisdiction / 774-council inputs BEFORE applying the
 *                         approved public publication scope (default: bayelsa_pilot_120m -> 8 Bayelsa LGAs x
 *                         rolling 120 months = 960 max observations; legacy bayelsa_pilot_12m & national_774 supported).
 *                         FAILS CLOSED on missing, invalid, demo, uncertified, or unmapped inputs.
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
import { computeMoM, formatExactNaira, subDecimal, sumDecimals } from "./pipeline/decimal.mjs";
import { verifyAndIngestBundleFile } from "./pipeline/ingest-bundle.mjs";
import { resolvePublicationPolicy } from "./pipeline/publication-policy.mjs";
import { applyPublicationScope, resolvePublicationScope } from "./pipeline/publication-scope.mjs";
import { loadCertifiedRoster } from "./pipeline/roster.mjs";
import { loadSourceMap } from "./pipeline/source-map.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const OUT_DIR = path.join(ROOT, "public", "data");
const DEMO_NOTICE = "Demo data · Illustrative figures";
const DEMO_FIXED_TIMESTAMP = "2026-07-18T00:00:00.000Z";
const ISO_UTC_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;

function parseArgs(argv) {
  const args = {
    mode: process.env.LOGALAB_BUILD_MODE || "",
    publicationMode: process.env.LOGALAB_PUBLICATION_MODE || "",
    publicationScope: process.env.LOGALAB_PUBLICATION_SCOPE || "",
    bundles: [],
    rosterPath: null,
    sourcesPath: null,
    releaseTimestamp: process.env.LOGALAB_RELEASE_TIMESTAMP || null,
    requireReleaseTimestamp: false,
    expectedZipMembersByPath: null,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--mode" && argv[i + 1]) {
      args.mode = argv[i + 1];
      i += 1;
    } else if (token === "--publication-mode" && argv[i + 1]) {
      args.publicationMode = argv[i + 1];
      i += 1;
    } else if (token === "--publication-scope" && argv[i + 1]) {
      args.publicationScope = argv[i + 1];
      i += 1;
    } else if (token === "--roster" && argv[i + 1]) {
      args.rosterPath = argv[i + 1];
      i += 1;
    } else if (token === "--sources" && argv[i + 1]) {
      args.sourcesPath = argv[i + 1];
      i += 1;
    } else if (token === "--release-timestamp" && argv[i + 1]) {
      args.releaseTimestamp = argv[i + 1];
      i += 1;
    } else if (token === "--require-release-timestamp") {
      args.requireReleaseTimestamp = true;
    } else if (token === "--zip-members-json" && argv[i + 1]) {
      args.expectedZipMembersByPath = JSON.parse(argv[i + 1]);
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

function buildVersionLimitations(bundle, expectedNationalCouncils) {
  const out = [];
  if (bundle.nationalNote?.summary) out.push(bundle.nationalNote.summary);
  if (bundle.coverage?.partial) {
    out.push(
      `Partial coverage: ${bundle.coverage.published_council_count} of ${expectedNationalCouncils} councils published. ${bundle.coverage.reason}`
    );
  }
  for (const extra of bundle.manifestLimitations || []) {
    if (!out.includes(extra)) out.push(extra);
  }
  return out;
}

function loadDemoSource() {
  const fixturePath = path.join(ROOT, "fixtures", "demo", "demo_dataset.json");
  const raw = JSON.parse(fs.readFileSync(fixturePath, "utf8"));
  if (raw.is_demo !== true) {
    throw new Error("Demo fixture must explicitly set is_demo: true");
  }
  const councilsByCode = new Map(raw.councils.map((c) => [c.place_code, c]));
  const schedules = raw.schedules.map((sched) => {
    const schedLimitations = sched.limitations || [];
    const schedPublishedAt = sched.published_at || null;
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

      const priorVersions = (r.prior_versions || []).map((pv) => {
        const pvSharing = pv.sharing_month || sched.sharing_month;
        const pvRevenue = pv.revenue_month || sched.revenue_month;
        const pvIssuing = pv.issuing_body || sched.issuing_body;
        const pvTitle = pv.report_title || sched.report_title;
        const pvUrl = pv.public_url !== undefined ? pv.public_url : sched.public_url;
        const pvZipMember = pv.zip_member !== undefined ? pv.zip_member : null;
        const base = allowlistAllocationRecord(
          {
            ...pv,
            place_code: r.place_code,
            jurisdiction_name: meta.jurisdiction_name,
            canonical_council_name: meta.canonical_council_name,
          },
          {
            sharingMonth: pvSharing,
            revenueMonth: pvRevenue,
            releaseVersion: pv.release_version,
            issuingBody: pvIssuing,
            reportTitle: pvTitle,
            publicUrl: pvUrl,
            docFilename: pv.document_filename || null,
            docSha256: pv.document_sha256 || null,
            zipMember: pvZipMember,
          }
        );
        return {
          ...base,
          sharingMonth: pvSharing,
          revenueMonth: pvRevenue,
          publishedAt: pv.published_at !== undefined ? pv.published_at : null,
          nationalNote: pv.national_note !== undefined ? pv.national_note : sched.national_note || null,
          limitations: Array.isArray(pv.limitations) ? pv.limitations : schedLimitations,
          correction: pv.correction || null,
          supersededBy: r.correction
            ? {
                latest_version: sched.release_version,
                latest_published_at: schedPublishedAt,
                summary: r.correction.summary,
                effect_on_total_ngn: r.correction.effect_on_total_ngn || null,
              }
            : {
                latest_version: sched.release_version,
                latest_published_at: schedPublishedAt,
                summary: `Superseded by version ${sched.release_version}.`,
                effect_on_total_ngn: null,
              },
        };
      });

      return {
        ...allowlisted,
        publishedAt: schedPublishedAt,
        limitations: schedLimitations,
        nationalNote: sched.national_note || null,
        correction: r.correction || null,
        prior_versions: priorVersions,
      };
    });

    const historicalReleases = (sched.historical_releases || []).map((hr) => ({
      id: `${hr.sharing_month || sched.sharing_month}-v${hr.release_version}`,
      sharing_month: hr.sharing_month || sched.sharing_month,
      revenue_month: hr.revenue_month || sched.revenue_month,
      release_version: hr.release_version,
      published_at: hr.published_at || null,
      issuing_body: hr.issuing_body || sched.issuing_body,
      report_title: hr.report_title || sched.report_title,
      public_url: hr.public_url !== undefined ? hr.public_url : sched.public_url,
      zip_member: hr.zip_member || null,
      document_sha256: hr.document_sha256 || null,
      limitations: hr.limitations || [],
      national_note: hr.national_note || null,
    }));

    return {
      sharingMonth: sched.sharing_month,
      revenueMonth: sched.revenue_month,
      releaseVersion: sched.release_version,
      publishedAt: schedPublishedAt,
      issuingBody: sched.issuing_body,
      reportTitle: sched.report_title,
      publicUrl: sched.public_url,
      limitations: schedLimitations,
      correctionSummary: sched.correction_summary || null,
      nationalNote: sched.national_note || null,
      historicalReleases,
      rows,
    };
  });

  return {
    isDemo: true,
    demoNotice: DEMO_NOTICE,
    rosterCertified: false,
    rosterLabel: raw.roster_label,
    nationalValidationPassed: false,
    jurisdictionsMeta: raw.jurisdictions,
    allCouncilsMeta: raw.councils,
    schedules,
    featuredPlaceCode: "NG-BAYELSA-EKEREMOR",
    defaultComparePair: ["NG-BAYELSA-EKEREMOR", "NG-DELTA-BURUTU"],
    popularIds: ["NG-BAYELSA-EKEREMOR", "NG-DELTA-BURUTU", "bayelsa", "fct"],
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

function isZeroDiff(d) {
  return /^-?0+(\.0+)?$/.test(d);
}

/** Generate a public correction only when a council's published total actually changed between versions. */
function buildCorrection(prior, row, publishedAt) {
  const diff = subDecimal(row.total_net_allocation_ngn, prior.total_net_allocation_ngn);
  if (isZeroDiff(diff)) return null;
  const mom = computeMoM(row.total_net_allocation_ngn, prior.total_net_allocation_ngn);
  return {
    previous_version: prior.release_version,
    current_version: row.release_version,
    changed_at: publishedAt || null,
    summary: `Net allocation changed from ${formatExactNaira(prior.total_net_allocation_ngn, 2)} (version ${prior.release_version}) to ${formatExactNaira(row.total_net_allocation_ngn, 2)} (version ${row.release_version}).`,
    effect_on_total_ngn: diff,
    effect_percent_text: mom.available ? mom.percent_text : null,
    previous_total_ngn: prior.total_net_allocation_ngn,
    revised_total_ngn: row.total_net_allocation_ngn,
  };
}

function validateBundleAgainstRoster(bundle, roster) {
  const label = `${bundle.sharingMonth} v${bundle.releaseVersion}`;
  if (bundle.rosterVersionCode !== roster.roster_version) {
    throw new Error(`Bundle ${label}: roster version "${bundle.rosterVersionCode}" does not match certified roster "${roster.roster_version}"`);
  }
  if (bundle.expectedCouncils !== roster.expected_councils || bundle.expectedJurisdictions !== roster.expected_jurisdictions) {
    throw new Error(`Bundle ${label}: expected council/jurisdiction counts contradict the certified roster`);
  }
  const byCode = new Map(roster.councils.map((c) => [c.place_code, c]));
  for (const row of bundle.rows) {
    const known = byCode.get(row.place_code);
    if (!known) throw new Error(`Bundle ${label}: unknown place_code "${row.place_code}" is not in the certified roster`);
    if (
      canonicalizeJurisdictionSlug(known.jurisdiction_name) !== row.jurisdiction_slug ||
      known.canonical_council_name !== row.canonical_council_name
    ) {
      throw new Error(`Bundle ${label}: ${row.place_code} identity or jurisdiction contradicts the certified roster`);
    }
  }
}

function loadProductionSource(bundleInputs, { rosterPath, sourcesPath, expectedZipMembersByPath = null }) {
  if (!bundleInputs.length) {
    throw new Error(
      "Production build failed closed: no verified logalab_public_release_v1 bundle path supplied (--bundles)."
    );
  }
  // 1. Always validate the FULL certified 37-jurisdiction / 774-council national roster FIRST
  const roster = loadCertifiedRoster(rosterPath);
  const sourceMap = loadSourceMap(sourcesPath, { required: true });
  const bundleFiles = resolveBundlePaths(bundleInputs);
  if (!bundleFiles.length) {
    throw new Error("Production build failed closed: supplied bundle directory contains zero .zip files.");
  }

  // 2. Always verify & ingest EVERY national bundle completely BEFORE any public scope subsetting
  const ingested = bundleFiles.map((fp) => {
    const abs = path.resolve(fp);
    const expectedZipMember =
      expectedZipMembersByPath && (expectedZipMembersByPath[abs] ?? expectedZipMembersByPath[fp] ?? expectedZipMembersByPath[path.basename(fp)])
        ? expectedZipMembersByPath[abs] ?? expectedZipMembersByPath[fp] ?? expectedZipMembersByPath[path.basename(fp)]
        : null;
    return verifyAndIngestBundleFile(fp, {
      sourceMap,
      requireVerifiedSources: true,
      expectedZipMember,
    });
  });

  // Same month + version: identical copies are deduplicated, conflicting copies are rejected.
  const unique = new Map();
  for (const bundle of ingested) {
    const key = `${bundle.sharingMonth}|v${bundle.releaseVersion}`;
    const existing = unique.get(key);
    if (!existing) {
      unique.set(key, bundle);
    } else if (existing.contentDigest !== bundle.contentDigest) {
      throw new Error(`Conflicting bundles supplied for ${bundle.sharingMonth} version ${bundle.releaseVersion}: contents differ`);
    } else {
      console.log(`# [build-public-data] deduplicated identical copy of ${bundle.sharingMonth} v${bundle.releaseVersion}`);
    }
  }
  const bundles = [...unique.values()];
  for (const bundle of bundles) validateBundleAgainstRoster(bundle, roster);

  const byMonth = new Map();
  for (const bundle of bundles) {
    if (!byMonth.has(bundle.sharingMonth)) byMonth.set(bundle.sharingMonth, []);
    byMonth.get(bundle.sharingMonth).push(bundle);
  }

  const schedules = [];
  for (const [, versions] of [...byMonth.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    versions.sort((a, b) => a.releaseVersion - b.releaseVersion);
    const versionMetas = versions.map((v) => ({
      bundle: v,
      limitations: buildVersionLimitations(v, roster.expected_councils),
      rowsByCode: new Map(v.rows.map((r) => [r.place_code, r])),
    }));

    const latestMeta = versionMetas[versionMetas.length - 1];
    const latest = latestMeta.bundle;
    const priorMetas = versionMetas.slice(0, -1);

    // Build per-council version history preserving EACH prior version's OWN original release metadata
    const rows = latest.rows.map((latestRow) => {
      const olderSnapshots = [];
      let prevRowForChain = null;
      for (const pm of priorMetas) {
        const hit = pm.rowsByCode.get(latestRow.place_code);
        if (!hit) continue;
        const ownCorrection = prevRowForChain ? buildCorrection(prevRowForChain, hit, pm.bundle.publishedAt) : null;
        olderSnapshots.push({
          ...hit,
          sharingMonth: pm.bundle.sharingMonth,
          revenueMonth: pm.bundle.revenueMonth,
          publishedAt: pm.bundle.publishedAt || null,
          nationalNote: pm.bundle.nationalNote,
          limitations: pm.limitations,
          correction: ownCorrection,
          supersededBy: null, // populated below once latest correction is computed
        });
        prevRowForChain = hit;
      }

      const immediatePrior = olderSnapshots[olderSnapshots.length - 1] || null;
      const latestCorrection = immediatePrior ? buildCorrection(immediatePrior, latestRow, latest.publishedAt) : null;

      // Attach non-destructive supersededBy pointer to older snapshots (preserving each snapshot's OWN metadata!)
      for (const snap of olderSnapshots) {
        const deltaToLatest = buildCorrection(snap, latestRow, latest.publishedAt);
        snap.supersededBy = {
          latest_version: latest.releaseVersion,
          latest_published_at: latest.publishedAt || null,
          summary: deltaToLatest
            ? deltaToLatest.summary
            : `Superseded by version ${latest.releaseVersion} (net total unchanged).`,
          effect_on_total_ngn: deltaToLatest ? deltaToLatest.effect_on_total_ngn : null,
        };
      }

      return {
        ...latestRow,
        publishedAt: latest.publishedAt || null,
        limitations: latestMeta.limitations,
        nationalNote: latest.nationalNote,
        correction: latestCorrection,
        prior_versions: olderSnapshots,
      };
    });

    const historicalReleases = priorMetas.map((pm) => ({
      id: `${pm.bundle.sharingMonth}-v${pm.bundle.releaseVersion}`,
      sharing_month: pm.bundle.sharingMonth,
      revenue_month: pm.bundle.revenueMonth,
      release_version: pm.bundle.releaseVersion,
      published_at: pm.bundle.publishedAt || null,
      issuing_body: pm.bundle.issuingBody,
      report_title: pm.bundle.reportTitle,
      public_url: pm.bundle.publicUrl,
      zip_member: pm.bundle.zipMember || null,
      document_sha256: pm.bundle.documentSha256 || null,
      limitations: pm.limitations,
      national_note: pm.bundle.nationalNote,
    }));

    schedules.push({
      sharingMonth: latest.sharingMonth,
      revenueMonth: latest.revenueMonth,
      releaseVersion: latest.releaseVersion,
      publishedAt: latest.publishedAt || null,
      issuingBody: latest.issuingBody,
      reportTitle: latest.reportTitle,
      publicUrl: latest.publicUrl,
      zipMember: latest.zipMember || null,
      documentSha256: latest.documentSha256 || null,
      limitations: latestMeta.limitations,
      priorLatestVersion: priorMetas.length > 0 ? priorMetas[priorMetas.length - 1].bundle.releaseVersion : null,
      nationalNote: latest.nationalNote,
      historicalReleases,
      rows,
    });
  }

  const allCouncils = roster.councils.map((c) => ({
    place_code: c.place_code,
    canonical_council_name: c.canonical_council_name,
    jurisdiction_slug: canonicalizeJurisdictionSlug(c.jurisdiction_name),
    jurisdiction_name: c.jurisdiction_name,
    council_type: canonicalizeJurisdictionSlug(c.jurisdiction_name) === "fct" ? "area_council" : "lga",
  }));

  return {
    isDemo: false,
    demoNotice: null,
    rosterCertified: true,
    rosterLabel: roster.display_name || roster.roster_version,
    nationalValidationPassed: true,
    jurisdictionsMeta: roster.jurisdictions,
    allCouncilsMeta: allCouncils,
    schedules,
    featuredPlaceCode: null,
    defaultComparePair: null,
    popularIds: null,
  };
}

export function buildPublicData({
  mode,
  publicationMode = null,
  publicationScope = null,
  bundles = [],
  outDir = OUT_DIR,
  rosterPath = null,
  sourcesPath = null,
  releaseTimestamp = null,
  requireReleaseTimestamp = false,
  expectedZipMembersByPath = null,
}) {
  if (mode !== "demo_preview" && mode !== "production") {
    throw new Error(`Invalid build mode "${mode}". Expected "demo_preview" or "production".`);
  }
  if (releaseTimestamp !== null && releaseTimestamp !== undefined && !ISO_UTC_RE.test(String(releaseTimestamp))) {
    throw new Error(`Invalid releaseTimestamp "${releaseTimestamp}". Expected fixed ISO-8601 UTC timestamp.`);
  }
  if (mode === "production" && requireReleaseTimestamp && !releaseTimestamp) {
    throw new Error("Production build failed closed: fixed --release-timestamp is required.");
  }
  const policy = resolvePublicationPolicy(publicationMode);
  const scope = resolvePublicationScope(publicationScope, { mode });

  const rawSrc =
    mode === "demo_preview"
      ? loadDemoSource()
      : loadProductionSource(bundles, { rosterPath, sourcesPath, expectedZipMembersByPath });
  if (mode === "production" && rawSrc.isDemo) {
    throw new Error("Production build failed closed: demo data cannot be emitted in production mode.");
  }

  // Apply explicit approved public publication scope AFTER national validation has succeeded
  const scoped = applyPublicationScope({
    scope,
    isDemo: rawSrc.isDemo,
    rosterJurisdictions: rawSrc.jurisdictionsMeta,
    rosterCouncils: rawSrc.allCouncilsMeta,
    schedules: rawSrc.schedules,
    nationalValidationPassed: rawSrc.nationalValidationPassed,
  });

  const scopedCouncilSet = new Set(scoped.allCouncilsMeta.map((c) => c.place_code));
  const publishedCodesInScope = new Set(scoped.schedules.flatMap((sc) => sc.rows.map((r) => r.place_code)));
  const orderedScopeCouncils = [...scoped.allCouncilsMeta].sort((a, b) =>
    a.canonical_council_name.localeCompare(b.canonical_council_name)
  );
  const featuredPlaceCode =
    rawSrc.featuredPlaceCode && scopedCouncilSet.has(rawSrc.featuredPlaceCode)
      ? rawSrc.featuredPlaceCode
      : orderedScopeCouncils.find((c) => publishedCodesInScope.has(c.place_code))?.place_code ||
        orderedScopeCouncils[0]?.place_code ||
        null;
  const secondPlaceCode =
    orderedScopeCouncils.find((c) => c.place_code !== featuredPlaceCode && publishedCodesInScope.has(c.place_code))
      ?.place_code ||
    orderedScopeCouncils.find((c) => c.place_code !== featuredPlaceCode)?.place_code ||
    null;
  const defaultComparePair =
    rawSrc.defaultComparePair &&
    scopedCouncilSet.has(rawSrc.defaultComparePair[0]) &&
    scopedCouncilSet.has(rawSrc.defaultComparePair[1])
      ? rawSrc.defaultComparePair
      : featuredPlaceCode && secondPlaceCode
      ? [featuredPlaceCode, secondPlaceCode]
      : null;

  const src = {
    ...rawSrc,
    jurisdictionsMeta: scoped.jurisdictionsMeta,
    allCouncilsMeta: scoped.allCouncilsMeta,
    schedules: scoped.schedules,
    featuredPlaceCode,
    defaultComparePair,
    popularIds: rawSrc.popularIds
      ? rawSrc.popularIds.filter(
          (id) => scopedCouncilSet.has(id) || scoped.jurisdictionsMeta.some((j) => j.slug === id)
        )
      : null,
  };

  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(outDir, "places"), { recursive: true });
  fs.mkdirSync(path.join(outDir, "months"), { recursive: true });
  if (policy.bulk_exports) {
    fs.mkdirSync(path.join(outDir, "downloads"), { recursive: true });
  }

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
    let csvDownloadPath = null;
    let csvSha = null;
    let jsonDownloadPath = null;
    let jsonSha = null;

    if (policy.bulk_exports) {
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

      csvSha = sha256Hex(csvText);
      jsonSha = sha256Hex(jsonText);
      checksums[csvName] = { sha256: csvSha, bytes: Buffer.byteLength(csvText, "utf8") };
      checksums[jsonName] = { sha256: jsonSha, bytes: Buffer.byteLength(jsonText, "utf8") };
      csvDownloadPath = `downloads/${csvName}`;
      jsonDownloadPath = `downloads/${jsonName}`;
    }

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

    const changedInScopeCount = sched.rows.filter((r) => Boolean(r.correction)).length;
    const computedCorrectionSummary =
      sched.correctionSummary !== undefined
        ? sched.correctionSummary
        : sched.priorLatestVersion
        ? changedInScopeCount > 0
          ? `${changedInScopeCount} council ${changedInScopeCount === 1 ? "figure" : "figures"} changed between version ${sched.priorLatestVersion} and version ${sched.releaseVersion}.`
          : `Version ${sched.releaseVersion} published; no council total changed from version ${sched.priorLatestVersion}.`
        : null;

    releases.push({
      id: `${sched.sharingMonth}-v${sched.releaseVersion}`,
      sharing_month: sched.sharingMonth,
      revenue_month: sched.revenueMonth,
      release_version: sched.releaseVersion,
      published_at: sched.publishedAt || null,
      issuing_body: sched.issuingBody,
      report_title: sched.reportTitle,
      public_url: sched.publicUrl,
      zip_member: sched.zipMember || null,
      document_sha256: sched.documentSha256 || null,
      places_covered_count: sched.rows.length,
      places_covered_codes: sched.rows.map((r) => r.place_code),
      places_covered_names: sched.rows.map(formatCouncilLabel),
      missing_expected_places: missingExpected,
      limitations: sched.limitations || [],
      correction_summary: computedCorrectionSummary,
      national_note: sched.nationalNote,
      historical_versions: sched.historicalReleases || [],
      csv_download_path: csvDownloadPath,
      csv_sha256: csvSha,
      json_download_path: jsonDownloadPath,
      json_sha256: jsonSha,
    });

    // Monthly files store metadata only (never embed complete monthly row arrays in static assets).
    writeJson(path.join(outDir, "months", `${sched.sharingMonth}.json`), {
      is_demo: src.isDemo,
      demo_notice: src.demoNotice,
      publication_mode: policy.mode,
      publication_scope_id: scoped.publicationScopeMeta.scope_id,
      sharing_month: sched.sharingMonth,
      revenue_month: sched.revenueMonth,
      release_version: sched.releaseVersion,
      published_at: sched.publishedAt || null,
      issuing_body: sched.issuingBody,
      report_title: sched.reportTitle,
      public_url: sched.publicUrl,
      zip_member: sched.zipMember || null,
      document_sha256: sched.documentSha256 || null,
      limitations: sched.limitations || [],
      national_note: sched.nationalNote,
      council_count: sched.rows.length,
      csv_download_path: csvDownloadPath,
      csv_sha256: csvSha,
      json_download_path: jsonDownloadPath,
      json_sha256: jsonSha,
    });

    for (const row of sched.rows) {
      const priorList = row.prior_versions || [];
      const versionNums = [...new Set([...priorList.map((pv) => pv.release_version), row.release_version])].sort(
        (a, b) => a - b
      );
      const timeBasis = {
        revenue_month: sched.revenueMonth,
        sharing_month: sched.sharingMonth,
        fiscal_period: null,
        published_at: row.publishedAt ?? sched.publishedAt ?? null,
      };
      const currentRec = {
        dataset_key: "faac_lga_net_allocation",
        metric_key: "net_allocation_ngn",
        unit: "NGN",
        sharing_month: sched.sharingMonth,
        revenue_month: sched.revenueMonth,
        published_at: timeBasis.published_at,
        time_basis: timeBasis,
        release_version: row.release_version,
        available_versions: versionNums,
        is_current_version: true,
        total_net_allocation_ngn: row.total_net_allocation_ngn,
        components: row.components,
        source: row.source,
        correction: row.correction || null,
        superseded_by: null,
        national_note: row.nationalNote !== undefined ? row.nationalNote : sched.nationalNote,
        limitations: Array.isArray(row.limitations) ? row.limitations : sched.limitations || [],
        status: row.correction ? "corrected" : "published",
        withdrawn_note: null,
      };
      if (!recordsByPlace.has(row.place_code)) recordsByPlace.set(row.place_code, []);
      recordsByPlace.get(row.place_code).push(currentRec);

      if (priorList.length > 0) {
        if (!pinnedByPlace.has(row.place_code)) pinnedByPlace.set(row.place_code, {});
        pinnedByPlace.get(row.place_code)[sched.sharingMonth] = priorList.map((pv) => {
          const pvSharing = pv.sharingMonth || sched.sharingMonth;
          const pvRevenue = pv.revenueMonth || sched.revenueMonth;
          const pvPublishedAt = pv.publishedAt !== undefined ? pv.publishedAt : null;
          return {
            dataset_key: "faac_lga_net_allocation",
            metric_key: "net_allocation_ngn",
            unit: "NGN",
            sharing_month: pvSharing,
            revenue_month: pvRevenue,
            published_at: pvPublishedAt,
            time_basis: {
              revenue_month: pvRevenue,
              sharing_month: pvSharing,
              fiscal_period: null,
              published_at: pvPublishedAt,
            },
            release_version: pv.release_version,
            available_versions: versionNums,
            is_current_version: false,
            total_net_allocation_ngn: pv.total_net_allocation_ngn,
            components: pv.components,
            source: pv.source,
            correction: pv.correction || null,
            superseded_by: pv.supersededBy || null,
            national_note: pv.nationalNote !== undefined ? pv.nationalNote : null,
            limitations: Array.isArray(pv.limitations) ? pv.limitations : [],
            status: pv.correction ? "corrected" : "published",
            withdrawn_note: null,
          };
        });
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

  if (policy.bulk_exports) {
    writeJson(path.join(outDir, "downloads", "checksums.json"), {
      is_demo: src.isDemo,
      demo_notice: src.demoNotice,
      algorithm: "SHA-256",
      generated_for_contract: "logalab_public_web_v1",
      files: checksums,
    });
  }

  // Per-place histories (STRICTLY in-scope councils only)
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
      schema_family: "logalab_fiscal_v1",
      dataset_key: "faac_lga_net_allocation",
      metric_key: "net_allocation_ngn",
      unit: "NGN",
      publication_scope_id: scoped.publicationScopeMeta.scope_id,
      is_demo: src.isDemo,
      demo_notice: src.demoNotice,
      place_code: council.place_code,
      canonical_council_name: council.canonical_council_name,
      name_history: council.name_history || [],
      jurisdiction_slug: jurSlug,
      jurisdiction_name: council.jurisdiction_name,
      jurisdiction_type: jurSlug === "fct" ? "fct" : "state",
      authority_type: jurSlug === "fct" ? "area_council" : "local_government",
      council_type: councilType,
      council_type_label: councilType === "area_council" ? "Area council" : "Local government area",
      has_published_data: hasPublished,
      latest_sharing_month: hasPublished ? recs[recs.length - 1].sharing_month : null,
      all_sharing_months: availableMonths,
      records: recs,
      pinned_versions: pinnedByPlace.get(council.place_code) || {},
    });
  }

  // Jurisdictions directory (STRICTLY in-scope jurisdictions only)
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
      council_term_plural: isFct ? "Area councils" : "LGAs",
      is_demo_subset: src.isDemo,
      roster_certified: src.rosterCertified,
      councils: councilEntries,
      subtotals_by_month: subtotalsByMonth,
    };
  });

  writeJson(path.join(outDir, "jurisdictions.json"), {
    is_demo: src.isDemo,
    demo_notice: src.demoNotice,
    publication_scope: scoped.publicationScopeMeta,
    roster_certified: src.rosterCertified,
    roster_label: src.rosterLabel,
    total_expected_councils: totalExpectedCouncils,
    available_months: availableMonths,
    latest_sharing_month: latestSharingMonth,
    jurisdictions,
  });

  // Search index (canonical names strictly inside approved scope — ZERO printed_council_name)
  const popularRank = new Map();
  {
    let ids = src.popularIds && src.popularIds.length > 0 ? src.popularIds : null;
    if (!ids) {
      const councilsWithData = [...src.allCouncilsMeta]
        .filter((c) => recordsByPlace.has(c.place_code))
        .sort((a, b) => a.canonical_council_name.localeCompare(b.canonical_council_name))
        .slice(0, 2)
        .map((c) => c.place_code);
      const jursWithData = jurisdictions
        .filter((j) => j.councils.some((c) => c.has_published_data))
        .slice(0, 2)
        .map((j) => j.slug);
      ids = [...councilsWithData, ...jursWithData];
    }
    ids.forEach((id, i) => popularRank.set(id, i + 1));
  }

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
        ...(popularRank.has(j.slug) ? { popular_rank: popularRank.get(j.slug) } : {}),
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
        ...(popularRank.has(c.place_code) ? { popular_rank: popularRank.get(c.place_code) } : {}),
      };
    }),
  ];

  writeJson(path.join(outDir, "search-index.json"), {
    is_demo: src.isDemo,
    demo_notice: src.demoNotice,
    publication_scope_id: scoped.publicationScopeMeta.scope_id,
    entries: searchEntries,
  });

  const latestPublishedAt =
    sortedSchedules
      .map((s) => s.publishedAt)
      .filter((d) => typeof d === "string" && /^\d{4}-\d{2}-\d{2}/.test(d))
      .sort()
      .pop() || null;
  const effectiveReleaseTimestamp =
    releaseTimestamp ||
    (mode === "demo_preview"
      ? DEMO_FIXED_TIMESTAMP
      : latestPublishedAt
      ? ISO_UTC_RE.test(latestPublishedAt)
        ? latestPublishedAt
        : `${latestPublishedAt.slice(0, 10)}T00:00:00.000Z`
      : "1970-01-01T00:00:00.000Z");

  // Machine-readable pilot/national scope coverage report
  writeJson(path.join(outDir, "coverage-report.json"), {
    ...scoped.coverageReport,
    generated_at: effectiveReleaseTimestamp,
  });

  writeJson(path.join(outDir, "index.json"), {
    contract_version: "logalab_public_web_v1",
    schema_family: "logalab_fiscal_v1",
    dataset_key: "faac_lga_net_allocation",
    metric_key: "net_allocation_ngn",
    unit: "NGN",
    build_mode: mode,
    publication_mode: policy.mode,
    publication_policy: policy,
    publication_scope: scoped.publicationScopeMeta,
    is_demo: src.isDemo,
    demo_notice: src.demoNotice,
    generated_at: effectiveReleaseTimestamp,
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
    checksums_path: policy.bulk_exports ? "downloads/checksums.json" : null,
    coverage_report_path: "coverage-report.json",
  });

  console.log(
    `[build-public-data] mode=${mode} scope=${scoped.publicationScopeMeta.scope_id} publication_mode=${policy.mode} is_demo=${src.isDemo} months=${availableMonths.length} councils=${publishedPlaceCodes.size}/${src.allCouncilsMeta.length} total_expected=${totalExpectedCouncils}`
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
