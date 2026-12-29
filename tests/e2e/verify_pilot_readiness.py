#!/usr/bin/env python3
"""
Sprint 7 E2E verification:
- Exact figure parity across page headline, accessible table, share preview, and downloaded 1080x1080 PNG
  for BOTH current v2 AND pinned prior v1 releases, PLUS a long-label stress test checking clipping/overlap
- Optional PNG_E2E_OUT_DIR export so downloaded v2, v1, and long-label PNGs can be visually inspected
- Download restriction enforcement in pilot default charts_tables mode (absent downloads/ and monthly rows)
- Cookieless, zero-PII aggregate analytics events (search_success, council_view, comparison_view,
  source_open, share_attempt, chart_download) with zero cookies and zero localStorage persistence
"""

from __future__ import annotations

import json
import os
import struct
import subprocess
import sys
import time
import urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
PORT = 4175
BASE_URL = f"http://127.0.0.1:{PORT}"


def wait_for_server(url: str, timeout: float = 15.0) -> None:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=1.5) as resp:
                if resp.status == 200:
                    return
        except Exception:
            time.sleep(0.25)
    raise RuntimeError(f"Preview server did not start at {url}")


def parse_png_dimensions(png_bytes: bytes) -> tuple[int, int]:
    assert png_bytes[:8] == b"\x89PNG\r\n\x1a\n", "Downloaded file is not a valid PNG"
    assert png_bytes[12:16] == b"IHDR", "PNG missing IHDR header"
    width, height = struct.unpack(">II", png_bytes[16:24])
    return width, height


def run_checks() -> None:
    out_dir_env = os.environ.get("PNG_E2E_OUT_DIR", "").strip()
    out_dir = Path(out_dir_env) if out_dir_env else None
    if out_dir:
        out_dir.mkdir(parents=True, exist_ok=True)

    server = subprocess.Popen(
        ["npx", "vite", "preview", "--host", "127.0.0.1", "--port", str(PORT), "--strictPort"],
        cwd=str(ROOT),
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        wait_for_server(f"{BASE_URL}/")

        # 1. Static asset download restriction checks on the built HTTP server
        with urllib.request.urlopen(f"{BASE_URL}/data/index.json", timeout=5) as resp:
            idx = json.loads(resp.read().decode("utf-8"))
        assert idx["publication_mode"] == "charts_tables"
        assert idx["publication_policy"]["bulk_exports"] is False
        assert idx["checksums_path"] is None

        with urllib.request.urlopen(f"{BASE_URL}/data/months/2026-07.json", timeout=5) as resp:
            month_meta = json.loads(resp.read().decode("utf-8"))
        assert "rows" not in month_meta, "Monthly JSON must not embed complete rows array in charts_tables mode"
        assert not (ROOT / "dist" / "data" / "downloads").exists(), "dist/data/downloads must not exist"

        with sync_playwright() as p:
            browser = p.chromium.launch()
            context = browser.new_context(viewport={"width": 1440, "height": 900}, accept_downloads=True)
            page = context.new_page()

            # 2. Successful search -> council view -> table parity -> source open -> 1080x1080 PNG download (v2)
            page.goto(f"{BASE_URL}/", wait_until="networkidle")
            search_box = page.get_by_role("combobox").first
            search_box.fill("Ekeremor")
            page.get_by_role("option", name="Ekeremor").first.click()
            page.wait_for_url("**/places/NG-BAYELSA-EKEREMOR**")
            page.wait_for_selector("text=₦842,500,000.00")

            page.get_by_role("tab", name="Table").click()
            table_text = page.get_by_role("table").inner_text()
            assert "₦842,500,000.00" in table_text, "Accessible table missing exact July v2 figure"

            page.get_by_role("button", name="See source").first.click()
            page.get_by_role("dialog").wait_for(state="visible")
            page.keyboard.press("Escape")

            page.get_by_role("button", name="Share").first.click()
            dialog = page.get_by_role("dialog")
            png_v2 = dialog.locator("img[data-png-dimensions='1080x1080']")
            png_v2.wait_for(state="visible")
            assert png_v2.get_attribute("data-png-exact-amount") == "₦842,500,000.00"
            assert png_v2.get_attribute("data-png-compact-amount") == "₦842.5m"
            assert png_v2.get_attribute("data-png-month") == "2026-07"
            assert png_v2.get_attribute("data-png-published-at") == "2026-07-18"
            assert "Version 2" in (png_v2.get_attribute("data-png-version") or "")
            assert "Sample allocation schedule" in (png_v2.get_attribute("data-png-source") or "")
            assert "Initial July release" not in (png_v2.get_attribute("data-png-source") or "")
            assert png_v2.get_attribute("data-png-place") == "Ekeremor"
            assert png_v2.get_attribute("data-png-clipped") == "false"
            assert "Demo data" in (png_v2.get_attribute("data-png-demo") or "")
            assert "An allocation alone cannot establish spending" in (png_v2.get_attribute("data-png-caveat") or "")
            assert "/places/NG-BAYELSA-EKEREMOR" in (png_v2.get_attribute("data-png-url") or "")

            with page.expect_download() as dl_v2_info:
                dialog.get_by_role("button", name="Download PNG").click()
            dl_v2_bytes = Path(dl_v2_info.value.path()).read_bytes()
            assert parse_png_dimensions(dl_v2_bytes) == (1080, 1080)
            assert len(dl_v2_bytes) > 10_000
            if out_dir:
                (out_dir / "ekeremor_v2.png").write_bytes(dl_v2_bytes)

            events = page.evaluate("window.__logalabAnalyticsQueue || []")
            names = {e["event"] for e in events}
            for required in ("search_success", "council_view", "source_open", "share_attempt", "chart_download"):
                assert required in names, f"Missing aggregate event '{required}' in {names}"
            assert "@" not in json.dumps(events), f"Analytics queue must never contain emails/PII: {events}"

            # 3. Pinned v1 consistency across headline, table, and DOWNLOADED 1080x1080 PNG
            page.goto(f"{BASE_URL}/places/NG-BAYELSA-EKEREMOR?month=2026-07&v=1", wait_until="networkidle")
            page.wait_for_selector("text=₦838,500,000.00")
            page.get_by_role("tab", name="Table").click()
            assert "₦838,500,000.00" in page.get_by_role("table").inner_text()
            page.get_by_role("button", name="Share").first.click()
            v1_dialog = page.get_by_role("dialog")
            v1_img = v1_dialog.locator("img[data-png-dimensions='1080x1080']")
            v1_img.wait_for(state="visible")
            assert v1_img.get_attribute("data-png-exact-amount") == "₦838,500,000.00"
            assert v1_img.get_attribute("data-png-compact-amount") == "₦838.5m"
            assert v1_img.get_attribute("data-png-published-at") == "2026-07-11"
            assert "Version 1" in (v1_img.get_attribute("data-png-version") or "")
            assert "Initial July release" in (v1_img.get_attribute("data-png-source") or "")
            assert v1_img.get_attribute("data-png-clipped") == "false"
            assert "v=1" in (v1_img.get_attribute("data-png-url") or "")

            with page.expect_download() as dl_v1_info:
                v1_dialog.get_by_role("button", name="Download PNG").click()
            dl_v1_bytes = Path(dl_v1_info.value.path()).read_bytes()
            assert parse_png_dimensions(dl_v1_bytes) == (1080, 1080)
            assert len(dl_v1_bytes) > 10_000
            assert dl_v1_bytes != dl_v2_bytes, "v1 and v2 PNG outputs must differ"
            if out_dir:
                (out_dir / "ekeremor_v1.png").write_bytes(dl_v1_bytes)
            page.keyboard.press("Escape")

            # 4. Long-label stress test (synthetic long council name, source trail, ZIP member, and pinned URL)
            long_page = context.new_page()

            def fulfill_long_label(route):
                resp = route.fetch()
                payload = json.loads(resp.text())
                payload["canonical_council_name"] = "Southern Ijaw-Yenagoa Consolidated Local Government Area (Long-Label Stress Test)"
                for rec in payload.get("records", []):
                    rec["source"]["issuing_body"] = "Federation Account Allocation Committee / National Bureau of Statistics (Synthetic)"
                    rec["source"]["report_title"] = "June 2026 Revenue Shared in July 2026 — Detailed 774 Local Government Council Disbursement Schedule"
                    rec["source"]["zip_member"] = "FAAC_June_2026_Shared_July_2026_All_774_LGCs_Disbursement.xlsx"
                for vers in payload.get("pinned_versions", {}).values():
                    for rec in vers:
                        rec["source"]["issuing_body"] = "Federation Account Allocation Committee / National Bureau of Statistics (Synthetic)"
                        rec["source"]["report_title"] = "June 2026 Revenue Shared in July 2026 — Detailed 774 Local Government Council Disbursement Schedule"
                        rec["source"]["zip_member"] = "FAAC_June_2026_Shared_July_2026_All_774_LGCs_Disbursement.xlsx"
                route.fulfill(response=resp, body=json.dumps(payload), headers={**resp.headers, "content-type": "application/json"})

            long_page.route("**/data/places/NG-BAYELSA-EKEREMOR.json", fulfill_long_label)
            long_page.goto(f"{BASE_URL}/places/NG-BAYELSA-EKEREMOR?month=2026-07&v=1", wait_until="networkidle")
            long_page.wait_for_selector("text=Southern Ijaw-Yenagoa Consolidated Local Government Area")
            long_page.get_by_role("button", name="Share").first.click()
            long_dialog = long_page.get_by_role("dialog")
            long_img = long_dialog.locator("img[data-png-dimensions='1080x1080']")
            long_img.wait_for(state="visible")
            assert long_img.get_attribute("data-png-clipped") == "false", "Long-label PNG reported text clipping or overlap"
            assert "Southern Ijaw-Yenagoa" in (long_img.get_attribute("data-png-place") or "")
            assert "FAAC_June_2026_Shared_July_2026" in (long_img.get_attribute("data-png-source") or "")

            with long_page.expect_download() as dl_long_info:
                long_dialog.get_by_role("button", name="Download PNG").click()
            dl_long_bytes = Path(dl_long_info.value.path()).read_bytes()
            assert parse_png_dimensions(dl_long_bytes) == (1080, 1080)
            assert len(dl_long_bytes) > 10_000
            if out_dir:
                (out_dir / "long_label_v1.png").write_bytes(dl_long_bytes)
            long_page.close()

            # 5. Comparison view records comparison_view & keeps cookies/localStorage empty
            page.goto(f"{BASE_URL}/compare?a=NG-BAYELSA-EKEREMOR&b=NG-DELTA-BURUTU&month=2026-07", wait_until="networkidle")
            page.wait_for_selector("text=₦27.5m difference in July 2026")
            cmp_events = page.evaluate("window.__logalabAnalyticsQueue || []")
            assert any(e["event"] == "comparison_view" for e in cmp_events), f"Missing comparison_view in {cmp_events}"

            cookies = page.evaluate("document.cookie")
            ls_len = page.evaluate("window.localStorage.length")
            assert cookies == "", f"Expected zero cookies, found: {cookies}"
            assert ls_len == 0, f"Expected empty localStorage, found {ls_len} keys"

            browser.close()
        print("PILOT_READINESS_E2E_PASSED: 1080x1080 PNG parity (v1, v2 & long-label), zero clipping, download restrictions, cookieless analytics verified")
    finally:
        server.terminate()
        server.wait(timeout=5)


if __name__ == "__main__":
    try:
        run_checks()
    except Exception as exc:
        print(f"PILOT_READINESS_E2E_FAILED: {exc}", file=sys.stderr)
        sys.exit(1)
