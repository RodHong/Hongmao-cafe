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


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


with http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=root)) as server:
    threading.Thread(target=server.serve_forever, daemon=True).start()
    origin = f"http://127.0.0.1:{server.server_port}"
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path="/usr/bin/chromium", args=["--no-sandbox"])
        for width, height in [(1440, 900), (390, 844), (320, 740)]:
            context = browser.new_context(viewport={"width": width, "height": height})
            page = context.new_page()
            blocked, errors = [], []
            page.on("pageerror", lambda error: errors.append(str(error)))

            def gate(route):
                if route.request.url.startswith(origin + "/") and route.request.method == "GET":
                    route.continue_()
                else:
                    blocked.append(route.request.url)
                    route.abort()

            context.route("**/*", gate)
            page.goto(origin + "/staff.html?experience=staff&scenario=staffing")
            expect(page.locator("#smart-task-list")).not_to_contain_text("尖峰時段人力不足")
            expect(page.locator("#smart-task-list")).not_to_contain_text("保養到期待追蹤")
            assert page.evaluate("localStorage.getItem(demoKey) === null")
            page.goto(origin + "/staff.html?experience=manager&scenario=decision")
            center = page.locator("#smart-tasks")
            filters = page.locator("#smart-filter")
            task = lambda key: center.locator(f'[data-smart-task="{key}/1"]')
            dialog = page.locator("#module-dialog")
            page.get_by_role("link", name="智慧任務", exact=False).filter(has=page.locator("#smart-open-count")).click()
            expect(task("staffing")).to_contain_text("2 筆缺勤班次")
            expect(task("staffing")).to_contain_text("店長負責")
            expect(task("stock:beans")).to_contain_text("缺料")
            expect(task("stock:filters")).to_contain_text("低於安全庫存")
            expect(task("orders")).to_contain_text("9 筆")
            expect(task("messages")).to_contain_text("5 則")
            expect(task("repairs")).to_contain_text("維修")
            expect(task("maintenance")).to_contain_text("保養到期")
            expect(task("bookings")).to_contain_text("3 筆")
            if args.screenshots and width == 1440:
                args.screenshots.mkdir(parents=True, exist_ok=True)
                center.screenshot(path=args.screenshots / "manager-1440.png", animations="disabled")

            page.locator('[data-view="staff"]').click()
            expect(task("staffing")).to_have_count(0)
            expect(page.locator("#smart-to-ai")).to_be_hidden()
            task("stock:beans").get_by_role("button", name="開始處理").click()
            expect(task("stock:beans")).to_contain_text("處理中")
            task("stock:beans").get_by_role("button", name="前往處理").click()
            expect(dialog.locator("#module-title")).to_have_text("庫存查詢與異常提醒")
            beans = dialog.locator('[data-record="beans"]')
            beans.locator("summary").click()
            beans.get_by_role("button", name="回報庫存異常").click()
            expect(dialog.locator("#operation-status")).to_contain_text("已儲存")
            page.locator("#module-close").click()
            task("stock:beans").get_by_role("button", name="轉交店長").click()
            expect(task("stock:beans")).to_contain_text("已轉交店長")
            expect(task("stock:beans").get_by_role("button")).to_have_count(0)
            if args.screenshots and width == 390:
                center.screenshot(path=args.screenshots / "staff-390.png", animations="disabled")
            page.locator('[data-view="manager"]').click()
            expect(task("stock:beans")).to_contain_text("店長負責")
            task("stock:beans").get_by_role("button", name="開始處理").click()
            task("stock:beans").get_by_role("button", name="標記完成").click()
            filters.select_option("completed")
            expect(task("stock:beans")).to_contain_text("異常仍存在")
            filters.select_option("open")
            expect(task("stock:beans")).to_have_count(0)

            task("staffing").get_by_role("button", name="前往處理").click()
            shift = dialog.locator('[data-record="S02"]')
            shift.locator("summary").click()
            shift.get_by_role("button", name="恢復出勤").click()
            expect(dialog.locator("#operation-status")).to_contain_text("人力缺口已更新")
            page.locator("#module-close").click()
            filters.select_option("completed")
            expect(task("staffing")).to_contain_text("異常已解除")
            expect(page.locator('[data-smart-task^="staffing/"]')).to_have_count(1)

            page.evaluate("window.confirm = () => true")
            page.locator("#scenario-reset").click()
            expect(page.locator("#scenario-status")).to_contain_text("已恢復")
            filters.select_option("open")
            expect(task("staffing")).to_contain_text("2 筆缺勤班次")
            expect(task("stock:beans")).to_contain_text("店員負責")
            assert page.evaluate("localStorage.getItem(demoKey) === null")

            # Same-origin free-experience tabs share progress, independent of the scenario.
            staff = context.new_page()
            manager = context.new_page()
            staff.goto(origin + "/staff.html?experience=staff")
            manager.goto(origin + "/staff.html?experience=manager")
            staff.locator('[data-smart-task="orders/1"]').get_by_role("button", name="開始處理").click()
            expect(manager.locator('[data-smart-task="orders/1"]')).to_contain_text("處理中")
            assert manager.evaluate("demoStore.readWithMetadata().updatedAt === null")
            assert page.evaluate("demoStore.scenario().id") == "decision"
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
            assert not errors and not blocked, (errors, blocked)
            context.close()
            print(f"{width}×{height}: native roles, inventory, staffing recovery, handoff, dedupe, reset, cross-tab progress and isolation passed")
        browser.close()
    server.shutdown()
