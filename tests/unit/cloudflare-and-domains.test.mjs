import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createReleasePin } from "../../scripts/release/create-release-pin.mjs";
import { verifyAndDeployCloudflarePages } from "../../scripts/release/deploy-cloudflare-pages.mjs";
import { computeDistTreeSha256 } from "../../scripts/release/release-pin.mjs";
import { defaultRow, makeBundleZip, makeTestRoster } from "../helpers/bundle-fixture.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..", "..");

function runAuditDist({ cwd, mode, distDir, targetEnvironment, correctionsEmail = "corrections@logalab.ng" }) {
  const args = ["scripts/audit-dist.mjs", "--mode", mode, "--dist", distDir];
  if (targetEnvironment) args.push("--target-environment", targetEnvironment);
  return execFileSync("node", args, {
    cwd,
    encoding: "utf8",
    stdio: "pipe",
    env: { ...process.env, VITE_CORRECTIONS_EMAIL: correctionsEmail },
  });
}

function git(cwd, args) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "LogaLab Test",
      GIT_AUTHOR_EMAIL: "test@logalab.invalid",
      GIT_COMMITTER_NAME: "LogaLab Test",
      GIT_COMMITTER_EMAIL: "test@logalab.invalid",
    },
  }).trim();
}

function initGitRepo(dir) {
  fs.mkdirSync(dir, { recursive: true });
  git(dir, ["init", "-b", "main"]);
  git(dir, ["config", "user.name", "LogaLab Test"]);
  git(dir, ["config", "user.email", "test@logalab.invalid"]);
}

function commitAll(dir, msg) {
  git(dir, ["add", "-A"]);
  git(dir, ["commit", "-m", msg]);
  return git(dir, ["rev-parse", "HEAD"]);
}

function makeTempPublicCheckout(targetDir) {
  const skip = new Set(["node_modules", "dist", ".git", "tsconfig.tsbuildinfo"]);
  fs.cpSync(ROOT, targetDir, {
    recursive: true,
    filter: (src) => !skip.has(path.basename(src)),
  });
  if (fs.existsSync(path.join(targetDir, "fixtures", "demo"))) {
    fs.rmSync(path.join(targetDir, "fixtures", "demo"), { recursive: true, force: true });
  }
  if (fs.existsSync(path.join(targetDir, "public", "data"))) {
    fs.rmSync(path.join(targetDir, "public", "data"), { recursive: true, force: true });
  }
  fs.symlinkSync(path.join(ROOT, "node_modules"), path.join(targetDir, "node_modules"));
  initGitRepo(targetDir);
  return commitAll(targetDir, "Freeze public builder checkout");
}

function buildInputsSnapshot(inputsDir) {
  const roster = makeTestRoster();
  fs.mkdirSync(path.join(inputsDir, "roster"), { recursive: true });
  fs.mkdirSync(path.join(inputsDir, "sources"), { recursive: true });
  fs.mkdirSync(path.join(inputsDir, "bundles", "2026-07"), { recursive: true });

  fs.writeFileSync(path.join(inputsDir, "roster", "certified_roster.json"), JSON.stringify(roster, null, 2));

  const sha = crypto.createHash("sha256").update("sprint10-cf-2026-07-v1").digest("hex");
  const rows = roster.councils.map((c, i) =>
    defaultRow({
      place_code: c.place_code,
      jurisdiction_name: c.jurisdiction_name,
      canonical_council_name: c.canonical_council_name,
      total_net_allocation_ngn: `${700000000 + i}.00`,
      net_statutory_ngn: `${500000000 + i}.00`,
      vat_ngn: "200000000.00",
      signed_deduction_ngn: "0.00",
      net_ecology_ngn: "0.00",
    })
  );
  const zipBytes = makeBundleZip({
    sharingMonth: "2026-07",
    revenueMonth: "2026-06",
    releaseVersion: 1,
    documentSha: sha,
    manifestOverrides: { published_at: "2026-07-20" },
    allocOverrides: rows,
    reconcilOverrides: { council_count: 774, jurisdiction_count: 37, council_vs_national_diff_ngn: "0" },
  });
  fs.writeFileSync(path.join(inputsDir, "bundles", "2026-07", "2026-07-v1.zip"), zipBytes);

  const sources = [
    {
      sharing_month: "2026-07",
      release_version: 1,
      role: "primary_workbook",
      document_sha256: sha,
      publisher: "National Bureau of Statistics (NBS)",
      report_title: "FAAC July 2026 Disbursement Schedule",
      zip_member: "FAAC_2026-07_v1.xlsx",
      public_url: "https://nigerianstat.gov.ng/resource/faac-2026-07-v1.zip",
      verified: true,
    },
  ];
  fs.writeFileSync(path.join(inputsDir, "sources", "public-sources.json"), JSON.stringify(sources, null, 2));
}

test("two-repo release pin generator, logalab-public-staging.pages.dev Cloudflare Pages dry-run, rollback, and fail-closed guards", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "logalab-s10-cf-"));
  try {
    const publicDir = path.join(tmp, "public-app");
    const inputsDir = path.join(tmp, "logalab-release-inputs");
    const manifestsDir = path.join(tmp, "logalab-release-manifests");

    const publicSha = makeTempPublicCheckout(publicDir);

    initGitRepo(inputsDir);
    buildInputsSnapshot(inputsDir);
    const inputsSha = commitAll(inputsDir, "Freeze certified inputs snapshot 2026-07");

    // 1. Non-circular guard: createReleasePin MUST refuse writing inside inputsDir
    assert.throws(
      () =>
        createReleasePin({
          releaseId: "2026-07-20-bad-pin",
          environment: "staging",
          inputsRoot: inputsDir,
          outPinPath: path.join(inputsDir, "releases", "release-pin.json"),
          publicCodeSha: publicSha,
          approvedBy: "Owner",
          approvalReference: "OWNER-TEST",
        }),
      /Non-circular/
    );

    // 2. Generate approval manifest inside separate manifests repo targeting logalab-public-staging.pages.dev + corrections@egberi.com
    initGitRepo(manifestsDir);
    const pinRel = "releases/2026-07-20-staging-v1/release-pin.json";
    const pinAbs = path.join(manifestsDir, pinRel);
    const pin = createReleasePin({
      releaseId: "2026-07-20-staging-v1",
      environment: "staging",
      inputsRoot: inputsDir,
      outPinPath: pinAbs,
      publicCodeSha: publicSha,
      inputsRepoSha: inputsSha,
      rosterRel: "roster/certified_roster.json",
      sourcesRel: "sources/public-sources.json",
      publicationMode: "charts_tables",
      publicationScope: "bayelsa_pilot_120m",
      releaseTimestamp: "2026-07-20T12:00:00.000Z",
      targetOrigin: "https://logalab-public-staging.pages.dev",
      cloudflarePagesProject: "logalab-public-staging",
      correctionsEmail: "corrections@egberi.com",
      approvedBy: "Owner",
      approvalReference: "OWNER-STAGE-2026-07-20",
    });
    assert.equal(pin.deployment.target_origin, "https://logalab-public-staging.pages.dev");
    assert.equal(pin.deployment.cloudflare_pages_project, "logalab-public-staging");
    assert.equal(pin.deployment.cloudflare_access_required, true);
    assert.equal(pin.deployment.corrections_email, "corrections@egberi.com");

    const manifestSha = commitAll(manifestsDir, "Approve staging release pin 2026-07-20");

    // 3. Execute full pinned release build against our temporary publicDir checkout
    const recordOut = path.join(tmp, "release-record.json");
    const runEnv = { ...process.env };
    execFileSync(
      "node",
      [
        "scripts/release/run-pinned-release.mjs",
        "--pin",
        pinAbs,
        "--inputs-root",
        inputsDir,
        "--manifests-root",
        manifestsDir,
        "--environment",
        "staging",
        "--code-sha",
        publicSha,
        "--inputs-sha",
        inputsSha,
        "--manifest-sha",
        manifestSha,
        "--require-git",
        "--record-out",
        recordOut,
      ],
      { cwd: publicDir, stdio: "inherit", env: runEnv }
    );

    const distDir = path.join(publicDir, "dist");
    const record = JSON.parse(fs.readFileSync(recordOut, "utf8"));
    assert.equal(record.environment, "staging");
    assert.equal(record.deployment.target_origin, "https://logalab-public-staging.pages.dev");
    assert.equal(record.deployment.cloudflare_pages_project, "logalab-public-staging");

    // Verify Cloudflare Pages _headers + staging noindex + canonical origin
    const headersText = fs.readFileSync(path.join(distDir, "_headers"), "utf8");
    assert.match(headersText, /X-Robots-Tag:\s*noindex,\s*nofollow/i);
    assert.match(headersText, /X-Frame-Options:\s*DENY/i);
    const sitemapText = fs.readFileSync(path.join(distDir, "sitemap.xml"), "utf8");
    assert.match(sitemapText, /https:\/\/logalab-public-staging\.pages\.dev\//);
    const homeHtml = fs.readFileSync(path.join(distDir, "index.html"), "utf8");
    assert.match(homeHtml, /<meta name="robots" content="noindex, nofollow" \/>/);
    assert.match(homeHtml, /<link rel="canonical" href="https:\/\/logalab-public-staging\.pages\.dev\/" \/>/);

    // 4. Verify Cloudflare Pages dry-run deploy succeeds with exact project & dist digest
    const drySummary = verifyAndDeployCloudflarePages({
      distDir,
      recordPath: recordOut,
      projectName: "logalab-public-staging",
      environment: "staging",
      dryRun: true,
    });
    assert.equal(drySummary.verified, true);
    assert.equal(drySummary.dry_run, true);
    assert.equal(drySummary.cloudflare_access_required, true);
    assert.equal(drySummary.dist_tree_sha256, record.dist_tree_sha256);

    // 5. Negative fail-closed checks on Cloudflare deploy wrapper:
    // 5a. Wrong Cloudflare project name (staging -> production project)
    assert.throws(
      () =>
        verifyAndDeployCloudflarePages({
          distDir,
          recordPath: recordOut,
          projectName: "logalab-public-production",
          environment: "staging",
          dryRun: true,
        }),
      /project mismatch|production-named|not approved for (?:stage "protected_staging"|"staging")/i
    );

    // 5b. Missing noindex header in staging dist/_headers fails both audit-dist and deploy-cloudflare-pages
    const savedHeaders = fs.readFileSync(path.join(distDir, "_headers"), "utf8");
    fs.writeFileSync(path.join(distDir, "_headers"), "/*\n  X-Frame-Options: DENY\n", "utf8");
    assert.throws(
      () => runAuditDist({ cwd: publicDir, mode: "production", distDir, targetEnvironment: "staging" }),
      /X-Robots-Tag: noindex, nofollow/i
    );
    assert.throws(
      () =>
        verifyAndDeployCloudflarePages({
          distDir,
          recordPath: recordOut,
          projectName: "logalab-public-staging",
          environment: "staging",
          dryRun: true,
        }),
      /X-Robots-Tag: noindex, nofollow/i
    );
    fs.writeFileSync(path.join(distDir, "_headers"), savedHeaders, "utf8");

    // 5c. Tampering 1 byte in dist/ fails dist_tree_sha256 check before deploy
    const tamperTarget = path.join(distDir, "sitemap.xml");
    const savedSitemap = fs.readFileSync(tamperTarget, "utf8");
    fs.writeFileSync(tamperTarget, `${savedSitemap}\n<!-- tamper -->\n`, "utf8");
    assert.throws(
      () =>
        verifyAndDeployCloudflarePages({
          distDir,
          recordPath: recordOut,
          projectName: "logalab-public-staging",
          environment: "staging",
          dryRun: true,
        }),
      /dist_tree_sha256 mismatch/i
    );
    fs.writeFileSync(tamperTarget, savedSitemap, "utf8");

    // 5d. Leaking admin.logalab.ng into dist/ fails audit-dist
    fs.writeFileSync(path.join(distDir, "leak-test.txt"), "https://admin.logalab.ng/api/v1/health", "utf8");
    assert.throws(
      () => runAuditDist({ cwd: publicDir, mode: "production", distDir, targetEnvironment: "staging" }),
      /forbidden Admin hostname/i
    );
    fs.unlinkSync(path.join(distDir, "leak-test.txt"));

    // 6. Append release-record.json to manifests repo (C3) and verify deterministic rollback!
    const ledgerRel = "releases/2026-07-20-staging-v1/release-record.json";
    const ledgerAbs = path.join(manifestsDir, ledgerRel);
    fs.copyFileSync(recordOut, ledgerAbs);
    const ledgerSha = commitAll(manifestsDir, "Record trusted staging dist digest");

    const rollbackRecordOut = path.join(tmp, "rollback-record.json");
    execFileSync(
      "node",
      [
        "scripts/release/run-pinned-release.mjs",
        "--rollback",
        "--pin",
        pinAbs,
        "--trusted-record",
        ledgerAbs,
        "--inputs-root",
        inputsDir,
        "--manifests-root",
        manifestsDir,
        "--environment",
        "staging",
        "--code-sha",
        publicSha,
        "--inputs-sha",
        inputsSha,
        "--manifest-sha",
        ledgerSha,
        "--require-git",
        "--record-out",
        rollbackRecordOut,
      ],
      { cwd: publicDir, stdio: "inherit", env: runEnv }
    );
    const rbRecord = JSON.parse(fs.readFileSync(rollbackRecordOut, "utf8"));
    assert.equal(rbRecord.is_rollback, true);
    assert.equal(rbRecord.dist_tree_sha256, record.dist_tree_sha256);
    assert.equal(computeDistTreeSha256(distDir).treeSha256, record.dist_tree_sha256);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
