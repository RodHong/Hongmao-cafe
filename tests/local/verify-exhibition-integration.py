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


def capture(page, name):
    if args.screenshots:
        args.screenshots.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=args.screenshots / (name + ".png"), full_page=True, animations="disabled")


def record(dialog, key):
    row = dialog.locator(f'[data-record="{key}"]')
    if row.get_attribute("open") is None:
        row.locator("summary").click()
    return row


def close(dialog):
    dialog.get_by_role("button", name="關閉", exact=True).click()
    expect(dialog).to_be_hidden()


def role(page, name):
    picker = page.locator("#exhibition-role-picker")
    picker.locator("summary").click()
    picker.get_by_role("button", name=name, exact=True).click()


with http.server.ThreadingHTTPServer(
    ("127.0.0.1", 0), functools.partial(Quiet, directory=root)
) as server:
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_port}"
    home = base + "/exhibition.html"
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path="/usr/bin/chromium", args=[
            "--no-sandbox", "--disable-background-timer-throttling", "--disable-renderer-backgrounding",
            "--disable-backgrounding-occluded-windows"
        ])
        for w, h in [(1440, 900), (768, 1024), (390, 844), (320, 740)]:
            context = browser.new_context(viewport={"width": w, "height": h})
            blocked, errors = [], []

            def gate(route):
                if route.request.url.startswith(base + "/") and route.request.method == "GET":
                    route.continue_()
                else:
                    blocked.append(route.request.url)
                    route.abort()

            def new_page():
                page = context.new_page()
                page.on("pageerror", lambda error: errors.append(str(error)))
                page.set_default_timeout(10000)
                return page

            context.route("**/*", gate)
            guest = new_page()
            manager = new_page()
            guest.goto(home)
            assert guest.evaluate("document.documentElement.scrollWidth <= innerWidth")
            expect(guest.get_by_role("link", name="開啟駕駛艙（新分頁）")).to_have_attribute(
                "href", "https://hongmao-ai-cockpit.pages.dev/"
            )
            expect(guest.get_by_role("link", name="開啟駕駛艙（新分頁）")).to_have_attribute("rel", "noopener noreferrer")
            expect(guest.locator("#scenario-choices li")).to_have_count(4)
            if w in (1440, 390):
                capture(guest, f"hub-{w}")

            guest.get_by_role("link", name="開啟預約提醒展示").click()
            expect(guest.get_by_role("heading", name="預約提醒展示")).to_be_visible()
            guest.get_by_role("link", name="返回展覽首頁").click()
            expect(guest.get_by_role("heading", name="選擇體驗身分")).to_be_visible()

            guest.get_by_role("link", name="查看組員系統").click()
            expect(guest.locator("#manager-partners .partner-launch")).to_have_count(2)
            assert guest.evaluate("location.hash === '#manager-partners'")
            assert guest.evaluate("document.activeElement.id === 'manager-partners'")
            guest.get_by_role("link", name="返回展覽首頁").click()
            guest.get_by_role("link", name="開始店員體驗").click()
            manager.goto(home)
            manager.get_by_role("link", name="開始店長體驗").click()
            guest.evaluate("localStorage.setItem('v1-untouched','old'); localStorage.setItem('external-fixture','external');")
            initial_revenue = manager.locator('[data-kpi="revenue"] strong').text_content()
            guest_dialog = guest.locator("#module-dialog")
            manager_dialog = manager.locator("#module-dialog")
            guest.locator('#staff-tools [data-module="orders"]').click()
            order = record(guest_dialog, "O-1204-01")
            order.get_by_role("button", name="確認訂單", exact=True).click()
            expect(guest_dialog.locator("#operation-status")).to_contain_text("已確認")
            order.get_by_role("button", name="完成取貨", exact=True).click()
            expect(guest_dialog.locator("#operation-status")).to_contain_text("已取貨")
            close(guest_dialog)
            expect(manager.locator('[data-kpi="revenue"] strong')).not_to_have_text(initial_revenue)
            expect(manager.locator('[data-kpi="orders"] strong')).to_have_text("28 筆")

            guest.locator('#staff-tools [data-module="stock"]').click()
            beans = record(guest_dialog, "beans")
            beans.get_by_label("消耗量").fill("12")
            beans.get_by_role("button", name="模擬消耗").click()
            expect(guest_dialog.locator("#operation-status")).to_contain_text("已更新")
            close(guest_dialog)
            task = '[data-smart-task="stock:beans/1"]'
            expect(manager.locator(task)).to_contain_text("缺料")
            guest.locator(task).get_by_role("button", name="開始處理").click()
            expect(manager.locator(task)).to_contain_text("處理中")
            guest.locator(task).get_by_role("button", name="轉交店長").click()
            expect(manager.locator(task)).to_contain_text("已轉交店長")
            expect(guest.locator(task).get_by_role("button")).to_have_count(0)
            role(guest, "以店長身分體驗")
            expect(guest.locator("#account-role")).to_have_text("店長體驗身分")
            expect(guest.locator(task)).to_contain_text("已轉交店長")
            guest.locator(task).get_by_role("button", name="前往處理").click()
            beans = record(guest_dialog, "beans")
            beans.get_by_label("目前庫存").fill("12")
            beans.get_by_role("button", name="儲存庫存設定").click()
            expect(guest_dialog.locator("#operation-status")).to_contain_text("已儲存")
            close(guest_dialog)
            manager.locator("#smart-filter").select_option("completed")
            expect(manager.locator(task)).to_contain_text("異常已解除")
            role(guest, "以店員身分體驗")
            expect(guest.locator("#account-role")).to_have_text("店員體驗身分")

            guest.get_by_role("link", name="返回展覽首頁").click()
            guest.locator('#scenario-choices a[href$="experience=staff&scenario=staffing"]').click()
            staffing = guest.locator('[data-smart-task="staffing/1"]')
            expect(staffing).to_have_count(0)
            role(guest, "以店長身分體驗")
            expect(guest.locator("#scenario-title")).to_have_text("尖峰時段突然缺少兩名員工")
            expect(staffing).to_contain_text("2 筆缺勤班次")
            staffing.get_by_role("button", name="前往處理").click()
            record(guest_dialog, "S02").get_by_role("button", name="恢復出勤").click()
            expect(guest_dialog.locator("#operation-status")).to_contain_text("人力缺口已更新")
            close(guest_dialog)
            guest.locator("#smart-filter").select_option("completed")
            expect(staffing).to_contain_text("異常已解除")
            guest.locator("#scenario-reset").click()
            expect(guest.locator("#scenario-status")).to_contain_text("已恢復")
            guest.locator("#smart-filter").select_option("open")
            expect(staffing).to_contain_text("2 筆缺勤班次")
            expect(manager.locator('[data-kpi="revenue"] strong')).not_to_have_text(initial_revenue)

            manager.evaluate("window.confirm = () => true")
            manager.locator('#manager-tools [data-management="settings"]').click()
            manager_dialog.get_by_role("button", name="重置展示資料").click()
            expect(manager_dialog.locator("#operation-status")).to_contain_text("已恢復")
            close(manager_dialog)
            expect(manager.locator('[data-kpi="revenue"] strong')).to_have_text(initial_revenue)
            expect(staffing).to_contain_text("2 筆缺勤班次")
            assert guest.evaluate("localStorage.getItem('v1-untouched') === 'old' && localStorage.getItem('external-fixture') === 'external'")
            assert guest.evaluate("document.documentElement.scrollWidth <= innerWidth")
            assert not blocked and not errors, (blocked, errors)
            context.close()
            print(f"{w}×{h}: hub navigation, profile switching, cross-tab revenue and task handoff, staffing recovery and isolated resets passed", flush=True)
        browser.close()
