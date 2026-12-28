# Production release runbook (LogaLab Public)

Demo preview and production are **separate hosts and separate decisions**.

| | Demo preview | Production |
|---|---|---|
| Host | `https://yeboah10.github.io/logalab-public/` (GitHub Pages, feature branches) | `logalab.egberi.com` — **not connected** |
| Data | `fixtures/demo/` fictional data, labelled "Demo data · Illustrative figures" | approved `logalab_public_release_v1` bundles + certified roster |
| Workflow | `preview-pages.yml` (auto on `feat/**`) | `production-release.yml` (manual, owner types `RELEASE`) |
| Output | deployed to Pages | `public-site-production` artifact only — not deployed |

## Private inputs reach the runner without entering this repository

1. Keep inputs in a **separate private repository** (`vars.RELEASE_INPUTS_REPO`) laid out as
   `bundles/*.zip`, `certified_roster.json`, optional `public-sources.json`.
2. Store a read-only, single-repo token as the secret `RELEASE_INPUTS_TOKEN`. Never paste it in chat or commit it.
3. The workflow checks that repo out to `_private_inputs/` (git-ignored), builds, deletes the folder
   (`clean-private-inputs`) and uploads only `dist/`.
4. `scripts/audit-dist.mjs --mode production` must pass: no internal fields, no Drive/Admin/storage references,
   no demo label, no CNAME, and no email other than the approved corrections address in `src/config/public-contact.json`.

## Required inputs

- **Certified roster** (`certified_roster.json`): `roster_version`, `certified: true`, 37 jurisdictions, 774 councils
  (FCT = 6 area councils), unique place codes. Production geography comes only from this file.
- **Bundles**: each must agree with the roster (version code, counts, place codes, jurisdictions), with its own
  reconciliation summary (period, currency, council/jurisdiction counts, totals) and — when fewer councils than the
  roster are present — a documented partial-coverage block:
  `manifest.coverage = { "partial": true, "published_council_count": N, "reason": "..." }`.
  Identical copies are deduplicated; different content for the same month and version is rejected.
  An optional `manifest.published_at` (`YYYY-MM-DD`) is the only source of a public revision date.
- **Public source map** (`public-sources.json`, schema in `scripts/pipeline/source-map.mjs`): one reviewed entry per
  document and version (`document_sha256`, `publisher`, `report_title`, `public_url`, `verified: true`). Unmapped
  releases show no link. Drive links and internal hosts are rejected.

## Corrections channel

`src/config/public-contact.json` holds the single owner-approved address. Change it there only.
