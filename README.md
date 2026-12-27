# LogaLab Public Platform

Public-facing Nigerian local government FAAC allocation transparency website, built strictly separate from LogaLab Admin as a zero-backend static React + TypeScript application.

## Architectural Boundary

- **Zero live connection to LogaLab Admin:** Browser assets never call any admin API, database, private storage bucket, or Google Drive endpoint.
- **Explicit allowlist release ingestion:** Production builds consume Owner-approved `logalab_public_release_v1` ZIP bundles privately via `scripts/pipeline/ingest-bundle.mjs`, verifying contract version, readiness status, certified roster flag, sanitization gate attestation, SHA-256 digests, and exact decimal values.
- **Public transformation gate:** Public JSON and CSV downloads are built from an explicit field allowlist (`scripts/pipeline/allowlist.mjs`) and receive fresh SHA-256 checksums (`public/data/downloads/checksums.json`). Internal fields (such as raw printed names, internal policy codes, or policy rationale) are stripped before output and blocked by `scripts/audit-dist.mjs`.
- **Fail-closed modes:**
  - `demo_preview` builds exclusively from `fixtures/demo/demo_dataset.json` and stamps `Demo data · Illustrative figures` on every screen, share card, and download.
  - `production` fails closed if no verified release bundles are supplied, or if any demo/synthetic/invalid input is detected.

## Local Development & Verification

```bash
npm ci
npm run dev           # Local demo preview server (http://localhost:5173)
npm run typecheck     # Strict TypeScript check
npm test              # Unit math, allowlist boundary, fail-closed bundle & checksum tests
npm run build:demo    # Generates public/data, builds dist/, prerenders routes + 404.html, runs leak audit
python3 tests/e2e/verify_public_site.py
```

### Build from Private Approved Bundles (Production Mode)

```bash
LOGALAB_BUILD_MODE=production node scripts/build-public-data.mjs --mode production --bundles /path/to/approved-zips
npm run typecheck
npx vite build
node scripts/prerender-routes.mjs
node scripts/audit-dist.mjs --mode production
```

## Financial & Editorial Safeguards

- All money math uses exact base-10 `BigInt` arithmetic (`src/lib/decimal.ts`, `scripts/pipeline/decimal.mjs`) — never floating point.
- Sharing month drives navigation; revenue month is displayed separately.
- Missing months are rendered as genuine gaps (`No published figure`), never zero; absent fields are labelled `Unavailable`, distinct from real `₦0`.
- Signed deductions preserve their negative sign verbatim (including in CSV exports).
- Month-over-month changes are suppressed across missing months, partial jurisdiction coverage, changed council membership, or zero denominators.
- Every council profile explicitly states that an allocation alone cannot establish spending, receipt in a bank account, or project delivery.
- Fonts (`@fontsource/fraunces`, `@fontsource/plus-jakarta-sans`) and SVG icons are bundled locally — zero external font/icon CDNs.

## Missing Inputs Required Before Live Public Launch

1. Owner-approved `logalab_public_release_v1` release ZIP bundle(s) for real reporting periods (none connected yet).
2. Certified 774-council national roster (all 36 states + 6 FCT area councils) for complete public coverage claims.
3. Confirmed public official source document URLs, if any (omitted until verified).
4. Approved public corrections contact channel (no placeholder email is published during demo preview).
5. Explicit Owner approval before merging to `main` or connecting the production domain.
