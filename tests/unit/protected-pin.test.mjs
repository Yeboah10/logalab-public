import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createReleasePin } from "../../scripts/release/create-release-pin.mjs";
import { makeTestRoster, makeBundleZip } from "../helpers/bundle-fixture.mjs";

test("a production pin defaults to protected acceptance", t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "protected-pin-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const inputsRoot = path.join(root, "inputs");
  for (const dir of ["roster", "sources", "bundles"]) fs.mkdirSync(path.join(inputsRoot, dir), { recursive: true });
  fs.writeFileSync(path.join(inputsRoot, "roster/roster.json"), JSON.stringify(makeTestRoster()));
  fs.writeFileSync(path.join(inputsRoot, "sources/source-urls.json"), "[]");
  fs.writeFileSync(path.join(inputsRoot, "bundles/synthetic.zip"), makeBundleZip());
  const pin = createReleasePin({
    inputsRoot, releaseId: "2027-01-01-synthetic", environment: "production",
    outPinPath: path.join(root, "release-pin.json"), publicCodeSha: "a".repeat(40),
    inputsRepoSha: "b".repeat(40), approvedBy: "Fixture", approvalReference: "TEST-ONLY",
  });
  assert.equal(pin.deployment.cloudflare_access_required, true);
  assert.equal(pin.deployment.cloudflare_pages_project, "logalab-public-production");
});
