/**
 * Fail-closed Cloudflare Pages deployment verifier & wrapper for LogaLab Public.
 *
 * Enforces:
 * 1. Exact dist_tree_sha256 parity between dist/ on disk and the verified release-record.json
 * 2. Strict environment <-> Cloudflare Pages project binding (staging can NEVER deploy to production)
 * 3. Staging builds MUST include Cloudflare Pages _headers with 'X-Robots-Tag: noindex, nofollow'
 *    and MUST declare cloudflare_access_required=true so unauthenticated public exposure is blocked
 * 4. Demo builds (is_demo: true) are strictly rejected from Cloudflare staging/production deploys
 *
 * Supports `--dry-run` for full offline CI verification without Cloudflare credentials.
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { APPROVED_ENVIRONMENT_TARGETS, computeDistTreeSha256 } from "./release-pin.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..", "..");

function parseCli(argv) {
  const get = (flag) => {
    const idx = argv.indexOf(flag);
    return idx >= 0 ? argv[idx + 1] : null;
  };
  return {
    distDir: path.resolve(get("--dist") || path.join(ROOT, "dist")),
    recordPath: get("--record"),
    projectName: get("--project"),
    environment: get("--environment"),
    branch: get("--branch") || null,
    dryRun: argv.includes("--dry-run"),
  };
}

export function verifyAndDeployCloudflarePages({
  distDir,
  recordPath,
  projectName,
  environment,
  branch = null,
  dryRun = false,
}) {
  const fail = (msg) => {
    throw new Error(`Cloudflare Pages deploy blocked: ${msg}`);
  };

  if (!recordPath || !projectName || !environment) {
    fail("Missing required flags: --record, --project, --environment");
  }
  if (environment !== "staging" && environment !== "production") {
    fail(`Unsupported target environment "${environment}" (must be staging or production)`);
  }
  const absDist = path.resolve(distDir);
  const absRecord = path.resolve(recordPath);
  if (!fs.existsSync(absDist)) fail(`dist directory not found: ${absDist}`);
  if (!fs.existsSync(absRecord)) fail(`release-record.json not found: ${absRecord}`);

  const record = JSON.parse(fs.readFileSync(absRecord, "utf8"));
  if (record.schema_version !== "logalab_release_record_v1") {
    fail(`Invalid release record schema "${record.schema_version}"`);
  }
  if (record.environment !== environment) {
    fail(`Environment mismatch: release record is for "${record.environment}", requested "${environment}"`);
  }
  if (!record.owner_approval || record.owner_approval.approved !== true) {
    fail("Release record lacks explicit owner_approval.approved === true");
  }

  const expectedTarget = APPROVED_ENVIRONMENT_TARGETS[environment];
  if (projectName !== expectedTarget.cloudflare_pages_project) {
    fail(
      `Cloudflare Pages project "${projectName}" is not approved for "${environment}" (expected exact "${expectedTarget.cloudflare_pages_project}")`
    );
  }
  const effectiveBranch = branch || expectedTarget.deploy_branch;
  if (effectiveBranch !== expectedTarget.deploy_branch) {
    fail(
      `Deploy branch "${effectiveBranch}" is not approved for "${environment}" (expected exact "${expectedTarget.deploy_branch}")`
    );
  }
  const pinnedProject = record.deployment?.cloudflare_pages_project || null;
  if (pinnedProject && pinnedProject !== projectName) {
    fail(`Cloudflare Pages project mismatch: manifest pinned "${pinnedProject}", requested "${projectName}"`);
  }
  const pinnedOrigin =
    typeof record.deployment?.target_origin === "string" && record.deployment.target_origin.trim()
      ? record.deployment.target_origin.trim().replace(/\/+$/, "").toLowerCase()
      : null;
  if (pinnedOrigin && pinnedOrigin !== expectedTarget.target_origin) {
    fail(
      `Target origin "${pinnedOrigin}" is not approved for "${environment}" (expected exact "${expectedTarget.target_origin}")`
    );
  }
  if (record.deployment && record.deployment.cloudflare_access_required === false) {
    fail(`Protected acceptance requires cloudflare_access_required === true on "${environment}"`);
  }

  // Verify dist/ is NOT a demo build and exact dist_tree_sha256 matches the verified release record
  const idxPath = path.join(absDist, "data", "index.json");
  if (!fs.existsSync(idxPath)) fail("dist/data/index.json is missing");
  const idx = JSON.parse(fs.readFileSync(idxPath, "utf8"));
  if (idx.is_demo !== false) {
    fail("Refusing to deploy demo_preview build (is_demo !== false) to staging/production Cloudflare Pages");
  }

  const headersPath = path.join(absDist, "_headers");
  if (!fs.existsSync(headersPath)) {
    fail("dist/_headers is missing (Cloudflare Pages security headers required)");
  }
  const hdrText = fs.readFileSync(headersPath, "utf8");
  if (environment === "staging") {
    if (!/X-Robots-Tag:\s*noindex,\s*nofollow/i.test(hdrText)) {
      fail("Private staging dist/_headers MUST include 'X-Robots-Tag: noindex, nofollow'");
    }
    if (record.deployment && record.deployment.cloudflare_access_required === false) {
      fail("Private staging deployments MUST require Cloudflare Access (cloudflare_access_required !== false)");
    }
  }

  const actual = computeDistTreeSha256(absDist);
  if (actual.treeSha256 !== String(record.dist_tree_sha256 || "").toLowerCase()) {
    fail(
      `dist_tree_sha256 mismatch before deploy: disk=${actual.treeSha256}, release-record=${record.dist_tree_sha256}`
    );
  }

  const deployBranch = branch || (environment === "production" ? "main" : "staging");
  const wranglerArgs = [
    "wrangler",
    "pages",
    "deploy",
    absDist,
    "--project-name",
    projectName,
    "--branch",
    deployBranch,
    "--commit-hash",
    record.public_code_sha,
    "--commit-message",
    `LogaLab ${record.is_rollback ? "rollback" : "release"} ${record.release_id} (${environment})`,
  ];

  const summary = {
    verified: true,
    dry_run: Boolean(dryRun),
    release_id: record.release_id,
    environment,
    cloudflare_pages_project: projectName,
    branch: deployBranch,
    target_origin: record.deployment?.target_origin || null,
    cloudflare_access_required: environment === "staging" || record.deployment?.cloudflare_access_required === true,
    dist_file_count: actual.fileCount,
    dist_tree_sha256: actual.treeSha256,
    command: `npx ${wranglerArgs.join(" ")}`,
  };

  if (dryRun) {
    console.log(`[deploy-cloudflare-pages] DRY-RUN VERIFIED: ${JSON.stringify(summary)}`);
    return summary;
  }

  if (!process.env.CLOUDFLARE_API_TOKEN || !process.env.CLOUDFLARE_ACCOUNT_ID) {
    fail("CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID environment variables are required for live deployment");
  }
  const res = spawnSync("npx", wranglerArgs, { stdio: "inherit", env: process.env });
  if (res.status !== 0) {
    fail(`wrangler pages deploy exited with status ${res.status}`);
  }
  console.log(`[deploy-cloudflare-pages] DEPLOYED OK release_id=${record.release_id} project=${projectName}`);
  return summary;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    verifyAndDeployCloudflarePages(parseCli(process.argv.slice(2)));
  } catch (err) {
    console.error(`[deploy-cloudflare-pages] ERROR: ${err.message}`);
    process.exit(1);
  }
}
