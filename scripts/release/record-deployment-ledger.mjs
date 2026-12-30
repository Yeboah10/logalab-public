/**
 * Durable append-only private deployment ledger writer.
 *
 * Strictly separates build verification / dry-run / failed attempts from actual live deployments:
 *   status ∈ { "verified_build", "dry_run", "deployed", "rollback_deployed", "failed" }
 *
 * Appends one JSONL entry to <ledgerDir>/deployments.jsonl and writes immutable snapshot metadata
 * to <ledgerDir>/events/<release_id>-<timestamp>.json without modifying prior historical entries.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const VALID_STATUSES = new Set(["verified_build", "dry_run", "deployed", "rollback_deployed", "failed"]);

export function appendDeploymentLedgerEntry({
  ledgerDir,
  releaseRecordPath,
  status,
  actor = null,
  deploymentUrl = null,
  accessPreflightVerified = false,
  notes = null,
  recordedAt = new Date().toISOString(),
}) {
  if (!VALID_STATUSES.has(status)) {
    throw new Error(`Invalid ledger status "${status}". Expected one of: ${[...VALID_STATUSES].join(", ")}`);
  }
  if (!ledgerDir || !releaseRecordPath) {
    throw new Error("ledgerDir and releaseRecordPath are required");
  }
  const absRec = path.resolve(releaseRecordPath);
  if (!fs.existsSync(absRec)) {
    throw new Error(`release-record.json not found: ${absRec}`);
  }
  const recBytes = fs.readFileSync(absRec);
  const recSha = crypto.createHash("sha256").update(recBytes).digest("hex");
  const rec = JSON.parse(recBytes.toString("utf8"));

  if ((status === "deployed" || status === "rollback_deployed") && rec.environment === "staging" && !accessPreflightVerified) {
    throw new Error("Cannot record a live staging deployment without verified Cloudflare Access preflight.");
  }

  const entry = {
    schema_version: "logalab_deployment_ledger_entry_v1",
    recorded_at: recordedAt,
    status,
    is_live_deployment: status === "deployed" || status === "rollback_deployed",
    release_id: rec.release_id,
    previous_release_id: rec.previous_release_id || null,
    environment: rec.environment,
    is_rollback: Boolean(rec.is_rollback),
    public_code_sha: rec.public_code_sha,
    inputs_repo_sha: rec.inputs_repo_sha,
    inputs_pack_manifest_sha256: rec.inputs_pack_manifest_sha256 || null,
    manifest_commit_sha: rec.manifest_commit_sha || null,
    manifest_sha256: rec.manifest_sha256,
    dist_tree_sha256: rec.dist_tree_sha256,
    publication_scope: rec.publication_scope,
    publication_mode: rec.publication_mode,
    official_window_end_month: rec.official_window_end_month || null,
    release_record_sha256: recSha,
    deployment_url: deploymentUrl,
    access_preflight_verified: Boolean(accessPreflightVerified),
    actor,
    notes,
  };

  const absLedger = path.resolve(ledgerDir);
  fs.mkdirSync(path.join(absLedger, "events"), { recursive: true });
  const jsonlPath = path.join(absLedger, "deployments.jsonl");
  fs.appendFileSync(jsonlPath, `${JSON.stringify(entry)}\n`, "utf8");

  const safeStamp = recordedAt.replace(/[^0-9]/g, "").slice(0, 14);
  const eventPath = path.join(absLedger, "events", `${rec.release_id}-${status}-${safeStamp}.json`);
  fs.writeFileSync(eventPath, `${JSON.stringify(entry, null, 2)}\n`, "utf8");

  return { jsonlPath, eventPath, entry };
}

function parseCli(argv) {
  const get = (flag) => {
    const i = argv.indexOf(flag);
    return i >= 0 ? argv[i + 1] : null;
  };
  return {
    ledgerDir: get("--ledger-dir"),
    releaseRecordPath: get("--release-record"),
    status: get("--status"),
    actor: get("--actor") || process.env.GITHUB_ACTOR || null,
    deploymentUrl: get("--deployment-url") || null,
    accessPreflightVerified: argv.includes("--access-preflight-verified"),
    notes: get("--notes") || null,
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    const res = appendDeploymentLedgerEntry(parseCli(process.argv.slice(2)));
    console.log(`[record-deployment-ledger] Appended ${res.entry.status} for ${res.entry.release_id} -> ${res.jsonlPath}`);
  } catch (err) {
    console.error(`[record-deployment-ledger] ERROR: ${err.message}`);
    process.exit(1);
  }
}
