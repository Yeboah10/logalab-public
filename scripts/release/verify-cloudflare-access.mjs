/**
 * Fail-closed Cloudflare Zero Trust Access preflight verifier for protected LogaLab Pages environments.
 *
 * Verifies via the Cloudflare Access REST API that ALL applicable hostnames have active Access
 * Application coverage restricted strictly to the configured owner identity (`LOGALAB_ACCESS_OWNER_EMAIL`):
 *   - target origin hostname
 *   - bare <project>.pages.dev
 *   - wildcard *.<project>.pages.dev preview hostnames
 *   - branch alias hostname (e.g. <branch>.<project>.pages.dev)
 *   - optional deployment-specific hostname
 *
 * Security invariants enforced (all fail-closed):
 *   1. Valid expected owner email must be configured via `LOGALAB_ACCESS_OWNER_EMAIL` (or `--owner-email`).
 *      The owner email is NEVER hardcoded and NEVER echoed in stdout, stderr, or returned JSON.
 *   2. Every matching Access application must resolve all inline, app-scoped, and reusable policies
 *      (`GET /accounts/{account_id}/access/policies/{policy_id}` and
 *      `GET /accounts/{account_id}/access/apps/{app_id}/policies`). Missing or unresolved policies fail closed.
 *   3. Every matching application must contain at least one effective `allow` policy whose `include`
 *      rules are limited exclusively to `{"email": {"email": expectedOwnerEmail}}`.
 *   4. Rejects: unrelated email addresses, additional permitted identities (extra emails, domains,
 *      email lists, groups, service tokens, IPs, certificates, etc.), `everyone` rules, `bypass` or
 *      `non_identity` policies, deny-only configurations, conflicting permissive policies, or deny
 *      policies that block the owner.
 */

import path from "node:path";
import { fileURLToPath } from "node:url";

const SIMPLE_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeOwnerEmail(rawEmail) {
  const email = String(rawEmail || "").trim().toLowerCase();
  if (!email || !SIMPLE_EMAIL_RE.test(email)) {
    throw new Error(
      "Cloudflare Access preflight failed closed: LOGALAB_ACCESS_OWNER_EMAIL must be configured with a valid email address."
    );
  }
  return email;
}

export function buildRequiredProtectedHostnames({
  targetOrigin,
  cloudflarePagesProject,
  deployBranch = null,
  deploymentHost = null,
}) {
  const hosts = new Set();
  if (targetOrigin) {
    const u = new URL(targetOrigin);
    hosts.add(u.hostname.toLowerCase());
  }
  if (cloudflarePagesProject) {
    const proj = String(cloudflarePagesProject).trim().toLowerCase();
    hosts.add(`${proj}.pages.dev`);
    hosts.add(`*.${proj}.pages.dev`);
    if (deployBranch) {
      const slug = String(deployBranch).trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-");
      if (slug) hosts.add(`${slug}.${proj}.pages.dev`);
    }
  }
  if (deploymentHost) {
    hosts.add(String(deploymentHost).trim().toLowerCase());
  }
  return [...hosts];
}

// Only an explicit whole-host destination can prove coverage. More specific
// preview hosts and paths can override it, so also inspect overlapping rules.
function appDestinations(app) {
  if (app.destinations != null && !Array.isArray(app.destinations)) {
    throw new Error("Malformed Access destinations.");
  }
  const entries = app.destinations?.length
    ? app.destinations
    : Array.isArray(app.self_hosted_domains) && app.self_hosted_domains.length
      ? app.self_hosted_domains
      : [app.domain];
  return entries.flatMap((entry) => {
    const dest = typeof entry === "string" ? { uri: entry } : entry;
    const raw = dest?.uri || dest?.hostname || dest?.domain;
    if (typeof raw !== "string" || !raw.trim()) return [];
    const value = raw.trim().toLowerCase().replace(/^https:\/\//, "");
    const host = value.split(/[/:?#]/, 1)[0];
    const path = value.slice(host.length);
    const whole = path === "" || path === "/" || path === "/*";
    const overrides = dest.overrides;
    const hasOverrides = overrides != null && (!Array.isArray(overrides) || overrides.length > 0);
    return [{ host, whole, hasOverrides }];
  });
}

function overlapsHost(pattern, required) {
  // Access host wildcards match exactly one label. A partial wildcard
  // in a label can overlap a preview and cannot prove full coverage.
  const parts = pattern.split(".");
  const labels = required.split(".");
  return parts.length === labels.length && parts.every((part, i) =>
    part === labels[i] || labels[i] === "*" || (part.includes("*") &&
      labels[i].startsWith(part.slice(0, part.indexOf("*"))) &&
      labels[i].endsWith(part.slice(part.lastIndexOf("*") + 1)))
  );
}

function coversHost(pattern, required) {
  if (pattern === required) return true;
  const dot = required.indexOf(".");
  return dot > 0 && pattern === "*" + required.slice(dot);
}

function isPlainObject(v) {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

function isExactOwnerEmailRule(rule, expectedOwnerEmail) {
  if (!isPlainObject(rule)) return false;
  const keys = Object.keys(rule);
  if (keys.length !== 1 || keys[0] !== "email") return false;
  const emailObj = rule.email;
  if (!isPlainObject(emailObj)) return false;
  const emailKeys = Object.keys(emailObj);
  if (emailKeys.length !== 1 || emailKeys[0] !== "email") return false;
  if (typeof emailObj.email !== "string") return false;
  return emailObj.email.trim().toLowerCase() === expectedOwnerEmail;
}

function ruleMatchesEveryone(rule) {
  return isPlainObject(rule) && Object.prototype.hasOwnProperty.call(rule, "everyone");
}

function isCompletePolicyObject(policy) {
  return (
    isPlainObject(policy) &&
    typeof policy.decision === "string" &&
    policy.decision.trim().length > 0 &&
    Array.isArray(policy.include)
  );
}

async function cfFetchJson(url, apiToken, fetchImpl) {
  let resp;
  try {
    resp = await fetchImpl(url, {
      method: "GET",
      headers: { Authorization: `Bearer ${apiToken}`, "Content-Type": "application/json" },
    });
  } catch {
    throw new Error("Access API request failed.");
  }
  if (!resp.ok) {
    throw new Error(`Cloudflare Access API returned HTTP ${resp.status}; failing closed.`);
  }
  let body;
  try {
    body = await resp.json();
  } catch {
    throw new Error("Invalid Access API response.");
  }
  if (!body?.success) {
    throw new Error(`Cloudflare Access API response was unsuccessful; failing closed.`);
  }
  if (body?.result_info && Number(body.result_info.total_pages || 1) > 1) {
    throw new Error(
      `Cloudflare Access API response is paginated (>1 page); failing closed rather than evaluating incomplete results.`
    );
  }
  return body.result;
}

async function resolvePolicyEntry(entry, { accountId, apiToken, fetchImpl, reusableCache }) {
  if (isCompletePolicyObject(entry)) {
    return entry;
  }
  const policyId =
    typeof entry === "string"
      ? entry.trim()
      : isPlainObject(entry) && typeof entry.id === "string"
        ? entry.id.trim()
        : "";
  if (!policyId) {
    throw new Error("Unresolved or malformed Access policy entry (missing policy id and rule details).");
  }
  let resolved;
  if (reusableCache.has(policyId)) {
    resolved = reusableCache.get(policyId);
  } else {
    const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/access/policies/${encodeURIComponent(policyId)}`;
    resolved = await cfFetchJson(url, apiToken, fetchImpl);
    reusableCache.set(policyId, resolved);
  }
  if (!isCompletePolicyObject(resolved)) {
    throw new Error(`Reusable Access policy is missing required decision or include details.`);
  }
  // Preserve app-level precedence override if supplied on the reference object
  if (isPlainObject(entry) && Number.isFinite(entry.precedence)) {
    return { ...resolved, precedence: entry.precedence };
  }
  return resolved;
}

async function resolveAppPolicies(app, ctx) {
  let rawPolicies;
  if (Array.isArray(app.policies)) {
    rawPolicies = app.policies;
  } else if (typeof app.id === "string" && app.id.trim()) {
    const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(ctx.accountId)}/access/apps/${encodeURIComponent(app.id)}/policies?per_page=100`;
    const fetched = await cfFetchJson(url, ctx.apiToken, ctx.fetchImpl);
    if (!Array.isArray(fetched)) {
      throw new Error(`Malformed app policies response.`);
    }
    rawPolicies = fetched;
  } else {
    throw new Error("Access application is missing policy details and app id.");
  }

  if (rawPolicies.length === 0) {
    throw new Error(`Access application has no attached policies.`);
  }

  const resolved = [];
  for (const entry of rawPolicies) {
    resolved.push(await resolvePolicyEntry(entry, ctx));
  }
  return resolved;
}

export function evaluateOwnerOnlyPolicies(resolvedPolicies, expectedOwnerEmail) {
  if (!Array.isArray(resolvedPolicies) || resolvedPolicies.length === 0) {
    return { ok: false, reason: "no_policies" };
  }

  // Sort by precedence ascending when numeric precedence is present (Cloudflare evaluates lower first)
  const ordered = resolvedPolicies
    .map((p, idx) => ({ policy: p, idx, prec: Number.isFinite(p?.precedence) ? p.precedence : idx + 1 }))
    .sort((a, b) => a.prec - b.prec || a.idx - b.idx);

  let firstOwnerAllowPrec = Infinity;
  let hasValidOwnerAllow = false;

  for (const { policy, prec } of ordered) {
    if (!isCompletePolicyObject(policy)) {
      return { ok: false, reason: "unresolved_policy_details" };
    }
    const decision = policy.decision.trim().toLowerCase();
    const include = policy.include;
    // The pilot uses an unconditional single-owner rule. Additional
    // conditions cannot be certified without resolving their membership.
    if ([policy.require, policy.exclude].some((rules) =>
      rules != null && (!Array.isArray(rules) || rules.length > 0)
    )) {
      return { ok: false, reason: "unsupported_policy_conditions" };
    }

    if (decision === "bypass" || decision === "non_identity") {
      return { ok: false, reason: `forbidden_decision_${decision}` };
    }

    if (decision === "allow") {
      if (include.length === 0) {
        return { ok: false, reason: "empty_allow_include" };
      }
      for (const rule of include) {
        if (ruleMatchesEveryone(rule)) {
          return { ok: false, reason: "everyone_rule_forbidden" };
        }
        if (!isExactOwnerEmailRule(rule, expectedOwnerEmail)) {
          return { ok: false, reason: "non_owner_or_broad_identity_permitted" };
        }
      }
      hasValidOwnerAllow = true;
      if (prec < firstOwnerAllowPrec) firstOwnerAllowPrec = prec;
      continue;
    }

    if (decision === "deny") {
      // Auxiliary deny policies are only acceptable if they do not block the owner before allow
      // and at least one explicit owner-only allow policy exists.
      const blocksOwner = include.some(
        (rule) => ruleMatchesEveryone(rule) || isExactOwnerEmailRule(rule, expectedOwnerEmail)
      );
      if (!blocksOwner && include.some((rule) => {
        const email = rule?.email?.email;
        return typeof email !== "string" || !SIMPLE_EMAIL_RE.test(email) || !isExactOwnerEmailRule(rule, email.trim().toLowerCase());
      })) {
        return { ok: false, reason: "unresolved_deny_condition" };
      }
      if (blocksOwner && prec <= firstOwnerAllowPrec) {
        return { ok: false, reason: "deny_policy_blocks_owner" };
      }
      continue;
    }

    return { ok: false, reason: "unknown_decision" };
  }

  if (!hasValidOwnerAllow) {
    return { ok: false, reason: "missing_owner_allow_policy" };
  }

  return { ok: true, reason: "owner_only_verified" };
}

export async function verifyCloudflareAccessProtection({
  accountId,
  apiToken,
  ownerEmail,
  targetOrigin,
  cloudflarePagesProject,
  deployBranch = null,
  deploymentHost = null,
  fetchImpl = fetch,
}) {
  if (!accountId || !apiToken) {
    throw new Error(
      "Cloudflare Access preflight failed closed: CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_ACCESS_READ_TOKEN are required."
    );
  }
  const expectedOwnerEmail = normalizeOwnerEmail(ownerEmail);
  const requiredHosts = buildRequiredProtectedHostnames({
    targetOrigin,
    cloudflarePagesProject,
    deployBranch,
    deploymentHost,
  });
  if (requiredHosts.length === 0) {
    throw new Error("Cloudflare Access preflight failed closed: no protected hostnames specified.");
  }

  const appsUrl = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/access/apps?per_page=100`;
  const apps = await cfFetchJson(appsUrl, apiToken, fetchImpl);
  if (!Array.isArray(apps)) {
    throw new Error("Cloudflare Access API apps response was malformed; failing closed.");
  }

  const ctx = { accountId, apiToken, fetchImpl, reusableCache: new Map() };
  const uncovered = [];
  const weakPolicy = [];
  const matched = {};
  const scopes = apps.map((app) => ({ app, destinations: appDestinations(app) }));
  const appEvalCache = new Map();

  for (const host of requiredHosts) {
    const matching = scopes.filter(({ destinations }) =>
      destinations.some(({ host: pattern }) => overlapsHost(pattern, host))
    );
    if (!matching.some(({ destinations }) =>
      destinations.some((d) => d.whole && coversHost(d.host, host))
    )) {
      uncovered.push(host);
      continue;
    }

    let hostFailedReason = null;
    for (const { app, destinations } of matching) {
      if (destinations.some((d) => d.hasOverrides && overlapsHost(d.host, host))) {
        hostFailedReason = host + " (destination_override)";
        break;
      }
      let evaluation = appEvalCache.get(app);
      if (!evaluation) {
        try {
          const resolvedPolicies = await resolveAppPolicies(app, ctx);
          evaluation = evaluateOwnerOnlyPolicies(resolvedPolicies, expectedOwnerEmail);
        } catch (err) {
          evaluation = { ok: false, reason: err.message || "policy_resolution_failed" };
        }
        appEvalCache.set(app, evaluation);
      }
      if (!evaluation.ok) {
        hostFailedReason = `${host} (${evaluation.reason})`;
        break;
      }
    }

    if (hostFailedReason) {
      weakPolicy.push(hostFailedReason);
      continue;
    }
    matched[host] = { application_count: matching.length };
  }

  if (uncovered.length > 0 || weakPolicy.length > 0) {
    throw new Error(
      `Cloudflare Access preflight FAILED CLOSED. Uncovered hostnames: [${uncovered.join(", ")}]. Weak/conflicting policies: [${weakPolicy.join(", ")}].`
    );
  }

  return {
    verified: true,
    owner_identity_verified: true,
    checked_at: new Date().toISOString(),
    required_hostnames: requiredHosts,
    matched,
  };
}

function parseCli(argv) {
  const get = (flag) => {
    const i = argv.indexOf(flag);
    return i >= 0 ? argv[i + 1] : null;
  };
  return {
    accountId: get("--account-id") || process.env.CLOUDFLARE_ACCOUNT_ID || "",
    apiToken: process.env.CLOUDFLARE_ACCESS_READ_TOKEN || process.env.CLOUDFLARE_API_TOKEN || "",
    ownerEmail: get("--owner-email") || process.env.LOGALAB_ACCESS_OWNER_EMAIL || "",
    targetOrigin: get("--target-origin") || "",
    cloudflarePagesProject: get("--cloudflare-project") || "",
    deployBranch: get("--deploy-branch") || null,
    deploymentHost: get("--deployment-host") || null,
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  verifyCloudflareAccessProtection(parseCli(process.argv.slice(2)))
    .then((res) => {
      console.log(JSON.stringify(res, null, 2));
    })
    .catch((err) => {
      console.error(`[verify-cloudflare-access] ERROR: ${err.message}`);
      process.exit(1);
    });
}
