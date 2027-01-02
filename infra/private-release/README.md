# LogaLab Two-Repo Private Release & Cloudflare Pages/Access Blueprint

> **Status:** Ready-to-drop templates for the Owner-provisioned private repositories (`Yeboah10/logalab-release-inputs` and `Yeboah10/logalab-release-manifests`).
> **Guardrail:** Genuine financial bundles, certified national rosters, approval manifests, release ledgers, and private staging outputs NEVER enter `Yeboah10/logalab-public` or public GitHub Actions artifacts.

## Two-Repository Non-Circular Architecture

| Repository | Visibility | Role & Mutability |
| --- | --- | --- |
| `Yeboah10/logalab-public` | Public | Static frontend + deterministic build/audit/release scripts (`public_code_sha`). Contains zero genuine financial data or private workflows. |
| `Yeboah10/logalab-release-inputs` | **Private** | Immutable input snapshots ONLY (`roster/certified_roster.json`, `sources/public-sources.json`, `bundles/<YYYY-MM>/*.zip`). Each release pins a frozen commit SHA (`inputs_repo_sha`). Never stores `release-pin.json` or `release-record.json`. |
| `Yeboah10/logalab-release-manifests` | **Private** | Approval manifests (`releases/<release_id>/release-pin.json`), append-only release ledger (`releases/<release_id>/release-record.json`), Cloudflare Access policy blueprint, and private GitHub Actions workflows (`.github/workflows/private-release.yml` & `private-rollback.yml`). |

## Lifecycle Deployment Targets (`egberi.com` Active Plan, `logalab.ng` Deferred)

Configured via `src/config/site-domains.json` and strictly enforced in `release-pin.json` (`deployment`):

| Lifecycle Stage | Environment | Approved Origin | Cloudflare Pages Project | Branch | Protection |
| --- | --- | --- | --- | --- | --- |
| `protected_staging` | `staging` | `https://logalab-public-staging.pages.dev` | `logalab-public-staging` | `staging` | **Cloudflare Access Zero Trust (`true`)**, `noindex, nofollow` |
| `protected_production` | `production` | `https://logalab-public-production.pages.dev` | `logalab-public-production` | `main` | **Cloudflare Access Zero Trust (`true`)**, `noindex, nofollow` |
| `public_production` | `production` | `https://logalab.egberi.com` | `logalab-public-production` | `main` | Public (`cloudflare_access_required: false`) — separate Owner `public_launch_approval_reference` & DNS cutover |
| Deferred permanent domain | — | `https://logalab.ng` / `https://staging.logalab.ng` | — | — | **Rejected by `validateEnvironmentTarget()`** until domain purchase & Owner cutover |

Admin hosts (`https://logalab-admin.egberi.com` and Render staging) are strictly isolated from all public assets.

## End-to-End Release & Rollback Workflow

1. **Freeze Inputs (`Yeboah10/logalab-release-inputs`):**
   - Export the canonical zero-PII release inputs pack ZIP from LogaLab Admin (`roster/roster.json`, `sources/source-urls.json`, `bundles/*.zip`, `withdrawals/withdrawals.json`, `inputs-pack-manifest.json`).
   - Commit the extracted canonical pack to `Yeboah10/logalab-release-inputs` and record `INPUTS_SHA=$(git rev-parse HEAD)`.
2. **Generate & Commit Approval Manifest (`Yeboah10/logalab-release-manifests`):**
   ```bash
   node ../logalab-public/scripts/release/create-release-pin.mjs \
     --release-id 2026-08-01-bayelsa-pilot-v1 \
     --environment staging \
     --deployment-stage protected_staging \
     --inputs-root ../logalab-release-inputs \
     --out ./releases/staging/2026-08-01-bayelsa-pilot-v1/release-pin.json \
     --code-sha <40-char-public-sha> \
     --inputs-sha <40-char-inputs-sha> \
     --publication-mode charts_tables \
     --publication-scope bayelsa_pilot_120m \
     --target-origin https://logalab-public-staging.pages.dev \
     --cloudflare-project logalab-public-staging \
     --deploy-branch staging \
     --corrections-email corrections@egberi.com \
     --approved-by "Owner" \
     --approval-reference "OWNER-STAGE-2026-08-01"
   ```
   For protected production acceptance, use `--environment production --deployment-stage protected_production --target-origin https://logalab-public-production.pages.dev --cloudflare-project logalab-public-production --deploy-branch main`.
   Commit `release-pin.json` to `Yeboah10/logalab-release-manifests` and record `MANIFEST_SHA=$(git rev-parse HEAD)`.
3. **Run Private Release (`protected-release.yml` in `Yeboah10/logalab-release-manifests`):**
   - Workflow checks out all 3 repositories separately (`public-app/`, `private-inputs/`, `private-manifests/`).
   - Runs `run-pinned-release.mjs --require-git`, verifying SHAs, clean trees, digests, full 774-council national validation, Bayelsa 10-year pilot subsetting, prerendering, Cloudflare `_headers`, and `audit-dist.mjs`.
   - Runs `verify-cloudflare-access.mjs` (fail-closed) before deploying `dist/` with pinned `wrangler@3.109.2` only when `execute_deploy=true` and triggered by the repository owner on `main`.
   - Appends the verified `release-record.json` into the immutable deployment ledger.
4. **Deterministic Rollback (`private-rollback.yml`):**
   - Supplies the prior `release_id`, its committed `trusted_record_path`, and authoritative `--current-withdrawals`.
   - Rebuilds deterministically and **fails closed** if `dist_tree_sha256` differs by even one byte or if any record in the restored release has since been withdrawn.

## Required Private Secrets & Cloudflare Free-Tier Setup (`$0/month`)

In `Yeboah10/logalab-release-manifests` → **Settings → Secrets and variables → Actions**:
- `RELEASE_INPUTS_READ_TOKEN`: Fine-grained GitHub PAT with **read-only Contents** permission scoped solely to `Yeboah10/logalab-release-inputs`.
- `CLOUDFLARE_API_TOKEN`: Scoped to **Cloudflare Pages: Edit** on the Owner's account.
- `CLOUDFLARE_ACCESS_READ_TOKEN`: Scoped to **Access: Apps and Policies: Read** for fail-closed preflight verification.
- `CLOUDFLARE_ACCOUNT_ID`: Cloudflare account identifier.

In **Cloudflare Dashboard (Free tier)**:
1. Maintain two Pages projects with Direct Upload (no automatic Git deploys): `logalab-public-staging` and `logalab-public-production`.
2. Protect `logalab-public-staging.pages.dev` (`*.logalab-public-staging.pages.dev`) and `logalab-public-production.pages.dev` (`*.logalab-public-production.pages.dev`) with **Zero Trust → Access → Applications** (Owner-only allowlist).
3. Leave `logalab.egberi.com` DNS untouched until explicit Owner public launch cutover approval (`public_production` stage), and leave `logalab.ng` deferred.
