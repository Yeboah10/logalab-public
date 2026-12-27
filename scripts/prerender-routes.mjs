/**
 * Generate static route entry copies + GitHub Pages 404.html SPA redirect so deep links survive refresh.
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

const indexHtml = fs.readFileSync(path.join(DIST, "index.html"), "utf8");

function writeRoute(relRoute) {
  const targetDir = path.join(DIST, relRoute);
  fs.mkdirSync(targetDir, { recursive: true });
  fs.writeFileSync(path.join(targetDir, "index.html"), indexHtml, "utf8");
}

for (const staticRoute of ["places", "compare", "data", "understanding"]) {
  writeRoute(staticRoute);
}

const placesDir = path.join(DATA, "places");
if (fs.existsSync(placesDir)) {
  for (const name of fs.readdirSync(placesDir)) {
    if (name.endsWith(".json")) {
      writeRoute(path.join("places", name.slice(0, -5)));
    }
  }
}

const jurPath = path.join(DATA, "jurisdictions.json");
if (fs.existsSync(jurPath)) {
  const jurData = JSON.parse(fs.readFileSync(jurPath, "utf8"));
  for (const j of jurData.jurisdictions || []) {
    writeRoute(path.join("jurisdictions", j.slug));
  }
}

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
console.log(`[prerender-routes] Generated static route copies and 404.html for base="${basePrefix}"`);
