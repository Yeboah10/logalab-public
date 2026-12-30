/**
 * Fail-closed Cloudflare Zero Trust Access preflight verifier for protected LogaLab Pages environments.
 *
 * Verifies via the Cloudflare API that ALL applicable hostnames have an active Access Application
 * with at least one explicit allow/deny-public policy (never trusting `_headers` or a boolean flag alone):
 *   - custom hostname (target_origin)
 *   - bare <project>.pages.dev
 *   - wildcard *.<project>.pages.dev preview hostnames
 *   - branch alias hostname (e.g. <branch>.<project>.pages.dev)
 *   - optional deployment-specific hostname
 */

import path from "node:path";
import { fileURLToPath } from "node:url";

export function buildRequiredProtectedHostnames({ targetOrigin, cloudflarePagesProject, deployBranch = null, deploymentHost = null }) {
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

function appCoversHost(app, requiredHost) {
  const domains = new Set();
  if (typeof app.domain === "string" && app.domain.trim()) domains.add(app.domain.trim().toLowerCase());
  if (Array.isArray(app.self_hosted_domains)) {
    for (const d of app.self_hosted_domains) {
      if (typeof d === "string" && d.trim()) domains.add(d.trim().toLowerCase());
    }
  }
  if (domains.has(requiredHost)) return true;
  // Wildcard Access application *.project.pages.dev covers branch/preview subdomains (NOT bare project.pages.dev)
  for (const d of domains) {
    if (d.startsWith("*.")) {
      const suffix = d.slice(1); // .project.pages.dev
      if (requiredHost.endsWith(suffix) && requiredHost !== suffix.slice(1)) {
        return true;
      }
    }
  }
  return false;
}

function hasRestrictiveAccessPolicy(app) {
  const policies = Array.isArray(app.policies) ? app.policies : [];
  if (policies.length === 0) return false;
  // Reject any policy that grants Everyone / bypass without explicit identity constraints
  return policies.some((p) => {
    const decision = String(p?.decision || "").toLowerCase();
    if (decision !== "allow" && decision !== "deny") return false;
    const include = Array.isArray(p?.include) ? p.include : [];
    const hasEveryoneBypass = include.some((inc) => inc && Object.prototype.hasOwnProperty.call(inc, "everyone"));
    return include.length > 0 && !hasEveryoneBypass;
  });
}

export async function verifyCloudflareAccessProtection({
  accountId,
  apiToken,
  targetOrigin,
  cloudflarePagesProject,
  deployBranch = null,
  deploymentHost = null,
  fetchImpl = fetch,
}) {
  if (!accountId || !apiToken) {
    throw new Error("Cloudflare Access preflight failed closed: CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_ACCESS_READ_TOKEN are required.");
  }
  const requiredHosts = buildRequiredProtectedHostnames({
    targetOrigin,
    cloudflarePagesProject,
    deployBranch,
    deploymentHost,
  });
  if (requiredHosts.length === 0) {
    throw new Error("Cloudflare Access preflight failed closed: no protected hostnames specified.");
  }

  const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/access/apps?per_page=100`;
  const resp = await fetchImpl(url, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${apiToken}`,
      "Content-Type": "application/json",
    },
  });
  if (!resp.ok) {
    throw new Error(`Cloudflare Access API returned HTTP ${resp.status}; failing closed.`);
  }
  const body = await resp.json();
  if (!body?.success || !Array.isArray(body?.result)) {
    throw new Error("Cloudflare Access API response was unsuccessful or malformed; failing closed.");
  }

  const apps = body.result;
  const uncovered = [];
  const weakPolicy = [];
  const matched = {};

  for (const host of requiredHosts) {
    const app = apps.find((a) => appCoversHost(a, host));
    if (!app) {
      uncovered.push(host);
      continue;
    }
    if (!hasRestrictiveAccessPolicy(app)) {
      weakPolicy.push(host);
      continue;
    }
    matched[host] = { app_id: app.id || null, name: app.name || null };
  }

  if (uncovered.length > 0 || weakPolicy.length > 0) {
    throw new Error(
      `Cloudflare Access preflight FAILED CLOSED. Uncovered hostnames: [${uncovered.join(", ")}]. Weak/public policies: [${weakPolicy.join(", ")}].`
    );
  }

  return {
    verified: true,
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
