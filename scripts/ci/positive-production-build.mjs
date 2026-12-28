/**
 * CI: positive production-mode build through the FINAL audit, in an isolated temporary workspace.
 *
 * Uses TEST-ONLY synthetic bundles and a synthetic certified roster (tests/helpers). The temporary copy has the
 * demo fixtures folder removed, proving production never depends on demo data. Nothing from this run is
 * deployed or uploaded: the temp workspace is deleted when it finishes.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defaultRow, makeBundleZip, makeTestRoster } from "../../tests/helpers/bundle-fixture.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "logalab-positive-prod-"));
const work = path.join(tmp, "workspace");

function run(cmd, args, env = {}) {
  const r = spawnSync(cmd, args, { cwd: work, stdio: "inherit", env: { ...process.env, ...env } });
  if (r.status !== 0) {
    console.error(`[positive-production-build] FAILED: ${cmd} ${args.join(" ")}`);
    cleanup();
    process.exit(r.status || 1);
  }
}
function cleanup() {
  fs.rmSync(tmp, { recursive: true, force: true });
}

const SKIP = new Set(["node_modules", "dist", ".git", "tsconfig.tsbuildinfo"]);
fs.cpSync(ROOT, work, {
  recursive: true,
  filter: (src) => {
    const rel = path.relative(ROOT, src);
    if (!rel) return true;
    const top = rel.split(path.sep)[0];
    if (SKIP.has(top)) return false;
    if (rel === path.join("public", "data") || rel.startsWith(path.join("public", "data") + path.sep)) return false;
    if (rel === path.join("fixtures", "demo") || rel.startsWith(path.join("fixtures", "demo") + path.sep)) return false;
    return true;
  },
});
fs.symlinkSync(path.join(ROOT, "node_modules"), path.join(work, "node_modules"), "dir");

const inputs = path.join(tmp, "private_inputs");
fs.mkdirSync(path.join(inputs, "bundles"), { recursive: true });
fs.writeFileSync(path.join(inputs, "bundles", "july_v1.zip"), makeBundleZip({ releaseVersion: 1 }));
fs.writeFileSync(
  path.join(inputs, "bundles", "july_v2.zip"),
  makeBundleZip({ releaseVersion: 2, manifestOverrides: { published_at: "2026-08-02" }, allocOverrides: [defaultRow({ total_net_allocation_ngn: "820000000.00" })] })
);
fs.writeFileSync(path.join(inputs, "certified_roster.json"), JSON.stringify(makeTestRoster()));

if (fs.existsSync(path.join(work, "fixtures", "demo"))) throw new Error("demo fixtures must be absent in the isolated production workspace");

const env = { LOGALAB_BUILD_MODE: "production", VITE_BASE_PATH: "/" };
run("node", ["scripts/build-public-data.mjs", "--mode", "production", "--bundles", path.join(inputs, "bundles"), "--roster", path.join(inputs, "certified_roster.json")], env);
run("npx", ["tsc", "-b"], env);
run("npx", ["vite", "build"], env);
run("node", ["scripts/prerender-routes.mjs"], env);
run("node", ["scripts/audit-dist.mjs", "--mode", "production"], env);

const idx = JSON.parse(fs.readFileSync(path.join(work, "dist", "data", "index.json"), "utf8"));
if (idx.is_demo !== false || idx.build_mode !== "production" || idx.total_expected_councils !== 774) {
  console.error("[positive-production-build] unexpected index.json", idx);
  cleanup();
  process.exit(1);
}
cleanup();
console.log("[positive-production-build] PASSED: isolated production build (certified test roster, demo folder absent) cleared the final audit. Test artifacts deleted, nothing deployed.");
