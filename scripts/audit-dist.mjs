/**
 * Post-build export-boundary & leak audit across every file in dist/.
 * Fails the build (exit 1) if any private/internal field, secret, Drive ID, or wrong-mode marker is found.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const distIdx = process.argv.indexOf("--dist");
const DIST = distIdx >= 0 ? path.resolve(process.argv[distIdx + 1]) : path.join(ROOT, "dist");

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.(?:com|org|ng|net|gov|edu|io|co)\b/gi;
const APPROVED_EMAIL = JSON.parse(
  fs.readFileSync(path.join(ROOT, "src", "config", "public-contact.json"), "utf8")
).corrections_email.toLowerCase();

const TEXT_EXTS = new Set([".html", ".js", ".mjs", ".css", ".json", ".csv", ".txt", ".svg"]);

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
  { label: "Admin hostname reference", re: /logalab-admin\.egberi\.com|logalab-admin-testing\.onrender\.com/i },
  { label: "Raw internal storage path", re: /(?:^|[\s"'/])(?:sources|backups|exports|evidence)\/[a-z0-9._/-]+/i },
  { label: "External Google Fonts CDN", re: /fonts\.googleapis\.com|fonts\.gstatic\.com|cdn\.tailwindcss\.com/i },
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

if (!fs.existsSync(DIST)) {
  console.error("[audit-dist] dist/ does not exist.");
  process.exit(1);
}

const files = walk(DIST);
const violations = [];

for (const file of files) {
  const ext = path.extname(file).toLowerCase();
  if (!TEXT_EXTS.has(ext)) continue;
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
}

if (violations.length > 0) {
  console.error("[audit-dist] FAILED export boundary audit:");
  for (const v of violations) console.error(`  - ${v}`);
  process.exit(1);
}

console.log(`[audit-dist] PASSED (${files.length} files scanned, mode=${mode}, 0 violations)`);
