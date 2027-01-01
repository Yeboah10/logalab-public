import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createReleasePin } from "../../scripts/release/create-release-pin.mjs";
import { validateEnvironmentTarget } from "../../scripts/release/release-pin.mjs";
import { makeTestRoster, makeBundleZip } from "../helpers/bundle-fixture.mjs";

function makeInputs(root) {
  const inputsRoot = path.join(root, "inputs");
  for (const dir of ["roster", "sources", "bundles"]) fs.mkdirSync(path.join(inputsRoot, dir), { recursive: true });
  fs.writeFileSync(path.join(inputsRoot, "roster/roster.json"), JSON.stringify(makeTestRoster()));
  fs.writeFileSync(path.join(inputsRoot, "sources/source-urls.json"), "[]");
  fs.writeFileSync(path.join(inputsRoot, "bundles/synthetic.zip"), makeBundleZip());
  return inputsRoot;
}

test("a production pin defaults to https://logalab.egberi.com with protected acceptance", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "protected-pin-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const inputsRoot = makeInputs(root);
  const pin = createReleasePin({
    inputsRoot, releaseId: "2027-01-01-synthetic", environment: "production",
    outPinPath: path.join(root, "release-pin.json"), publicCodeSha: "a".repeat(40),
    inputsRepoSha: "b".repeat(40), approvedBy: "Fixture", approvalReference: "TEST-ONLY",
  });
  assert.equal(pin.deployment.target_origin, "https://logalab.egberi.com");
  assert.equal(pin.deployment.cloudflare_pages_project, "logalab-public-production");
  assert.equal(pin.deployment.deploy_branch, "main");
  assert.equal(pin.deployment.cloudflare_access_required, true);
  assert.equal(pin.deployment.corrections_email, "corrections@egberi.com");
});

test("a staging pin defaults to https://logalab-public-staging.pages.dev with protected acceptance", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "protected-pin-stg-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const inputsRoot = makeInputs(root);
  const pin = createReleasePin({
    inputsRoot, releaseId: "2027-01-01-synthetic-stg", environment: "staging",
    outPinPath: path.join(root, "release-pin.json"), publicCodeSha: "a".repeat(40),
    inputsRepoSha: "b".repeat(40), approvedBy: "Fixture", approvalReference: "TEST-ONLY",
  });
  assert.equal(pin.deployment.target_origin, "https://logalab-public-staging.pages.dev");
  assert.equal(pin.deployment.cloudflare_pages_project, "logalab-public-staging");
  assert.equal(pin.deployment.deploy_branch, "staging");
  assert.equal(pin.deployment.cloudflare_access_required, true);
  assert.equal(pin.deployment.corrections_email, "corrections@egberi.com");
});

test("environment target guard rejects deferred logalab.ng, swapped envs, unknown hosts, wrong branch, and disabled Access", () => {
  const fail = (msg) => { throw new Error(msg); };
  // Deferred unowned domains
  assert.throws(
    () => validateEnvironmentTarget("production", {
      target_origin: "https://logalab.ng",
      cloudflare_pages_project: "logalab-public-production",
      deploy_branch: "main",
      cloudflare_access_required: true,
    }, fail),
    /not approved/
  );
  assert.throws(
    () => validateEnvironmentTarget("staging", {
      target_origin: "https://staging.logalab.ng",
      cloudflare_pages_project: "logalab-public-staging",
      deploy_branch: "staging",
      cloudflare_access_required: true,
    }, fail),
    /not approved/
  );
  // Swapped environments
  assert.throws(
    () => validateEnvironmentTarget("staging", {
      target_origin: "https://logalab.egberi.com",
      cloudflare_pages_project: "logalab-public-staging",
      deploy_branch: "staging",
      cloudflare_access_required: true,
    }, fail),
    /not approved/
  );
  assert.throws(
    () => validateEnvironmentTarget("production", {
      target_origin: "https://logalab-public-staging.pages.dev",
      cloudflare_pages_project: "logalab-public-production",
      deploy_branch: "main",
      cloudflare_access_required: true,
    }, fail),
    /not approved/
  );
  // Unknown / arbitrary host
  assert.throws(
    () => validateEnvironmentTarget("production", {
      target_origin: "https://evil.example.com",
      cloudflare_pages_project: "logalab-public-production",
      deploy_branch: "main",
      cloudflare_access_required: true,
    }, fail),
    /not approved/
  );
  // Wrong deploy branch
  assert.throws(
    () => validateEnvironmentTarget("production", {
      target_origin: "https://logalab.egberi.com",
      cloudflare_pages_project: "logalab-public-production",
      deploy_branch: "staging",
      cloudflare_access_required: true,
    }, fail),
    /deploy_branch/
  );
  // Disabled Access guard
  assert.throws(
    () => validateEnvironmentTarget("production", {
      target_origin: "https://logalab.egberi.com",
      cloudflare_pages_project: "logalab-public-production",
      deploy_branch: "main",
      cloudflare_access_required: false,
    }, fail),
    /cloudflare_access_required/
  );
});
