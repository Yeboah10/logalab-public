import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { zipSync } from "fflate";
import { validateSourceMap } from "../../scripts/pipeline/source-map.mjs";
import { applyPublicationScope, resolvePublicationScope } from "../../scripts/pipeline/publication-scope.mjs";
import { validateInputsPackDirectory } from "../../scripts/release/inputs-pack.mjs";
import { verifyCloudflareAccessProtection } from "../../scripts/release/verify-cloudflare-access.mjs";
import { appendDeploymentLedgerEntry } from "../../scripts/release/record-deployment-ledger.mjs";

const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex");

function writeFile(root, rel, content) {
  const full = path.join(root, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
  return full;
}

function buildValidPack(root, { workbookSha = "a".repeat(64), zipMember = "FAAC/July_2026.xlsx", certified = true, zeroPii = true } = {}) {
  const rosterBuf = Buffer.from(
    JSON.stringify(
      {
        roster_version: "ng_test_v1",
        certified,
        jurisdictions: [{ name: "Bayelsa", slug: "bayelsa" }],
        councils: [{ place_code: "NG-BAYELSA-BRASS", jurisdiction_name: "Bayelsa", canonical_council_name: "Brass" }],
      },
      null,
      2
    )
  );
  const innerManifestBuf = Buffer.from(
    JSON.stringify({
      contract_version: "logalab_public_release_v1",
      release_version: 1,
      periods: { sharing_month: "2026-07", revenue_month: "2026-06" },
      sanitization_gate: { zero_pii_verified: zeroPii },
      source_evidence_digests: [
        { role: "primary_workbook", filename: "July_2026.xlsx", sha256: workbookSha, original_publisher_zip_entry: zipMember, publisher_is_archive: Boolean(zipMember) },
      ],
    })
  );
  const allocBuf = Buffer.from("[]");
  const zipBytes = Buffer.from(
    zipSync({
      "release_manifest.json": new Uint8Array(innerManifestBuf),
      "allocations.json": new Uint8Array(allocBuf),
    })
  );
  const sourceBuf = Buffer.from(
    JSON.stringify([
      {
        sharing_month: "2026-07",
        release_version: 1,
        document_sha256: workbookSha,
        role: "primary_workbook",
        publisher: "National Bureau of Statistics (NBS)",
        report_title: "FAAC July 2026",
        public_url: "https://nigerianstat.gov.ng/elibrary/read/99999",
        publisher_is_archive: Boolean(zipMember),
        zip_member: zipMember,
        original_publisher_zip_entry: zipMember,
        verified: true,
        verification_evidence: "Manually checked NBS portal",
      },
    ])
  );
  const withdrawalsBuf = Buffer.from("[]");

  writeFile(root, "roster/roster.json", rosterBuf);
  writeFile(root, "sources/source-urls.json", sourceBuf);
  writeFile(root, "withdrawals/withdrawals.json", withdrawalsBuf);
  writeFile(root, "bundles/2026-07-v1.zip", zipBytes);
  writeFile(root, "README.md", "# Immutable inputs repo\n");

  const manifestObj = {
    contract_version: "logalab_release_inputs_pack_v1",
    bundle_contract_version: "logalab_public_release_v1",
    roster_version: "ng_test_v1",
    roster_certified: certified,
    official_window_end_month: "2026-08",
    bundle_count: 1,
    zero_pii_verified: zeroPii,
    roster_artifact: {
      path: "roster/roster.json",
      sha256: sha(rosterBuf),
      bytes: rosterBuf.length,
      expected_jurisdictions: 1,
      expected_councils: 1,
    },
    source_map_artifact: {
      path: "sources/source-urls.json",
      sha256: sha(sourceBuf),
      bytes: sourceBuf.length,
      entry_count: 1,
    },
    withdrawals_artifact: {
      path: "withdrawals/withdrawals.json",
      sha256: sha(withdrawalsBuf),
      bytes: withdrawalsBuf.length,
      entry_count: 0,
    },
    bundles: [
      {
        path: "bundles/2026-07-v1.zip",
        filename: "2026-07-v1.zip",
        sha256: sha(zipBytes),
        bytes: zipBytes.length,
        sharing_month: "2026-07",
        release_version: 1,
        manifest_sha256: sha(innerManifestBuf),
        primary_workbook_sha256: workbookSha,
        original_publisher_zip_entry: zipMember,
        publisher_is_archive: Boolean(zipMember),
        sanitization_passed: zeroPii,
        internal_files: [
          { path: "release_manifest.json", sha256: sha(innerManifestBuf), bytes: innerManifestBuf.length },
          { path: "allocations.json", sha256: sha(allocBuf), bytes: allocBuf.length },
        ],
      },
    ],
  };
  writeFile(root, "inputs-pack-manifest.json", JSON.stringify(manifestObj, null, 2));
  return manifestObj;
}

test("inputs-pack validator accepts canonical pack with allowlisted README and rejects tampering/extras", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "logalab-pack-"));
  try {
    buildValidPack(tmp);
    const res = validateInputsPackDirectory(tmp);
    assert.equal(res.officialWindowEndMonth, "2026-08");
    assert.equal(res.bundles.length, 1);
    assert.equal(res.bundles[0].zip_member, "FAAC/July_2026.xlsx");

    // Unexpected non-allowlisted file fails closed
    writeFile(tmp, "bundles/rogue.txt", "unexpected");
    assert.throws(() => validateInputsPackDirectory(tmp), /unexpected unapproved file/);
    fs.unlinkSync(path.join(tmp, "bundles/rogue.txt"));

    // Tampered roster fails SHA-256 check
    fs.appendFileSync(path.join(tmp, "roster/roster.json"), "\n");
    assert.throws(() => validateInputsPackDirectory(tmp), /byte size mismatch|SHA-256 mismatch/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("inputs-pack validator rejects uncertified roster and unsanitized bundles", () => {
  const t1 = fs.mkdtempSync(path.join(os.tmpdir(), "logalab-pack-u-"));
  const t2 = fs.mkdtempSync(path.join(os.tmpdir(), "logalab-pack-s-"));
  try {
    buildValidPack(t1, { certified: false });
    assert.throws(() => validateInputsPackDirectory(t1), /roster_certified|not certified/);

    buildValidPack(t2, { zeroPii: false });
    assert.throws(() => validateInputsPackDirectory(t2), /zero_pii_verified/);
  } finally {
    fs.rmSync(t1, { recursive: true, force: true });
    fs.rmSync(t2, { recursive: true, force: true });
  }
});

test("source-map rejects extensionless publisher archive endpoint without zip_member", () => {
  assert.throws(
    () =>
      validateSourceMap([
        {
          sharing_month: "2026-07",
          release_version: 1,
          document_sha256: "b".repeat(64),
          publisher: "NBS",
          report_title: "FAAC July 2026",
          public_url: "https://nigerianstat.gov.ng/download/12345",
          publisher_is_archive: true,
          zip_member: null,
          verified: true,
        },
      ]),
    /zip_member is required/
  );
});

test("officialWindowEndMonth anchors rolling 120m window even when newest official month has no release", () => {
  const bayelsaNames = ["Brass", "Ekeremor", "Kolokuma/Opokuma", "Nembe", "Ogbia", "Sagbama", "Southern Ijaw", "Yenagoa"];
  const councils = bayelsaNames.map((n) => ({
    place_code: `NG-BAYELSA-${n.toUpperCase().replace(/[^A-Z]+/g, "-")}`,
    jurisdiction_name: "Bayelsa",
    canonical_council_name: n,
  }));
  const scope = resolvePublicationScope("bayelsa_pilot_120m", { mode: "production" });
  const scoped = applyPublicationScope({
    scope,
    isDemo: false,
    rosterJurisdictions: [{ name: "Bayelsa", slug: "bayelsa" }],
    rosterCouncils: councils,
    nationalValidationPassed: true,
    officialWindowEndMonth: "2026-09",
    schedules: [
      {
        sharingMonth: "2026-07",
        revenueMonth: "2026-06",
        releaseVersion: 1,
        rows: councils.map((c, idx) => ({
          place_code: c.place_code,
          total_net_allocation_ngn: idx === 0 ? "0" : "1000000.00",
        })),
      },
      {
        sharingMonth: "2026-08",
        revenueMonth: "2026-07",
        releaseVersion: 1,
        rows: councils.map((c) => ({ place_code: c.place_code, total_net_allocation_ngn: "500000.00" })),
      },
    ],
    withdrawals: [{ sharing_month: "2026-08", release_version: 1, place_code: null, public_notice: "Withdrawn for correction" }],
  });

  // Window MUST stay anchored to confirmed official 2026-09 (NOT shifted back to 2026-07!)
  assert.equal(scoped.publicationScopeMeta.window_end_month, "2026-09");
  assert.equal(scoped.publicationScopeMeta.latest_confirmed_official_sharing_month, "2026-09");
  assert.equal(scoped.publicationScopeMeta.latest_approved_published_sharing_month, "2026-07");
  assert.ok(scoped.publicationScopeMeta.missing_months.includes("2026-09"));
  assert.ok(scoped.publicationScopeMeta.missing_months.includes("2026-08"));

  const brassCov = scoped.coverageReport.per_council_coverage.find((c) => c.canonical_council_name === "Brass");
  assert.equal(brassCov.status_by_month["2026-07"], "verified_zero");
  assert.equal(brassCov.status_by_month["2026-08"], "withdrawn");
  assert.equal(brassCov.status_by_month["2026-09"], "source_missing");
});

test("Cloudflare Access preflight fails closed on missing creds, missing/invalid owner email, and uncovered bare pages.dev", async () => {
  await assert.rejects(
    () =>
      verifyCloudflareAccessProtection({
        accountId: "",
        apiToken: "",
        ownerEmail: "owner@example.test",
        targetOrigin: "https://logalab-public-staging.pages.dev",
        cloudflarePagesProject: "logalab-public-staging",
      }),
    /CLOUDFLARE_ACCOUNT_ID/
  );

  await assert.rejects(
    () =>
      verifyCloudflareAccessProtection({
        accountId: "acc",
        apiToken: "tok",
        ownerEmail: "",
        targetOrigin: "https://logalab-public-staging.pages.dev",
        cloudflarePagesProject: "logalab-public-staging",
      }),
    /LOGALAB_ACCESS_OWNER_EMAIL/
  );

  await assert.rejects(
    () =>
      verifyCloudflareAccessProtection({
        accountId: "acc",
        apiToken: "tok",
        ownerEmail: "not-an-email",
        targetOrigin: "https://logalab-public-staging.pages.dev",
        cloudflarePagesProject: "logalab-public-staging",
      }),
    /LOGALAB_ACCESS_OWNER_EMAIL/
  );

  // Only wildcard covered -> bare pages.dev uncovered => must fail closed
  const fakeFetchPartial = async () => ({
    ok: true,
    json: async () => ({
      success: true,
      result: [
        {
          id: "app-1",
          name: "Staging Wildcard",
          domain: "*.logalab-public-staging.pages.dev",
          policies: [{ decision: "allow", include: [{ email: { email: "owner@example.test" } }] }],
        },
      ],
    }),
  });
  await assert.rejects(
    () =>
      verifyCloudflareAccessProtection({
        accountId: "acc",
        apiToken: "tok",
        ownerEmail: "owner@example.test",
        targetOrigin: "https://logalab-public-staging.pages.dev",
        cloudflarePagesProject: "logalab-public-staging",
        deployBranch: "staging",
        fetchImpl: fakeFetchPartial,
      }),
    /logalab-public-staging\.pages\.dev/
  );

  // All covered with exact owner-only allow policy => passes and does NOT echo owner email
  const fakeFetchFull = async () => ({
    ok: true,
    json: async () => ({
      success: true,
      result: [
        {
          id: "app-1",
          name: "Staging",
          domain: "logalab-public-staging.pages.dev",
          self_hosted_domains: ["logalab-public-staging.pages.dev", "*.logalab-public-staging.pages.dev"],
          policies: [{ decision: "allow", include: [{ email: { email: "Owner@Example.Test" } }] }],
        },
      ],
    }),
  });
  const ok = await verifyCloudflareAccessProtection({
    accountId: "acc",
    apiToken: "tok",
    ownerEmail: "owner@example.test",
    targetOrigin: "https://logalab-public-staging.pages.dev",
    cloudflarePagesProject: "logalab-public-staging",
    deployBranch: "staging",
    fetchImpl: fakeFetchFull,
  });
  assert.equal(ok.verified, true);
  assert.equal(ok.owner_identity_verified, true);
  assert.ok(!JSON.stringify(ok).includes("owner@example.test"), "verifier output must never echo raw owner email");
});

test("append-only deployment ledger separates dry_run from deployed and blocks staging deploy without Access preflight", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "logalab-ledger-"));
  try {
    const recPath = writeFile(
      tmp,
      "release-record.json",
      JSON.stringify({
        release_id: "2026-12-30-s11",
        environment: "staging",
        is_rollback: false,
        public_code_sha: "1".repeat(40),
        inputs_repo_sha: "2".repeat(40),
        manifest_sha256: "3".repeat(64),
        dist_tree_sha256: "4".repeat(64),
        publication_scope: "bayelsa_pilot_120m",
        publication_mode: "charts_tables",
      })
    );
    const dry = appendDeploymentLedgerEntry({
      ledgerDir: path.join(tmp, "ledger"),
      releaseRecordPath: recPath,
      status: "dry_run",
      actor: "ci-bot",
    });
    assert.equal(dry.entry.is_live_deployment, false);

    assert.throws(
      () =>
        appendDeploymentLedgerEntry({
          ledgerDir: path.join(tmp, "ledger"),
          releaseRecordPath: recPath,
          status: "deployed",
          actor: "Yeboah10",
          accessPreflightVerified: false,
        }),
      /without verified Cloudflare Access preflight/
    );

    const live = appendDeploymentLedgerEntry({
      ledgerDir: path.join(tmp, "ledger"),
      releaseRecordPath: recPath,
      status: "deployed",
      actor: "Yeboah10",
      accessPreflightVerified: true,
    });
    assert.equal(live.entry.is_live_deployment, true);
    const lines = fs.readFileSync(live.jsonlPath, "utf8").trim().split("\n");
    assert.equal(lines.length, 2);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("multi-council withdrawals within same edition and equivalent decimal zeros (0.00, -0.00) are handled cleanly", () => {
  const bayelsaNames = ["Brass", "Ekeremor", "Kolokuma/Opokuma", "Nembe", "Ogbia", "Sagbama", "Southern Ijaw", "Yenagoa"];
  const councils = bayelsaNames.map((n) => ({
    place_code: `NG-BAYELSA-${n.toUpperCase().replace(/[^A-Z]+/g, "-")}`,
    jurisdiction_name: "Bayelsa",
    canonical_council_name: n,
  }));
  const scope = resolvePublicationScope("bayelsa_pilot_120m", { mode: "production" });
  const scoped = applyPublicationScope({
    scope,
    isDemo: false,
    rosterJurisdictions: [{ name: "Bayelsa", slug: "bayelsa" }],
    rosterCouncils: councils,
    nationalValidationPassed: true,
    officialWindowEndMonth: "2026-07",
    schedules: [
      {
        sharingMonth: "2026-07",
        revenueMonth: "2026-06",
        releaseVersion: 2,
        rows: councils.map((c, idx) => ({
          place_code: c.place_code,
          total_net_allocation_ngn: idx === 0 ? "0.00" : idx === 1 ? "-0.00" : "250000.00",
        })),
      },
    ],
    withdrawals: [
      { sharing_month: "2026-07", release_version: 2, place_code: "NG-BAYELSA-NEMBE", public_notice: "Nembe held" },
      { sharing_month: "2026-07", release_version: 2, place_code: "NG-BAYELSA-OGBIA", public_notice: "Ogbia held" },
      // Older withdrawn v1 must NOT suppress valid approved v2
      { sharing_month: "2026-07", release_version: 1, place_code: null, public_notice: "v1 withdrawn" },
    ],
  });
  const byName = Object.fromEntries(scoped.coverageReport.per_council_coverage.map((c) => [c.canonical_council_name, c.status_by_month["2026-07"]]));
  assert.equal(byName["Brass"], "verified_zero");
  assert.equal(byName["Ekeremor"], "verified_zero");
  assert.equal(byName["Nembe"], "withdrawn");
  assert.equal(byName["Ogbia"], "withdrawn");
  assert.equal(byName["Yenagoa"], "verified_published");
});

test("Cloudflare Access preflight rejects conflicting bypass app and incomplete paginated responses", async () => {
  const bypassConflictFetch = async () => ({
    ok: true,
    json: async () => ({
      success: true,
      result: [
        {
          id: "app-restrictive",
          name: "Staging",
          domain: "logalab-public-staging.pages.dev",
          self_hosted_domains: ["logalab-public-staging.pages.dev", "*.logalab-public-staging.pages.dev"],
          policies: [{ decision: "allow", include: [{ email: { email: "owner@example.test" } }] }],
        },
        {
          id: "app-bypass",
          name: "Conflicting Bypass",
          domain: "logalab-public-staging.pages.dev",
          policies: [{ decision: "bypass", include: [{ everyone: {} }] }],
        },
      ],
    }),
  });
  await assert.rejects(
    () =>
      verifyCloudflareAccessProtection({
        accountId: "acc",
        apiToken: "tok",
        ownerEmail: "owner@example.test",
        targetOrigin: "https://logalab-public-staging.pages.dev",
        cloudflarePagesProject: "logalab-public-staging",
        fetchImpl: bypassConflictFetch,
      }),
    /Weak\/conflicting policies/
  );

  const paginatedFetch = async () => ({
    ok: true,
    json: async () => ({
      success: true,
      result: [],
      result_info: { page: 1, total_pages: 2 },
    }),
  });
  await assert.rejects(
    () =>
      verifyCloudflareAccessProtection({
        accountId: "acc",
        apiToken: "tok",
        ownerEmail: "owner@example.test",
        targetOrigin: "https://logalab-public-staging.pages.dev",
        cloudflarePagesProject: "logalab-public-staging",
        fetchImpl: paginatedFetch,
      }),
    /paginated/
  );
});

test("Cloudflare Access preflight enforces strict owner-only identity, rejects unrelated/extra/deny-only/unresolved policies, and evaluates reusable policies", async () => {
  const baseApp = (policies) => ({
    id: "app-prod",
    name: "Protected Production",
    domain: "logalab-public-production.pages.dev",
    self_hosted_domains: ["logalab-public-production.pages.dev", "*.logalab-public-production.pages.dev"],
    policies,
  });

  const makeMockFetch = (apps, reusableMap = {}, appPoliciesMap = {}) => async (url) => {
    const u = new URL(url);
    if (u.pathname.endsWith("/access/apps")) {
      return { ok: true, json: async () => ({ success: true, result: apps }) };
    }
    const reusableMatch = u.pathname.match(/\/access\/policies\/([^/]+)$/);
    if (reusableMatch) {
      const pid = decodeURIComponent(reusableMatch[1]);
      if (!Object.prototype.hasOwnProperty.call(reusableMap, pid)) {
        return { ok: false, status: 404, json: async () => ({ success: false }) };
      }
      return { ok: true, json: async () => ({ success: true, result: reusableMap[pid] }) };
    }
    const appPolMatch = u.pathname.match(/\/access\/apps\/([^/]+)\/policies$/);
    if (appPolMatch) {
      const aid = decodeURIComponent(appPolMatch[1]);
      return { ok: true, json: async () => ({ success: true, result: appPoliciesMap[aid] || [] }) };
    }
    return { ok: false, status: 404, json: async () => ({ success: false }) };
  };

  const runCheck = (fetchImpl) =>
    verifyCloudflareAccessProtection({
      accountId: "acc",
      apiToken: "tok",
      ownerEmail: "owner@example.test",
      targetOrigin: "https://logalab-public-production.pages.dev",
      cloudflarePagesProject: "logalab-public-production",
      deployBranch: "main",
      fetchImpl,
    });

  // 1. Unrelated email address -> MUST FAIL
  await assert.rejects(
    () => runCheck(makeMockFetch([baseApp([{ decision: "allow", include: [{ email: { email: "other@example.test" } }] }])])),
    /non_owner_or_broad_identity_permitted/
  );

  // 2. Owner + additional permitted email -> MUST FAIL
  await assert.rejects(
    () =>
      runCheck(
        makeMockFetch([
          baseApp([
            {
              decision: "allow",
              include: [{ email: { email: "owner@example.test" } }, { email: { email: "second@example.test" } }],
            },
          ]),
        ])
      ),
    /non_owner_or_broad_identity_permitted/
  );

  // 3. Broad email_domain / everyone / service_token / non_identity -> MUST FAIL
  for (const badPolicy of [
    { decision: "allow", include: [{ email_domain: { domain: "example.test" } }] },
    { decision: "allow", include: [{ everyone: {} }] },
    { decision: "allow", include: [{ any_valid_service_token: {} }] },
    { decision: "non_identity", include: [{ ip: { ip: "198.51.100.1/32" } }] },
  ]) {
    await assert.rejects(() => runCheck(makeMockFetch([baseApp([badPolicy])])), /Weak\/conflicting policies/);
  }

  // 4. Deny-only policy (no explicit owner allow) -> MUST FAIL
  await assert.rejects(
    () => runCheck(makeMockFetch([baseApp([{ decision: "deny", include: [{ everyone: {} }] }])])),
    /deny_policy_blocks_owner|missing_owner_allow_policy/
  );
  await assert.rejects(
    () => runCheck(makeMockFetch([baseApp([{ decision: "deny", include: [{ email: { email: "other@example.test" } }] }])])),
    /missing_owner_allow_policy/
  );

  // 5. Conflicting permissive second policy on same app -> MUST FAIL
  await assert.rejects(
    () =>
      runCheck(
        makeMockFetch([
          baseApp([
            { decision: "allow", precedence: 1, include: [{ email: { email: "owner@example.test" } }] },
            { decision: "allow", precedence: 2, include: [{ email: { email: "other@example.test" } }] },
          ]),
        ])
      ),
    /non_owner_or_broad_identity_permitted/
  );

  // 6. Unresolved reusable policy ID -> MUST FAIL CLOSED
  await assert.rejects(
    () => runCheck(makeMockFetch([baseApp([{ id: "pol-missing-uuid", precedence: 1 }])])),
    /HTTP 404/
  );

  // 7. Reusable policy with missing include details -> MUST FAIL CLOSED
  await assert.rejects(
    () =>
      runCheck(
        makeMockFetch([baseApp([{ id: "pol-incomplete", precedence: 1 }])], {
          "pol-incomplete": { id: "pol-incomplete", decision: "allow" },
        })
      ),
    /missing required decision or include/
  );

  // 8. Valid reusable Cloudflare Access policy resolved via /access/policies/{id} -> PASSES
  const okReusable = await runCheck(
    makeMockFetch([baseApp([{ id: "pol-owner-only", precedence: 1 }])], {
      "pol-owner-only": {
        id: "pol-owner-only",
        name: "Owner Only Reusable",
        decision: "allow",
        include: [{ email: { email: "owner@example.test" } }],
      },
    })
  );
  assert.equal(okReusable.verified, true);
  assert.equal(okReusable.owner_identity_verified, true);
  assert.ok(okReusable.required_hostnames.includes("logalab-public-production.pages.dev"));
  assert.ok(okReusable.required_hostnames.includes("*.logalab-public-production.pages.dev"));
  assert.ok(okReusable.required_hostnames.includes("main.logalab-public-production.pages.dev"));

  // 9. Valid app-scoped policy fetched from /access/apps/{id}/policies when app.policies is omitted -> PASSES
  const appWithoutInlinePolicies = {
    id: "app-legacy-scoped",
    name: "Protected Production Legacy",
    destinations: [
      { type: "public", uri: "https://logalab-public-production.pages.dev" },
      { type: "public", uri: "*.logalab-public-production.pages.dev" },
    ],
  };
  const okAppScoped = await runCheck(
    makeMockFetch([appWithoutInlinePolicies], {}, {
      "app-legacy-scoped": [{ id: "p1", decision: "allow", include: [{ email: { email: "owner@example.test" } }] }],
    })
  );
  assert.equal(okAppScoped.verified, true);
});

test("private release and rollback workflow templates enforce parity, pinned wrangler, and zero run-block input interpolation", () => {
  for (const name of ["private-release.yml.template", "private-rollback.yml.template"]) {
    const text = fs.readFileSync(
      path.resolve("infra/private-release/manifests-repo/workflows", name),
      "utf8"
    );
    assert.ok(text.includes("wrangler@3.109.2"), `${name} must pin wrangler@3.109.2`);
    assert.ok(text.includes("github.actor == github.repository_owner"), `${name} must gate deploy on repository owner`);
    assert.ok(text.includes("verify-cloudflare-access.mjs"), `${name} must invoke Access preflight verifier`);
    assert.ok(text.includes("record-deployment-ledger.mjs"), `${name} must persist append-only ledger entry`);
    assert.ok(text.includes("--current-withdrawals"), name + " must bind current withdrawals");
    assert.ok(!text.includes("protected_production_acceptance:"), name + " must not allow disabling production protection");
    const accessGate = 'if [ "${INPUT_ENV}" = "staging" ] || [ "${INPUT_ENV}" = "production" ]; then';
    assert.ok(text.includes(accessGate + "\n            node public-app/scripts/release/verify-cloudflare-access.mjs"),
      name + " must check Access for staging and production");
    assert.ok(text.includes("github.ref == 'refs/heads/main'"), name + " must require main");
    const runLines = text.split("\n").filter((l) => /^\s*run:/.test(l));
    for (const rl of runLines) {
      assert.ok(!rl.includes("${{ inputs."), `${name} must never interpolate inputs directly in run:`);
    }
  }
});

test("release-pin.schema.json allows all Sprint 11 pin fields while keeping additionalProperties: false", () => {
  const schema = JSON.parse(
    fs.readFileSync("infra/private-release/manifests-repo/releases/release-pin.schema.json", "utf8")
  );
  assert.equal(schema.additionalProperties, false);
  for (const key of ["official_window_end_month", "inputs_pack_manifest", "withdrawals", "deployment"]) {
    assert.ok(Object.prototype.hasOwnProperty.call(schema.properties, key), `schema missing ${key}`);
  }
  assert.ok(schema.required.includes("deployment"), "schema must require deployment block");
  assert.ok(Object.prototype.hasOwnProperty.call(schema.properties.deployment.properties, "deployment_stage"));
  assert.ok(Object.prototype.hasOwnProperty.call(schema.properties.deployment.properties, "public_launch_approval_reference"));
  assert.ok(Object.prototype.hasOwnProperty.call(schema.properties.deployment.properties, "deploy_branch"));
  assert.ok(Object.prototype.hasOwnProperty.call(schema.properties.deployment.properties, "access_policy_ref"));
  assert.ok(Object.prototype.hasOwnProperty.call(schema.properties.bundles.items.properties, "manifest_sha256"));
  assert.ok(Object.prototype.hasOwnProperty.call(schema.properties.bundles.items.properties, "publisher_is_archive"));
});

test("Access requires full host coverage and checks named previews, conditions and destination overrides", async () => {
  const root = "logalab-public-staging.pages.dev";
  const wildcard = "*." + root;
  const ownerEmail = "owner@example.test";
  const allow = { decision: "allow", include: [{ email: { email: ownerEmail } }] };
  const app = {
    name: ownerEmail,
    domain: root,
    self_hosted_domains: [root, wildcard],
    policies: [allow],
  };
  const check = (apps) => verifyCloudflareAccessProtection({
    accountId: "fixture",
    apiToken: "fixture",
    ownerEmail,
    targetOrigin: "https://" + root,
    cloudflarePagesProject: "logalab-public-staging",
    deployBranch: "staging",
    fetchImpl: async () => ({ ok: true, json: async () => ({ success: true, result: apps }) }),
  });

  const result = await check([app]);
  assert.equal(result.verified, true);
  assert.equal(JSON.stringify(result).includes(ownerEmail), false);
  const full = [{ uri: root + "/*" }, { uri: wildcard }];
  assert.equal((await check([{ ...app, destinations: full }])).verified, true);
  for (const apps of [
    [{ ...app, self_hosted_domains: [root + "/team", wildcard] }],
    [{ ...app, destinations: [{ uri: root + "/team" }, { uri: wildcard }] }],
    [{ ...app, destinations: [{ uri: root }, { uri: wildcard, overrides: [{ behavior: "public", path_pattern: "/assets/*" }] }] }],
    [app, { domain: "candidate." + root, policies: [{ decision: "allow", include: [{ email: { email: "other@example.test" } }] }] }],
    [app, { domain: "pr-*." + root + "/files", policies: [{ decision: "bypass", include: [{ everyone: {} }] }] }],
    [{ ...app, policies: [{ ...allow, exclude: [{ email_domain: { domain: "example.test" } }] }] }],
    [{ ...app, policies: [{ ...allow, require: [{ group: { id: "unresolved" } }] }] }],
    [{ ...app, policies: [{ decision: "deny", include: [{ email_domain: { domain: "example.test" } }] }, allow] }],
  ]) {
    await assert.rejects(() => check(apps), /FAILED CLOSED/);
  }
});
