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

test("a production pin defaults to protected_production at https://logalab-public-production.pages.dev behind Access", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "protected-pin-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const inputsRoot = makeInputs(root);
  const pin = createReleasePin({
    inputsRoot, releaseId: "2027-01-01-synthetic", environment: "production",
    outPinPath: path.join(root, "release-pin.json"), publicCodeSha: "a".repeat(40),
    inputsRepoSha: "b".repeat(40), approvedBy: "Fixture", approvalReference: "TEST-ONLY",
  });
  assert.equal(pin.deployment.deployment_stage, "protected_production");
  assert.equal(pin.deployment.target_origin, "https://logalab-public-production.pages.dev");
  assert.equal(pin.deployment.cloudflare_pages_project, "logalab-public-production");
  assert.equal(pin.deployment.deploy_branch, "main");
  assert.equal(pin.deployment.cloudflare_access_required, true);
  assert.equal(pin.deployment.corrections_email, "corrections@egberi.com");
});

test("a staging pin defaults to protected_staging at https://logalab-public-staging.pages.dev behind Access", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "protected-pin-stg-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const inputsRoot = makeInputs(root);
  const pin = createReleasePin({
    inputsRoot, releaseId: "2027-01-01-synthetic-stg", environment: "staging",
    outPinPath: path.join(root, "release-pin.json"), publicCodeSha: "a".repeat(40),
    inputsRepoSha: "b".repeat(40), approvedBy: "Fixture", approvalReference: "TEST-ONLY",
  });
  assert.equal(pin.deployment.deployment_stage, "protected_staging");
  assert.equal(pin.deployment.target_origin, "https://logalab-public-staging.pages.dev");
  assert.equal(pin.deployment.cloudflare_pages_project, "logalab-public-staging");
  assert.equal(pin.deployment.deploy_branch, "staging");
  assert.equal(pin.deployment.cloudflare_access_required, true);
  assert.equal(pin.deployment.corrections_email, "corrections@egberi.com");
});

test("public_production stage targets https://logalab.egberi.com only when a distinct public_launch_approval_reference is supplied", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "public-prod-pin-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const inputsRoot = makeInputs(root);

  // Missing public_launch_approval_reference -> rejected
  assert.throws(
    () =>
      createReleasePin({
        inputsRoot,
        releaseId: "2027-01-01-pub-no-ref",
        environment: "production",
        deploymentStage: "public_production",
        outPinPath: path.join(root, "bad-no-ref.json"),
        publicCodeSha: "a".repeat(40),
        inputsRepoSha: "b".repeat(40),
        approvedBy: "Owner",
        approvalReference: "OWNER-RELEASE-001",
      }),
    /public_launch_approval_reference/
  );

  // Reusing the same approvalReference as public_launch_approval_reference -> rejected
  assert.throws(
    () =>
      createReleasePin({
        inputsRoot,
        releaseId: "2027-01-01-pub-same-ref",
        environment: "production",
        deploymentStage: "public_production",
        publicLaunchApprovalReference: "OWNER-RELEASE-001",
        outPinPath: path.join(root, "bad-same-ref.json"),
        publicCodeSha: "a".repeat(40),
        inputsRepoSha: "b".repeat(40),
        approvedBy: "Owner",
        approvalReference: "OWNER-RELEASE-001",
      }),
    /distinct/
  );

  // Separate explicit Owner cutover authorization -> succeeds
  const pin = createReleasePin({
    inputsRoot,
    releaseId: "2027-01-01-pub-authorized",
    environment: "production",
    deploymentStage: "public_production",
    publicLaunchApprovalReference: "OWNER-PUBLIC-CUTOVER-2027-01",
    outPinPath: path.join(root, "release-pin.json"),
    publicCodeSha: "a".repeat(40),
    inputsRepoSha: "b".repeat(40),
    approvedBy: "Owner",
    approvalReference: "OWNER-RELEASE-001",
  });
  assert.equal(pin.deployment.deployment_stage, "public_production");
  assert.equal(pin.deployment.target_origin, "https://logalab.egberi.com");
  assert.equal(pin.deployment.cloudflare_pages_project, "logalab-public-production");
  assert.equal(pin.deployment.deploy_branch, "main");
  assert.equal(pin.deployment.cloudflare_access_required, false);
  assert.equal(pin.deployment.public_launch_approval_reference, "OWNER-PUBLIC-CUTOVER-2027-01");
});

test("lifecycle target guard rejects missing deployment, missing fields, non-boolean Access, deferred logalab.ng, wrong branch, and unapproved combinations", () => {
  const fail = (msg) => { throw new Error(msg); };
  const validProtectedProd = {
    deployment_stage: "protected_production",
    target_origin: "https://logalab-public-production.pages.dev",
    cloudflare_pages_project: "logalab-public-production",
    deploy_branch: "main",
    cloudflare_access_required: true,
    corrections_email: "corrections@egberi.com",
  };

  // Missing deployment metadata
  assert.throws(() => validateEnvironmentTarget("production", null, fail), /mandatory/);
  assert.throws(() => validateEnvironmentTarget("production", undefined, fail), /mandatory/);

  // Missing required fields
  for (const field of [
    "deployment_stage",
    "target_origin",
    "cloudflare_pages_project",
    "deploy_branch",
    "cloudflare_access_required",
    "corrections_email",
  ]) {
    const copy = { ...validProtectedProd };
    delete copy[field];
    assert.throws(() => validateEnvironmentTarget("production", copy, fail), new RegExp(`deployment\\.${field}`));
  }

  // Non-boolean Access declarations ("true", 1, "false", 0)
  for (const badBool of ["true", "false", 1, 0, {}]) {
    assert.throws(
      () => validateEnvironmentTarget("production", { ...validProtectedProd, cloudflare_access_required: badBool }, fail),
      /strict boolean/
    );
  }

  // Deferred unowned domains (https://logalab.ng and https://staging.logalab.ng)
  assert.throws(
    () => validateEnvironmentTarget("production", { ...validProtectedProd, target_origin: "https://logalab.ng" }, fail),
    /deferred permanent domain/
  );
  assert.throws(
    () => validateEnvironmentTarget("production", {
      ...validProtectedProd,
      deployment_stage: "public_production",
      target_origin: "https://logalab.ng",
      cloudflare_access_required: false,
      public_launch_approval_reference: "LAUNCH-1",
    }, fail),
    /deferred permanent domain/
  );
  assert.throws(
    () => validateEnvironmentTarget("staging", {
      deployment_stage: "protected_staging",
      target_origin: "https://staging.logalab.ng",
      cloudflare_pages_project: "logalab-public-staging",
      deploy_branch: "staging",
      cloudflare_access_required: true,
      corrections_email: "corrections@egberi.com",
    }, fail),
    /deferred permanent domain/
  );

  // Unapproved stage <-> environment combinations
  assert.throws(
    () => validateEnvironmentTarget("staging", validProtectedProd, fail),
    /not approved for environment "staging"/
  );
  assert.throws(
    () => validateEnvironmentTarget("production", {
      deployment_stage: "protected_staging",
      target_origin: "https://logalab-public-staging.pages.dev",
      cloudflare_pages_project: "logalab-public-staging",
      deploy_branch: "staging",
      cloudflare_access_required: true,
      corrections_email: "corrections@egberi.com",
    }, fail),
    /not approved for environment "production"/
  );

  // protected_production attempting to use public custom domain without public_production stage
  assert.throws(
    () => validateEnvironmentTarget("production", { ...validProtectedProd, target_origin: "https://logalab.egberi.com" }, fail),
    /not approved for stage "protected_production"/
  );

  // Arbitrary / unknown hostname override
  assert.throws(
    () => validateEnvironmentTarget("production", { ...validProtectedProd, target_origin: "https://evil.example.com" }, fail),
    /not approved/
  );

  // Wrong branch
  assert.throws(
    () => validateEnvironmentTarget("production", { ...validProtectedProd, deploy_branch: "staging" }, fail),
    /deploy_branch/
  );
  assert.throws(
    () => validateEnvironmentTarget("staging", {
      deployment_stage: "protected_staging",
      target_origin: "https://logalab-public-staging.pages.dev",
      cloudflare_pages_project: "logalab-public-staging",
      deploy_branch: "main",
      cloudflare_access_required: true,
      corrections_email: "corrections@egberi.com",
    }, fail),
    /deploy_branch/
  );

  // Disabled Access on protected_production or protected_staging
  assert.throws(
    () => validateEnvironmentTarget("production", { ...validProtectedProd, cloudflare_access_required: false }, fail),
    /cloudflare_access_required must be true/
  );
  // Enabled Access flag mismatch on public_production
  assert.throws(
    () => validateEnvironmentTarget("production", {
      deployment_stage: "public_production",
      target_origin: "https://logalab.egberi.com",
      cloudflare_pages_project: "logalab-public-production",
      deploy_branch: "main",
      cloudflare_access_required: true,
      public_launch_approval_reference: "LAUNCH-REF-2",
      corrections_email: "corrections@egberi.com",
    }, fail),
    /cloudflare_access_required must be false/
  );
});
