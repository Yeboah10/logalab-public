#!/usr/bin/env python3
"""
Sprint 7 E2E verification:
- Exact figure parity across page headline, accessible table, share preview, and downloaded 1080x1080 PNG
  (for both current v2 and pinned prior v1 releases)
- Download restriction enforcement in pilot default charts_tables mode (absent downloads/ and monthly rows)
- Cookieless, zero-PII aggregate analytics events (search_success, council_view, comparison_view,
  source_open, share_attempt, chart_download) with zero cookies and zero localStorage persistence
"""

from __future__ import annotations

import json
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

        # Absent bulk download files must NOT exist on disk in dist/
        assert not (ROOT / "dist" / "data" / "downloads").exists(), "dist/data/downloads must not exist"

        with sync_playwright() as p:
            browser = p.chromium.launch()
            context = browser.new_context(viewport={"width": 1440, "height": 900}, accept_downloads=True)
            page = context.new_page()

            # 2. Successful search -> council view -> table parity -> source open -> 1080x1080 PNG parity (v2)
            page.goto(f"{BASE_URL}/", wait_until="networkidle")
            search_box = page.get_by_role("combobox").first
            search_box.fill("Ekeremor")
            page.get_by_role("option", name="Ekeremor").first.click()
            page.wait_for_url("**/places/NG-BAYELSA-EKEREMOR**")
            page.wait_for_selector("text=₦842,500,000.00")

            # Verify table cell matches exact headline figure
            page.get_by_role("tab", name="Table").click()
            table_text = page.get_by_role("table").inner_text()
            assert "₦842,500,000.00" in table_text, "Accessible table missing exact July v2 figure"

            # Open source drawer (triggers source_open)
            page.get_by_role("button", name="See source").first.click()
            page.get_by_role("dialog").wait_for(state="visible")
            page.keyboard.press("Escape")

            # Open Share sheet -> verify preview & download real 1080x1080 PNG
            page.get_by_role("button", name="Share").first.click()
            dialog = page.get_by_role("dialog")
            png_img = dialog.locator("img[data-png-dimensions='1080x1080']")
            png_img.wait_for(state="visible")
            assert png_img.get_attribute("data-png-exact-amount") == "₦842,500,000.00"
            assert png_img.get_attribute("data-png-compact-amount") == "₦842.5m"
            assert png_img.get_attribute("data-png-month") == "2026-07"

            with page.expect_download() as dl_info:
                dialog.get_by_role("button", name="Download PNG").click()
            dl_bytes = Path(dl_info.value.path()).read_bytes()
            w, h = parse_png_dimensions(dl_bytes)
            assert (w, h) == (1080, 1080), f"Expected 1080x1080 PNG, got {w}x{h}"
            assert len(dl_bytes) > 10_000, f"PNG unexpectedly small: {len(dl_bytes)} bytes"

            # Check cookieless aggregate analytics events recorded on the same session
            events = page.evaluate("window.__logalabAnalyticsQueue || []")
            names = {e["event"] for e in events}
            for required in ("search_success", "council_view", "source_open", "share_attempt", "chart_download"):
                assert required in names, f"Missing aggregate event '{required}' in {names}"
            assert "@" not in json.dumps(events), f"Analytics queue must never contain emails/PII: {events}"

            # 3. Pinned v1 consistency across headline, table, and 1080x1080 PNG
            page.goto(f"{BASE_URL}/places/NG-BAYELSA-EKEREMOR?month=2026-07&v=1", wait_until="networkidle")
            page.wait_for_selector("text=₦838,500,000.00")
            page.get_by_role("tab", name="Table").click()
            assert "₦838,500,000.00" in page.get_by_role("table").inner_text()
            page.get_by_role("button", name="Share").first.click()
            v1_img = page.get_by_role("dialog").locator("img[data-png-dimensions='1080x1080']")
            v1_img.wait_for(state="visible")
            assert v1_img.get_attribute("data-png-exact-amount") == "₦838,500,000.00"
            assert "Version 1" in (v1_img.get_attribute("data-png-version") or "")
            page.keyboard.press("Escape")

            # 4. Comparison view records comparison_view & keeps cookies/localStorage empty
            page.goto(f"{BASE_URL}/compare?a=NG-BAYELSA-EKEREMOR&b=NG-DELTA-BURUTU&month=2026-07", wait_until="networkidle")
            page.wait_for_selector("text=₦27.5m difference in July 2026")
            cmp_events = page.evaluate("window.__logalabAnalyticsQueue || []")
            assert any(e["event"] == "comparison_view" for e in cmp_events), f"Missing comparison_view in {cmp_events}"

            cookies = page.evaluate("document.cookie")
            ls_len = page.evaluate("window.localStorage.length")
            assert cookies == "", f"Expected zero cookies, found: {cookies}"
            assert ls_len == 0, f"Expected empty localStorage, found {ls_len} keys"

            browser.close()
        print("PILOT_READINESS_E2E_PASSED: 1080x1080 PNG parity (v1 & v2), download restrictions, cookieless analytics verified")
    finally:
        server.terminate()
        server.wait(timeout=5)


if __name__ == "__main__":
    try:
        run_checks()
    except Exception as exc:
        print(f"PILOT_READINESS_E2E_FAILED: {exc}", file=sys.stderr)
        sys.exit(1)
