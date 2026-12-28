# Environments, Publication Modes & Reproducible Release Contract

LogaLab operates **three strictly separate environments** so public trust is never compromised during testing or experimentation.

| Environment | Purpose | Host / Visibility | Data Source | Execution Boundary |
| --- | --- | --- | --- | --- |
| **Demo** | Public demonstrations using illustrative figures | `https://yeboah10.github.io/logalab-public/` (GitHub Pages) | `fixtures/demo/` stamped `Demo data · Illustrative figures` | Public GitHub Actions (`preview-pages.yml` on `feat/**`) |
| **Staging** | Private testing with genuine financial records | Access-controlled private staging host (never public Actions artifacts or `logalab.egberi.com`) | Private `logalab-release-inputs` staging manifest, certified roster, verified source map, and approved bundles | Private release repository / private runner only |
| **Production** | Approved, verified public financial information | `logalab.egberi.com` (**not connected automatically**) | Owner-approved `release-pin.json`, `logalab_public_release_v1` bundles, certified 774-council roster, and verified primary workbook source links | Private release repository / private runner only |

## Why Genuine Releases Never Run in Public GitHub Actions

Workflow artifacts uploaded in a public GitHub repository are downloadable by any signed-in GitHub user with read access. Accordingly, **this public repository contains zero genuine-data release or rollback workflows and zero private input credentials**. Its workflows are strictly limited to:

- `.github/workflows/ci.yml` — typecheck, unit tests, isolated synthetic production/reproducibility/rollback tests, and demo E2E checks.
- `.github/workflows/preview-pages.yml` — illustrative demo preview deployed to GitHub Pages only.

All genuine staging and production builds execute from private orchestration using `scripts/release/run-pinned-release.mjs`.

## Configurable Publication Modes

| Mode (`--publication-mode`) | What Ships | Static Asset Restrictions |
| --- | --- | --- |
| `charts_tables` (**pilot default**) | Interactive charts, selectable exact amounts, accessible tables, copyable links & citations, verified original government source links, and **1080 × 1080 branded PNG cards**. | Omits `data/downloads/`, all `.csv` files, `checksums.json`, and `rows` arrays inside `data/months/*.json` (enforced by `scripts/audit-dist.mjs`). |
| `filtered_csv` | Everything in `charts_tables`, plus client-side single-council filtered CSV export on council profiles. | Still omits bulk `data/downloads/` and complete monthly row arrays. |
| `bulk_exports` | Everything above, plus per-month allowlisted CSV/JSON archives and `data/downloads/checksums.json`. | Only enabled after explicit product review of reuse terms and support. |

## Strict Pinned Build & Reproducible Rollback (`scripts/release/run-pinned-release.mjs`)

Every genuine staging or production build and rollback is driven by an immutable `release-pin.json` manifest verified by `scripts/release/release-pin.mjs`:

1. **Explicit Owner approval:** `owner_approval.approved === true`, `approved_by`, ISO-8601 UTC `approved_at`, and `approval_reference` are mandatory (a typed confirmation string alone is never sufficient).
2. **Immutable checkouts:** Both `public_code_sha` and `inputs_repo_sha` must be 40-character Git commit SHAs matching the actual checked-out commits.
3. **Exact approved inputs:** The runner builds strictly from the exact pinned `roster`, `sources`, `bundles`, `publication_mode`, and fixed `release_timestamp` listed in the manifest. Missing, tampered, mismatched, or extra unapproved `.zip` files cause an immediate fail-closed exit.
4. **Verified primary workbook sources:** Live releases require a reviewed `verified: true` HTTPS primary workbook source entry matching `(sharing_month, release_version, primary_workbook sha256)` and `zip_member` where the source URL is a `.zip` archive or the bundle/pin specifies a member. Supporting PDFs are kept separate, and generic fallback source text is disabled for live figures (demo mode is preserved).
5. **Byte-for-byte reproducibility & verified rollback:** Public outputs use the manifest's fixed `release_timestamp` (actual wall-clock `built_at` is written only to private `release-record.json` strictly outside `dist/`). Rebuilding a prior release with `--rollback` requires a valid `expected_dist_tree_sha256` and fails closed if absent or if the rebuilt `dist/` tree hash differs by even one byte.

## Corrections Channel

`src/config/public-contact.json` is the single configuration file holding the public corrections address (`acquahyeboah001@gmail.com` temporarily until replaced with a dedicated LogaLab inbox). `scripts/audit-dist.mjs` enforces that no other email address can appear in any built asset.
