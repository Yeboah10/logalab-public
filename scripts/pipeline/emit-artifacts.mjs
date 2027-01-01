/**
 * Static JSON/CSV output writers for LogaLab Public precomputed data assets.
 * Emits downloads/ (only when policy.bulk_exports=true), months/, places/,
 * jurisdictions.json, search-index.json, coverage-report.json, and index.json.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { canonicalizeJurisdictionSlug, serializePublicCsv, serializePublicJson } from "./allowlist.mjs";
import { computeMoM, formatExactNaira, sumDecimals } from "./decimal.mjs";

const DEMO_FIXED_TIMESTAMP = "2026-07-18T00:00:00.000Z";
const ISO_UTC_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;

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

export function emitPublicDataArtifacts({
  outDir,
  mode,
  policy,
  scoped,
  src,
  releaseTimestamp,
}) {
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

      fs.writeFileSync(path.join(outDir, "downloads", csvName), csvText, "utf8");
      fs.writeFileSync(path.join(outDir, "downloads", jsonName), jsonText, "utf8");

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
      // A known calendar boundary is not a claim that a schedule was released.
      official_window_end_month: scoped.publicationScopeMeta.latest_confirmed_official_sharing_month || null,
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

  return {
    availableMonths,
    publishedPlaceCount: publishedPlaceCodes.size,
    totalExpectedCouncils,
  };
}
