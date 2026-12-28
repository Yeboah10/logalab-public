import assert from "node:assert/strict";
import test from "node:test";
import { buildPublicData } from "../../scripts/build-public-data.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

test("demo fixtures cover Ekeremor gaps, signed deductions, unavailable fields, ambiguous Obi, and FCT area councils", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "logalab-search-test-"));
  try {
  buildPublicData({ mode: "demo_preview", outDir: tmpDir });

  const ekeremor = JSON.parse(fs.readFileSync(path.join(tmpDir, "places", "NG-BAYELSA-EKEREMOR.json"), "utf8"));
  assert.equal(ekeremor.canonical_council_name, "Ekeremor");
  assert.equal(ekeremor.records.some((r) => r.sharing_month === "2026-04"), false);
  const mar = ekeremor.records.find((r) => r.sharing_month === "2026-03");
  assert.equal(mar.components.augmentation_ngn, null);
  assert.equal(mar.components.signed_deduction_ngn, "-4250000.00");
  assert.equal(mar.components.net_ecology_ngn, "0.00");
  const jul = ekeremor.records.find((r) => r.sharing_month === "2026-07");
  assert.equal(jul.total_net_allocation_ngn, "842500000.00");
  assert.equal(ekeremor.pinned_versions["2026-07"][0].total_net_allocation_ngn, "838500000.00");

  const search = JSON.parse(fs.readFileSync(path.join(tmpDir, "search-index.json"), "utf8"));
  const obis = search.entries.filter((e) => e.kind === "council" && e.name === "Obi");
  assert.equal(obis.length, 2);
  assert.deepEqual(
    obis.map((o) => o.jurisdiction_name).sort(),
    ["Benue", "Nasarawa"]
  );
  const amac = search.entries.find((e) => e.id === "NG-FCT-ABUJA-MUNICIPAL");
  assert.equal(amac.type_label, "Area council");
  assert.equal(JSON.stringify(search).includes("printed_council_name"), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
