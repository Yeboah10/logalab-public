/**
 * Non-circular release manifest verification, input digest validation, extra-ZIP rejection,
 * deterministic dist tree hashing, and append-only trusted historical ledger verification for rollback.
 *
 * Architecture invariant:
 * - The approval manifest (`release-pin.json`) MUST reside OUTSIDE `inputsRoot` (e.g., on a separate
 *   manifests/governance commit) so `inputs_repo_sha` pins an immutable Git commit containing ONLY
 *   the inputs (`roster/`, `sources/`, `bundles/`) with zero circular SHA dependency.
 * - For rollback, the trusted historical `dist_tree_sha256` lives in a separate append-only
 *   `release-record.json` committed after the original release — never mutating the approved input
 *   or approval manifest commits.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { unzipSync } from "fflate";
import { VALID_PUBLICATION_MODES } from "../pipeline/publication-policy.mjs";
import { VALID_PUBLICATION_SCOPES } from "../pipeline/publication-scope.mjs";
import { loadSourceMap, resolveSource } from "../pipeline/source-map.mjs";

const SHA256_RE = /^[a-f0-9]{64}$/i;
const GIT_SHA_RE = /^[a-f0-9]{40}$/i;
const ISO_UTC_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * Explicit lifecycle-based deployment targets (1 January 2027 Owner architecture):
 *   - protected_staging:    https://logalab-public-staging.pages.dev    (Access REQUIRED, noindex)
 *   - protected_production: https://logalab-public-production.pages.dev (Access REQUIRED, noindex)
 *   - public_production:    https://logalab.egberi.com                  (Requires separate Owner public launch authorization)
 *   - deferred_permanent:   https://logalab.ng / https://staging.logalab.ng (Disabled & strictly rejected)
 */
export const APPROVED_LIFECYCLE_TARGETS = Object.freeze({
  protected_staging: Object.freeze({
    deployment_stage: "protected_staging",
    environment: "staging",
    target_origin: "https://logalab-public-staging.pages.dev",
    cloudflare_pages_project: "logalab-public-staging",
    deploy_branch: "staging",
    cloudflare_access_required: true,
    requires_public_launch_authorization: false,
  }),
  protected_production: Object.freeze({
    deployment_stage: "protected_production",
    environment: "production",
    target_origin: "https://logalab-public-production.pages.dev",
    cloudflare_pages_project: "logalab-public-production",
    deploy_branch: "main",
    cloudflare_access_required: true,
    requires_public_launch_authorization: false,
  }),
  public_production: Object.freeze({
    deployment_stage: "public_production",
    environment: "production",
    target_origin: "https://logalab.egberi.com",
    cloudflare_pages_project: "logalab-public-production",
    deploy_branch: "main",
    cloudflare_access_required: false,
    requires_public_launch_authorization: true,
  }),
});

export const DEFERRED_TARGETS = Object.freeze({
  permanent_production: "https://logalab.ng",
  permanent_staging: "https://staging.logalab.ng",
});

// Backward-compatible default stage mapping by environment
export const APPROVED_ENVIRONMENT_TARGETS = Object.freeze({
  staging: APPROVED_LIFECYCLE_TARGETS.protected_staging,
  production: APPROVED_LIFECYCLE_TARGETS.protected_production,
});

const ALLOWED_CORRECTIONS_EMAILS = new Set(["corrections@egberi.com", "corrections@logalab.ng"]);

export function validateEnvironmentTarget(environment, deployment, fail, { ownerApproval = null } = {}) {
  if (environment !== "staging" && environment !== "production") {
    fail(`unsupported environment "${environment}"`);
  }
  if (!deployment || typeof deployment !== "object" || Array.isArray(deployment)) {
    fail("deployment metadata object is mandatory");
  }

  for (const field of [
    "deployment_stage",
    "target_origin",
    "cloudflare_pages_project",
    "deploy_branch",
    "cloudflare_access_required",
    "corrections_email",
  ]) {
    if (deployment[field] === undefined || deployment[field] === null || deployment[field] === "") {
      fail(`deployment.${field} is mandatory and cannot be omitted or empty`);
    }
  }

  if (typeof deployment.cloudflare_access_required !== "boolean") {
    fail(
      `deployment.cloudflare_access_required must be a strict boolean (got ${typeof deployment.cloudflare_access_required})`
    );
  }

  const stage = typeof deployment.deployment_stage === "string" ? deployment.deployment_stage.trim() : "";
  const expected = APPROVED_LIFECYCLE_TARGETS[stage];
  if (!expected) {
    fail(
      `deployment.deployment_stage "${stage}" is not approved (expected protected_staging, protected_production, or public_production)`
    );
  }
  if (expected.environment !== environment) {
    fail(
      `deployment_stage "${stage}" is not approved for environment "${environment}" (requires environment "${expected.environment}")`
    );
  }

  const actualOrigin =
    typeof deployment.target_origin === "string" ? deployment.target_origin.trim().replace(/\/+$/, "").toLowerCase() : "";
  if (actualOrigin === DEFERRED_TARGETS.permanent_production || actualOrigin === DEFERRED_TARGETS.permanent_staging) {
    fail(`target_origin "${actualOrigin}" is the deferred permanent domain and is not yet authorized for deployment`);
  }
  if (actualOrigin !== expected.target_origin) {
    fail(
      `target_origin "${actualOrigin}" is not approved for stage "${stage}" (${environment}); expected exact "${expected.target_origin}"`
    );
  }

  const actualProject =
    typeof deployment.cloudflare_pages_project === "string" ? deployment.cloudflare_pages_project.trim() : "";
  if (actualProject !== expected.cloudflare_pages_project) {
    fail(
      `cloudflare_pages_project "${actualProject}" is not approved for stage "${stage}" (expected exact "${expected.cloudflare_pages_project}")`
    );
  }

  const actualBranch = typeof deployment.deploy_branch === "string" ? deployment.deploy_branch.trim() : "";
  if (actualBranch !== expected.deploy_branch) {
    fail(
      `deploy_branch "${actualBranch}" is not approved for stage "${stage}" (expected exact "${expected.deploy_branch}")`
    );
  }

  if (deployment.cloudflare_access_required !== expected.cloudflare_access_required) {
    fail(
      `cloudflare_access_required must be ${expected.cloudflare_access_required} for stage "${stage}" (got ${deployment.cloudflare_access_required})`
    );
  }

  const email = typeof deployment.corrections_email === "string" ? deployment.corrections_email.trim().toLowerCase() : "";
  if (!ALLOWED_CORRECTIONS_EMAILS.has(email)) {
    fail(`deployment.corrections_email "${email}" is not an approved public corrections address`);
  }

  const launchRef =
    typeof deployment.public_launch_approval_reference === "string" && deployment.public_launch_approval_reference.trim()
      ? deployment.public_launch_approval_reference.trim()
      : null;

  if (expected.requires_public_launch_authorization) {
    if (!launchRef || launchRef.length < 3) {
      fail(
        'public_production stage (https://logalab.egberi.com) requires a separate explicit deployment.public_launch_approval_reference'
      );
    }
    if (
      ownerApproval &&
      typeof ownerApproval.approval_reference === "string" &&
      launchRef === ownerApproval.approval_reference.trim()
    ) {
      fail(
        "deployment.public_launch_approval_reference must be a separate Owner public cutover authorization distinct from owner_approval.approval_reference"
      );
    }
  } else if (launchRef !== null) {
    fail(`deployment.public_launch_approval_reference must not be set on protected stage "${stage}"`);
  }

  return expected;
}

export function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function walkSorted(dir, rootDir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkSorted(full, rootDir, out);
    else out.push(path.relative(rootDir, full).replace(/\\/g, "/"));
  }
  return out;
}

export function isPathInside(parentDir, targetPath) {
  const rel = path.relative(path.resolve(parentDir), path.resolve(targetPath));
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

function resolveInsideInputs(inputsRoot, relPath, label, fail) {
  if (typeof relPath !== "string" || !relPath.trim()) fail(`${label}: path must be a non-empty relative string`);
  if (path.isAbsolute(relPath)) fail(`${label}: path must be relative to inputsRoot`);
  const rootAbs = path.resolve(inputsRoot);
  const abs = path.resolve(rootAbs, relPath);
  if (!isPathInside(rootAbs, abs)) {
    fail(`${label}: path "${relPath}" escapes inputsRoot`);
  }
  return abs;
}

function findAllZipFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name === ".git") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) findAllZipFiles(full, out);
    else if (entry.name.toLowerCase().endsWith(".zip")) out.push(path.resolve(full));
  }
  return out;
}

function readBundleManifestFromZip(zipAbs, fail, label) {
  let entries;
  try {
    entries = unzipSync(new Uint8Array(fs.readFileSync(zipAbs)));
  } catch (err) {
    fail(`${label}: invalid ZIP archive (${err.message})`);
  }
  const keys = Object.keys(entries).filter((k) => k === "release_manifest.json" || k.endsWith("/release_manifest.json"));
  if (keys.length !== 1) fail(`${label}: expected exactly one release_manifest.json inside bundle ZIP`);
  try {
    return JSON.parse(Buffer.from(entries[keys[0]]).toString("utf8"));
  } catch (err) {
    fail(`${label}: malformed release_manifest.json (${err.message})`);
  }
}

/** Deterministic SHA-256 over relative paths and contents of every file in dist/. */
export function computeDistTreeSha256(distDir) {
  if (!fs.existsSync(distDir)) throw new Error(`dist directory not found: ${distDir}`);
  const rels = walkSorted(distDir, distDir);
  const hash = crypto.createHash("sha256");
  for (const rel of rels) {
    hash.update(rel);
    hash.update("\0");
    hash.update(sha256File(path.join(distDir, rel)));
    hash.update("\n");
  }
  return { fileCount: rels.length, treeSha256: hash.digest("hex") };
}

/**
 * Validate a trusted historical release-record.json from the append-only governance ledger
 * against the verified release-pin.json manifest so rollback cannot be weakened or pointed
 * at a mismatched/tampered historical record.
 */
export function verifyTrustedRollbackRecord(trustedRecord, { verifiedPin, manifestSha256 }) {
  const fail = (msg) => {
    throw new Error(`Invalid trusted rollback record: ${msg}`);
  };
  if (!trustedRecord || typeof trustedRecord !== "object") fail("trusted record must be an object");
  if (trustedRecord.schema_version !== "logalab_release_record_v1") {
    fail(`schema_version must be logalab_release_record_v1 (got "${trustedRecord.schema_version}")`);
  }
  if (trustedRecord.release_id !== verifiedPin.releaseId) {
    fail(`release_id "${trustedRecord.release_id}" does not match manifest "${verifiedPin.releaseId}"`);
  }
  if (trustedRecord.environment !== verifiedPin.environment) {
    fail(`environment "${trustedRecord.environment}" does not match manifest "${verifiedPin.environment}"`);
  }
  if ((trustedRecord.public_code_sha || "").toLowerCase() !== verifiedPin.publicCodeSha) {
    fail("public_code_sha does not match manifest");
  }
  if ((trustedRecord.inputs_repo_sha || "").toLowerCase() !== verifiedPin.inputsRepoSha) {
    fail("inputs_repo_sha does not match manifest");
  }
  if (manifestSha256 && (trustedRecord.manifest_sha256 || "").toLowerCase() !== manifestSha256.toLowerCase()) {
    fail(`manifest_sha256 "${trustedRecord.manifest_sha256}" does not match approved manifest digest "${manifestSha256}"`);
  }
  if (trustedRecord.publication_mode !== verifiedPin.publicationMode) {
    fail(`publication_mode "${trustedRecord.publication_mode}" does not match manifest "${verifiedPin.publicationMode}"`);
  }
  if (trustedRecord.publication_scope !== verifiedPin.publicationScope) {
    fail(`publication_scope "${trustedRecord.publication_scope}" does not match manifest "${verifiedPin.publicationScope}"`);
  }
  if ((trustedRecord.roster_sha256 || "").toLowerCase() !== verifiedPin.rosterSha256) {
    fail("roster_sha256 does not match verified roster");
  }
  if ((trustedRecord.sources_sha256 || "").toLowerCase() !== verifiedPin.sourcesSha256) {
    fail("sources_sha256 does not match verified source map");
  }
  if (!SHA256_RE.test(trustedRecord.dist_tree_sha256 || "")) {
    fail("dist_tree_sha256 must be a valid 64-hex SHA-256 digest");
  }
  return trustedRecord.dist_tree_sha256.toLowerCase();
}

/**
 * Validate a release-pin.json manifest and verify every pinned input file, actual checkouts,
 * owner approval, publication mode & scope, source map, archive members, extra-ZIP exclusion,
 * circular-manifest exclusion, and mandatory trusted historical ledger record on rollback.
 */
export function verifyReleasePin(
  pin,
  inputsRoot,
  {
    pinPath = null,
    manifestSha256 = null,
    expectedEnvironment = null,
    expectedCodeSha = null,
    expectedInputsSha = null,
    expectedPublicationMode = null,
    expectedPublicationScope = null,
    isRollback = false,
    trustedRecordPath = null,
    trustedRecord = null,
    activeWithdrawals = null,
  } = {}
) {
  const fail = (msg) => {
    throw new Error(`Invalid release pin: ${msg}`);
  };
  if (!pin || typeof pin !== "object") fail("pin must be an object");
  if (pinPath && isPathInside(inputsRoot, pinPath)) {
    fail(
      `circular architecture detected: release-pin.json (${pinPath}) MUST live outside inputsRoot (${inputsRoot}) in a separate approval/manifest checkout`
    );
  }
  if (trustedRecordPath && isPathInside(inputsRoot, trustedRecordPath)) {
    fail(
      `circular architecture detected: trusted release-record.json (${trustedRecordPath}) MUST live outside inputsRoot (${inputsRoot})`
    );
  }

  if (pin.schema_version !== "logalab_release_pin_v1") fail("schema_version must be logalab_release_pin_v1");
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}-[a-z0-9-]+$/.test(pin.release_id || "")) fail("invalid release_id");
  if (pin.environment !== "staging" && pin.environment !== "production") {
    fail("environment must be staging or production");
  }
  if (expectedEnvironment && pin.environment !== expectedEnvironment) {
    fail(`environment "${pin.environment}" does not match target "${expectedEnvironment}"`);
  }
  if (!GIT_SHA_RE.test(pin.public_code_sha || "")) fail("public_code_sha must be a 40-char git commit SHA");
  if (expectedCodeSha && pin.public_code_sha.toLowerCase() !== expectedCodeSha.toLowerCase()) {
    fail(`checked-out code SHA ${expectedCodeSha} does not match pinned public_code_sha ${pin.public_code_sha}`);
  }
  if (!GIT_SHA_RE.test(pin.inputs_repo_sha || "")) {
    fail("inputs_repo_sha must be an immutable 40-char git commit SHA");
  }
  if (expectedInputsSha && pin.inputs_repo_sha.toLowerCase() !== expectedInputsSha.toLowerCase()) {
    fail(`checked-out inputs SHA ${expectedInputsSha} does not match pinned inputs_repo_sha ${pin.inputs_repo_sha}`);
  }
  if (!ISO_UTC_RE.test(pin.release_timestamp || "")) {
    fail("release_timestamp must be a fixed ISO-8601 UTC timestamp (e.g. 2026-12-28T15:00:00.000Z)");
  }
  if (!VALID_PUBLICATION_MODES.has(pin.publication_mode)) fail(`invalid publication_mode "${pin.publication_mode}"`);
  if (expectedPublicationMode && pin.publication_mode !== expectedPublicationMode) {
    fail(`publication_mode "${pin.publication_mode}" does not match requested "${expectedPublicationMode}"`);
  }
  if (!VALID_PUBLICATION_SCOPES.has(pin.publication_scope)) {
    fail(
      `invalid or missing publication_scope "${pin.publication_scope}" (expected bayelsa_pilot_120m, bayelsa_pilot_12m, or national_774)`
    );
  }
  if (expectedPublicationScope && pin.publication_scope !== expectedPublicationScope) {
    fail(`publication_scope "${pin.publication_scope}" does not match requested "${expectedPublicationScope}"`);
  }
  if (pin.official_window_end_month !== undefined && pin.official_window_end_month !== null) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(pin.official_window_end_month)) {
      fail(`invalid official_window_end_month "${pin.official_window_end_month}" (expected YYYY-MM)`);
    }
  }

  // Validate canonical inputs-pack-manifest.json digest when bound into the pin
  let inputsPackManifestSha256 = null;
  if (pin.inputs_pack_manifest && typeof pin.inputs_pack_manifest === "object") {
    const ipm = pin.inputs_pack_manifest;
    if (!SHA256_RE.test(ipm.sha256 || "")) {
      fail("inputs_pack_manifest.sha256 must be a valid 64-hex SHA-256");
    }
    const ipmAbs = resolveInsideInputs(inputsRoot, ipm.path || "inputs-pack-manifest.json", "inputs_pack_manifest", fail);
    if (!fs.existsSync(ipmAbs)) fail(`inputs_pack_manifest not found: ${ipm.path}`);
    const actualIpmSha = sha256File(ipmAbs);
    if (actualIpmSha !== ipm.sha256.toLowerCase()) {
      fail(`inputs_pack_manifest SHA-256 mismatch: expected ${ipm.sha256}, observed ${actualIpmSha}`);
    }
    inputsPackManifestSha256 = actualIpmSha;
  }

  // Explicit owner approval in manifest (typed workflow string alone is never sufficient)
  const appr = pin.owner_approval;
  if (
    !appr ||
    typeof appr !== "object" ||
    appr.approved !== true ||
    typeof appr.approved_by !== "string" ||
    !appr.approved_by.trim() ||
    !ISO_UTC_RE.test(appr.approved_at || "") ||
    typeof appr.approval_reference !== "string" ||
    appr.approval_reference.trim().length < 3
  ) {
    fail("owner_approval must explicitly set approved: true, approved_by, ISO-8601 UTC approved_at, and approval_reference");
  }

  // Certified roster verification
  if (
    !pin.roster ||
    pin.roster.certified !== true ||
    typeof pin.roster.version_code !== "string" ||
    !pin.roster.version_code.trim() ||
    !SHA256_RE.test(pin.roster.sha256 || "")
  ) {
    fail("roster must specify certified: true, version_code, and a valid 64-hex sha256");
  }
  const rosterAbs = resolveInsideInputs(inputsRoot, pin.roster.path, "roster", fail);
  if (!fs.existsSync(rosterAbs)) fail(`pinned roster file not found: ${pin.roster.path}`);
  const actualRosterSha = sha256File(rosterAbs);
  if (actualRosterSha !== pin.roster.sha256.toLowerCase()) {
    fail(`roster SHA-256 mismatch: expected ${pin.roster.sha256}, observed ${actualRosterSha}`);
  }

  // Mandatory reviewed source map verification (no generic fallback allowed for live/staging releases)
  if (!pin.sources || typeof pin.sources !== "object" || !SHA256_RE.test(pin.sources.sha256 || "")) {
    fail("sources (path and valid 64-hex sha256) is required for pinned releases");
  }
  const sourcesAbs = resolveInsideInputs(inputsRoot, pin.sources.path, "sources", fail);
  if (!fs.existsSync(sourcesAbs)) fail(`pinned sources file not found: ${pin.sources.path}`);
  const actualSourcesSha = sha256File(sourcesAbs);
  if (actualSourcesSha !== pin.sources.sha256.toLowerCase()) {
    fail(`sources SHA-256 mismatch: expected ${pin.sources.sha256}, observed ${actualSourcesSha}`);
  }
  const sourceMap = loadSourceMap(sourcesAbs, { required: true });

  // Exact bundle list verification
  if (!Array.isArray(pin.bundles) || pin.bundles.length === 0) {
    fail("bundles array must contain at least one pinned bundle");
  }
  const verifiedBundles = [];
  const bundleAbsSet = new Set();
  const rootAbs = path.resolve(inputsRoot);

  for (const b of pin.bundles) {
    if (!MONTH_RE.test(b?.sharing_month || "")) fail(`bundle ${b?.path}: invalid sharing_month`);
    if (!Number.isInteger(b?.release_version) || b.release_version < 1) {
      fail(`bundle ${b?.path}: invalid release_version`);
    }
    if (!SHA256_RE.test(b?.bundle_sha256 || "")) fail(`bundle ${b?.path}: bundle_sha256 must be 64-hex`);
    if (!SHA256_RE.test(b?.workbook_sha256 || "")) fail(`bundle ${b?.path}: workbook_sha256 must be 64-hex`);
    if (b.zip_member !== undefined && b.zip_member !== null && (typeof b.zip_member !== "string" || !b.zip_member.trim())) {
      fail(`bundle ${b?.path}: zip_member must be a non-empty string or null`);
    }
    const abs = resolveInsideInputs(inputsRoot, b.path, `bundle ${b.path}`, fail);
    if (bundleAbsSet.has(abs)) fail(`duplicate pinned bundle path: ${b.path}`);
    if (!fs.existsSync(abs)) fail(`pinned bundle not found: ${b.path}`);

    const actualBundleSha = sha256File(abs);
    if (actualBundleSha !== b.bundle_sha256.toLowerCase()) {
      fail(`bundle ${b.path} SHA-256 mismatch: expected ${b.bundle_sha256}, observed ${actualBundleSha}`);
    }

    const bManifest = readBundleManifestFromZip(abs, fail, `bundle ${b.path}`);
    if (bManifest.periods?.sharing_month !== b.sharing_month || bManifest.release_version !== b.release_version) {
      fail(
        `bundle ${b.path}: internal manifest period/version (${bManifest.periods?.sharing_month}/v${bManifest.release_version}) does not match pin (${b.sharing_month}/v${b.release_version})`
      );
    }
    const primaryEvidence = Array.isArray(bManifest.source_evidence_digests)
      ? bManifest.source_evidence_digests.find((d) => d && d.role === "primary_workbook") || null
      : null;
    if (!primaryEvidence || !SHA256_RE.test(primaryEvidence.sha256 || "")) {
      fail(`bundle ${b.path}: missing primary_workbook digest inside bundle manifest`);
    }
    if (primaryEvidence.sha256.toLowerCase() !== b.workbook_sha256.toLowerCase()) {
      fail(
        `bundle ${b.path}: workbook_sha256 mismatch (pin ${b.workbook_sha256}, bundle primary_workbook ${primaryEvidence.sha256})`
      );
    }

    const expectedZipMember = b.zip_member ? b.zip_member.trim() : primaryEvidence.zip_member || null;
    resolveSource(sourceMap, {
      sharingMonth: b.sharing_month,
      releaseVersion: b.release_version,
      documentSha256: b.workbook_sha256,
      expectedZipMember,
      requireVerified: true,
    });

    bundleAbsSet.add(abs);
    verifiedBundles.push({
      path: b.path,
      absPath: abs,
      sharingMonth: b.sharing_month,
      releaseVersion: b.release_version,
      bundleSha256: actualBundleSha,
      workbookSha256: primaryEvidence.sha256.toLowerCase(),
      zipMember: expectedZipMember,
    });
  }

  // Reject any extra unapproved .zip files anywhere inside inputsRoot
  const allZipsInInputs = findAllZipFiles(rootAbs);
  for (const foundZip of allZipsInInputs) {
    if (!bundleAbsSet.has(foundZip)) {
      const rel = path.relative(rootAbs, foundZip).replace(/\\/g, "/");
      fail(`unapproved extra bundle ZIP present in inputs: ${rel}`);
    }
  }

  const withdrawalsPath =
    pin.withdrawals?.path ? resolveInsideInputs(inputsRoot, pin.withdrawals.path, "withdrawals", fail) : null;

  const ownerApprovalObj = {
    approved: true,
    approved_by: appr.approved_by.trim(),
    approved_at: appr.approved_at,
    approval_reference: appr.approval_reference.trim(),
  };

  // Mandatory deployment metadata validation (never coerce non-booleans or silently omit deployment)
  validateEnvironmentTarget(pin.environment, pin.deployment, fail, { ownerApproval: ownerApprovalObj });

  const verified = {
    releaseId: pin.release_id,
    environment: pin.environment,
    publicCodeSha: pin.public_code_sha.toLowerCase(),
    inputsRepoSha: pin.inputs_repo_sha.toLowerCase(),
    inputsPackManifestSha256,
    releaseTimestamp: pin.release_timestamp,
    publicationMode: pin.publication_mode,
    publicationScope: pin.publication_scope,
    officialWindowEndMonth: pin.official_window_end_month || null,
    rosterVersionCode: pin.roster.version_code,
    rosterPath: rosterAbs,
    rosterSha256: actualRosterSha,
    sourcesPath: sourcesAbs,
    sourcesSha256: actualSourcesSha,
    withdrawalsPath,
    bundles: verifiedBundles,
    bundlePaths: verifiedBundles.map((b) => b.absPath),
    previousReleaseId: pin.previous_release_id || null,
    expectedDistTreeSha256: null,
    deployment: {
      deployment_stage: pin.deployment.deployment_stage.trim(),
      target_origin: pin.deployment.target_origin.trim().replace(/\/+$/, "").toLowerCase(),
      cloudflare_pages_project: pin.deployment.cloudflare_pages_project.trim(),
      deploy_branch: pin.deployment.deploy_branch.trim(),
      cloudflare_access_required: pin.deployment.cloudflare_access_required,
      public_launch_approval_reference:
        typeof pin.deployment.public_launch_approval_reference === "string" &&
        pin.deployment.public_launch_approval_reference.trim()
          ? pin.deployment.public_launch_approval_reference.trim()
          : null,
      access_policy_ref:
        typeof pin.deployment.access_policy_ref === "string" && pin.deployment.access_policy_ref.trim()
          ? pin.deployment.access_policy_ref.trim()
          : null,
      corrections_email: pin.deployment.corrections_email.trim().toLowerCase(),
    },
    trustedRollbackRecordSha256: null,
    ownerApproval: ownerApprovalObj,
  };

  // Rollback requires a separate trusted historical release-record.json (never mutating approved input/manifest commits!)
  let loadedTrustedRecord = trustedRecord;
  let trustedRecordDigest = null;
  if (trustedRecordPath) {
    const absRec = path.resolve(trustedRecordPath);
    if (!fs.existsSync(absRec)) fail(`trusted rollback record not found: ${trustedRecordPath}`);
    trustedRecordDigest = sha256File(absRec);
    loadedTrustedRecord = JSON.parse(fs.readFileSync(absRec, "utf8"));
  }
  if (isRollback) {
    if (!loadedTrustedRecord) {
      fail("rollback requires a separate trusted historical release-record.json (--trusted-record)");
    }
    const effectiveManifestSha = manifestSha256 || (pinPath ? sha256File(pinPath) : null);
    verified.expectedDistTreeSha256 = verifyTrustedRollbackRecord(loadedTrustedRecord, {
      verifiedPin: verified,
      manifestSha256: effectiveManifestSha,
    });
    verified.trustedRollbackRecordSha256 = trustedRecordDigest;

    // Prevent infrastructure rollback from silently restoring withdrawn financial records
    const wList = Array.isArray(activeWithdrawals)
      ? activeWithdrawals
      : withdrawalsPath && fs.existsSync(withdrawalsPath)
      ? JSON.parse(fs.readFileSync(withdrawalsPath, "utf8"))
      : [];
    for (const w of wList) {
      const hit = verifiedBundles.find(
        (b) => b.sharingMonth === w.sharing_month && b.releaseVersion === Number(w.release_version)
      );
      if (hit) {
        fail(
          `rollback blocked: target release restores withdrawn financial record ${w.sharing_month}/v${w.release_version}`
        );
      }
    }
  } else if (loadedTrustedRecord) {
    const effectiveManifestSha = manifestSha256 || (pinPath ? sha256File(pinPath) : null);
    verified.expectedDistTreeSha256 = verifyTrustedRollbackRecord(loadedTrustedRecord, {
      verifiedPin: verified,
      manifestSha256: effectiveManifestSha,
    });
    verified.trustedRollbackRecordSha256 = trustedRecordDigest;
  }

  return verified;
}

export function buildReleaseRecord({
  releaseId,
  environment,
  publicCodeSha,
  inputsRepoSha,
  inputsPackManifestSha256 = null,
  manifestCommitSha = null,
  manifestSha256,
  releaseTimestamp,
  publicationMode,
  publicationScope,
  officialWindowEndMonth = null,
  rosterVersion,
  rosterSha256,
  sourcesSha256,
  bundles,
  distDir,
  ownerApproval = null,
  deployment = null,
  previousReleaseId = null,
  expectedDistTreeSha256 = null,
  trustedRollbackRecordSha256 = null,
  isRollback = false,
}) {
  const distSummary = computeDistTreeSha256(distDir);
  if (isRollback && !SHA256_RE.test(expectedDistTreeSha256 || "")) {
    throw new Error("Rollback verification failed: trusted historical dist_tree_sha256 is required");
  }
  if (expectedDistTreeSha256 && distSummary.treeSha256 !== expectedDistTreeSha256.toLowerCase()) {
    throw new Error(
      `Dist tree SHA-256 mismatch: expected ${expectedDistTreeSha256.toLowerCase()}, got ${distSummary.treeSha256}`
    );
  }
  return {
    schema_version: "logalab_release_record_v1",
    release_id: releaseId,
    previous_release_id: previousReleaseId,
    environment,
    is_rollback: Boolean(isRollback),
    release_timestamp: releaseTimestamp,
    built_at: new Date().toISOString(),
    public_code_sha: publicCodeSha,
    inputs_repo_sha: inputsRepoSha,
    inputs_pack_manifest_sha256: inputsPackManifestSha256 ? inputsPackManifestSha256.toLowerCase() : null,
    manifest_commit_sha: manifestCommitSha ? manifestCommitSha.toLowerCase() : null,
    manifest_sha256: manifestSha256,
    publication_mode: publicationMode,
    publication_scope: publicationScope,
    official_window_end_month: officialWindowEndMonth,
    deployment,
    owner_approval: ownerApproval,
    roster_version: rosterVersion,
    roster_sha256: rosterSha256,
    sources_sha256: sourcesSha256,
    bundles: bundles.map((b) => ({
      path: b.path,
      sharing_month: b.sharingMonth,
      release_version: b.releaseVersion,
      bundle_sha256: b.bundleSha256,
      workbook_sha256: b.workbookSha256,
      zip_member: b.zipMember || null,
    })),
    dist_file_count: distSummary.fileCount,
    dist_tree_sha256: distSummary.treeSha256,
    expected_dist_tree_sha256: expectedDistTreeSha256 ? expectedDistTreeSha256.toLowerCase() : null,
    trusted_rollback_record_sha256: trustedRollbackRecordSha256,
    rollback_hash_verified: Boolean(expectedDistTreeSha256 && distSummary.treeSha256 === expectedDistTreeSha256.toLowerCase()),
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  const flag = (k) => {
    const i = args.indexOf(k);
    return i >= 0 ? args[i + 1] : null;
  };
  const cmd = args[0];
  try {
    if (cmd === "verify-pin") {
      const pinPath = flag("--pin");
      const inputsRoot = flag("--inputs-root");
      if (!pinPath || !inputsRoot) throw new Error("--pin and --inputs-root are required");
      const pin = JSON.parse(fs.readFileSync(pinPath, "utf8"));
      const verified = verifyReleasePin(pin, inputsRoot, {
        pinPath,
        manifestSha256: sha256File(pinPath),
        expectedEnvironment: flag("--environment"),
        expectedCodeSha: flag("--code-sha"),
        expectedInputsSha: flag("--inputs-sha"),
        expectedPublicationMode: flag("--publication-mode"),
        expectedPublicationScope: flag("--publication-scope"),
        isRollback: args.includes("--rollback"),
        trustedRecordPath: flag("--trusted-record"),
      });
      console.log(JSON.stringify(verified, null, 2));
    } else if (cmd === "hash-dist") {
      const distDir = flag("--dist") || "dist";
      console.log(JSON.stringify(computeDistTreeSha256(distDir), null, 2));
    } else {
      throw new Error("Usage: node scripts/release/release-pin.mjs <verify-pin|hash-dist> ...");
    }
  } catch (err) {
    console.error(`[release-pin] ERROR: ${err.message}`);
    process.exit(1);
  }
}
