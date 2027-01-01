# LogaLab Two-Repo Private Release & Cloudflare Pages/Access Blueprint

> **Status:** Ready-to-drop templates for the Owner-provisioned private repositories (`Yeboah10/logalab-release-inputs` and `Yeboah10/logalab-release-manifests`).
> **Guardrail:** Genuine financial bundles, certified national rosters, approval manifests, release ledgers, and private staging outputs NEVER enter `Yeboah10/logalab-public` or public GitHub Actions artifacts.

## Two-Repository Non-Circular Architecture

| Repository | Visibility | Role & Mutability |
| --- | --- | --- |
| `Yeboah10/logalab-public` | Public | Static frontend + deterministic build/audit/release scripts (`public_code_sha`). Contains zero genuine financial data or private workflows. |
| `Yeboah10/logalab-release-inputs` | **Private** | Immutable input snapshots ONLY (`roster/certified_roster.json`, `sources/public-sources.json`, `bundles/<YYYY-MM>/*.zip`). Each release pins a frozen commit SHA (`inputs_repo_sha`). Never stores `release-pin.json` or `release-record.json`. |
| `Yeboah10/logalab-release-manifests` | **Private** | Approval manifests (`releases/<release_id>/release-pin.json`), append-only release ledger (`releases/<release_id>/release-record.json`), Cloudflare Access policy blueprint, and private GitHub Actions workflows (`.github/workflows/private-release.yml` & `private-rollback.yml`). |

## Institutional Domain Plan (`logalab.ng`) & Legacy Compatibility (`egberi.com`)

Configured via `src/config/site-domains.json`, `release-pin.json` (`deployment`), and environment variables (`SITE_ORIGIN`, `VITE_CORRECTIONS_EMAIL`):

| Environment | Planned Permanent Host | Legacy Compatibility Host | Cloudflare Pages Project | Visibility / Protection |
| --- | --- | --- | --- | --- |
| Public Production | `https://logalab.ng` | `https://logalab.egberi.com` | `logalab-public-production` | Public static CDN (DNS untouched until Owner cutover) |
| Public Private Staging | `https://staging.logalab.ng` | — | `logalab-public-staging` | **Cloudflare Access Zero Trust** (`noindex, nofollow`, Owner-only allowlist) |
| Admin Production | `https://admin.logalab.ng` | `https://logalab-admin.egberi.com` | Render Web Service | Google-only allowlisted RBAC (never referenced in public assets) |
| Admin Staging | `https://admin-staging.logalab.ng` | Render staging URL | Render Web Service | Google-only allowlisted RBAC (never referenced in public assets) |

## End-to-End Release & Rollback Workflow

1. **Freeze Inputs (`Yeboah10/logalab-release-inputs`):**
   - Export the zero-PII handoff ZIP from LogaLab Admin (**Exports → Export Release-Inputs Handoff ZIP**).
   - Commit `roster/certified_roster.json`, `sources/public-sources.json`, and approved `bundles/*.zip` to `Yeboah10/logalab-release-inputs`.
   - Record `INPUTS_SHA=$(git rev-parse HEAD)`.
2. **Generate & Commit Approval Manifest (`Yeboah10/logalab-release-manifests`):**
   ```bash
   node ../logalab-public/scripts/release/create-release-pin.mjs \
     --release-id 2026-08-01-bayelsa-pilot-v1 \
     --environment staging \
     --inputs-root ../logalab-release-inputs \
     --out ./releases/2026-08-01-bayelsa-pilot-v1/release-pin.json \
     --code-sha <40-char-public-sha> \
     --inputs-sha <40-char-inputs-sha> \
     --publication-mode charts_tables \
     --publication-scope bayelsa_pilot_120m \
     --target-origin https://staging.logalab.ng \
     --cloudflare-project logalab-public-staging \
     --corrections-email corrections@egberi.com \
     --approved-by "Owner" \
     --approval-reference "OWNER-STAGE-2026-08-01"
   ```
   Commit `release-pin.json` to `Yeboah10/logalab-release-manifests` and record `MANIFEST_SHA=$(git rev-parse HEAD)`.
3. **Run Private Release (`private-release.yml` in `Yeboah10/logalab-release-manifests`):**
   - Workflow checks out all 3 repositories separately (`public-app/`, `private-inputs/`, `private-manifests/`).
   - Runs `run-pinned-release.mjs --require-git`, verifying SHAs, clean trees, digests, full 774-council national validation, Bayelsa 10-year pilot subsetting, prerendering, Cloudflare `_headers`, and `audit-dist.mjs`.
   - Runs `deploy-cloudflare-pages.mjs` (in `--dry-run` mode unless `deploy_cloudflare=true` AND GitHub Environment Owner approval passes).
   - Commit the generated `release-record.json` into `releases/<release_id>/release-record.json` as an append-only ledger entry.
4. **Deterministic Rollback (`private-rollback.yml`):**
   - Supplies the prior `release_pin_path`, its committed `trusted_record_path`, prior `inputs_repo_sha`, and prior `public_code_sha`.
   - Rebuilds deterministically and **fails closed** if `dist_tree_sha256` differs by even one byte before invoking `deploy-cloudflare-pages.mjs`.

## Required Private Secrets & Cloudflare Free-Tier Setup (`$0/month`)

In `Yeboah10/logalab-release-manifests` → **Settings → Secrets and variables → Actions**:
- `RELEASE_INPUTS_READ_TOKEN`: Fine-grained GitHub PAT with **read-only Contents** permission scoped solely to `Yeboah10/logalab-release-inputs`.
- `CLOUDFLARE_API_TOKEN`: Scoped to **Cloudflare Pages: Edit** on the Owner's account.
- `CLOUDFLARE_ACCOUNT_ID`: Cloudflare account identifier.

In **Cloudflare Dashboard (Free tier)**:
1. Create two Pages projects with Direct Upload (no automatic Git deploys): `logalab-public-staging` and `logalab-public-production`.
2. Attach custom domain `staging.logalab.ng` to `logalab-public-staging` and apply **Zero Trust → Access → Applications** using `manifests-repo/cloudflare/staging-access-policy.json` (protecting both `staging.logalab.ng` and `*.logalab-public-staging.pages.dev`).
3. Leave `logalab.ng` / `logalab.egberi.com` DNS untouched until explicit Owner production cutover approval.
