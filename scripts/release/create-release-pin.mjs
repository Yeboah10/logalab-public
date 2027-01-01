/**
 * Deterministic release-pin.json generator for the two-repo private release architecture:
 *   - Yeboah10/logalab-release-inputs    (immutable inputs commit SHA: roster/, sources/, bundles/)
 *   - Yeboah10/logalab-release-manifests (separate approval manifest commit + append-only release ledger)
 *
 * Computes exact SHA-256 digests directly from the frozen inputs checkout so manual hash
 * transcription errors are impossible, while keeping owner_approval explicit.
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { unzipSync } from "fflate";
import {
  CANONICAL_MANIFEST_REL,
  CANONICAL_ROSTER_REL,
  CANONICAL_SOURCES_REL,
  validateInputsPackDirectory,
} from "./inputs-pack.mjs";
import {
  APPROVED_ENVIRONMENT_TARGETS,
  APPROVED_LIFECYCLE_TARGETS,
  isPathInside,
  sha256File,
  validateEnvironmentTarget,
} from "./release-pin.mjs";

function parseCli(argv) {
  const get = (flag) => {
    const idx = argv.indexOf(flag);
    return idx >= 0 ? argv[idx + 1] : null;
  };
  return {
    releaseId: get("--release-id"),
    environment: get("--environment"),
    deploymentStage: get("--deployment-stage"),
    inputsRoot: get("--inputs-root"),
    outPinPath: get("--out"),
    publicCodeSha: get("--code-sha"),
    inputsRepoSha: get("--inputs-sha"),
    rosterRel: get("--roster-rel") || CANONICAL_ROSTER_REL,
    sourcesRel: get("--sources-rel") || CANONICAL_SOURCES_REL,
    bundlesDirRel: get("--bundles-dir-rel") || "bundles",
    publicationMode: get("--publication-mode") || "charts_tables",
    publicationScope: get("--publication-scope") || "bayelsa_pilot_120m",
    officialWindowEndMonth: get("--official-window-end") || null,
    releaseTimestamp: get("--release-timestamp") || new Date().toISOString(),
    targetOrigin: get("--target-origin"),
    cloudflarePagesProject: get("--cloudflare-project"),
    deployBranch: get("--deploy-branch"),
    publicLaunchApprovalReference: get("--public-launch-approval-reference"),
    accessPolicyRef: get("--access-policy-ref"),
    correctionsEmail: get("--corrections-email"),
    approvedBy: get("--approved-by"),
    approvalReference: get("--approval-reference"),
    approvedAt: get("--approved-at"),
    previousReleaseId: get("--previous-release-id") || null,
    requirePackManifest: argv.includes("--require-pack-manifest"),
  };
}

function walkZipFiles(dir, rootDir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name === ".git") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkZipFiles(full, rootDir, out);
    else if (entry.name.toLowerCase().endsWith(".zip")) {
      out.push(path.relative(rootDir, full).replace(/\\/g, "/"));
    }
  }
  return out;
}

function readBundleMeta(absZip) {
  const entries = unzipSync(new Uint8Array(fs.readFileSync(absZip)));
  const mKey = Object.keys(entries).find((k) => k === "release_manifest.json" || k.endsWith("/release_manifest.json"));
  if (!mKey) throw new Error(`Bundle ZIP missing release_manifest.json: ${absZip}`);
  const manifest = JSON.parse(Buffer.from(entries[mKey]).toString("utf8"));
  const primary = (manifest.source_evidence_digests || []).find(
    (s) => s && (s.role === "primary_workbook" || s.document_kind === "nbs_workbook")
  );
  if (!primary?.sha256) throw new Error(`Bundle manifest missing primary_workbook digest: ${absZip}`);
  return {
    sharingMonth: manifest.periods?.sharing_month,
    releaseVersion: Number(manifest.release_version || 1),
    workbookSha256: primary.sha256.toLowerCase(),
    zipMember: primary.original_publisher_zip_entry || primary.zip_member || null,
  };
}

export function createReleasePin({
  releaseId,
  environment,
  deploymentStage = null,
  inputsRoot,
  outPinPath,
  publicCodeSha,
  inputsRepoSha = null,
  rosterRel = CANONICAL_ROSTER_REL,
  sourcesRel = CANONICAL_SOURCES_REL,
  bundlesDirRel = "bundles",
  publicationMode = "charts_tables",
  publicationScope = "bayelsa_pilot_120m",
  officialWindowEndMonth = null,
  releaseTimestamp = new Date().toISOString(),
  targetOrigin = null,
  cloudflarePagesProject = null,
  deployBranch = null,
  cloudflareAccessRequired = undefined,
  publicLaunchApprovalReference = null,
  accessPolicyRef = null,
  correctionsEmail = null,
  approvedBy,
  approvalReference,
  approvedAt = null,
  previousReleaseId = null,
  requirePackManifest = false,
}) {
  if (!releaseId || !environment || !inputsRoot || !outPinPath || !publicCodeSha || !approvedBy || !approvalReference) {
    throw new Error(
      "Missing required arguments: --release-id, --environment, --inputs-root, --out, --code-sha, --approved-by, --approval-reference"
    );
  }
  const absInputs = path.resolve(inputsRoot);
  const absOut = path.resolve(outPinPath);
  if (isPathInside(absInputs, absOut)) {
    throw new Error("Non-circular architecture violation: --out release-pin.json MUST reside outside --inputs-root");
  }

  let resolvedInputsSha = inputsRepoSha;
  if (!resolvedInputsSha) {
    const rev = spawnSync("git", ["-C", absInputs, "rev-parse", "HEAD"], { encoding: "utf8" });
    if (rev.status !== 0) throw new Error("Could not resolve git HEAD of --inputs-root; pass --inputs-sha explicitly.");
    resolvedInputsSha = rev.stdout.trim();
  }

  const packManifestAbs = path.resolve(absInputs, CANONICAL_MANIFEST_REL);
  const hasPackManifest = fs.existsSync(packManifestAbs);
  if (requirePackManifest && !hasPackManifest) {
    throw new Error(`Missing required ${CANONICAL_MANIFEST_REL} in ${absInputs}`);
  }

  let packResult = null;
  if (hasPackManifest) {
    packResult = validateInputsPackDirectory(absInputs);
  }

  const effectiveRosterRel = packResult ? packResult.rosterPath : rosterRel;
  const effectiveSourcesRel = packResult ? packResult.sourcesPath : sourcesRel;
  const rosterAbs = path.resolve(absInputs, effectiveRosterRel);
  const sourcesAbs = path.resolve(absInputs, effectiveSourcesRel);
  const bundlesDirAbs = path.resolve(absInputs, bundlesDirRel);
  if (!fs.existsSync(rosterAbs)) throw new Error(`Roster not found: ${rosterAbs}`);
  if (!fs.existsSync(sourcesAbs)) throw new Error(`Sources map not found: ${sourcesAbs}`);

  const rosterObj = JSON.parse(fs.readFileSync(rosterAbs, "utf8"));
  if (rosterObj.certified !== true) {
    throw new Error("Cannot generate release pin from an uncertified roster (certified !== true).");
  }

  let bundles;
  if (packResult) {
    bundles = packResult.bundles.map((b) => ({
      path: b.path,
      sharing_month: b.sharing_month,
      release_version: b.release_version,
      bundle_sha256: b.bundle_sha256,
      manifest_sha256: b.manifest_sha256,
      workbook_sha256: b.workbook_sha256,
      zip_member: b.zip_member,
      publisher_is_archive: b.publisher_is_archive,
    }));
  } else {
    const zipRels = walkZipFiles(bundlesDirAbs, absInputs);
    if (zipRels.length === 0) throw new Error(`No bundle ZIPs found under ${bundlesDirAbs}`);

    const sourcesRaw = JSON.parse(fs.readFileSync(sourcesAbs, "utf8"));
    const sourceEntries = Array.isArray(sourcesRaw) ? sourcesRaw : sourcesRaw.sources || [];
    const zipMemberBySha = new Map();
    for (const s of sourceEntries) {
      const sha = s?.document_sha256 || s?.workbook_sha256;
      const zm = s?.original_publisher_zip_entry || s?.zip_member;
      if (sha && zm) zipMemberBySha.set(String(sha).toLowerCase(), zm);
    }

    bundles = zipRels.map((relPath) => {
      const absZip = path.resolve(absInputs, relPath);
      const meta = readBundleMeta(absZip);
      return {
        path: relPath,
        sharing_month: meta.sharingMonth,
        release_version: meta.releaseVersion,
        bundle_sha256: sha256File(absZip),
        workbook_sha256: meta.workbookSha256,
        zip_member: zipMemberBySha.get(meta.workbookSha256) || meta.zipMember || null,
      };
    });
  }

  if (packResult && officialWindowEndMonth && officialWindowEndMonth !== packResult.officialWindowEndMonth) {
    throw new Error("The requested official month differs from the approved Admin pack");
  }
  const effectiveWindowEnd = officialWindowEndMonth || packResult?.officialWindowEndMonth || null;
  if (effectiveWindowEnd && !/^\d{4}-(0[1-9]|1[0-2])$/.test(effectiveWindowEnd)) {
    throw new Error(`Invalid official_window_end_month "${effectiveWindowEnd}" (expected YYYY-MM)`);
  }

  if (environment !== "staging" && environment !== "production") {
    throw new Error(`Unsupported environment "${environment}" (must be staging or production)`);
  }
  const effectiveStage = deploymentStage || APPROVED_ENVIRONMENT_TARGETS[environment].deployment_stage;
  const stageDefaults = APPROVED_LIFECYCLE_TARGETS[effectiveStage];
  if (!stageDefaults) {
    throw new Error(
      `Unsupported deploymentStage "${effectiveStage}" (expected protected_staging, protected_production, or public_production)`
    );
  }
  const ownerApprovalObj = {
    approved: true,
    approved_by: approvedBy,
    approved_at: approvedAt || releaseTimestamp,
    approval_reference: approvalReference,
  };
  const deployment = {
    deployment_stage: effectiveStage,
    target_origin: targetOrigin || stageDefaults.target_origin,
    cloudflare_pages_project: cloudflarePagesProject || stageDefaults.cloudflare_pages_project,
    deploy_branch: deployBranch || stageDefaults.deploy_branch,
    cloudflare_access_required:
      cloudflareAccessRequired !== undefined ? cloudflareAccessRequired : stageDefaults.cloudflare_access_required,
    ...(publicLaunchApprovalReference ? { public_launch_approval_reference: publicLaunchApprovalReference } : {}),
    ...(accessPolicyRef ? { access_policy_ref: accessPolicyRef } : {}),
    corrections_email: correctionsEmail || "corrections@egberi.com",
  };
  validateEnvironmentTarget(
    environment,
    deployment,
    (msg) => {
      throw new Error(`Invalid release pin target: ${msg}`);
    },
    { ownerApproval: ownerApprovalObj }
  );

  const pin = {
    schema_version: "logalab_release_pin_v1",
    release_id: releaseId,
    previous_release_id: previousReleaseId,
    environment,
    public_code_sha: publicCodeSha.toLowerCase(),
    inputs_repo_sha: resolvedInputsSha.toLowerCase(),
    release_timestamp: releaseTimestamp,
    publication_mode: publicationMode,
    publication_scope: publicationScope,
    ...(effectiveWindowEnd ? { official_window_end_month: effectiveWindowEnd } : {}),
    ...(packResult
      ? {
          inputs_pack_manifest: {
            path: packResult.manifestPath,
            sha256: packResult.manifestSha256,
            contract_version: packResult.manifest.contract_version,
          },
        }
      : {}),
    ...(packResult?.withdrawalsPath
      ? {
          withdrawals: {
            path: packResult.withdrawalsPath,
            sha256: packResult.withdrawalsSha256,
          },
        }
      : {}),
    deployment,
    owner_approval: {
      approved: true,
      approved_by: approvedBy,
      approved_at: approvedAt || releaseTimestamp,
      approval_reference: approvalReference,
    },
    roster: {
      path: effectiveRosterRel,
      version_code: rosterObj.roster_version,
      certified: true,
      sha256: sha256File(rosterAbs),
    },
    sources: {
      path: effectiveSourcesRel,
      sha256: sha256File(sourcesAbs),
    },
    bundles,
  };

  fs.mkdirSync(path.dirname(absOut), { recursive: true });
  fs.writeFileSync(absOut, `${JSON.stringify(pin, null, 2)}\n`, "utf8");
  console.log(`[create-release-pin] Wrote ${absOut} (${bundles.length} bundle(s), env=${environment}, scope=${publicationScope})`);
  return pin;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    createReleasePin(parseCli(process.argv.slice(2)));
  } catch (err) {
    console.error(`[create-release-pin] ERROR: ${err.message}`);
    process.exit(1);
  }
}
