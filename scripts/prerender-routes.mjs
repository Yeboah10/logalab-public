/**
 * Generate scope-restricted static route entry copies, scope-aware HTML metadata,
 * canonical links, staging noindex protection, Cloudflare Pages _headers,
 * dist/sitemap.xml (in-scope routes only), and SPA 404.html redirect.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DIST = path.join(ROOT, "dist");
const DATA = path.join(ROOT, "public", "data");

const basePath = (process.env.VITE_BASE_PATH || "/").replace(/\/+$/, "");
const basePrefix = basePath ? `${basePath}/` : "/";
const siteOrigin = (process.env.LOGALAB_PUBLIC_ORIGIN || "").replace(/\/+$/, "");
const targetEnv = (process.env.LOGALAB_TARGET_ENVIRONMENT || (process.env.LOGALAB_BUILD_MODE === "production" ? "production" : "demo_preview")).trim().toLowerCase();
const deploymentStage = (process.env.LOGALAB_DEPLOYMENT_STAGE || "").trim().toLowerCase();
const accessRequired = (process.env.LOGALAB_ACCESS_REQUIRED || "").trim().toLowerCase() === "true";
const isNoIndex =
  targetEnv === "staging" ||
  targetEnv === "demo_preview" ||
  deploymentStage === "protected_staging" ||
  deploymentStage === "protected_production" ||
  accessRequired;

const indexDataPath = path.join(DATA, "index.json");
const siteIndex = fs.existsSync(indexDataPath) ? JSON.parse(fs.readFileSync(indexDataPath, "utf8")) : null;
const scopeMeta = siteIndex?.publication_scope || null;
const isPilotScope = scopeMeta?.scope_kind === "pilot_subset";
const rollingMonths = Number(scopeMeta?.rolling_months || 120);
const windowPhrase = rollingMonths === 120 ? "rolling 10-year (120-month) window" : `rolling ${rollingMonths}-month window`;

let baseHtml = fs.readFileSync(path.join(DIST, "index.html"), "utf8");
if (isPilotScope) {
  baseHtml = baseHtml
    .replace(
      /<title>[^<]*<\/title>/,
      "<title>LogaLab — Bayelsa State Local Government Allocation Index (Pilot)</title>"
    )
    .replace(
      /<meta\s+name="description"\s+content="[^"]*"\s*\/>/,
      `<meta name="description" content="Inspect monthly FAAC allocations across Bayelsa State’s 8 local government areas over a ${windowPhrase}, compare months, and verify official government sources." />`
    );
}

if (isNoIndex && !/<meta\s+name="robots"/i.test(baseHtml)) {
  baseHtml = baseHtml.replace("</head>", '    <meta name="robots" content="noindex, nofollow" />\n  </head>');
}

function renderHtmlForRoute(relRoute) {
  if (!siteOrigin) return baseHtml;
  const cleanRel = relRoute.replace(/^\/+|\/+$/g, "");
  const canonicalPath = cleanRel ? `${basePrefix}${cleanRel}/` : basePrefix;
  const canonicalUrl = `${siteOrigin}${canonicalPath}`;
  if (/<link\s+rel="canonical"/i.test(baseHtml)) {
    return baseHtml.replace(/<link\s+rel="canonical"[^>]*>/i, `<link rel="canonical" href="${canonicalUrl}" />`);
  }
  return baseHtml.replace("</head>", `    <link rel="canonical" href="${canonicalUrl}" />\n  </head>`);
}

fs.writeFileSync(path.join(DIST, "index.html"), renderHtmlForRoute("/"), "utf8");

const sitemapRoutes = ["/"];

function writeRoute(relRoute) {
  const cleanRel = relRoute.replace(/^\/+|\/+$/g, "");
  const targetDir = path.join(DIST, cleanRel);
  fs.mkdirSync(targetDir, { recursive: true });
  fs.writeFileSync(path.join(targetDir, "index.html"), renderHtmlForRoute(cleanRel), "utf8");
  sitemapRoutes.push(`/${cleanRel}/`);
}

for (const staticRoute of ["places", "compare", "data", "understanding"]) {
  writeRoute(staticRoute);
}

// Prerender ONLY in-scope councils present in public/data/places/
const placesDir = path.join(DATA, "places");
if (fs.existsSync(placesDir)) {
  for (const name of fs.readdirSync(placesDir).sort()) {
    if (name.endsWith(".json")) {
      writeRoute(path.join("places", name.slice(0, -5)));
    }
  }
}

// Prerender ONLY in-scope jurisdictions present in public/data/jurisdictions.json
const jurPath = path.join(DATA, "jurisdictions.json");
if (fs.existsSync(jurPath)) {
  const jurData = JSON.parse(fs.readFileSync(jurPath, "utf8"));
  for (const j of [...(jurData.jurisdictions || [])].sort((a, b) => a.slug.localeCompare(b.slug))) {
    writeRoute(path.join("jurisdictions", j.slug));
  }
}

// Deterministic XML sitemap strictly limited to in-scope URLs
function escapeXml(str) {
  return String(str).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
const uniqueRoutes = [...new Set(sitemapRoutes)].sort();
const sitemapEntries = uniqueRoutes
  .map((route) => {
    const loc = `${siteOrigin}${basePrefix}${route.replace(/^\/+/, "")}`;
    return `  <url><loc>${escapeXml(loc)}</loc></url>`;
  })
  .join("\n");
const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemapEntries}\n</urlset>\n`;
fs.writeFileSync(path.join(DIST, "sitemap.xml"), sitemapXml, "utf8");

// Cloudflare Pages _headers (deterministic security headers + staging noindex protection)
const headerLines = [
  "/*",
  "  X-Content-Type-Options: nosniff",
  "  X-Frame-Options: DENY",
  "  Referrer-Policy: strict-origin-when-cross-origin",
  "  Permissions-Policy: camera=(), microphone=(), geolocation=()",
];
if (isNoIndex) {
  headerLines.push("  X-Robots-Tag: noindex, nofollow");
}
headerLines.push(
  "",
  "/assets/*",
  "  Cache-Control: public, max-age=31536000, immutable",
  "",
  "/data/*",
  "  Cache-Control: public, max-age=300, must-revalidate",
  ""
);
fs.writeFileSync(path.join(DIST, "_headers"), headerLines.join("\n"), "utf8");

const redirect404 = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>LogaLab — Redirecting…</title>
    <script>
      (function () {
        var target = window.location.pathname + window.location.search + window.location.hash;
        var base = ${JSON.stringify(basePrefix)};
        window.location.replace(base + "?p=" + encodeURIComponent(target));
      })();
    </script>
  </head>
  <body></body>
</html>
`;
fs.writeFileSync(path.join(DIST, "404.html"), redirect404, "utf8");
console.log(
  `[prerender-routes] Generated ${uniqueRoutes.length} scoped static route(s), _headers, sitemap.xml, and 404.html for env="${targetEnv}" origin="${siteOrigin || "(relative)"}" scope="${scopeMeta?.scope_id || "default"}"`
);
