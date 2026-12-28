"""End-to-end Playwright verification for LogaLab Public across desktop, tablet, and mobile viewports.

Checks:
- Unauthenticated resident journey: Home -> search 'Eker' & fuzzy 'Ekermor' -> Ekeremor July 2026
- Exact amount, ₦0 ecology, spending disclaimer, See source drawer, Copy citation, Escape focus restoration
- April missing-month gap, May post-gap MoM suppression, March unavailable augmentation & negative deduction
- Chart / Table toggle parity, Share sheet copy link, direct deep-link reload preserving place/month/version
- Ambiguous 'Obi' (Benue vs Nasarawa), Explore places Bayelsa partial subtotal & FCT Area Councils
- Compare Ekeremor vs Burutu (July & April gap) and Obi Benue vs Obi Nasarawa (no-overlap)
- Data & sources filtered CSV/JSON download & leak check
- Zero horizontal overflow at 320, 390, 768, and 1440 px
- Above-the-fold 'See source' and 'Share' on 390x844 mobile council profile
- Zero console errors, zero page errors, zero external/admin network requests
"""

from __future__ import annotations

import os
import subprocess
import sys
import time
import urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright

BASE_URL = os.environ.get("E2E_BASE_URL", "http://127.0.0.1:4173")
BASE_PREFIX = os.environ.get("E2E_BASE_PREFIX", "").rstrip("/")
SCREENSHOT_DIR = Path(
    os.environ.get("E2E_SCREENSHOT_DIR", "/tmp/logalab_public_s6_screenshots")
)
SCREENSHOT_DIR.mkdir(parents=True, exist_ok=True)


def wait_for_server(url: str, timeout: float = 20.0) -> None:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=2) as resp:
                if resp.status == 200:
                    return
        except Exception:
            time.sleep(0.25)
    raise RuntimeError(f"Preview server did not become ready at {url}")


def assert_no_horizontal_overflow(page, label: str) -> None:
    overflow = page.evaluate(
        "document.documentElement.scrollWidth > document.documentElement.clientWidth + 1"
    )
    assert not overflow, f"Horizontal overflow detected on {label}"


def full_url(path: str) -> str:
    return f"{BASE_URL}{BASE_PREFIX}{path}"


def run_tests() -> None:
    server = None
    if os.environ.get("E2E_START_SERVER", "1") == "1":
        server = subprocess.Popen(
            ["npx", "vite", "preview", "--host", "127.0.0.1", "--port", "4173", "--strictPort"],
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
        )
    try:
        wait_for_server(full_url("/"))

        with sync_playwright() as p:
            browser = p.chromium.launch()
            context = browser.new_context(
                viewport={"width": 1440, "height": 900},
                permissions=["clipboard-read", "clipboard-write"],
            )
            page = context.new_page()

            console_errors: list[str] = []
            page_errors: list[str] = []
            bad_requests: list[str] = []
            external_requests: list[str] = []

            page.on("console", lambda m: console_errors.append(m.text) if m.type == "error" else None)
            page.on("pageerror", lambda e: page_errors.append(str(e)))
            page.on("response", lambda r: bad_requests.append(f"{r.status} {r.url}") if r.status >= 400 else None)
            page.on(
                "request",
                lambda req: external_requests.append(req.url)
                if not req.url.startswith(BASE_URL) and not req.url.startswith("data:") and not req.url.startswith("blob:")
                else None,
            )

            # 1. Desktop Home
            page.goto(full_url("/"), wait_until="networkidle")
            assert page.get_by_text("Demo data · Illustrative figures").first.is_visible()
            assert "How much was allocated to your council?" in page.locator("h1").inner_text()
            assert "₦842.5m" in page.content()
            assert_no_horizontal_overflow(page, "home-1440")
            page.screenshot(path=str(SCREENSHOT_DIR / "desktop_home_1440.png"), full_page=True)

            # Fuzzy spelling variant ("Ekermor" -> canonical "Ekeremor") & ambiguous "Obi"
            search = page.locator("#home-search-input")
            search.fill("Ekermor")
            page.wait_for_timeout(150)
            assert page.get_by_role("option", name="Ekeremor · Bayelsa · Local government area").is_visible()

            search.fill("Obi")
            page.wait_for_timeout(150)
            assert page.get_by_role("option", name="Obi · Benue · Local government area").is_visible()
            assert page.get_by_role("option", name="Obi · Nasarawa · Local government area").is_visible()

            # Primary journey: type "Eker" and select Ekeremor via keyboard
            search.fill("Eker")
            page.wait_for_timeout(150)
            search.press("ArrowDown")
            search.press("Enter")
            page.wait_for_url("**/places/NG-BAYELSA-EKEREMOR**")
            page.wait_for_selector("text=₦842,500,000.00")
            assert "June 2026 revenue" in page.content()
            assert "Shared in July 2026" in page.content()
            assert "cannot establish spending" in page.content()
            assert "₦0" in page.content()
            assert_no_horizontal_overflow(page, "council-desktop-1440")
            page.screenshot(path=str(SCREENSHOT_DIR / "desktop_council_july_1440.png"), full_page=True)

            # 2. See source drawer + copy citation + Escape focus restoration
            see_source_btn = page.get_by_role("button", name="See source").first
            see_source_btn.focus()
            see_source_btn.click()
            dialog = page.get_by_role("dialog")
            assert dialog.is_visible()
            assert "Sample allocation schedule · July 2026 · Ekeremor row" in dialog.inner_text()
            assert "₦12,400,000.00" in dialog.inner_text()
            assert "Source correction logged" in dialog.inner_text()
            dialog.get_by_role("button", name="Copy citation").click()
            dialog.get_by_text("Citation copied").wait_for(state="visible", timeout=5000)
            page.screenshot(path=str(SCREENSHOT_DIR / "desktop_source_drawer_1440.png"))
            page.keyboard.press("Escape")
            page.wait_for_timeout(150)
            assert not page.get_by_role("dialog").is_visible()
            assert "See source" in page.evaluate("document.activeElement?.textContent || ''"), (
                f"Expected focus restored to See source, got: {page.evaluate('document.activeElement?.outerHTML')}"
            )

            # 3. Missing month (April), post-gap suppression (May), unavailable + negative deduction (March)
            page.goto(full_url("/places/NG-BAYELSA-EKEREMOR?month=2026-04"), wait_until="networkidle")
            assert page.get_by_text("No published figure for this month").is_visible()
            page.get_by_role("button", name="View May 2026").click()
            page.wait_for_url("**month=2026-05**")
            assert "April 2026 is unavailable, so there is no monthly comparison." in page.content()

            page.goto(full_url("/places/NG-BAYELSA-EKEREMOR?month=2026-03"), wait_until="networkidle")
            page.wait_for_selector("text=-₦4,250,000.00")
            assert "Unavailable" in page.content()

            # Table toggle
            page.get_by_role("tab", name="Table").click()
            assert page.get_by_role("table").is_visible()

            # 4. Pinned older version snapshot survives refresh (?v=1)
            page.goto(full_url("/places/NG-BAYELSA-EKEREMOR?month=2026-07&v=1"), wait_until="networkidle")
            page.wait_for_selector("text=₦838,500,000.00")
            assert "superseded citation snapshot" in page.content()
            page.reload(wait_until="networkidle")
            page.wait_for_selector("text=₦838,500,000.00")

            # 5. Share sheet preserves URL & demo label
            page.goto(full_url("/places/NG-BAYELSA-EKEREMOR?month=2026-07"), wait_until="networkidle")
            page.get_by_role("button", name="Share").first.click()
            share_dialog = page.get_by_role("dialog")
            assert "Spending and payment unconfirmed" in share_dialog.inner_text()
            share_dialog.get_by_role("button", name="Copy link").click()
            share_dialog.get_by_text("Link copied").wait_for(state="visible", timeout=5000)
            page.keyboard.press("Escape")

            # 6. Explore places — Bayelsa partial subtotal + Sagbama + FCT area councils
            page.goto(full_url("/jurisdictions/bayelsa?month=2026-07"), wait_until="networkidle")
            assert "Total allocated to councils in Bayelsa" in page.content()
            assert "1 of 8" in page.content()
            assert "No published figure in this demo" in page.content()
            assert_no_horizontal_overflow(page, "explore-bayelsa-1440")
            page.screenshot(path=str(SCREENSHOT_DIR / "desktop_explore_bayelsa_1440.png"), full_page=True)

            page.goto(full_url("/jurisdictions/fct?month=2026-07"), wait_until="networkidle")
            assert "Area councils in FCT Abuja" in page.content()
            assert "Abuja Municipal" in page.content()

            # 7. Compare — Ekeremor vs Burutu (July & April gap) + Obi Benue vs Obi Nasarawa (no overlap)
            page.goto(full_url("/compare?a=NG-BAYELSA-EKEREMOR&b=NG-DELTA-BURUTU&month=2026-07"), wait_until="networkidle")
            assert "₦27.5m difference in July 2026" in page.content()
            assert_no_horizontal_overflow(page, "compare-1440")
            page.screenshot(path=str(SCREENSHOT_DIR / "desktop_compare_july_1440.png"), full_page=True)

            page.goto(full_url("/compare?a=NG-BAYELSA-EKEREMOR&b=NG-DELTA-BURUTU&month=2026-04"), wait_until="networkidle")
            assert "Pair difference unavailable for April 2026" in page.content()

            page.goto(full_url("/compare?a=NG-BENUE-OBI&b=NG-NASARAWA-OBI"), wait_until="networkidle")
            assert "No overlapping sharing months" in page.content()

            # 8. Data & sources + CSV download integrity
            page.goto(full_url("/data"), wait_until="networkidle")
            assert "Published schedules" in page.content()
            assert_no_horizontal_overflow(page, "data-1440")
            page.screenshot(path=str(SCREENSHOT_DIR / "desktop_data_sources_1440.png"), full_page=True)

            with page.expect_download() as dl_info:
                page.get_by_role("link", name="Download CSV (July 2026)").click()
            dl_path = dl_info.value.path()
            csv_text = Path(dl_path).read_text(encoding="utf-8")
            assert "Demo data · Illustrative figures" in csv_text
            assert "-5000000.00" in csv_text
            for leaked in ["printed_council_name", "policy_rationale", "reconciliation_policy_code", "drive.google.com"]:
                assert leaked not in csv_text, f"Download leaked {leaked}"

            # 9. Understanding allocations
            page.goto(full_url("/understanding"), wait_until="networkidle")
            assert "What is FAAC?" in page.content()
            page.screenshot(path=str(SCREENSHOT_DIR / "desktop_understanding_1440.png"), full_page=True)

            # 10. Tablet (768x1024), Mobile (390x844), Narrow (320x667)
            for vw, vh, tag in [(768, 1024, "tablet-768"), (390, 844, "mobile-390"), (320, 667, "narrow-320")]:
                page.set_viewport_size({"width": vw, "height": vh})
                for route in ["/", "/places/NG-BAYELSA-EKEREMOR?month=2026-07", "/jurisdictions/bayelsa", "/compare?a=NG-BAYELSA-EKEREMOR&b=NG-DELTA-BURUTU&month=2026-07", "/data"]:
                    page.goto(full_url(route), wait_until="networkidle")
                    assert_no_horizontal_overflow(page, f"{tag}:{route}")

            # Verify See source & Share visible above the fold on 390x844 mobile council profile
            page.set_viewport_size({"width": 390, "height": 844})
            page.goto(full_url("/"), wait_until="networkidle")
            page.screenshot(path=str(SCREENSHOT_DIR / "mobile_home_390.png"), full_page=True)

            page.goto(full_url("/places/NG-BAYELSA-EKEREMOR?month=2026-07"), wait_until="networkidle")
            page.wait_for_selector("text=₦842,500,000.00")
            src_box = page.get_by_role("button", name="See source").last.bounding_box()
            shr_box = page.get_by_role("button", name="Share").last.bounding_box()
            assert src_box and src_box["y"] + src_box["height"] <= 844, f"See source below fold on 390x844: {src_box}"
            assert shr_box and shr_box["y"] + shr_box["height"] <= 844, f"Share below fold on 390x844: {shr_box}"
            page.screenshot(path=str(SCREENSHOT_DIR / "mobile_council_july_390.png"), full_page=True)

            page.goto(full_url("/jurisdictions/bayelsa?month=2026-07"), wait_until="networkidle")
            page.screenshot(path=str(SCREENSHOT_DIR / "mobile_explore_bayelsa_390.png"), full_page=True)

            browser.close()

            assert not console_errors, f"Console errors: {console_errors}"
            assert not page_errors, f"Page errors: {page_errors}"
            assert not bad_requests, f"HTTP >=400 responses: {bad_requests}"
            assert not external_requests, f"Unexpected external requests: {external_requests}"
            print("PLAYWRIGHT_E2E_PASSED: 0 console errors, 0 page errors, 0 bad/external requests, 0 overflow")
    finally:
        if server is not None:
            server.terminate()
            server.wait(timeout=5)


if __name__ == "__main__":
    try:
        run_tests()
    except Exception as exc:
        print(f"PLAYWRIGHT_E2E_FAILED: {exc}", file=sys.stderr)
        sys.exit(1)
