/**
 * Sprint 8 unit tests for:
 * - src/lib/periodFilters.ts (Last 12 months default, 3y, 5y, 10y, Custom range,
 *   exact BigInt cumulative Nominal NGN totals, incomplete-period detection)
 * - scripts/pipeline/publication-scope.mjs (bayelsa_pilot_120m default = 8 LGAs x 120m = 960 max records,
 *   legacy bayelsa_pilot_12m preservation, and 120-month rolling calendar boundaries)
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import {
  DEFAULT_PILOT_SCOPE,
  PUBLICATION_SCOPES,
  buildRollingWindowMonths,
  resolvePublicationScope,
} from "../../scripts/pipeline/publication-scope.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

async function loadPeriodFiltersModule(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "logalab-pf-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const outfile = path.join(dir, "periodFilters.mjs");
  await build({
    entryPoints: [path.join(ROOT, "src", "lib", "periodFilters.ts")],
    bundle: true,
    format: "esm",
    platform: "neutral",
    outfile,
  });
  return import(pathToFileURL(outfile).href);
}

test("Sprint 8 default production scope is bayelsa_pilot_120m (8 LGAs x 120 rolling months = 960 max records) while preserving legacy bayelsa_pilot_12m", () => {
  assert.equal(DEFAULT_PILOT_SCOPE, "bayelsa_pilot_120m");
  const prodDefault = resolvePublicationScope("", { mode: "production" });
  assert.equal(prodDefault.scope_id, "bayelsa_pilot_120m");
  assert.equal(prodDefault.expected_councils, 8);
  assert.equal(prodDefault.expected_months, 120);
  assert.equal(prodDefault.expected_observations, 960);

  // Legacy 12-month scope preserved for historical release pins/rollbacks
  const legacy12 = resolvePublicationScope("bayelsa_pilot_12m", { mode: "production" });
  assert.equal(legacy12.expected_months, 12);
  assert.equal(legacy12.expected_observations, 96);
  assert.equal(PUBLICATION_SCOPES.national_774.expected_councils, 774);

  const rolling120 = buildRollingWindowMonths("2026-07", 120);
  assert.equal(rolling120.length, 120);
  assert.equal(rolling120[0], "2016-08");
  assert.equal(rolling120[119], "2026-07");
});

test("periodFilters.ts presets default to Last 12 months and expose exact 12m, 3y, 5y, 10y, and custom windows", async (t) => {
  const pf = await loadPeriodFiltersModule(t);
  assert.equal(pf.DEFAULT_PERIOD_PRESET, "12m");
  assert.deepEqual(
    pf.PERIOD_PRESET_OPTIONS.map((o) => o.id),
    ["12m", "3y", "5y", "10y", "custom"]
  );
  assert.match(pf.NOMINAL_NGN_LABEL, /Nominal NGN/i);

  const w12 = pf.resolvePeriodWindowMonths("2026-07", { preset: "12m" });
  assert.equal(w12.length, 12);
  assert.equal(w12[0], "2025-08");
  assert.equal(w12[11], "2026-07");

  const w3y = pf.resolvePeriodWindowMonths("2026-07", { preset: "3y" });
  assert.equal(w3y.length, 36);
  assert.equal(w3y[0], "2023-08");
  assert.equal(w3y[35], "2026-07");

  const w5y = pf.resolvePeriodWindowMonths("2026-07", { preset: "5y" });
  assert.equal(w5y.length, 60);
  assert.equal(w5y[0], "2021-08");
  assert.equal(w5y[59], "2026-07");

  const w10y = pf.resolvePeriodWindowMonths("2026-07", { preset: "10y" });
  assert.equal(w10y.length, 120);
  assert.equal(w10y[0], "2016-08");
  assert.equal(w10y[119], "2026-07");

  // Custom date range normalizes reversed endpoints cleanly
  const custom = pf.resolvePeriodWindowMonths("2026-07", {
    preset: "custom",
    customStart: "2025-07",
    customEnd: "2020-07",
  });
  assert.equal(custom.length, 61);
  assert.equal(custom[0], "2020-07");
  assert.equal(custom[60], "2025-07");
});

test("summarizePeriodTotals and summarizeJurisdictionPeriod compute exact BigInt Nominal NGN sums and flag incomplete periods", async (t) => {
  const pf = await loadPeriodFiltersModule(t);
  const w12 = pf.buildRollingMonthsEndingAt("2026-07", 12);
  const partialMap = new Map([
    ["2026-07", "500000000.12345678"],
    ["2026-06", "400000000.87654322"],
  ]);

  const partial = pf.summarizePeriodTotals(w12, (ym) => partialMap.get(ym) ?? null);
  assert.equal(partial.expectedMonths, 12);
  assert.equal(partial.verifiedMonths, 2);
  assert.equal(partial.missingMonthsCount, 10);
  assert.equal(partial.isComplete, false);
  assert.equal(partial.totalNominalNgn, "900000001");

  const empty = pf.summarizePeriodTotals(w12, () => null);
  assert.equal(empty.verifiedMonths, 0);
  assert.equal(empty.totalNominalNgn, null);
  assert.equal(empty.isComplete, false);

  const full = pf.summarizePeriodTotals(w12, () => "100000000.25");
  assert.equal(full.isComplete, true);
  assert.equal(full.verifiedMonths, 12);
  assert.equal(full.totalNominalNgn, "1200000003");

  // Bayelsa 8 LGAs across 120 months (960 expected observations) with 3 verified months = 24 records
  const w10y = pf.buildRollingMonthsEndingAt("2026-07", 120);
  const lgas = ["BRASS", "EKEREMOR", "KOLOKUMA", "NEMBE", "OGBIA", "SAGBAMA", "SOUTHERN-IJAW", "YENAGOA"].map(
    (code) => ({
      place_code: `NG-BAYELSA-${code}`,
      monthly_totals: {
        "2026-07": "100000000.01",
        "2025-07": "90000000.02",
        "2020-07": "50000000.03",
      },
    })
  );

  const overview = pf.summarizeJurisdictionPeriod(w10y, 8, lgas);
  assert.equal(overview.expectedMonths, 120);
  assert.equal(overview.expectedObservations, 960);
  assert.equal(overview.verifiedObservations, 24);
  assert.equal(overview.missingObservations, 936);
  assert.equal(overview.completeMonthsCount, 3);
  assert.equal(overview.isComplete, false);
  assert.equal(overview.totalNominalNgn, "1920000000.48");
  assert.equal(overview.coveragePercentText, "2.5%");

  const bounds = pf.resolvePeriodBounds("2026-07", ["2020-07", "2025-07", "2026-07"], "2016-08");
  assert.equal(bounds.minMonth, "2016-08");
  assert.equal(bounds.maxMonth, "2026-07");
  assert.equal(bounds.selectableMonthsDesc.length, 120);
});
