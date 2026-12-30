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

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { emitPublicDataArtifacts } from "./pipeline/emit-artifacts.mjs";
import { loadDemoSource, loadProductionSource } from "./pipeline/load-sources.mjs";
import { resolvePublicationPolicy } from "./pipeline/publication-policy.mjs";
import { applyPublicationScope, resolvePublicationScope } from "./pipeline/publication-scope.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const OUT_DIR = path.join(ROOT, "public", "data");
const ISO_UTC_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;

function parseArgs(argv) {
  const args = {
    mode: process.env.LOGALAB_BUILD_MODE || "",
    publicationMode: process.env.LOGALAB_PUBLICATION_MODE || "",
    publicationScope: process.env.LOGALAB_PUBLICATION_SCOPE || "",
    officialWindowEndMonth: process.env.LOGALAB_OFFICIAL_WINDOW_END || null,
    withdrawalsPath: null,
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
    } else if (token === "--official-window-end" && argv[i + 1]) {
      args.officialWindowEndMonth = argv[i + 1];
      i += 1;
    } else if (token === "--withdrawals" && argv[i + 1]) {
      args.withdrawalsPath = argv[i + 1];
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

export function buildPublicData({
  mode,
  publicationMode = null,
  publicationScope = null,
  officialWindowEndMonth = null,
  withdrawalsPath = null,
  withdrawals = null,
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
  if (officialWindowEndMonth && !/^\d{4}-(0[1-9]|1[0-2])$/.test(officialWindowEndMonth)) {
    throw new Error(`Invalid officialWindowEndMonth "${officialWindowEndMonth}". Expected YYYY-MM.`);
  }
  if (mode === "production" && requireReleaseTimestamp && !releaseTimestamp) {
    throw new Error("Production build failed closed: fixed --release-timestamp is required.");
  }
  const policy = resolvePublicationPolicy(publicationMode);
  const scope = resolvePublicationScope(publicationScope, { mode });

  const resolvedWithdrawals = Array.isArray(withdrawals)
    ? withdrawals
    : withdrawalsPath && fs.existsSync(withdrawalsPath)
    ? JSON.parse(fs.readFileSync(withdrawalsPath, "utf8"))
    : [];

  const rawSrc =
    mode === "demo_preview"
      ? loadDemoSource(ROOT)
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
    officialWindowEndMonth,
    withdrawals: resolvedWithdrawals,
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

  const summary = emitPublicDataArtifacts({
    outDir,
    mode,
    policy,
    scoped,
    src,
    releaseTimestamp,
  });

  console.log(
    `[build-public-data] mode=${mode} scope=${scoped.publicationScopeMeta.scope_id} publication_mode=${policy.mode} is_demo=${src.isDemo} months=${summary.availableMonths.length} councils=${summary.publishedPlaceCount}/${src.allCouncilsMeta.length} total_expected=${summary.totalExpectedCouncils}`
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
