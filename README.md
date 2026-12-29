# LogaLab Public Platform

Public-facing Nigerian local government FAAC allocation transparency website, built strictly separate from LogaLab Admin as a zero-backend static React + TypeScript application.

## Architectural Boundary

- **Zero live connection to LogaLab Admin:** Browser assets never call any admin API, database, private storage bucket, or Google Drive endpoint.
- **Explicit allowlist release ingestion:** Production builds consume Owner-approved `logalab_public_release_v1` ZIP bundles privately via `scripts/pipeline/ingest-bundle.mjs`, verifying contract version, readiness status, certified roster flag, sanitization gate attestation, SHA-256 digests, and exact decimal values.
- **Public transformation gate:** Public JSON and CSV downloads are built from an explicit field allowlist (`scripts/pipeline/allowlist.mjs`) and receive fresh SHA-256 checksums (`public/data/downloads/checksums.json`). Internal fields (such as raw printed names, internal policy codes, or policy rationale) are stripped before output and blocked by `scripts/audit-dist.mjs`.
- **Fail-closed modes:**
  - `demo_preview` builds exclusively from `fixtures/demo/demo_dataset.json` and stamps `Demo data · Illustrative figures` on every screen, share card, and download (enforced by `scripts/audit-dist.mjs`).
  - `production` requires a certified 774-council roster (`--roster`), verified `logalab_public_release_v1` bundles (`--bundles`), and a reviewed public-source mapping (`--sources`), ignores `fixtures/demo/`, and fails closed on any invalid, contradictory, conflicting, unmapped, or demo input.

## Local Development & Verification

```bash
npm ci
npm run dev              # Local demo preview server (http://localhost:5173)
npm run typecheck        # Strict TypeScript check
npm test                 # Unit math, allowlist, roster, source-map, pilot scope, historical metadata, pinning, audit & workflow tests
npm run test:prod-build  # Real disposable Git-repository pinned release, Bayelsa pilot scope & rollback rehearsal
npm run build:demo       # Generates public/data (pilot default: charts_tables), builds dist/, prerenders, runs leak & policy audit
python3 tests/e2e/verify_public_site.py
python3 tests/e2e/verify_release_selection.py
python3 tests/e2e/verify_pilot_readiness.py
python3 tests/e2e/verify_pilot_scope_and_history.py
```

### Configurable Publication Modes (`--publication-mode`) & Approved Pilot Scope (`--publication-scope`)

- **`charts_tables` (pilot default):** Interactive charts, exact selectable amounts, accessible tables, copyable links & citations, verified original government source links, and downloadable **1080 × 1080 branded PNG cards**. Bulk `downloads/` CSV/JSON archives, `checksums.json`, and complete `rows` arrays inside `months/*.json` are omitted and blocked by `scripts/audit-dist.mjs`.
- **`filtered_csv`:** Adds client-side single-council filtered CSV export on council profiles while keeping bulk archives disabled.
- **`bulk_exports`:** Adds per-month allowlisted CSV/JSON archives and `downloads/checksums.json`.
- **`bayelsa_pilot_120m` (production default):** Validates the full certified 37-jurisdiction / 774-council national dataset first, then publishes strictly Bayelsa State's 8 approved LGAs (`Brass`, `Ekeremor`, `Kolokuma/Opokuma`, `Nembe`, `Ogbia`, `Sagbama`, `Southern Ijaw`, `Yenagoa`) across a rolling **120 consecutive sharing months (10 years; 960 expected max LGA-month observations)**, stripping all out-of-scope routes, assets, and sitemap entries while emitting `data/coverage-report.json`. Interactive views default to **Last 12 months** with **Last 3 years**, **Last 5 years**, **Last 10 years**, and **Custom date range** filters, explicit incomplete-period indicators, and **Nominal NGN (not inflation-adjusted)** labeling. Legacy `bayelsa_pilot_12m` historical manifests and `--publication-scope national_774` expansion remain supported.

### Environments, Pinned Releases & Future Expansion

- **Environments, Non-Circular Pinned Releases & Rollback:** See [docs/PRODUCTION_RELEASE.md](docs/PRODUCTION_RELEASE.md) for the three-environment model (Demo / Staging / Production), three-checkout non-circular separation (`public-app`, `private-inputs`, `private-manifests`), append-only rollback ledger, and `scripts/release/run-pinned-release.mjs`.
- **Future Product Expansion:** See [docs/ARCHITECTURE_EXTENSION_POINTS.md](docs/ARCHITECTURE_EXTENSION_POINTS.md) and `src/types/futureContracts.ts` for forward-compatible contracts covering state FAAC, IGR, budgets, implementation reports, audited statements, dated denominators, maps, optional sign-in, separate newsletter consent, multilingual labels, and isolated community verification.

```bash
node scripts/release/run-pinned-release.mjs \
  --pin /path/to/private-manifests/releases/<release_id>/release-pin.json \
  --inputs-root /path/to/private-inputs \
  --manifests-root /path/to/private-manifests \
  --environment production \
  --code-sha "$(git rev-parse HEAD)" \
  --inputs-sha "<pinned-40-char-inputs-sha>" \
  --manifest-sha "<pinned-40-char-manifest-commit-sha>" \
  --require-git \
  --record-out /path/to/private-output/release-record.json
```

## Financial, Privacy & Editorial Safeguards

- All money math uses exact base-10 `BigInt` arithmetic (`src/lib/decimal.ts`, `scripts/pipeline/decimal.mjs`) — never floating point.
- Sharing month drives navigation; revenue month is displayed separately.
- Pinned citations (`?month=YYYY-MM&v=N`) preserve each version's own original `revenue_month`, `sharing_month`, `published_at`, source attribution, national reconciliation note, release-specific limitations, and correction history across the headline, breakdown, history highlight, accessible table, source drawer, 1080 × 1080 PNG card, citation text, share URL, and reload. Unknown periods or versions render an explicit unavailable notice with links to valid releases rather than silently substituting another version.
- Missing months are rendered as genuine gaps (`No published figure`), never zero; absent fields are labelled `Unavailable`, distinct from real `₦0`.
- Signed deductions preserve their negative sign verbatim.
- Month-over-month changes are suppressed across missing months, partial jurisdiction coverage, changed council membership, or zero denominators.
- Every council profile and PNG share card explicitly states that an allocation alone cannot establish spending, receipt in a bank account, or project delivery.
- Core public access requires no registration, sets zero cookies, makes zero external font/icon/tracker requests, honours Do Not Track / GPC, and collects only cookieless aggregate events (`src/lib/analytics.ts`).
- Public corrections channel is configured in a single file (`src/config/public-contact.json`, currently `corrections@egberi.com`) and enforced as the sole allowed email address by `scripts/audit-dist.mjs`.

## Prerequisites Before Live Public Launch

1. Owner-certified 774-council national roster exported in the certified roster format.
2. Owner-approved `logalab_public_release_v1` release ZIP bundle(s) paired with reviewed `verified: true` primary workbook public source links.
3. Private release repository and access-controlled staging/production hosting configured outside public GitHub Actions.
4. Owner confirmation of the pilot publication mode (`charts_tables`), dedicated public corrections inbox (`src/config/public-contact.json`), and explicit production domain cutover approval.
