/**
 * Source loaders for LogaLab Public static builds:
 *   - loadDemoSource(): loads fixtures/demo/demo_dataset.json with explicit is_demo=true guard.
 *   - loadProductionSource(): verifies full national certified roster + source map +
 *     logalab_public_release_v1 bundles BEFORE any public scope subsetting, preserving
 *     each historical version's own original release metadata.
 */

import fs from "node:fs";
import path from "node:path";
import { allowlistAllocationRecord, canonicalizeJurisdictionSlug } from "./allowlist.mjs";
import { computeMoM, formatExactNaira, subDecimal } from "./decimal.mjs";
import { verifyAndIngestBundleFile } from "./ingest-bundle.mjs";
import { loadCertifiedRoster } from "./roster.mjs";
import { loadSourceMap } from "./source-map.mjs";

export const DEMO_NOTICE = "Demo data · Illustrative figures";

export function buildVersionLimitations(bundle, expectedNationalCouncils) {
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

export function loadDemoSource(rootDir) {
  const fixturePath = path.join(rootDir, "fixtures", "demo", "demo_dataset.json");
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

export function loadProductionSource(bundleInputs, { rosterPath, sourcesPath, expectedZipMembersByPath = null }) {
  if (!bundleInputs.length) {
    throw new Error(
      "Production build failed closed: no verified logalab_public_release_v1 bundle path supplied (--bundles)."
    );
  }
  const roster = loadCertifiedRoster(rosterPath);
  const sourceMap = loadSourceMap(sourcesPath, { required: true });
  const bundleFiles = resolveBundlePaths(bundleInputs);
  if (!bundleFiles.length) {
    throw new Error("Production build failed closed: supplied bundle directory contains zero .zip files.");
  }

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
          supersededBy: null,
        });
        prevRowForChain = hit;
      }

      const immediatePrior = olderSnapshots[olderSnapshots.length - 1] || null;
      const latestCorrection = immediatePrior ? buildCorrection(immediatePrior, latestRow, latest.publishedAt) : null;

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
