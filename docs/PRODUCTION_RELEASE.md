# Environments, Private Release Infrastructure & Rollback Runbook

LogaLab operates **three strictly separate environments** so public trust is never compromised during testing or experimentation.

| Environment | Purpose | Host / Visibility | Data Source | Approval Gate |
| --- | --- | --- | --- | --- |
| **Demo** | Public demonstrations using illustrative figures | `https://yeboah10.github.io/logalab-public/` (GitHub Pages) | `fixtures/demo/` stamped `Demo data · Illustrative figures` | Automatic on `feat/**` (`preview-pages.yml`) |
| **Staging** | Private testing with genuine financial records | Private artifact / access-controlled staging preview (never `logalab.egberi.com`) | Private `logalab-release-inputs` staging bundles + roster | Manual workflow dispatch (`target_environment=staging`, confirm `STAGING`) |
| **Production** | Approved, verified public financial information | `logalab.egberi.com` (**not connected automatically**) | Owner-approved `logalab_public_release_v1` bundles + Owner-certified 774-council roster | Explicit Owner approval (`target_environment=production`, confirm `RELEASE`, pinned code & input revisions) |

## Configurable Publication Modes

| Mode (`--publication-mode`) | What Ships | Static Asset Restrictions |
| --- | --- | --- |
| `charts_tables` (**pilot default**) | Interactive charts, selectable exact amounts, accessible tables, copyable links & citations, verified original government source links, and **1080 × 1080 branded PNG cards**. | Omits `data/downloads/`, all `.csv` files, `checksums.json`, and `rows` arrays inside `data/months/*.json` (enforced by `scripts/audit-dist.mjs`). |
| `filtered_csv` | Everything in `charts_tables`, plus client-side single-council filtered CSV export on council profiles. | Still omits bulk `data/downloads/` and complete monthly row arrays. |
| `bulk_exports` | Everything above, plus per-month allowlisted CSV/JSON archives and `data/downloads/checksums.json`. | Only enabled after explicit product review of reuse terms and support. |

## Private Release Inputs (`logalab-release-inputs`)

Genuine financial data, certified rosters, working packs, and pre-publication artifacts stay inside a **separate private repository** (`vars.RELEASE_INPUTS_REPO`, e.g. `Yeboah10/logalab-release-inputs`):

```text
logalab-release-inputs/
├── roster/certified_roster.json          # Exported from Owner-certified Admin RosterVersion
├── bundles/<YYYY-MM>/*.zip               # Owner-approved logalab_public_release_v1 ZIPs
├── sources/public-sources.json           # Reviewed verified=true government source links
└── releases/<release_id>/release-pin.json # Immutable pin (code SHA, inputs ref, digests, mode, previous_release_id)
```

1. Store a fine-grained read-only token scoped only to `logalab-release-inputs` (`contents: read`) as `secrets.RELEASE_INPUTS_TOKEN`.
2. `.github/workflows/production-release.yml` checks out the pinned code revision (`public_code_ref`) and pinned private inputs revision (`inputs_ref`) into git-ignored `_private_inputs/`.
3. If `release_pin_path` is provided, `scripts/release/release-pin.mjs verify-pin` validates every file SHA-256 and code SHA before building.
4. `scripts/audit-dist.mjs --mode production` must pass with 0 violations (no private fields, no Drive/Admin/storage references, no RC1 review pack artifacts, no demo notice, no `CNAME`, no unapproved emails, and strict download-policy enforcement).
5. `scripts/release/release-pin.mjs record` computes a deterministic `dist_tree_sha256` and writes `release-record.json`.
6. `_private_inputs/` and `public/data/` are always removed (`if: always()`), and only the public-only `dist/` + `release-record.json` artifact is uploaded — **never deployed to GitHub Pages**.

## Rollback Mechanism

1. Look up the last known good `release_id` (and its `previous_release_id` / `expected_dist_tree_sha256`) in `logalab-release-inputs/releases/`.
2. Run `.github/workflows/rollback-release.yml` manually:
   - Type `ROLLBACK` in `confirm_rollback`.
   - Enter the pinned `release_pin_path` (e.g. `releases/2026-07-pilot-v1/release-pin.json`), `public_code_ref`, and `inputs_ref`.
3. The workflow checks out the exact pinned code revision and private inputs revision, verifies every input digest, rebuilds deterministically, verifies `dist_tree_sha256` against the pin (when recorded), runs `audit-dist.mjs`, wipes `_private_inputs/`, and uploads the verified rollback artifact ready for hosting deployment.

## Corrections Channel

`src/config/public-contact.json` is the single configuration file holding the public corrections address (`acquahyeboah001@gmail.com` temporarily until replaced with a dedicated LogaLab inbox such as `corrections@egberi.com`). `scripts/audit-dist.mjs` enforces that no other email address can appear in any built asset.
