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
npm test                 # Unit math, allowlist, roster, source-map, audit, and workflow tests
npm run test:prod-build  # Isolated positive production-mode build (demo fixtures removed) through final audit
npm run build:demo       # Generates public/data, builds dist/, prerenders routes + 404.html, runs leak audit
python3 tests/e2e/verify_public_site.py
python3 tests/e2e/verify_release_selection.py
```

### Build from Private Approved Bundles (Production Mode)

See [docs/PRODUCTION_RELEASE.md](docs/PRODUCTION_RELEASE.md) for the complete private-input contract and manual GitHub Actions workflow (`production-release.yml`).

```bash
LOGALAB_BUILD_MODE=production node scripts/build-public-data.mjs \
  --mode production \
  --bundles /path/to/approved-zips \
  --roster /path/to/certified_roster.json \
  --sources config/public-sources.json
npm run typecheck
npx vite build
node scripts/prerender-routes.mjs
node scripts/audit-dist.mjs --mode production
```

## Financial & Editorial Safeguards

- All money math uses exact base-10 `BigInt` arithmetic (`src/lib/decimal.ts`, `scripts/pipeline/decimal.mjs`) — never floating point.
- Sharing month drives navigation; revenue month is displayed separately.
- Pinned citations (`?month=YYYY-MM&v=N`) stay consistent across the headline, breakdown, history highlight, source drawer, citation text, share URL, and reload. Unknown periods or versions render an explicit unavailable notice with links to valid releases rather than silently substituting another version.
- Missing months are rendered as genuine gaps (`No published figure`), never zero; absent fields are labelled `Unavailable`, distinct from real `₦0`.
- Signed deductions preserve their negative sign verbatim (including in CSV exports).
- Month-over-month changes are suppressed across missing months, partial jurisdiction coverage, changed council membership, or zero denominators.
- Every council profile explicitly states that an allocation alone cannot establish spending, receipt in a bank account, or project delivery.
- Fonts (`@fontsource/fraunces`, `@fontsource/plus-jakarta-sans`) and SVG icons are bundled locally — zero external font/icon CDNs.
- Public corrections channel is configured in a single file (`src/config/public-contact.json`) and enforced as the sole allowed email address by `scripts/audit-dist.mjs`.

## Remaining Owner-Supplied Inputs Before Live Public Launch

1. Owner-approved `logalab_public_release_v1` release ZIP bundle(s) exported from LogaLab Admin (none connected yet).
2. Certified 774-council national roster (all 36 states + 6 FCT area councils) stored in the private inputs repository.
3. Reviewed `public-sources.json` mapping with verified original government publication URLs (unverified URLs are omitted automatically).
4. Private release-inputs repository configured with `RELEASE_INPUTS_REPO` variable and read-only `RELEASE_INPUTS_TOKEN` secret for `production-release.yml`.
5. Explicit Owner approval before merging to `main` and a separate decision to connect `logalab.egberi.com` (never pointed at the GitHub Pages demo preview host).
