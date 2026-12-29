# LogaLab Public — Architecture Extension Points (Future Product Expansion)

This document defines the stable data-contract and architectural boundaries established in Sprint 7 so LogaLab can expand beyond local-government FAAC allocations **without rewriting historical records, URLs, or core privacy guarantees**. None of these future features are built during Sprint 7.

## 1. Core Stability Guarantees

- **Frozen permanent place identifiers (`place_code`):** Once certified, `place_code` values (e.g. `NG-BAYELSA-EKEREMOR`) never regenerate when display names change. Display renames append dated entries to `name_history` (`PlaceNameHistoryEntry` in `src/types/futureContracts.ts`).
- **Geography separated from fiscal authority:** Every dataset carries an explicit `authority_type` (`federal_government`, `state_government`, `local_government`, `area_council`) distinct from `jurisdiction_slug`. A state government's own FAAC allocation is never conflated with the geographic sum of local councils inside that state.
- **Explicit dataset, metric, unit, and time dimensions:** Every published series carries `schema_family`, `dataset_key`, `metric_key`, `unit`, and `time_basis` (`revenue_month`, `sharing_month`, `fiscal_period`, `published_at`).
- **Single-source rendering:** Page headlines, accessible tables, 1080 × 1080 PNG share cards, and any permitted CSV exports derive from the same precomputed approved record.

## 2. Extension Map for Future Programmes

| Future Capability | Contract Anchor (`src/types/futureContracts.ts`) | Extension Pattern (Zero Breaking Changes) |
| --- | --- | --- |
| **State-level FAAC allocations** | `authority_type: "state_government"`, `dataset_key: "faac_state_net_allocation"` | Emit state-authority JSON under `data/authorities/<state-slug>.json` alongside council rollups (`jurisdictions.json`), keeping state-government transfers visually and structurally separate from the sum of LGA allocations. |
| **Internally generated revenue (IGR)** | `dataset_key: "state_igr" \| "lga_igr"`, `time_basis.fiscal_period` | Add quarterly/annual IGR bundles with explicit `unit: "NGN"` and separate source citations; never mix unaudited IGR estimates into FAAC totals. |
| **Approved & supplementary budgets** | `dataset_key: "budget_approved" \| "budget_supplementary"` | Store each budget edition versioned by fiscal year and authority (`place_code` or state authority ID), preserving superseded approved budgets alongside supplementary revisions. |
| **Budget implementation reports** | `dataset_key: "budget_implementation"`, `time_basis.fiscal_period` (`YYYY-Q1`..`Q4`) | Match strictly by authority ID and fiscal period before rendering budget-vs-actual percentages; suppress ratios when coverage or basis differs. |
| **Audited financial statements** | `dataset_key: "audited_financial_statement"` | Store audited actuals with explicit audit-opinion provenance; keep clearly distinct from monthly FAAC allocations and unaudited implementation reports. |
| **Population & inflation-adjusted comparisons** | `DenominatorSeriesContract` (`population_estimate`, `cpi_deflator`) | Require a versioned, dated external denominator series with source citation before computing per-capita or real-naira metrics; suppress whenever a matching dated denominator is absent. |
| **Geographic visualisations (maps)** | `PlaceGeometryReference` (`place_code`, `pcode`, `boundary_version`) | Keep GeoJSON/TopoJSON boundaries decoupled from financial JSON; join strictly on permanent `place_code` (preserving COD-AB attribution credit). |
| **Optional Google authentication & saved locations** | `OptionalUserSavedPlace` (keyed by `place_code`) | Core public reading remains 100% anonymous and static. Optional sign-in stores only saved `place_code` bookmarks in a separate opt-in service — never gating access to figures, sources, tables, or PNG downloads. |
| **Email subscriptions & allocation alerts** | `SeparateNotificationConsent` (`source: "subscription_form"`) | Strictly decoupled from both authentication AND the corrections inbox. Signing in or emailing a correction NEVER subscribes a resident; every alert subscription requires explicit opt-in and one-click unsubscribe. |
| **Multilingual content & community verification** | `PlaceNameHistoryEntry.locale`, `CommunityObservationContract` | Serve reviewed locale bundles (e.g. Nigerian Pidgin, Hausa, Igbo, Yoruba) against the same numeric records; isolate any future project claims or corroborated field observations in a separate moderated domain so unverified claims never mix with official financial facts. |

## 3. Operating Cost Guardrails

- Precompute all public fiscal JSON assets deterministically at release time and serve over low-cost static CDN caching.
- Never invoke paid APIs or per-visitor AI/LLM calls on public traffic.
- Keep aggregate analytics cookieless and optional (`src/lib/analytics.ts`), with zero third-party ad or behavioral trackers.
