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
import { isPathInside, sha256File } from "./release-pin.mjs";

function parseCli(argv) {
  const get = (flag) => {
    const idx = argv.indexOf(flag);
    return idx >= 0 ? argv[idx + 1] : null;
  };
  return {
    releaseId: get("--release-id"),
    environment: get("--environment"),
    inputsRoot: get("--inputs-root"),
    outPinPath: get("--out"),
    publicCodeSha: get("--code-sha"),
    inputsRepoSha: get("--inputs-sha"),
    rosterRel: get("--roster-rel") || "roster/certified_roster.json",
    sourcesRel: get("--sources-rel") || "sources/public-sources.json",
    bundlesDirRel: get("--bundles-dir-rel") || "bundles",
    publicationMode: get("--publication-mode") || "charts_tables",
    publicationScope: get("--publication-scope") || "bayelsa_pilot_120m",
    releaseTimestamp: get("--release-timestamp") || new Date().toISOString(),
    targetOrigin: get("--target-origin"),
    cloudflarePagesProject: get("--cloudflare-project"),
    correctionsEmail: get("--corrections-email"),
    approvedBy: get("--approved-by"),
    approvalReference: get("--approval-reference"),
    approvedAt: get("--approved-at"),
    previousReleaseId: get("--previous-release-id") || null,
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
    zipMember: primary.zip_member || null,
  };
}

export function createReleasePin({
  releaseId,
  environment,
  inputsRoot,
  outPinPath,
  publicCodeSha,
  inputsRepoSha = null,
  rosterRel = "roster/certified_roster.json",
  sourcesRel = "sources/public-sources.json",
  bundlesDirRel = "bundles",
  publicationMode = "charts_tables",
  publicationScope = "bayelsa_pilot_120m",
  releaseTimestamp = new Date().toISOString(),
  targetOrigin = null,
  cloudflarePagesProject = null,
  correctionsEmail = null,
  approvedBy,
  approvalReference,
  approvedAt = null,
  previousReleaseId = null,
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

  const rosterAbs = path.resolve(absInputs, rosterRel);
  const sourcesAbs = path.resolve(absInputs, sourcesRel);
  const bundlesDirAbs = path.resolve(absInputs, bundlesDirRel);
  if (!fs.existsSync(rosterAbs)) throw new Error(`Roster not found: ${rosterAbs}`);
  if (!fs.existsSync(sourcesAbs)) throw new Error(`Sources map not found: ${sourcesAbs}`);

  const rosterObj = JSON.parse(fs.readFileSync(rosterAbs, "utf8"));
  if (rosterObj.certified !== true) {
    throw new Error("Cannot generate release pin from an uncertified roster (certified !== true).");
  }

  const zipRels = walkZipFiles(bundlesDirAbs, absInputs);
  if (zipRels.length === 0) throw new Error(`No bundle ZIPs found under ${bundlesDirAbs}`);

  const sourcesRaw = JSON.parse(fs.readFileSync(sourcesAbs, "utf8"));
  const sourceEntries = Array.isArray(sourcesRaw) ? sourcesRaw : sourcesRaw.sources || [];
  const zipMemberBySha = new Map();
  for (const s of sourceEntries) {
    const sha = s?.document_sha256 || s?.workbook_sha256;
    if (sha && s?.zip_member) {
      zipMemberBySha.set(String(sha).toLowerCase(), s.zip_member);
    }
  }

  const bundles = zipRels.map((relPath) => {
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
    deployment: {
      target_origin:
        targetOrigin || (environment === "staging" ? "https://staging.logalab.ng" : "https://logalab.ng"),
      cloudflare_pages_project:
        cloudflarePagesProject ||
        (environment === "staging" ? "logalab-public-staging" : "logalab-public-production"),
      cloudflare_access_required: environment === "staging",
      ...(correctionsEmail ? { corrections_email: correctionsEmail } : {}),
    },
    owner_approval: {
      approved: true,
      approved_by: approvedBy,
      approved_at: approvedAt || releaseTimestamp,
      approval_reference: approvalReference,
    },
    roster: {
      path: rosterRel,
      version_code: rosterObj.roster_version,
      certified: true,
      sha256: sha256File(rosterAbs),
    },
    sources: {
      path: sourcesRel,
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
