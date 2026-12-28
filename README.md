# LogaLab Public Platform

Public-facing Nigerian local government FAAC allocation transparency website, built strictly separate from LogaLab Admin as a zero-backend static React + TypeScript application.

## Architectural Boundary

- **Zero live connection to LogaLab Admin:** Browser assets never call any admin API, database, private storage bucket, or Google Drive endpoint.
- **Explicit allowlist release ingestion:** Production builds consume Owner-approved `logalab_public_release_v1` ZIP bundles privately via `scripts/pipeline/ingest-bundle.mjs`, verifying contract version, readiness status, certified roster flag, sanitization gate attestation, SHA-256 digests, and exact decimal values.
- **Public transformation gate:** Public JSON and CSV downloads are built from an explicit field allowlist (`scripts/pipeline/allowlist.mjs`) and receive fresh SHA-256 checksums (`public/data/downloads/checksums.json`). Internal fields (such as raw printed names, internal policy codes, or policy rationale) are stripped before output and blocked by `scripts/audit-dist.mjs`.
- **Fail-closed modes:**
  - `demo_preview` builds exclusively from `fixtures/demo/demo_dataset.json` and stamps `Demo data · Illustrative figures` on every screen, share card, and download (enforced by `scripts/audit-dist.mjs`).
  - `production` requires a certified 774-council roster (`--roster`) and verified `logalab_public_release_v1` bundles (`--bundles`), ignores `fixtures/demo/`, supports an optional reviewed public-source mapping (`--sources`), and fails closed on any invalid, contradictory, conflicting, or demo input.

## Local Development & Verification

```bash
npm ci
npm run dev              # Local demo preview server (http://localhost:5173)
npm run typecheck        # Strict TypeScript check
npm test                 # Unit math, allowlist, roster, source-map, publication modes, pinning, audit & workflow tests
npm run test:prod-build  # Isolated positive production-mode build (demo fixtures removed) through final audit
npm run build:demo       # Generates public/data (pilot default: charts_tables), builds dist/, prerenders, runs leak & policy audit
python3 tests/e2e/verify_public_site.py
python3 tests/e2e/verify_release_selection.py
python3 tests/e2e/verify_pilot_readiness.py
```

### Configurable Publication Modes (`--publication-mode`)

- **`charts_tables` (pilot default):** Interactive charts, exact selectable amounts, accessible tables, copyable links & citations, verified original government source links, and downloadable **1080 × 1080 branded PNG cards**. Bulk `downloads/` CSV/JSON archives, `checksums.json`, and complete `rows` arrays inside `months/*.json` are omitted and blocked by `scripts/audit-dist.mjs`.
- **`filtered_csv`:** Adds client-side single-council filtered CSV export on council profiles while keeping bulk archives disabled.
- **`bulk_exports`:** Adds per-month allowlisted CSV/JSON archives and `downloads/checksums.json`.

### Environments, Pinned Releases & Future Expansion

- **Environments, Private Inputs & Rollback:** See [docs/PRODUCTION_RELEASE.md](docs/PRODUCTION_RELEASE.md) for the three-environment model (Demo / Staging / Production), private `logalab-release-inputs` repository contract, pinned code/input builds (`production-release.yml`), and deterministic rollback workflow (`rollback-release.yml`).
- **Future Product Expansion:** See [docs/ARCHITECTURE_EXTENSION_POINTS.md](docs/ARCHITECTURE_EXTENSION_POINTS.md) and `src/types/futureContracts.ts` for forward-compatible contracts covering state FAAC, IGR, budgets, implementation reports, audited statements, dated denominators, maps, optional sign-in, separate newsletter consent, multilingual labels, and isolated community verification.

```bash
LOGALAB_BUILD_MODE=production node scripts/build-public-data.mjs \
  --mode production \
  --publication-mode charts_tables \
  --bundles /path/to/approved-zips \
  --roster /path/to/certified_roster.json \
  --sources config/public-sources.json
npm run typecheck
npx vite build
node scripts/prerender-routes.mjs
node scripts/audit-dist.mjs --mode production
```

## Financial, Privacy & Editorial Safeguards

- All money math uses exact base-10 `BigInt` arithmetic (`src/lib/decimal.ts`, `scripts/pipeline/decimal.mjs`) — never floating point.
- Sharing month drives navigation; revenue month is displayed separately.
- Pinned citations (`?month=YYYY-MM&v=N`) stay consistent across the headline, breakdown, history highlight, accessible table, source drawer, 1080 × 1080 PNG card, citation text, share URL, and reload. Unknown periods or versions render an explicit unavailable notice with links to valid releases rather than silently substituting another version.
- Missing months are rendered as genuine gaps (`No published figure`), never zero; absent fields are labelled `Unavailable`, distinct from real `₦0`.
- Signed deductions preserve their negative sign verbatim.
- Month-over-month changes are suppressed across missing months, partial jurisdiction coverage, changed council membership, or zero denominators.
- Every council profile and PNG share card explicitly states that an allocation alone cannot establish spending, receipt in a bank account, or project delivery.
- Core public access requires no registration, sets zero cookies, makes zero external font/icon/tracker requests, honours Do Not Track / GPC, and collects only cookieless aggregate events (`src/lib/analytics.ts`).
- Public corrections channel is configured in a single file (`src/config/public-contact.json`) and enforced as the sole allowed email address by `scripts/audit-dist.mjs`.

## Remaining Owner-Supplied Inputs & Decisions Before Live Public Launch

1. Owner review & certification of the 774-council national roster (`ng_774_2026_12_rc1` after resolving the 66 flagged directory entries).
2. Owner-approved `logalab_public_release_v1` release ZIP bundle(s) exported from LogaLab Admin (after resolving the 121 workbook review items, including the held Kogi/Koton Karfe pair and blank-parent Bade rows).
3. Reviewed `public-sources.json` mapping with verified original government publication links and ZIP member names.
4. Private `Yeboah10/logalab-release-inputs` repository configured with `RELEASE_INPUTS_REPO` variable and read-only `RELEASE_INPUTS_TOKEN` secret.
5. Product confirmation of `charts_tables` as the live pilot default, dedicated corrections inbox (replacing temporary `acquahyeboah001@gmail.com` in `src/config/public-contact.json`), and explicit Owner approval before connecting `logalab.egberi.com`.
