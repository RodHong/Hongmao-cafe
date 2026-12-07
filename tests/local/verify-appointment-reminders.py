import argparse
import functools
import http.server
import threading
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument("--screenshots", type=Path)
args = parser.parse_args()
root = Path(__file__).resolve().parents[2]


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


with http.server.ThreadingHTTPServer(
    ("127.0.0.1", 0), functools.partial(QuietHandler, directory=root)
) as server:
    threading.Thread(target=server.serve_forever, daemon=True).start()
    origin = f"http://127.0.0.1:{server.server_port}"
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path="/usr/bin/chromium", args=["--no-sandbox"])
        for width, height in [(1440, 900), (390, 844), (320, 740)]:
            page = browser.new_page(viewport={"width": width, "height": height})
            blocked, errors = [], []
            page.on("pageerror", lambda error: errors.append(str(error)))

            def guard(route):
                if route.request.method == "GET" and route.request.url.startswith(origin + "/"):
                    route.continue_()
                else:
                    blocked.append(route.request.url)
                    route.abort()

            page.route("**/*", guard)
            page.goto(origin + "/appointment-reminders.html")
            expect(page.locator("#appointment-status")).to_have_text("待確認")
            expect(page.locator("#consent-line")).not_to_be_checked()
            expect(page.locator("#consent-email")).to_be_disabled()
            page.locator("#consent-line").check()
            page.locator("#consent-email").check()
            page.locator("#confirm").click()
            expect(page.locator("#appointment-status")).to_have_text("已確認")
            expect(page.locator("#history-list")).to_contain_text("展示收件者 L01")
            expect(page.locator("#history-list > li")).to_have_count(3)
            page.locator("#tick").click()
            expect(page.locator("#demo-status")).to_have_text("本輪沒有可發送的通知。")
            page.locator("#go-24").click()
            expect(page.locator("#history-list > li").filter(has_text="預約前 24 小時")).to_contain_text("替身已受理")
            page.locator("#go-1").click()
            expect(page.locator("#history-list > li").filter(has_text="預約前 1 小時")).to_contain_text("替身已受理")
            if args.screenshots and width in (1440, 390):
                args.screenshots.mkdir(parents=True, exist_ok=True)
                page.screenshot(path=args.screenshots / f"reminders-{width}.png", full_page=True)
            page.locator("#line-mode").select_option("unavailable")
            page.locator("#reschedule").click()
            edited = page.locator("#history-list > li").filter(has_text="改期確認")
            expect(edited).to_contain_text("LINE · 展示收件者 L01 · 確定失敗")
            expect(edited).to_contain_text("Email · 展示備援 E01 · 替身已受理")
            expect(page.locator("#message-preview")).to_contain_text("已確認改期")
            page.locator("#withdraw").click()
            expect(page.locator("#consent-line")).not_to_be_checked()
            expect(page.locator("#consent-email")).not_to_be_checked()
            page.locator("#cancel").click()
            expect(page.locator("#appointment-status")).to_have_text("已取消")
            expect(page.locator("#history-list > li").filter(has_text="取消確認")).to_contain_text("沒有 LINE 通知同意")
            page.locator("#reset-demo").click()
            expect(page.locator("#history-list > li")).to_have_count(0)
            expect(page.locator("#appointment-status")).to_have_text("待確認")
            assert page.evaluate("document.documentElement.scrollWidth === innerWidth")
            assert page.evaluate("localStorage.length === 0 && sessionStorage.length === 0")
            assert not errors and not blocked, (errors, blocked)
            page.close()
            print(f"{width}×{height}: consent, confirmation, reminders, dedupe, Email fallback, withdrawal, cancellation, reset and isolated requests passed")
        browser.close()
    server.shutdown()
