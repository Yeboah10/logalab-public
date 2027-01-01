/**
 * Strict validator for the canonical Admin-exported release inputs pack layout:
 *   roster/roster.json
 *   sources/source-urls.json
 *   withdrawals/withdrawals.json   (optional legacy; required when declared)
 *   bundles/<filename>.zip
 *   inputs-pack-manifest.json
 *
 * Ordinary repository administration files are permitted ONLY via an explicit allowlist.
 * Unsafe paths, symlink escapes, duplicate archive entries, unexpected files, hash
 * mismatches, uncertified rosters, and unsanitized bundles are rejected unconditionally.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { unzipSync } from "fflate";

export const INPUTS_PACK_CONTRACT = "logalab_release_inputs_pack_v1";
export const BUNDLE_CONTRACT = "logalab_public_release_v1";
export const CANONICAL_ROSTER_REL = "roster/roster.json";
export const CANONICAL_SOURCES_REL = "sources/source-urls.json";
export const CANONICAL_WITHDRAWALS_REL = "withdrawals/withdrawals.json";
export const CANONICAL_MANIFEST_REL = "inputs-pack-manifest.json";

export const REPO_ADMIN_ALLOWLIST = new Set([
  "README.md",
  "LICENSE",
  ".gitignore",
  ".gitattributes",
]);

function sha256Buffer(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function sha256File(absPath) {
  return sha256Buffer(fs.readFileSync(absPath));
}

function assertSafeRelPath(rel, label) {
  if (typeof rel !== "string" || !rel || rel.startsWith("/") || rel.startsWith("\\")) {
    throw new Error(`${label}: unsafe or empty relative path "${rel}"`);
  }
  const norm = rel.replace(/\\/g, "/");
  if (norm.split("/").some((seg) => seg === ".." || seg === "" || seg === ".")) {
    throw new Error(`${label}: path traversal or ambiguous segment in "${rel}"`);
  }
  return norm;
}

function isAllowedRepoAdminFile(rel) {
  if (REPO_ADMIN_ALLOWLIST.has(rel)) return true;
  if (rel.startsWith(".github/")) return true;
  return false;
}

function walkAllFiles(dir, rootDir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name === ".git") continue;
    const full = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) {
      throw new Error(`inputs-pack: symlink not allowed inside immutable inputs directory: ${path.relative(rootDir, full)}`);
    }
    if (entry.isDirectory()) {
      walkAllFiles(full, rootDir, out);
    } else {
      out.push(path.relative(rootDir, full).replace(/\\/g, "/"));
    }
  }
  return out;
}

function assertFileMatchesArtifact(absRoot, art, expectedRel, label) {
  if (!art || typeof art !== "object") {
    throw new Error(`inputs-pack: missing ${label} artifact descriptor`);
  }
  const rel = assertSafeRelPath(art.path || `${art.directory}/${art.filename}`, label);
  if (rel !== expectedRel) {
    throw new Error(`inputs-pack: ${label} must use canonical path "${expectedRel}", got "${rel}"`);
  }
  const abs = path.resolve(absRoot, rel);
  if (!fs.existsSync(abs)) {
    throw new Error(`inputs-pack: missing ${label} file at "${rel}"`);
  }
  const buf = fs.readFileSync(abs);
  if (Number.isInteger(art.bytes) && buf.length !== art.bytes) {
    throw new Error(`inputs-pack: ${label} byte size mismatch (expected ${art.bytes}, got ${buf.length})`);
  }
  const digest = sha256Buffer(buf);
  if (!/^[a-f0-9]{64}$/i.test(art.sha256 || "") || digest !== art.sha256.toLowerCase()) {
    throw new Error(`inputs-pack: ${label} SHA-256 mismatch for "${rel}"`);
  }
  return { rel, abs, buf, sha256: digest };
}

export function validateInputsPackDirectory(inputsRoot) {
  const absRoot = path.resolve(inputsRoot);
  if (!fs.existsSync(absRoot)) {
    throw new Error(`inputs-pack: directory not found: ${absRoot}`);
  }
  const manifestAbs = path.resolve(absRoot, CANONICAL_MANIFEST_REL);
  if (!fs.existsSync(manifestAbs)) {
    throw new Error(`inputs-pack: missing required ${CANONICAL_MANIFEST_REL}`);
  }
  const manifestBuf = fs.readFileSync(manifestAbs);
  const manifestSha256 = sha256Buffer(manifestBuf);
  let manifest;
  try {
    manifest = JSON.parse(manifestBuf.toString("utf8"));
  } catch (err) {
    throw new Error(`inputs-pack: invalid JSON in ${CANONICAL_MANIFEST_REL}: ${err.message}`);
  }

  if (manifest.contract_version !== INPUTS_PACK_CONTRACT) {
    throw new Error(
      `inputs-pack: invalid contract_version "${manifest.contract_version}" (expected "${INPUTS_PACK_CONTRACT}")`
    );
  }
  if (manifest.bundle_contract_version !== BUNDLE_CONTRACT) {
    throw new Error(
      `inputs-pack: invalid bundle_contract_version "${manifest.bundle_contract_version}" (expected "${BUNDLE_CONTRACT}")`
    );
  }
  if (manifest.zero_pii_verified !== true) {
    throw new Error("inputs-pack: zero_pii_verified must be true");
  }
  if (manifest.roster_certified === false) {
    throw new Error("inputs-pack: roster_certified cannot be false");
  }
  if (manifest.official_window_end_month !== undefined && manifest.official_window_end_month !== null) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(manifest.official_window_end_month)) {
      throw new Error(`inputs-pack: invalid official_window_end_month "${manifest.official_window_end_month}"`);
    }
  }

  const rosterArt = assertFileMatchesArtifact(absRoot, manifest.roster_artifact, CANONICAL_ROSTER_REL, "roster");
  const rosterObj = JSON.parse(rosterArt.buf.toString("utf8"));
  if (rosterObj.certified !== true) {
    throw new Error("inputs-pack: roster/roster.json is not certified (certified !== true)");
  }
  if (manifest.roster_version && rosterObj.roster_version !== manifest.roster_version) {
    throw new Error(
      `inputs-pack: roster_version mismatch (manifest=${manifest.roster_version}, roster=${rosterObj.roster_version})`
    );
  }
  if (
    Number.isInteger(manifest.roster_artifact?.expected_jurisdictions) &&
    Array.isArray(rosterObj.jurisdictions) &&
    rosterObj.jurisdictions.length !== manifest.roster_artifact.expected_jurisdictions
  ) {
    throw new Error("inputs-pack: roster jurisdiction count does not match inputs-pack-manifest.json");
  }
  if (
    Number.isInteger(manifest.roster_artifact?.expected_councils) &&
    Array.isArray(rosterObj.councils) &&
    rosterObj.councils.length !== manifest.roster_artifact.expected_councils
  ) {
    throw new Error("inputs-pack: roster council count does not match inputs-pack-manifest.json");
  }

  const sourcesArt = assertFileMatchesArtifact(absRoot, manifest.source_map_artifact, CANONICAL_SOURCES_REL, "source_map");
  const sourcesObj = JSON.parse(sourcesArt.buf.toString("utf8"));
  if (!Array.isArray(sourcesObj)) {
    throw new Error("inputs-pack: sources/source-urls.json must be a JSON array");
  }
  if (
    Number.isInteger(manifest.source_map_artifact?.entry_count) &&
    sourcesObj.length !== manifest.source_map_artifact.entry_count
  ) {
    throw new Error("inputs-pack: source map entry_count mismatch");
  }

  let withdrawalsPath = null;
  let withdrawalsSha256 = null;
  if (manifest.withdrawals_artifact) {
    const wArt = assertFileMatchesArtifact(
      absRoot,
      manifest.withdrawals_artifact,
      CANONICAL_WITHDRAWALS_REL,
      "withdrawals"
    );
    withdrawalsPath = wArt.rel;
    withdrawalsSha256 = wArt.sha256;
  }

  if (!Array.isArray(manifest.bundles) || manifest.bundles.length === 0) {
    throw new Error("inputs-pack: manifest.bundles must be a non-empty array");
  }
  if (!Number.isInteger(manifest.bundle_count) || manifest.bundle_count !== manifest.bundles.length) {
    throw new Error(
      `inputs-pack: bundle_count (${manifest.bundle_count}) does not match bundles.length (${manifest.bundles.length})`
    );
  }

  const sourceByMonthVer = new Map();
  for (const s of sourcesObj) {
    const key = `${s.sharing_month}|${s.release_version}`;
    if (sourceByMonthVer.has(key)) throw new Error("inputs-pack: duplicate source for " + key);
    sourceByMonthVer.set(key, s);
  }

  const expectedFiles = new Set([CANONICAL_MANIFEST_REL, CANONICAL_ROSTER_REL, CANONICAL_SOURCES_REL]);
  if (withdrawalsPath) expectedFiles.add(withdrawalsPath);

  const seenMonthVer = new Set();
  const seenBundleRels = new Set();
  const validatedBundles = [];

  for (const b of manifest.bundles) {
    const rel = assertSafeRelPath(b.path || `bundles/${b.filename}`, `bundle[${b.filename}]`);
    if (!rel.startsWith("bundles/") || !rel.toLowerCase().endsWith(".zip")) {
      throw new Error(`inputs-pack: bundle path must be under bundles/*.zip, got "${rel}"`);
    }
    if (seenBundleRels.has(rel)) {
      throw new Error(`inputs-pack: duplicate bundle path "${rel}"`);
    }
    seenBundleRels.add(rel);
    expectedFiles.add(rel);

    const mvKey = `${b.sharing_month}|${b.release_version}`;
    if (seenMonthVer.has(mvKey)) {
      throw new Error(`inputs-pack: duplicate sharing_month/release_version entry "${mvKey}"`);
    }
    seenMonthVer.add(mvKey);

    if (b.sanitization_passed === false) {
      throw new Error(`inputs-pack: bundle "${rel}" did not pass sanitization gate`);
    }

    const absZip = path.resolve(absRoot, rel);
    if (!fs.existsSync(absZip)) {
      throw new Error(`inputs-pack: missing bundle ZIP "${rel}"`);
    }
    const zipBuf = fs.readFileSync(absZip);
    if (Number.isInteger(b.bytes) && zipBuf.length !== b.bytes) {
      throw new Error(`inputs-pack: bundle "${rel}" byte size mismatch`);
    }
    const zipSha = sha256Buffer(zipBuf);
    if (!/^[a-f0-9]{64}$/i.test(b.sha256 || "") || zipSha !== b.sha256.toLowerCase()) {
      throw new Error(`inputs-pack: bundle "${rel}" SHA-256 mismatch`);
    }

    // Inspect internal ZIP entries
    // Check names before fflate collapses duplicate keys in the returned object.
    const names = new Set();
    const entries = unzipSync(new Uint8Array(zipBuf), {
      filter({ name }) {
        if (names.has(name)) throw new Error("inputs-pack: duplicate archive entry in " + rel);
        names.add(name);
        return true;
      },
    });
    const manifests = Object.keys(entries).filter(k => k === "release_manifest.json" || k.endsWith("/release_manifest.json"));
    if (manifests.length > 1) throw new Error("inputs-pack: ambiguous inner release manifest");
    const [mKey] = manifests;
    if (!mKey) {
      throw new Error(`inputs-pack: bundle "${rel}" missing release_manifest.json`);
    }
    const innerManifestBytes = Buffer.from(entries[mKey]);
    const innerManifestSha = sha256Buffer(innerManifestBytes);
    if (b.manifest_sha256 && innerManifestSha !== String(b.manifest_sha256).toLowerCase()) {
      throw new Error(`inputs-pack: bundle "${rel}" inner release_manifest.json SHA-256 mismatch`);
    }
    const innerManifest = JSON.parse(innerManifestBytes.toString("utf8"));
    if (innerManifest.contract_version !== BUNDLE_CONTRACT) {
      throw new Error(`inputs-pack: bundle "${rel}" has invalid inner contract_version`);
    }
    if (innerManifest.sanitization_gate?.zero_pii_verified !== true) {
      throw new Error(`inputs-pack: bundle "${rel}" inner sanitization_gate.zero_pii_verified !== true`);
    }
    if (innerManifest.periods?.sharing_month !== b.sharing_month) {
      throw new Error(`inputs-pack: bundle "${rel}" sharing_month mismatch against inner manifest`);
    }
    if (Number(innerManifest.release_version || 1) !== Number(b.release_version)) {
      throw new Error(`inputs-pack: bundle "${rel}" release_version mismatch against inner manifest`);
    }

    const primary = (innerManifest.source_evidence_digests || []).find(
      (s) => s && (s.role === "primary_workbook" || s.document_kind === "nbs_workbook")
    );
    const workbookSha = String(primary?.sha256 || "").toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(workbookSha)) {
      throw new Error(`inputs-pack: bundle "${rel}" missing valid primary_workbook SHA-256`);
    }
    if (b.primary_workbook_sha256 && workbookSha !== String(b.primary_workbook_sha256).toLowerCase()) {
      throw new Error(`inputs-pack: bundle "${rel}" primary_workbook_sha256 mismatch against inner manifest`);
    }

    // Verify 3-way publisher ZIP entry agreement (manifest vs inner bundle vs source map)
    const srcEntry = sourceByMonthVer.get(mvKey);
    if (!srcEntry) {
      throw new Error(`inputs-pack: source-urls.json missing entry for ${b.sharing_month}/v${b.release_version}`);
    }
    if (String(srcEntry.document_sha256 || "").toLowerCase() !== workbookSha) {
      throw new Error(`inputs-pack: source-urls.json document_sha256 mismatch for ${b.sharing_month}/v${b.release_version}`);
    }
    const manifestZipEntry = b.original_publisher_zip_entry ? String(b.original_publisher_zip_entry).trim() : null;
    const innerZipEntry = (primary?.original_publisher_zip_entry || primary?.zip_member || "").trim() || null;
    const srcZipEntry = (srcEntry.original_publisher_zip_entry || srcEntry.zip_member || "").trim() || null;
    if (innerZipEntry && srcZipEntry !== innerZipEntry) {
      throw new Error(`inputs-pack: publisher ZIP entry mismatch between bundle and source map for ${mvKey}`);
    }
    if (manifestZipEntry && srcZipEntry !== manifestZipEntry) {
      throw new Error(`inputs-pack: publisher ZIP entry mismatch between pack manifest and source map for ${mvKey}`);
    }

    // Verify internal_files hashes if declared
    if (Array.isArray(b.internal_files)) {
      for (const f of b.internal_files) {
        const innerData = entries[f.path];
        if (!innerData) {
          throw new Error(`inputs-pack: declared internal file "${f.path}" missing from "${rel}"`);
        }
        const buf = Buffer.from(innerData);
        if (Number.isInteger(f.bytes) && buf.length !== f.bytes) {
          throw new Error(`inputs-pack: internal file "${f.path}" byte size mismatch in "${rel}"`);
        }
        if (f.sha256 && sha256Buffer(buf) !== String(f.sha256).toLowerCase()) {
          throw new Error(`inputs-pack: internal file "${f.path}" SHA-256 mismatch in "${rel}"`);
        }
      }
    }

    validatedBundles.push({
      path: rel,
      filename: path.basename(rel),
      sharing_month: b.sharing_month,
      revenue_month: innerManifest.periods?.revenue_month || b.revenue_month || null,
      release_version: Number(b.release_version),
      bundle_sha256: zipSha,
      manifest_sha256: innerManifestSha,
      workbook_sha256: workbookSha,
      zip_member: srcZipEntry || innerZipEntry || null,
      publisher_is_archive: Boolean(b.publisher_is_archive || srcEntry.publisher_is_archive || srcZipEntry),
    });
  }

  if (sourceByMonthVer.size !== seenMonthVer.size) {
    throw new Error("inputs-pack: source map includes entries without a corresponding bundle");
  }

  // Reject unexpected, unapproved, or omitted files (allowing only explicit repo-admin files)
  const actualFiles = walkAllFiles(absRoot, absRoot);
  for (const rel of actualFiles) {
    if (!expectedFiles.has(rel) && !isAllowedRepoAdminFile(rel)) {
      throw new Error(`inputs-pack: unexpected unapproved file "${rel}" in immutable inputs directory`);
    }
  }
  for (const exp of expectedFiles) {
    if (!actualFiles.includes(exp)) {
      throw new Error(`inputs-pack: declared file "${exp}" is missing from inputs directory`);
    }
  }

  return {
    manifestPath: CANONICAL_MANIFEST_REL,
    manifestSha256,
    manifest,
    rosterPath: CANONICAL_ROSTER_REL,
    rosterSha256: rosterArt.sha256,
    sourcesPath: CANONICAL_SOURCES_REL,
    sourcesSha256: sourcesArt.sha256,
    withdrawalsPath,
    withdrawalsSha256,
    officialWindowEndMonth: manifest.official_window_end_month || null,
    bundles: validatedBundles,
  };
}
