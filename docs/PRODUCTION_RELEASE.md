# Environments, Configurable Domains, Publication Modes, Pilot Scope & Reproducible Release Contract

LogaLab operates **three strictly separate environments** so public trust is never compromised during testing or experimentation.

| Environment | Purpose | Planned Institutional Host | Legacy Compatibility Host | Data Source | Execution Boundary |
| --- | --- | --- | --- | --- | --- |
| **Demo** | Public demonstrations using illustrative figures | `https://yeboah10.github.io/logalab-public/` (GitHub Pages) | `https://yeboah10.github.io/logalab-public/` | `fixtures/demo/` stamped `Demo data · Illustrative figures` | Public GitHub Actions (`preview-pages.yml`) |
| **Staging** | Private testing with genuine financial records | `https://staging.logalab.ng` (Cloudflare Pages `logalab-public-staging` + **Cloudflare Access Zero Trust**, `noindex, nofollow`) | — | Private `Yeboah10/logalab-release-inputs` + `Yeboah10/logalab-release-manifests` | Private manifests repo / private runner only |
| **Production** | Approved, verified public financial information | `https://logalab.ng` (Cloudflare Pages `logalab-public-production` — **DNS untouched until Owner cutover**) | `https://logalab.egberi.com` | Immutable `public-app` + `logalab-release-inputs` + `logalab-release-manifests`, certified 774-council roster, verified source map, and `bayelsa_pilot_120m` scope | Private manifests repo / private runner only |

## Configurable Domains (`logalab.ng` Institutional Plan + `egberi.com` Compatibility)

All deployment origins and Cloudflare Pages targets are centrally declared in `src/config/site-domains.json` and configurable per release via `release-pin.json` (`deployment.target_origin`, `deployment.cloudflare_pages_project`, `deployment.cloudflare_access_required`, `deployment.corrections_email`) or build-time env vars (`SITE_ORIGIN`, `VITE_CORRECTIONS_EMAIL`):

- **Planned permanent institutional domains:** `logalab.ng` (public production), `admin.logalab.ng` (Admin production), `staging.logalab.ng` (private public staging behind Cloudflare Access), `admin-staging.logalab.ng` (Admin staging).
- **Preserved compatibility:** `logalab.egberi.com`, `logalab-admin.egberi.com`, and `corrections@egberi.com` remain supported until explicit Owner migration approval.
- **Admin isolation:** `scripts/audit-dist.mjs` and `scripts/pipeline/source-map.mjs` strictly block `admin.logalab.ng`, `admin-staging.logalab.ng`, `logalab-admin.egberi.com`, and private storage/Drive origins from ever appearing in built public outputs.

## Why Genuine Releases Never Run in Public GitHub Actions

Workflow artifacts uploaded in a public GitHub repository are downloadable by any signed-in GitHub user with read access. Accordingly, **this public repository contains zero genuine-data release or rollback workflows and zero private input credentials**. Its workflows are strictly limited to:

- `.github/workflows/ci.yml` — typecheck, unit tests (including two-repo Git release/rollback & Cloudflare Pages dry-run verification), isolated synthetic production build rehearsal, Bayelsa 10-year pilot scope / multi-year compare PNG / historical metadata E2E, and demo E2E checks.
- `.github/workflows/preview-pages.yml` — illustrative demo preview deployed to GitHub Pages only.

All genuine staging and production builds execute from private orchestration (`Yeboah10/logalab-release-manifests`) using `scripts/release/run-pinned-release.mjs` and `scripts/release/deploy-cloudflare-pages.mjs` (drop-in blueprints in `infra/private-release/`).

## Approved Public Pilot Scope (`bayelsa_pilot_120m`) & Future National Expansion

Production builds default to the approved 10-year public pilot scope (`--publication-scope bayelsa_pilot_120m`) while preserving legacy 12-month historical manifests (`bayelsa_pilot_12m`) and full national expansion capability (`--publication-scope national_774`):

- **Internal national validation runs first:** Every production build validates the full certified 37-jurisdiction / 774-council national roster and all national `logalab_public_release_v1` bundles (including reconciliation totals, signed differences, and verified primary workbook sources) *before* applying the public pilot subset.
- **Approved 10-year pilot coverage:** Bayelsa State only — exact 8 LGAs (`Brass`, `Ekeremor`, `Kolokuma/Opokuma`, `Nembe`, `Ogbia`, `Sagbama`, `Southern Ijaw`, `Yenagoa`) across a rolling 120 consecutive sharing months ending with the latest confirmed official sharing month (**960 expected max LGA-month observations**).
- **Strict scope enforcement & honesty:** Out-of-scope councils, jurisdictions, and older months outside the rolling 120-month window are stripped from `data/places/`, `data/jurisdictions.json`, `data/search-index.json`, `data/months/`, prerendered HTML routes, and `sitemap.xml` (verified by `scripts/audit-dist.mjs`). Missing months inside the window are reported in `data/coverage-report.json` and never fabricated or converted to zero. All historical monetary figures are displayed in **Nominal NGN (not inflation-adjusted)** with explicit incomplete-period indicators.

## Configurable Publication Modes

| Mode (`--publication-mode`) | What Ships | Static Asset Restrictions |
| --- | --- | --- |
| `charts_tables` (**pilot default**) | Interactive charts, selectable exact amounts, accessible tables, copyable links & citations, verified original government source links, **single-council 1080 × 1080 PNG cards**, and **multi-year LGA comparison 1080 × 1080 PNG cards** (displaying selected period window, cumulative Nominal NGN totals, per-council coverage counts, mini timeline, and non-spending caveat). | Omits `data/downloads/`, all `.csv` files, `checksums.json`, and `rows` arrays inside `data/months/*.json` (enforced by `scripts/audit-dist.mjs`). |
| `filtered_csv` | Everything in `charts_tables`, plus client-side single-council filtered CSV export on council profiles. | Still omits bulk `data/downloads/` and complete monthly row arrays. |
| `bulk_exports` | Everything above, plus per-month allowlisted CSV/JSON archives and `data/downloads/checksums.json`. | Only enabled after explicit product review of reuse terms and support. |

## Two-Repo Non-Circular Release, Cloudflare Pages & Rollback Architecture

To eliminate any circular Git commit SHA dependency and guarantee that approved input or manifest commits are never modified after publication, releases and rollbacks separate three immutable checkouts:

1. **`public-app/` (`Yeboah10/logalab-public` @ `public_code_sha`):** Detached-HEAD checkout of the pinned 40-char public builder commit.
2. **`private-inputs/` (`Yeboah10/logalab-release-inputs` @ `inputs_repo_sha`):** Detached-HEAD checkout of immutable input revision containing **only** `roster/certified_roster.json`, `sources/public-sources.json`, and approved `bundles/*.zip` — never `release-pin.json` or `release-record.json` (enforced fail-closed by `scripts/release/create-release-pin.mjs` and `scripts/release/release-pin.mjs`).
3. **`private-manifests/` (`Yeboah10/logalab-release-manifests` @ `manifest_commit_sha`):** Detached-HEAD checkout holding:
   - `releases/<release_id>/release-pin.json` — generated deterministically via `scripts/release/create-release-pin.mjs` *after* `inputs_repo_sha` exists, pinning `public_code_sha`, `inputs_repo_sha`, `publication_mode`, `publication_scope`, fixed `release_timestamp`, `deployment` target (`target_origin`, `cloudflare_pages_project`, `cloudflare_access_required`, `corrections_email`), file SHA-256 digests, and mandatory `owner_approval`.
   - `releases/<release_id>/release-record.json` — committed *after* the verified build as an append-only ledger storing trusted `dist_tree_sha256` and `manifest_sha256` without mutating either `inputs_repo_sha` or `release-pin.json`.

**Cloudflare Pages & Access Verification (`scripts/release/deploy-cloudflare-pages.mjs`):**
Before deploying `dist/` via Wrangler Direct Upload, the wrapper verifies exact `dist_tree_sha256` parity against `release-record.json`, blocks demo builds (`is_demo !== false`), enforces environment-to-project binding (preventing staging from ever touching production), and requires `X-Robots-Tag: noindex, nofollow` in `dist/_headers` plus `cloudflare_access_required !== false` for private staging. Ready-to-drop workflows and the Cloudflare Access Zero Trust policy blueprint live in `infra/private-release/`.

**Deterministic Rollback:**
`run-pinned-release.mjs --rollback --trusted-record <path>` checks out the untouched prior `public_code_sha` and `inputs_repo_sha`, rebuilds deterministically with the original fixed `release_timestamp`, and fails closed if `dist_tree_sha256` differs by even a single byte before `deploy-cloudflare-pages.mjs` can execute.

## Historical Release Metadata Preservation

When a sharing month is revised (e.g., `v1` → `v2`), each prior version retains its own original `revenue_month`, `sharing_month`, `published_at`, source attribution (`issuing_body`, `report_title`, `public_url`, `zip_member`), applicable national reconciliation note, release-specific `limitations`, and own correction history, alongside a non-destructive `superseded_by` pointer to the current version.

## Corrections Channel

`src/config/public-contact.json` centralizes the default approved corrections address (`corrections@egberi.com`) and the permanent institutional allowlist (`corrections@logalab.ng`, selectable via `VITE_CORRECTIONS_EMAIL` or `release-pin.json` `deployment.corrections_email`). `scripts/audit-dist.mjs` enforces that no unapproved or personal email address can appear in any built asset.
