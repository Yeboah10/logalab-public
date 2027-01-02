/**
 * Post-build export-boundary, pilot-scope & leak audit across every file in dist/.
 * Fails the build (exit 1) if any private/internal field, secret, Drive ID, unapproved email,
 * out-of-scope pilot data/route/sitemap entry, or wrong-mode marker is found.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  BAYELSA_PILOT_COUNCIL_NAMES,
  PUBLICATION_SCOPES,
  buildRollingWindowMonths,
} from "./pipeline/publication-scope.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const distIdx = process.argv.indexOf("--dist");
const DIST = distIdx >= 0 ? path.resolve(process.argv[distIdx + 1]) : path.join(ROOT, "dist");

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.(?:com|org|ng|net|gov|edu|io|co)\b/gi;
const contactConfig = JSON.parse(
  fs.readFileSync(path.join(ROOT, "src", "config", "public-contact.json"), "utf8")
);
const ALLOWED_EMAILS = new Set(
  (contactConfig.allowed_corrections_emails || [contactConfig.corrections_email]).map((e) => e.toLowerCase())
);
const envEmailOverride = (process.env.VITE_CORRECTIONS_EMAIL || process.env.LOGALAB_CORRECTIONS_EMAIL || "").trim().toLowerCase();
const APPROVED_EMAIL = envEmailOverride || contactConfig.corrections_email.toLowerCase();
if (!ALLOWED_EMAILS.has(APPROVED_EMAIL)) {
  console.error(`[audit-dist] Unapproved corrections email configured: ${APPROVED_EMAIL}`);
  process.exit(1);
}

const TEXT_EXTS = new Set([".html", ".js", ".mjs", ".css", ".json", ".csv", ".txt", ".svg", ".xml"]);

const FORBIDDEN_PATTERNS = [
  { label: "printed_council_name field", re: /printed_council_name/i },
  { label: "policy_rationale field", re: /policy_rationale/i },
  { label: "reconciliation_policy_code field", re: /reconciliation_policy_code/i },
  { label: "policy_code field", re: /"policy_code"/i },
  { label: "policy_governed_signoff field", re: /policy_governed_signoff/i },
  { label: "private_note field", re: /private_note/i },
  { label: "Google Drive URL", re: /drive\.google\.com/i },
  { label: "Google Docs URL", re: /docs\.google\.com/i },
  { label: "Service account domain", re: /gserviceaccount\.com/i },
  { label: "Supabase secret/URL", re: /SUPABASE_SERVICE_ROLE_KEY|sb_secret_|supabase\.co/i },
  { label: "Database URI", re: /postgresql(?:\+psycopg)?:\/\//i },
  { label: "Admin hostname reference", re: /logalab-admin\.egberi\.com|logalab-admin-testing\.onrender\.com|admin(?:-staging)?\.logalab\.ng/i },
  { label: "Raw internal storage path", re: /(?:^|[\s"'/])(?:sources|backups|exports|evidence)\/[a-z0-9._/-]+/i },
  { label: "External Google Fonts CDN", re: /fonts\.googleapis\.com|fonts\.gstatic\.com|cdn\.tailwindcss\.com/i },
  { label: "Private roster review pack artifact", re: /admin_roster_DRAFT|public_roster_DRAFT|reference_review\.csv|pilot_screening\.csv|pilot_review\.csv|pilot_sources_DRAFT|source_audit\.csv|LogaLab_National_Roster_RC1/i },
];

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

const modeIdx = process.argv.indexOf("--mode");
const mode = modeIdx >= 0 ? process.argv[modeIdx + 1] : process.env.LOGALAB_BUILD_MODE || "demo_preview";
const envIdx = process.argv.indexOf("--target-environment");
const targetEnv = (envIdx >= 0 ? process.argv[envIdx + 1] : process.env.LOGALAB_TARGET_ENVIRONMENT || "")
  .trim()
  .toLowerCase();

if (!fs.existsSync(DIST)) {
  console.error("[audit-dist] dist/ does not exist.");
  process.exit(1);
}

const files = walk(DIST);
const violations = [];

const deploymentStage = (process.env.LOGALAB_DEPLOYMENT_STAGE || "").trim().toLowerCase();
const accessRequired = (process.env.LOGALAB_ACCESS_REQUIRED || "").trim().toLowerCase() === "true";
const requireNoIndex =
  targetEnv === "staging" ||
  deploymentStage === "protected_staging" ||
  deploymentStage === "protected_production" ||
  accessRequired;

if (requireNoIndex) {
  const headersPath = path.join(DIST, "_headers");
  if (!fs.existsSync(headersPath)) {
    violations.push("_headers missing in protected build (required for Cloudflare Pages security & noindex headers)");
  } else {
    const hdrText = fs.readFileSync(headersPath, "utf8");
    if (!/X-Robots-Tag:\s*noindex,\s*nofollow/i.test(hdrText)) {
      violations.push("_headers missing mandatory 'X-Robots-Tag: noindex, nofollow' for protected environment");
    }
  }
}

for (const file of files) {
  const ext = path.extname(file).toLowerCase();
  if (!TEXT_EXTS.has(ext) && path.basename(file) !== "_headers") continue;
  const rel = path.relative(DIST, file);
  const text = fs.readFileSync(file, "utf8");

  for (const { label, re } of FORBIDDEN_PATTERNS) {
    if (re.test(text)) {
      violations.push(`${rel}: matched forbidden ${label}`);
    }
  }
  for (const m of text.match(EMAIL_RE) || []) {
    if (m.toLowerCase() !== APPROVED_EMAIL) violations.push(`${rel}: unapproved email address ${m}`);
  }
  if (mode === "production" && /Demo data · Illustrative figures/i.test(text)) {
    violations.push(`${rel}: demo notice found in production build`);
  }
}

if (files.some((f) => path.basename(f).toUpperCase() === "CNAME")) {
  violations.push("CNAME file present: previews and builds must never bind a custom/public domain automatically");
}

const indexDataPath = path.join(DIST, "data", "index.json");
if (!fs.existsSync(indexDataPath)) {
  violations.push("data/index.json missing from dist/");
} else {
  const idx = JSON.parse(fs.readFileSync(indexDataPath, "utf8"));
  if (mode === "demo_preview" && (typeof idx.demo_notice !== "string" || !idx.demo_notice.trim())) {
    violations.push("demo build is missing its demo label in data/index.json");
  }
  if (mode === "demo_preview" && idx.is_demo !== true) {
    violations.push("data/index.json must have is_demo: true in demo_preview mode");
  }
  if (mode === "production" && idx.is_demo !== false) {
    violations.push("data/index.json must have is_demo: false in production mode");
  }

  const policy = idx.publication_policy;
  if (!policy || typeof policy.mode !== "string") {
    violations.push("data/index.json is missing publication_policy");
  } else if (policy.bulk_exports === false) {
    const bulkFiles = files
      .map((f) => path.relative(DIST, f).replace(/\\/g, "/"))
      .filter((rel) => rel.startsWith("data/downloads/") || rel.toLowerCase().endsWith(".csv"));
    for (const bf of bulkFiles) {
      violations.push(`${bf}: bulk download or CSV asset present while publication_mode=${policy.mode}`);
    }
    if (idx.checksums_path !== null) {
      violations.push(`data/index.json: checksums_path must be null when publication_mode=${policy.mode}`);
    }
    for (const relObj of idx.releases || []) {
      if (relObj.csv_download_path !== null || relObj.json_download_path !== null) {
        violations.push(`data/index.json: release ${relObj.id} exposes bulk download path while publication_mode=${policy.mode}`);
      }
    }
    const monthsDir = path.join(DIST, "data", "months");
    if (fs.existsSync(monthsDir)) {
      for (const name of fs.readdirSync(monthsDir)) {
        if (!name.endsWith(".json")) continue;
        const mObj = JSON.parse(fs.readFileSync(path.join(monthsDir, name), "utf8"));
        if (Object.prototype.hasOwnProperty.call(mObj, "rows")) {
          violations.push(`data/months/${name}: complete row array embedded while publication_mode=${policy.mode}`);
        }
      }
    }
  } else if (policy.bulk_exports === true) {
    const checksumsPath = path.join(DIST, "data", "downloads", "checksums.json");
    if (!fs.existsSync(checksumsPath)) {
      violations.push("data/downloads/checksums.json missing while bulk_exports is enabled");
    }
  }

  // Approved pilot scope enforcement (bayelsa_pilot_120m: 8x120=960, or legacy bayelsa_pilot_12m: 8x12=96)
  const scope = idx.publication_scope;
  if (scope && scope.scope_kind === "pilot_subset") {
    const scopeDef = PUBLICATION_SCOPES[scope.scope_id];
    if (!scopeDef || scopeDef.scope_kind !== "pilot_subset") {
      violations.push(`data/index.json declares unknown pilot_subset scope "${scope.scope_id}"`);
    }
    const allowedJurSet = new Set(scope.allowed_jurisdiction_slugs || []);
    const allowedCouncilNames = new Set(
      (scope.allowed_councils || BAYELSA_PILOT_COUNCIL_NAMES).map((n) => n.toLowerCase())
    );

    const covPath = path.join(DIST, "data", "coverage-report.json");
    if (!fs.existsSync(covPath)) {
      violations.push("data/coverage-report.json missing for pilot_subset build");
    } else {
      const cov = JSON.parse(fs.readFileSync(covPath, "utf8"));
      if (
        scopeDef &&
        (cov.expected_councils !== scopeDef.expected_councils ||
          cov.expected_months !== scopeDef.expected_months ||
          cov.expected_observations !== scopeDef.expected_observations)
      ) {
        violations.push(
          `data/coverage-report.json pilot expectations invalid for ${scope.scope_id} (got ${cov.expected_councils}x${cov.expected_months}=${cov.expected_observations}, expected ${scopeDef.expected_councils}x${scopeDef.expected_months}=${scopeDef.expected_observations})`
        );
      }
      if (mode === "production" && cov.national_validation_passed !== true) {
        violations.push("data/coverage-report.json must record national_validation_passed: true in production");
      }
    }

    // 1. Check data/jurisdictions.json
    const jurPath = path.join(DIST, "data", "jurisdictions.json");
    const allowedCodes = new Set();
    if (fs.existsSync(jurPath)) {
      const jurPayload = JSON.parse(fs.readFileSync(jurPath, "utf8"));
      if ((jurPayload.jurisdictions || []).length !== allowedJurSet.size) {
        violations.push(
          `data/jurisdictions.json exposes ${(jurPayload.jurisdictions || []).length} jurisdictions in pilot scope (expected ${allowedJurSet.size})`
        );
      }
      for (const j of jurPayload.jurisdictions || []) {
        if (!allowedJurSet.has(j.slug)) {
          violations.push(`data/jurisdictions.json leaks out-of-scope jurisdiction "${j.slug}"`);
        }
        for (const c of j.councils || []) {
          if (!allowedCouncilNames.has(c.canonical_council_name.toLowerCase())) {
            violations.push(`data/jurisdictions.json leaks out-of-scope council "${c.canonical_council_name}"`);
          }
          allowedCodes.add(c.place_code);
        }
      }
    }

    // 2. Check data/places/*.json (strictly in-scope councils only)
    const placesDataDir = path.join(DIST, "data", "places");
    if (fs.existsSync(placesDataDir)) {
      const placeFiles = fs.readdirSync(placesDataDir).filter((f) => f.endsWith(".json"));
      if (placeFiles.length !== scope.expected_councils) {
        violations.push(
          `data/places/ contains ${placeFiles.length} council file(s), expected ${scope.expected_councils} for scope ${scope.scope_id}`
        );
      }
      for (const pf of placeFiles) {
        const pObj = JSON.parse(fs.readFileSync(path.join(placesDataDir, pf), "utf8"));
        if (!allowedJurSet.has(pObj.jurisdiction_slug) || !allowedCouncilNames.has((pObj.canonical_council_name || "").toLowerCase())) {
          violations.push(`data/places/${pf}: out-of-scope council "${pObj.canonical_council_name}" (${pObj.jurisdiction_slug})`);
        }
        allowedCodes.add(pObj.place_code);
      }
    }

    // 3. Check data/search-index.json
    const searchPath = path.join(DIST, "data", "search-index.json");
    if (fs.existsSync(searchPath)) {
      const searchPayload = JSON.parse(fs.readFileSync(searchPath, "utf8"));
      for (const entry of searchPayload.entries || []) {
        if (!allowedJurSet.has(entry.jurisdiction_slug)) {
          violations.push(`data/search-index.json leaks out-of-scope entry "${entry.id}" (${entry.jurisdiction_slug})`);
        }
        if (entry.kind === "council" && !allowedCouncilNames.has((entry.name || "").toLowerCase())) {
          violations.push(`data/search-index.json leaks out-of-scope council "${entry.name}"`);
        }
      }
    }

    // Use the same calendar boundary as the public timelines, even with a trailing gap.
    const windowEnd = scope.latest_confirmed_official_sharing_month || idx.latest_sharing_month;
    if (windowEnd && scope.rolling_months) {
      const allowedMonths = new Set(buildRollingWindowMonths(windowEnd, scope.rolling_months));
      for (const m of idx.available_months || []) {
        if (!allowedMonths.has(m)) {
          violations.push(`data/index.json exposes out-of-window month "${m}" outside rolling ${scope.rolling_months}-month window`);
        }
      }
      const monthsDir = path.join(DIST, "data", "months");
      if (fs.existsSync(monthsDir)) {
        for (const mf of fs.readdirSync(monthsDir).filter((f) => f.endsWith(".json"))) {
          const ym = mf.slice(0, -5);
          if (!allowedMonths.has(ym)) {
            violations.push(`data/months/${mf}: month outside rolling ${scope.rolling_months}-month pilot window`);
          }
        }
      }
    }

    // 5. Check prerendered HTML directories (dist/places/ and dist/jurisdictions/)
    const prerenderPlaces = path.join(DIST, "places");
    if (fs.existsSync(prerenderPlaces)) {
      for (const entry of fs.readdirSync(prerenderPlaces, { withFileTypes: true })) {
        if (entry.isDirectory() && allowedCodes.size > 0 && !allowedCodes.has(entry.name)) {
          violations.push(`dist/places/${entry.name}: out-of-scope prerendered council route`);
        }
      }
    }
    const prerenderJurs = path.join(DIST, "jurisdictions");
    if (fs.existsSync(prerenderJurs)) {
      for (const entry of fs.readdirSync(prerenderJurs, { withFileTypes: true })) {
        if (entry.isDirectory() && !allowedJurSet.has(entry.name)) {
          violations.push(`dist/jurisdictions/${entry.name}: out-of-scope prerendered jurisdiction route`);
        }
      }
    }

    // 6. Check sitemap.xml if present (always generated by prerender-routes.mjs)
    const sitemapPath = path.join(DIST, "sitemap.xml");
    if (fs.existsSync(sitemapPath)) {
      const xml = fs.readFileSync(sitemapPath, "utf8");
      const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
      for (const loc of locs) {
        const jurMatch = loc.match(/\/jurisdictions\/([^/?#]+)/);
        if (jurMatch && !allowedJurSet.has(jurMatch[1])) {
          violations.push(`sitemap.xml leaks out-of-scope jurisdiction URL: ${loc}`);
        }
        const placeMatch = loc.match(/\/places\/([^/?#]+)/);
        if (placeMatch && allowedCodes.size > 0 && !allowedCodes.has(placeMatch[1])) {
          violations.push(`sitemap.xml leaks out-of-scope council URL: ${loc}`);
        }
      }
    }
  }
}

if (violations.length > 0) {
  console.error("[audit-dist] FAILED export boundary audit:");
  for (const v of violations) console.error(`  - ${v}`);
  process.exit(1);
}

console.log(`[audit-dist] PASSED (${files.length} files scanned, mode=${mode}, 0 violations)`);
