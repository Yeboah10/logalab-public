# Environments, Publication Modes, Pilot Scope & Reproducible Release Contract

LogaLab operates **three strictly separate environments** so public trust is never compromised during testing or experimentation.

| Environment | Purpose | Host / Visibility | Data Source | Execution Boundary |
| --- | --- | --- | --- | --- |
| **Demo** | Public demonstrations using illustrative figures | `https://yeboah10.github.io/logalab-public/` (GitHub Pages) | `fixtures/demo/` stamped `Demo data · Illustrative figures` | Public GitHub Actions (`preview-pages.yml` on `feat/**`) |
| **Staging** | Private testing with genuine financial records | Access-controlled private staging host (never public Actions artifacts or `logalab.egberi.com`) | Private `logalab-release-inputs` staging inputs + approval manifest, certified 774 roster, verified source map, and approved bundles | Private release repository / private runner only |
| **Production** | Approved, verified public financial information | `logalab.egberi.com` (**not connected automatically**) | Three separated immutable checkouts (`public-app`, `private-inputs`, `private-manifests`), certified 774-council roster, verified primary workbook source links, and approved `bayelsa_pilot_120m` 10-year scope | Private release repository / private runner only |

## Why Genuine Releases Never Run in Public GitHub Actions

Workflow artifacts uploaded in a public GitHub repository are downloadable by any signed-in GitHub user with read access. Accordingly, **this public repository contains zero genuine-data release or rollback workflows and zero private input credentials**. Its workflows are strictly limited to:

- `.github/workflows/ci.yml` — typecheck, unit tests, isolated synthetic Git-based production/reproducibility/rollback rehearsal, Bayelsa 10-year pilot scope & historical metadata E2E, and demo E2E checks.
- `.github/workflows/preview-pages.yml` — illustrative demo preview deployed to GitHub Pages only.

All genuine staging and production builds execute from private orchestration using `scripts/release/run-pinned-release.mjs`.

## Approved Public Pilot Scope (`bayelsa_pilot_120m`) & Future National Expansion

Production builds default to the approved 10-year public pilot scope (`--publication-scope bayelsa_pilot_120m`) while preserving legacy 12-month historical manifests (`bayelsa_pilot_12m`) and full national expansion capability (`--publication-scope national_774`):

- **Internal national validation runs first:** Every production build validates the full certified 37-jurisdiction / 774-council national roster and all national `logalab_public_release_v1` bundles (including reconciliation totals, signed differences, and verified primary workbook sources) *before* applying the public pilot subset.
- **Approved 10-year pilot coverage:** Bayelsa State only — exact 8 LGAs (`Brass`, `Ekeremor`, `Kolokuma/Opokuma`, `Nembe`, `Ogbia`, `Sagbama`, `Southern Ijaw`, `Yenagoa`) across a rolling 120 consecutive sharing months ending with the latest confirmed official sharing month (**960 expected max LGA-month observations**).
- **Strict scope enforcement & honesty:** Out-of-scope councils, jurisdictions, and older months outside the rolling 120-month window are stripped from `data/places/`, `data/jurisdictions.json`, `data/search-index.json`, `data/months/`, prerendered HTML routes, and `sitemap.xml` (verified by `scripts/audit-dist.mjs`). Missing months inside the window are reported in `data/coverage-report.json` and never fabricated or converted to zero. All historical monetary figures are displayed in **Nominal NGN (not inflation-adjusted)** with explicit incomplete-period indicators.

## Configurable Publication Modes

| Mode (`--publication-mode`) | What Ships | Static Asset Restrictions |
| --- | --- | --- |
| `charts_tables` (**pilot default**) | Interactive charts, selectable exact amounts, accessible tables, copyable links & citations, verified original government source links, and **1080 × 1080 branded PNG cards**. | Omits `data/downloads/`, all `.csv` files, `checksums.json`, and `rows` arrays inside `data/months/*.json` (enforced by `scripts/audit-dist.mjs`). |
| `filtered_csv` | Everything in `charts_tables`, plus client-side single-council filtered CSV export on council profiles. | Still omits bulk `data/downloads/` and complete monthly row arrays. |
| `bulk_exports` | Everything above, plus per-month allowlisted CSV/JSON archives and `data/downloads/checksums.json`. | Only enabled after explicit product review of reuse terms and support. |

## Non-Circular Three-Checkout Release & Rollback Architecture (`scripts/release/run-pinned-release.mjs`)

To eliminate any circular Git commit SHA dependency and guarantee that approved input or manifest commits are never modified after publication, releases and rollbacks separate three immutable checkouts:

1. **`public-app/` (`public_code_sha`):** Detached-HEAD checkout of the pinned 40-char commit in `logalab-public`.
2. **`private-inputs/` (`inputs_repo_sha`):** Detached-HEAD checkout of immutable input revision `C` containing **only** `roster/`, `sources/`, and `bundles/` — never `release-pin.json` or `release-record.json` (enforced fail-closed by `scripts/release/release-pin.mjs`).
3. **`private-manifests/` (`manifest_commit_sha`):** Detached-HEAD checkout of the approval and audit ledger containing:
   - `releases/<release_id>/release-pin.json` — committed *after* `inputs_repo_sha` exists, pinning `public_code_sha`, `inputs_repo_sha`, `publication_mode`, `publication_scope`, fixed `release_timestamp`, file digests, and mandatory `owner_approval`.
   - `releases/<release_id>/release-record.json` — committed *after* the verified build as an append-only audit record storing the trusted `dist_tree_sha256` and `manifest_sha256` without mutating either `inputs_repo_sha` or `release-pin.json`.

Rollback (`--rollback --trusted-record <path>`) checks out the exact prior `public_code_sha`, the untouched prior `inputs_repo_sha`, and the current manifest ledger (`release-pin.json` + trusted `release-record.json`), rebuilds deterministically using the fixed `release_timestamp`, and fails closed if the rebuilt `dist/` tree SHA-256 differs from the trusted historical record by even a single byte.

## Historical Release Metadata Preservation

When a sharing month is revised (e.g., `v1` → `v2`), each prior version retains its own original `revenue_month`, `sharing_month`, `published_at`, source attribution (`issuing_body`, `report_title`, `public_url`, `zip_member`), applicable national reconciliation note, release-specific `limitations`, and own correction history, alongside a non-destructive `superseded_by` pointer to the current version.

## Corrections Channel

`src/config/public-contact.json` is the single configuration file holding the approved public corrections address (`corrections@egberi.com`). `scripts/audit-dist.mjs` enforces that no other email address can appear in any built asset.
