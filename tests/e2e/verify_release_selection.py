"""Regression: one selected release must drive every figure on a council profile (QA finding 1),
plus the owner-approved corrections channel (QA wire-up item). Runs against the built demo preview."""

from __future__ import annotations

import os
import subprocess
import sys
import time
import urllib.request
from playwright.sync_api import sync_playwright

BASE_URL = os.environ.get("E2E_BASE_URL", "http://127.0.0.1:4174")
BASE_PREFIX = os.environ.get("E2E_BASE_PREFIX", "").rstrip("/")
APPROVED_EMAIL = "corrections@egberi.com"
EKE = "/places/NG-BAYELSA-EKEREMOR"
V1, V2 = "₦838,500,000.00", "₦842,500,000.00"


def url(path: str) -> str:
    return f"{BASE_URL}{BASE_PREFIX}{path}"


def wait_for_server(u: str, timeout: float = 20.0) -> None:
    end = time.time() + timeout
    while time.time() < end:
        try:
            with urllib.request.urlopen(u, timeout=2) as r:
                if r.status == 200:
                    return
        except Exception:
            time.sleep(0.25)
    raise RuntimeError(f"server not ready at {u}")


def july_row(page):
    return page.locator("tbody tr", has_text="July 2026").first


def run() -> None:
    server = None
    if os.environ.get("E2E_START_SERVER", "1") == "1":
        server = subprocess.Popen(
            ["npx", "vite", "preview", "--host", "127.0.0.1", "--port", "4174", "--strictPort"],
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
        )
    try:
        wait_for_server(url("/"))
        with sync_playwright() as p:
            browser = p.chromium.launch()
            ctx = browser.new_context(viewport={"width": 1440, "height": 900}, permissions=["clipboard-read", "clipboard-write"])
            page = ctx.new_page()
            errors: list[str] = []
            page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
            page.on("pageerror", lambda e: errors.append(str(e)))

            # --- v1 pin: headline, chart/table row, drawer, share, citation, and historical metadata all agree on v1 ---
            page.goto(url(f"{EKE}?month=2026-07&v=1"), wait_until="networkidle")
            page.wait_for_selector(f"text={V1}")
            main_v1_text = page.locator("main").inner_text()
            assert "11 July 2026" in main_v1_text, f"v1 page must show v1 publish date, got: {main_v1_text[:500]}"
            assert "Initial July release" in main_v1_text, "v1 page must show v1 source title"
            assert "₦8,900,000.00" in main_v1_text, "v1 page must show v1 national reconciliation note"
            page.get_by_role("tab", name="Table").click()
            row = july_row(page)
            assert V1 in row.inner_text() and V2 not in row.inner_text(), "table row must show pinned v1"
            assert page.locator("main").inner_text().count(V2) == 0, "v2 figure must not appear while pinned to v1"
            row.get_by_role("button", name="See source").click()
            dialog = page.get_by_role("dialog")
            dialog.wait_for(state="visible")
            dialog_v1_text = dialog.inner_text()
            assert V1 in dialog_v1_text and "Version 1" in dialog_v1_text, "drawer must show v1"
            assert "11 July 2026" in dialog_v1_text, "v1 drawer must show original v1 published date"
            assert "Initial July release" in dialog_v1_text, "v1 drawer must show original v1 report title"
            assert "Initial July 2026 illustrative snapshot published prior to the 18 July 2026 statutory revision." in dialog_v1_text
            assert "Superseded historical snapshot" in dialog_v1_text
            assert "v=1" in page.url, f"See source must keep the pin, got {page.url}"
            page.keyboard.press("Escape")
            page.get_by_role("button", name="Share").first.click()
            share = page.get_by_role("dialog")
            assert V1 in share.inner_text() and "Version 1" in share.inner_text()
            share.get_by_role("button", name="Copy citation").click()
            share.get_by_text("Citation copied").wait_for(state="visible", timeout=5000)
            citation = page.evaluate("navigator.clipboard.readText()")
            assert V1 in citation and "Version 1" in citation and "v=1" in citation and "11 July 2026" in citation, citation
            page.keyboard.press("Escape")
            page.reload(wait_until="networkidle")
            page.wait_for_selector(f"text={V1}")
            assert "v=1" in page.url

            # --- explicit switch to current release (v2) must display v2's distinct metadata ---
            page.get_by_role("button", name="View current version").click()
            page.wait_for_selector(f"text={V2}")
            assert "v=" not in page.url
            main_v2_text = page.locator("main").inner_text()
            assert "18 July 2026" in main_v2_text, "v2 page must show v2 publish date"
            assert "Initial July release" not in main_v2_text, "v2 page must not show v1 source title"
            assert "₦8,900,000.00" not in main_v2_text, "v2 page must not show v1 national difference note"

            # --- v2 / unpinned agree ---
            for path in (f"{EKE}?month=2026-07&v=2", f"{EKE}?month=2026-07", EKE):
                page.goto(url(path), wait_until="networkidle")
                page.wait_for_selector(f"text={V2}")
                assert V1 not in page.locator("main").inner_text(), path
                assert "superseded citation snapshot" not in page.content(), path

            # --- March v1 (older link after a correction) ---
            page.goto(url(f"{EKE}?month=2026-03&v=1"), wait_until="networkidle")
            page.wait_for_selector("text=₦718,800,000.00")

            # --- invalid / missing requests are never silently replaced ---
            page.goto(url(f"{EKE}?month=2026-07&v=99"), wait_until="networkidle")
            alert = page.get_by_role("alert")
            alert.wait_for(state="visible")
            assert "Version 99" in alert.inner_text() and "unavailable" in alert.inner_text().lower()
            assert V1 not in page.locator("main").inner_text() and V2 not in page.locator("main").inner_text()
            page.get_by_role("link", name="Version 1").click()
            page.wait_for_selector(f"text={V1}")

            page.goto(url(f"{EKE}?month=2026-07&v=abc"), wait_until="networkidle")
            assert "not valid" in page.get_by_role("alert").inner_text()
            page.goto(url(f"{EKE}?month=2026-07&v=0"), wait_until="networkidle")
            assert "not valid" in page.get_by_role("alert").inner_text()

            page.goto(url(f"{EKE}?month=2099-01"), wait_until="networkidle")
            alert = page.get_by_role("alert")
            assert "2099-01" in alert.inner_text()
            assert "₦" not in page.locator("main").inner_text()
            page.get_by_role("link", name="View latest release").click()
            page.wait_for_selector(f"text={V2}")

            # --- corrections channel: only the approved address, with mailto ---
            page.goto(url("/understanding#contact"), wait_until="networkidle")
            link = page.locator(f'a[href^="mailto:{APPROVED_EMAIL}"]').first
            assert link.is_visible()
            page.goto(url(f"{EKE}?month=2026-07"), wait_until="networkidle")
            page.get_by_role("button", name="Report a problem").first.click()
            report = page.get_by_role("dialog")
            assert report.locator(f'a[href^="mailto:{APPROVED_EMAIL}"]').is_visible()
            others = page.locator('a[href^="mailto:"]:not([href^="mailto:%s"])' % APPROVED_EMAIL).count()
            assert others == 0, "no other mailto address may appear"

            browser.close()
            assert not errors, f"console/page errors: {errors}"
            print("RELEASE_SELECTION_E2E_PASSED")
    finally:
        if server is not None:
            server.terminate()
            server.wait(timeout=5)


if __name__ == "__main__":
    try:
        run()
    except Exception as exc:  # noqa: BLE001
        print(f"RELEASE_SELECTION_E2E_FAILED: {exc}", file=sys.stderr)
        sys.exit(1)
