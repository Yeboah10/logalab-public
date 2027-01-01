#!/usr/bin/env python3
"""
Sprint 7.1 E2E verification against an isolated synthetic Bayelsa-pilot production build:
1. Builds an isolated temporary bayelsa_pilot_12m production site from synthetic 774-council national
   bundles spanning 13 calendar months (with 2025-11 missing inside the rolling 12-month window and
   July 2026 v1 & v2 carrying deliberately distinct revenue_month, published_at, issuing_body,
   report_title, public_url, national_note, limitations, and correction metadata).
2. Serves the built dist/ over HTTP and verifies in real Chromium:
   - Search, Explore, Compare, charts, tables, metadata, and sitemap.xml expose ONLY Bayelsa's 8 LGAs
     and the rolling 12-month window (never exposing 2025-07 or fabricating 2025-11 as zero).
   - Direct hidden routes (/places/NG-FCT-C01, /jurisdictions/fct, /compare?a=NG-BAYELSA-EKEREMOR&b=NG-FCT-C01)
     render explicit out-of-scope alerts with ZERO leaked figures.
   - Viewing July 2026 v1 vs v2 renders each version's own distinct revenue_month, published_at,
     source attribution, national_note, limitations, citation text, and downloaded 1080x1080 PNG share card!
"""

from __future__ import annotations

import functools
import http.server
import json
import os
import shutil
import socketserver
import struct
import subprocess
import sys
import tempfile
import threading
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
EXPECTED_BAYELSA_LGAS = {
    "Brass",
    "Ekeremor",
    "Kolokuma/Opokuma",
    "Nembe",
    "Ogbia",
    "Sagbama",
    "Southern Ijaw",
    "Yenagoa",
}


class SpaHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args) -> None:  # noqa: A002
        return

    def do_GET(self) -> None:
        clean_path = self.path.split("?", 1)[0].split("#", 1)[0]
        rel = clean_path.lstrip("/")
        root_dir = Path(self.directory)
        target = root_dir / rel
        if rel == "" or target.is_file() or (target.is_dir() and (target / "index.html").is_file()):
            return super().do_GET()
        # SPA fallback to root index.html for client-side routes (e.g. out-of-scope /places/NG-FCT-C01)
        if not rel.startswith("data/") and "." not in Path(rel).name:
            self.path = "/index.html"
            return super().do_GET()
        return super().do_GET()


def parse_png_dimensions(png_bytes: bytes) -> tuple[int, int]:
    assert png_bytes[:8] == b"\x89PNG\r\n\x1a\n", "Not a PNG"
    assert png_bytes[12:16] == b"IHDR", "Missing IHDR"
    return struct.unpack(">II", png_bytes[16:24])


def build_temp_bayelsa_pilot_site(tmp_dir: Path, official_end: str = '') -> Path:
    """Build a synthetic bayelsa_pilot_12m production dist/ inside tmp_dir without modifying repo dist/."""
    work_dir = tmp_dir / "work"
    skip = {"node_modules", "dist", ".git", "tsconfig.tsbuildinfo"}

    def ignore(_src: str, names: list[str]) -> set[str]:
        return {n for n in names if n in skip}

    shutil.copytree(ROOT, work_dir, ignore=ignore)
    if (work_dir / "fixtures" / "demo").exists():
        shutil.rmtree(work_dir / "fixtures" / "demo")
    if (work_dir / "public" / "data").exists():
        shutil.rmtree(work_dir / "public" / "data")
    os.symlink(ROOT / "node_modules", work_dir / "node_modules")

    # Generate synthetic 774-council inputs & run full production data + Vite + prerender + audit!
    builder_js = """
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { buildPublicData } from "./scripts/build-public-data.mjs";
import { defaultRow, makeBundleZip, makeTestRoster } from "./tests/helpers/bundle-fixture.mjs";

const tmp = process.argv[2];
const work = process.argv[3];
const roster = makeTestRoster();
const rosterPath = path.join(tmp, "roster.json");
fs.writeFileSync(rosterPath, JSON.stringify(roster));
const bdir = path.join(tmp, "bundles");
fs.mkdirSync(bdir, { recursive: true });

const months = [
  ["2016-07", "2016-06"], // 121st older month -> MUST be excluded!
  ["2016-08", "2016-07"], // Earliest allowed month inside 10-year rolling 120m window
  ["2020-07", "2020-06"],
  ["2025-07", "2025-06"],
  ["2025-08", "2025-07"],
  ["2025-09", "2025-08"],
  ["2025-10", "2025-09"],
  // 2025-11 deliberately missing inside rolling 120-month window
  ["2025-12", "2025-11"],
  ["2026-01", "2025-12"],
  ["2026-02", "2026-01"],
  ["2026-03", "2026-02"],
  ["2026-04", "2026-03"],
  ["2026-05", "2026-04"],
  ["2026-06", "2026-05"],
  ["2026-07", "2026-05"], // v1 deliberately uses May 2026 revenue month!
];

const sources = [];
for (let m = 0; m < months.length; m += 1) {
  const [sm, rm] = months[m];
  const isJuly = sm === "2026-07";
  const sha = crypto.createHash("sha256").update(`e2e-${sm}-v1`).digest("hex");
  const rows = roster.councils.map((c, i) =>
    defaultRow({
      place_code: c.place_code,
      jurisdiction_name: c.jurisdiction_name,
      canonical_council_name: c.canonical_council_name,
      total_net_allocation_ngn: isJuly && c.place_code === "NG-BAYELSA-EKEREMOR" ? "815705099.34" : `${600000000 + m * 1000000 + i}.00`,
      net_statutory_ngn: isJuly && c.place_code === "NG-BAYELSA-EKEREMOR" ? "505705099.34" : `${400000000 + m * 1000000 + i}.00`,
      vat_ngn: isJuly && c.place_code === "NG-BAYELSA-EKEREMOR" ? "310000000.00" : "200000000.00",
      signed_deduction_ngn: "0.00",
      net_ecology_ngn: "0.00",
    })
  );
  fs.writeFileSync(
    path.join(bdir, `${sm}-v1.zip`),
    makeBundleZip({
      sharingMonth: sm,
      revenueMonth: rm,
      releaseVersion: 1,
      documentSha: sha,
      manifestOverrides: {
        published_at: isJuly ? "2026-07-11" : `${sm}-15`,
        limitations: isJuly ? ["Provisional v1 table issued before final reconciliation"] : [`Monthly national schedule ${sm}`],
      },
      allocOverrides: rows,
      reconcilOverrides: {
        council_count: 774,
        jurisdiction_count: 37,
        council_vs_national_diff_ngn: isJuly ? "0.123456" : "0",
      },
    })
  );
  sources.push({
    sharing_month: sm,
    release_version: 1,
    role: "primary_workbook",
    document_sha256: sha,
    publisher: isJuly ? "Original NBS Release Office" : "National Bureau of Statistics (NBS)",
    report_title: isJuly ? "FAAC July 2026 Original Release (v1)" : `FAAC ${sm} Schedule`,
    zip_member: `FAAC_${sm}_v1.xlsx`,
    public_url: `https://nigerianstat.gov.ng/resource/faac-${sm}-v1.zip`,
    verified: true,
  });
}

// Add July 2026 v2 with DELIBERATELY DIFFERENT revenue_month, published_at, publisher, report_title, national_note, limitations!
const shaV2 = crypto.createHash("sha256").update("e2e-2026-07-v2").digest("hex");
const rowsV2 = roster.councils.map((c, i) =>
  defaultRow({
    place_code: c.place_code,
    jurisdiction_name: c.jurisdiction_name,
    canonical_council_name: c.canonical_council_name,
    total_net_allocation_ngn: c.place_code === "NG-BAYELSA-EKEREMOR" ? "820000000.00" : `${611000000 + i}.00`,
    net_statutory_ngn: c.place_code === "NG-BAYELSA-EKEREMOR" ? "510000000.00" : `${411000000 + i}.00`,
    vat_ngn: c.place_code === "NG-BAYELSA-EKEREMOR" ? "310000000.00" : "200000000.00",
    signed_deduction_ngn: "0.00",
    net_ecology_ngn: "0.00",
  })
);
fs.writeFileSync(
  path.join(bdir, "2026-07-v2.zip"),
  makeBundleZip({
    sharingMonth: "2026-07",
    revenueMonth: "2026-06",
    releaseVersion: 2,
    documentSha: shaV2,
    manifestOverrides: {
      published_at: "2026-07-21",
      limitations: ["Revised v2 post-reconciliation audited release"],
    },
    allocOverrides: rowsV2,
    reconcilOverrides: {
      council_count: 774,
      jurisdiction_count: 37,
      council_vs_national_diff_ngn: "0",
    },
  })
);
sources.push({
  sharing_month: "2026-07",
  release_version: 2,
  role: "primary_workbook",
  document_sha256: shaV2,
  publisher: "Revised OAGF Reconciliation Desk",
  report_title: "FAAC July 2026 Revised Release (v2)",
  zip_member: "FAAC_2026-07_v2.xlsx",
  public_url: "https://nigerianstat.gov.ng/resource/faac-2026-07-v2.zip",
  verified: true,
});

const sourcesPath = path.join(tmp, "sources.json");
fs.writeFileSync(sourcesPath, JSON.stringify(sources, null, 2));

buildPublicData({
  mode: "production",
  publicationMode: "charts_tables",
  publicationScope: "bayelsa_pilot_120m",
  officialWindowEndMonth: process.argv[4] || null,
  bundles: [bdir],
  rosterPath,
  sourcesPath,
  releaseTimestamp: "2026-07-21T15:00:00.000Z",
  requireReleaseTimestamp: true,
  outDir: path.join(work, "public", "data"),
});

execFileSync("npx", ["vite", "build"], { cwd: work, stdio: "inherit", env: { ...process.env, LOGALAB_BUILD_MODE: "production", VITE_BASE_PATH: "/" } });
execFileSync("node", ["scripts/prerender-routes.mjs", "--dist", path.join(work, "dist"), "--base", "/"], { cwd: work, stdio: "inherit" });
execFileSync("node", ["scripts/audit-dist.mjs", "--mode", "production", "--dist", path.join(work, "dist")], { cwd: work, stdio: "inherit" });
"""
    script_path = work_dir / "_build_pilot_e2e.mjs"
    script_path.write_text(builder_js, encoding="utf-8")
    subprocess.run(["node", str(script_path), str(tmp_dir), str(work_dir), official_end], cwd=str(work_dir), check=True)
    return work_dir / "dist"


def check_trailing_gap() -> None:
    # August is the official end but no August allocation has been released.
    with tempfile.TemporaryDirectory(prefix="logalab-gap-") as tmp:
        dist = build_temp_bayelsa_pilot_site(Path(tmp), "2026-08")
        handler = functools.partial(SpaHandler, directory=str(dist))
        with socketserver.TCPServer(("127.0.0.1", 0), handler) as server:
            threading.Thread(target=server.serve_forever, daemon=True).start()
            root = f"http://127.0.0.1:{server.server_address[1]}"
            try:
                with sync_playwright() as p:
                    browser = p.chromium.launch()
                    page = browser.new_page(viewport={"width": 1440, "height": 900})
                    page.goto(root + "/places", wait_until="networkidle")
                    assert "80 of 96 LGA-month records" in page.locator("main").inner_text()
                    page.goto(root + "/places/NG-BAYELSA-YENAGOA", wait_until="networkidle")
                    assert "10 of 12 months" in page.locator("main").inner_text()
                    page.get_by_role("tab", name="Table").click()
                    rows = page.locator("tbody tr")
                    assert rows.count() == 12
                    gap = rows.filter(has=page.locator("td:first-child", has_text="August 2026")).first.inner_text()
                    assert "No published figure" in gap and "₦0" not in gap
                    assert "September 2025" in rows.last.inner_text()
                    page.goto(root + "/compare?a=NG-BAYELSA-EKEREMOR&b=NG-BAYELSA-YENAGOA", wait_until="networkidle")
                    assert "10 of 12 months" in page.locator("main").inner_text()
                    page.get_by_role("button", name="Share comparison").click()
                    png = page.get_by_role("dialog").locator("img[data-png-kind='compare']")
                    png.wait_for(state="visible")
                    assert png.get_attribute("data-png-window-months") == "12"
                    assert png.get_attribute("data-png-overlap") == "10"
                    assert png.get_attribute("data-png-clipped") == "false"
                    browser.close()
                    print("OFFICIAL_WINDOW_TRAILING_GAP_PASSED")
            finally:
                server.shutdown()


def run_checks() -> None:
    out_dir_env = os.environ.get("PILOT_PNG_E2E_OUT_DIR", "").strip()
    out_dir = Path(out_dir_env) if out_dir_env else None
    if out_dir:
        out_dir.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory(prefix="logalab-pilot-e2e-") as tmp:
        dist_dir = build_temp_bayelsa_pilot_site(Path(tmp))
        handler = functools.partial(SpaHandler, directory=str(dist_dir))
        socketserver.TCPServer.allow_reuse_address = True
        httpd = socketserver.TCPServer(("127.0.0.1", 0), handler)
        port = httpd.server_address[1]
        thread = threading.Thread(target=httpd.serve_forever, daemon=True)
        thread.start()
        base_url = f"http://127.0.0.1:{port}"

        try:
            # Verify sitemap.xml exposes ONLY Bayelsa's 8 LGAs
            sitemap_text = (dist_dir / "sitemap.xml").read_text(encoding="utf-8")
            assert "NG-BAYELSA-YENAGOA" in sitemap_text
            assert "NG-FCT-C01" not in sitemap_text
            assert "teststate-01" not in sitemap_text

            with sync_playwright() as p:
                browser = p.chromium.launch()
                ctx = browser.new_context(
                    viewport={"width": 1440, "height": 900},
                    accept_downloads=True,
                    permissions=["clipboard-read", "clipboard-write"],
                )
                page = ctx.new_page()
                page_errors: list[str] = []
                page.on("pageerror", lambda e: page_errors.append(str(e)))

                # 1. Home page & Search enforce Bayelsa 8-LGA 10-year scope
                page.goto(f"{base_url}/", wait_until="networkidle")
                assert "Bayelsa State Pilot" in page.title(), page.title()
                assert "112 of 960" in page.locator("main").inner_text()
                search = page.get_by_role("combobox").first
                search.fill("Teststate")
                page.wait_for_timeout(150)
                assert page.get_by_role("option").count() == 0, "Out-of-scope states must not appear in search"
                search.fill("Kolokuma")
                page.get_by_role("option", name="Kolokuma/Opokuma").first.wait_for(state="visible")

                # 2. Bayelsa State overview lists ONLY Bayelsa's 8 LGAs + period filters + Nominal NGN + incomplete period
                page.goto(f"{base_url}/places", wait_until="networkidle")
                explore_text = page.locator("main").inner_text()
                assert "Bayelsa State overview" in explore_text
                assert "Nominal NGN (not inflation-adjusted)" in explore_text
                assert "Incomplete period" in explore_text
                assert "88 of 96 LGA-month records" in explore_text  # Last 12 months selected by default!
                for lga in EXPECTED_BAYELSA_LGAS:
                    assert lga in explore_text, f"Missing approved Bayelsa LGA {lga} on Explore"
                assert "Teststate 01" not in explore_text
                assert "FCT Abuja" not in explore_text

                # Switch Bayelsa overview to Last 10 years -> 112 of 960 LGA-month records!
                page.get_by_role("button", name="Last 10 years").click()
                assert "112 of 960 LGA-month records" in page.locator("main").inner_text()

                # 3. Direct hidden out-of-scope routes MUST show explicit alerts and ZERO leaked figures!
                for route_path, marker in (
                    ("/places/NG-FCT-C01", "Place not available"),
                    ("/jurisdictions/fct", "Jurisdiction outside current publication scope"),
                    ("/compare?a=NG-BAYELSA-EKEREMOR&b=NG-FCT-C01", "Council outside current publication scope"),
                ):
                    page.goto(f"{base_url}{route_path}", wait_until="networkidle")
                    alert = page.get_by_role("alert")
                    alert.wait_for(state="visible")
                    assert marker in alert.inner_text(), f"Missing alert '{marker}' at {route_path}: {alert.inner_text()}"
                    assert "₦" not in page.locator("main").inner_text(), f"Leaked Naira amount on out-of-scope route {route_path}"

                # 4. 10-year boundary & all 5 period filters on Council Profile!
                # 121st older month 2016-07 is excluded -> unavailable!
                page.goto(f"{base_url}/places/NG-BAYELSA-YENAGOA?month=2016-07", wait_until="networkidle")
                assert "2016-07" in page.get_by_role("alert").inner_text()

                page.goto(f"{base_url}/places/NG-BAYELSA-YENAGOA", wait_until="networkidle")
                # Default selected filter MUST be Last 12 months!
                assert page.get_by_role("button", name="Last 12 months").get_attribute("aria-pressed") == "true"
                assert "11 of 12 months" in page.locator("main").inner_text()
                assert "Incomplete period" in page.locator("main").inner_text()
                assert "Nominal NGN (not inflation-adjusted)" in page.locator("main").inner_text()

                page.get_by_role("tab", name="Table").click()
                rows_12m = [el.inner_text().strip() for el in page.locator("tbody tr td:first-child").all()]
                assert len(rows_12m) == 12, f"Expected 12 rows in Last 12 months, got {len(rows_12m)}"
                nov_row_text = (
                    page.locator("tbody tr")
                    .filter(has=page.locator("td:first-child", has_text="November 2025"))
                    .first.inner_text()
                )
                assert "No published figure" in nov_row_text and "₦0" not in nov_row_text

                # Last 3 years -> 36 rows
                page.get_by_role("button", name="Last 3 years").click()
                assert page.locator("tbody tr").count() == 36
                # Last 5 years -> 60 rows
                page.get_by_role("button", name="Last 5 years").click()
                assert page.locator("tbody tr").count() == 60
                # Last 10 years -> 120 rows (2016-08 present, 2016-07 absent)
                page.get_by_role("button", name="Last 10 years").click()
                rows_10y = [el.inner_text().strip() for el in page.locator("tbody tr td:first-child").all()]
                assert len(rows_10y) == 120, f"Expected 120 rows in Last 10 years, got {len(rows_10y)}"
                assert "August 2016" in rows_10y and "July 2016" not in rows_10y
                assert "14 of 120 months" in page.locator("main").inner_text()

                # Custom date range (July 2025 .. July 2026 = 13 months)
                page.get_by_role("button", name="Custom range").click()
                page.locator("#council-history-start").select_option("2025-07")
                page.locator("#council-history-end").select_option("2026-07")
                assert page.locator("tbody tr").count() == 13
                assert "12 of 13 months" in page.locator("main").inner_text()

                # Mobile 390px responsiveness check WITH 120-bar 10-year chart active (ZERO page horizontal overflow!)
                page.set_viewport_size({"width": 390, "height": 844})
                page.get_by_role("tab", name="Chart").click()
                page.get_by_role("button", name="Last 10 years").click()
                overflow_10y = page.evaluate("document.documentElement.scrollWidth > document.documentElement.clientWidth + 1")
                assert not overflow_10y, "Horizontal overflow on 390px mobile with 10-year chart!"

                # Compare page period filters (Last 12 months default + Last 10 years) + multi-year 1080x1080 compare PNG card
                page.set_viewport_size({"width": 1440, "height": 900})
                page.goto(f"{base_url}/compare?a=NG-BAYELSA-EKEREMOR&b=NG-BAYELSA-YENAGOA&month=2026-07", wait_until="networkidle")
                assert page.get_by_role("button", name="Last 12 months").get_attribute("aria-pressed") == "true"
                assert "11 of 12 months" in page.locator("main").inner_text()
                page.get_by_role("button", name="Last 10 years").click()
                assert "14 of 120 months" in page.locator("main").inner_text()
                assert "period=10y" in page.url, f"Expected period=10y in compare URL, got {page.url}"

                # Capture rendered cumulative totals from the Compare page cards and verify exact parity with 1080x1080 PNG!
                card_a_text = page.locator("[data-compare-period-total='NG-BAYELSA-EKEREMOR']").inner_text()
                card_b_text = page.locator("[data-compare-period-total='NG-BAYELSA-YENAGOA']").inner_text()
                page.get_by_role("button", name="Share comparison").click()
                cmp_dialog = page.get_by_role("dialog")
                cmp_img = cmp_dialog.locator("img[data-png-kind='compare'][data-png-dimensions='1080x1080']")
                cmp_img.wait_for(state="visible")
                assert cmp_img.get_attribute("data-png-clipped") == "false", "Compare PNG card must not clip text"
                assert cmp_img.get_attribute("data-png-window-months") == "120"
                assert cmp_img.get_attribute("data-png-verified-a") == "14"
                assert cmp_img.get_attribute("data-png-verified-b") == "14"
                assert cmp_img.get_attribute("data-png-overlap") == "14"
                assert "Last 10 years" in (cmp_img.get_attribute("data-png-period") or "")
                assert "Incomplete window: 14 of 120" in (cmp_img.get_attribute("data-png-coverage") or "")
                exact_a = cmp_img.get_attribute("data-png-exact-a") or ""
                exact_b = cmp_img.get_attribute("data-png-exact-b") or ""
                assert exact_a and exact_a in card_a_text, f"Compare PNG exact A ({exact_a}) must match card ({card_a_text})"
                assert exact_b and exact_b in card_b_text, f"Compare PNG exact B ({exact_b}) must match card ({card_b_text})"
                with page.expect_download() as dl_cmp:
                    cmp_dialog.get_by_role("button", name="Download PNG").click()
                png_cmp = Path(dl_cmp.value.path()).read_bytes()
                assert parse_png_dimensions(png_cmp) == (1080, 1080)
                if out_dir:
                    (out_dir / "pilot_compare_10y.png").write_bytes(png_cmp)
                page.keyboard.press("Escape")

                # 5. Historical metadata verification: July 2026 v1 vs v2 with deliberately different metadata!
                # 5a. Pinned v1
                page.goto(f"{base_url}/places/NG-BAYELSA-EKEREMOR?month=2026-07&v=1", wait_until="networkidle")
                page.wait_for_selector("text=₦815,705,099.34")
                main_v1 = page.locator("main").inner_text()
                assert "May 2026 revenue" in main_v1, "v1 must retain its own May 2026 revenue month"
                assert "11 July 2026" in main_v1, "v1 must retain its own 11 July 2026 published date"
                assert "Original NBS Release Office" in main_v1
                assert "FAAC July 2026 Original Release (v1)" in main_v1
                assert "Provisional v1 table issued before final reconciliation" in main_v1
                assert "0.123456" in main_v1, "v1 must retain its own national reconciliation note"
                assert "Revised OAGF Reconciliation Desk" not in main_v1

                page.get_by_role("button", name="See source").first.click()
                drawer_v1 = page.get_by_role("dialog")
                drawer_v1.wait_for(state="visible")
                dv1_text = drawer_v1.inner_text()
                assert "Original NBS Release Office" in dv1_text
                assert "11 July 2026" in dv1_text
                assert "May 2026 revenue" in dv1_text
                assert "0.123456" in dv1_text
                assert "Provisional v1 table issued before final reconciliation" in dv1_text
                assert "Superseded historical snapshot" in dv1_text
                drawer_v1.get_by_role("button", name="Copy citation").click()
                drawer_v1.get_by_text("Citation copied").wait_for(state="visible", timeout=5000)
                cit_v1 = page.evaluate("navigator.clipboard.readText()")
                assert "May 2026 revenue" in cit_v1 and "11 July 2026" in cit_v1 and "Original Release (v1)" in cit_v1, cit_v1
                page.keyboard.press("Escape")

                page.get_by_role("button", name="Share").first.click()
                share_v1 = page.get_by_role("dialog")
                img_v1 = share_v1.locator("img[data-png-dimensions='1080x1080']")
                img_v1.wait_for(state="visible")
                assert img_v1.get_attribute("data-png-revenue-month") == "2026-05"
                assert img_v1.get_attribute("data-png-published-at") == "2026-07-11"
                assert "Original Release (v1)" in (img_v1.get_attribute("data-png-source") or "")
                assert img_v1.get_attribute("data-png-clipped") == "false"
                with page.expect_download() as dl1:
                    share_v1.get_by_role("button", name="Download PNG").click()
                png_v1 = Path(dl1.value.path()).read_bytes()
                assert parse_png_dimensions(png_v1) == (1080, 1080)
                if out_dir:
                    (out_dir / "pilot_historical_v1.png").write_bytes(png_v1)
                page.keyboard.press("Escape")

                # 5b. Current v2
                page.goto(f"{base_url}/places/NG-BAYELSA-EKEREMOR?month=2026-07&v=2", wait_until="networkidle")
                page.wait_for_selector("text=₦820,000,000.00")
                main_v2 = page.locator("main").inner_text()
                assert "June 2026 revenue" in main_v2, "v2 must display June 2026 revenue month"
                assert "21 July 2026" in main_v2, "v2 must display 21 July 2026 published date"
                assert "Revised OAGF Reconciliation Desk" in main_v2
                assert "FAAC July 2026 Revised Release (v2)" in main_v2
                assert "Revised v2 post-reconciliation audited release" in main_v2
                assert "Original NBS Release Office" not in main_v2
                assert "0.123456" not in main_v2

                page.get_by_role("button", name="See source").first.click()
                drawer_v2 = page.get_by_role("dialog")
                drawer_v2.wait_for(state="visible")
                dv2_text = drawer_v2.inner_text()
                assert "Revised OAGF Reconciliation Desk" in dv2_text
                assert "21 July 2026" in dv2_text
                assert "June 2026 revenue" in dv2_text
                assert "Revised v2 post-reconciliation audited release" in dv2_text
                assert "Source correction logged" in dv2_text
                assert "Superseded historical snapshot" not in dv2_text
                drawer_v2.get_by_role("button", name="Copy citation").click()
                drawer_v2.get_by_text("Citation copied").wait_for(state="visible", timeout=5000)
                cit_v2 = page.evaluate("navigator.clipboard.readText()")
                assert "June 2026 revenue" in cit_v2 and "21 July 2026" in cit_v2 and "Revised Release (v2)" in cit_v2, cit_v2
                page.keyboard.press("Escape")

                page.get_by_role("button", name="Share").first.click()
                share_v2 = page.get_by_role("dialog")
                img_v2 = share_v2.locator("img[data-png-dimensions='1080x1080']")
                img_v2.wait_for(state="visible")
                assert img_v2.get_attribute("data-png-revenue-month") == "2026-06"
                assert img_v2.get_attribute("data-png-published-at") == "2026-07-21"
                assert "Revised Release (v2)" in (img_v2.get_attribute("data-png-source") or "")
                assert img_v2.get_attribute("data-png-clipped") == "false"
                with page.expect_download() as dl2:
                    share_v2.get_by_role("button", name="Download PNG").click()
                png_v2 = Path(dl2.value.path()).read_bytes()
                assert parse_png_dimensions(png_v2) == (1080, 1080)
                assert png_v1 != png_v2
                if out_dir:
                    (out_dir / "pilot_historical_v2.png").write_bytes(png_v2)

                # 6. Data & Sources page renders CoverageAvailabilityPanel transparently + Year filter
                page.goto(f"{base_url}/data", wait_until="networkidle")
                cov_panel = page.locator("[data-testid='coverage-availability-panel']")
                cov_panel.wait_for(state="visible", timeout=5000)
                cov_text = cov_panel.inner_text()
                assert "112 of 960 council-months" in cov_text, cov_text
                assert "Unavailable sharing months in window (106)" in cov_text, cov_text
                assert "2025" in cov_text and "Nov" in cov_text, f"Missing 2025-11 must be shown transparently: {cov_text}"
                assert "Council-level coverage (8 councils)" in cov_text, cov_text
                year_sel = page.get_by_label("Filter by sharing year")
                year_sel.select_option("2020")
                page.wait_for_selector("text=Showing 1 of 14 monthly schedule(s)")

                browser.close()
                assert not page_errors, f"Unexpected page errors: {page_errors}"
            print(
                "PILOT_SCOPE_AND_HISTORY_E2E_PASSED: Bayelsa 8-LGA rolling 10-year (120-month) scope, 5 period filters, Nominal NGN totals, coverage availability transparency, year filter, hidden out-of-scope route blocks, missing-month non-fabrication, and distinct v1 vs v2 historical metadata + 1080x1080 PNG verified"
            )
        finally:
            httpd.shutdown()
            httpd.server_close()


if __name__ == "__main__":
    import traceback

    try:
        run_checks()
        check_trailing_gap()
    except Exception as exc:  # noqa: BLE001
        traceback.print_exc(file=sys.stderr)
        print(f"PILOT_SCOPE_AND_HISTORY_E2E_FAILED: {exc}", file=sys.stderr)
        sys.exit(1)
