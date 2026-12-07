"""Offline Chromium regression for built V3 showcase bundles."""
import argparse
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


parser = argparse.ArgumentParser()
parser.add_argument("site", type=Path)
parser.add_argument("live_fixture", type=Path)
args = parser.parse_args()
origin = "https://hongmao-v2-exhibition.pages.dev"
dimensions = [(1440, 900), (1024, 768), (390, 844), (320, 740)]


def mount(context, root, model=None):
    def handle(route):
        url = urlsplit(route.request.url)
        if url.hostname == "hongmao-v2-exhibition.pages.dev":
            relative = url.path.lstrip("/") or "index.html"
            path = root / relative
            if path.is_file():
                route.fulfill(path=path)
                return
        elif model and url.hostname == "fmaucoicgolaiwojdiiz.supabase.co":
            model(route, url)
            return
        route.abort()

    context.route("**/*", handle)


def fits(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")


def check_workbench(browser, width, height):
    context = browser.new_context(viewport={"width": width, "height": height})
    mount(context, args.site)
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(origin)
    assert page.locator('img.experience-qr').count() == 3
    expect(page.locator('img.exhibition-mascot')).to_be_visible()
    page.get_by_role("link", name="開始店員體驗").click()
    expect(page.locator("#view-title")).to_have_text("店員工作台")
    expect(page.locator("#workbench-personal")).to_be_visible()
    expect(page.get_by_text("今日已取貨營收")).to_be_hidden()
    assert page.locator("#login-form, #logout, #workbench-cockpit").count() == 0
    assert page.locator("#v3-task-preview li").count() <= 3
    page.get_by_role("link", name="個人薪資明細").click()
    expect(page.get_by_text("展示時薪", exact=False)).to_be_visible()
    page.goto(origin + "/workbench.html?experience=staff#leave")
    page.get_by_label("休假日期").fill("2026-12-14")
    page.get_by_label("休假說明").fill("休假展示")
    page.get_by_role("button", name="送出展示申請").click()
    expect(page.get_by_text("已送出本機展示申請。")).to_be_visible()
    page.locator('[data-view="manager"]').click()
    expect(page.locator("#view-title")).to_have_text("店長管理中心")
    expect(page.locator("#workbench-revenue")).to_have_text("$8,080")
    expect(page.get_by_text("待確認休假｜2026-12-14 · 休假展示")).to_be_visible()
    expect(page.locator("#manager-trend-panel")).to_be_visible()
    with page.expect_download() as download:
        page.locator('[data-snapshot-export="manager"]').click()
    assert download.value.suggested_filename.endswith("-free.json")
    page.locator("#v3-assistant-launch").click()
    expect(page.locator("#v3-assistant")).to_be_visible()
    expect(page.locator("#v3-ai-send")).to_be_disabled()
    fits(page)
    if width >= 721:
        assert page.locator(".workspace").bounding_box()["width"] <= page.locator("#v3-assistant").bounding_box()["x"] + 1
    else:
        assert page.locator(".workspace").evaluate("el => el.inert")
    page.keyboard.press("Escape")
    expect(page.locator("#v3-assistant")).to_be_hidden()
    expect(page.locator("#v3-assistant-launch")).to_be_focused()
    page.goto(origin + "/workbench.html?experience=manager#scenarios")
    for scenario in page.locator("[data-workbench-scenario]").all():
        scenario.click()
        expect(page.locator("#scenario-panel")).to_be_visible()
        page.locator("#scenario-reset").click()
        expect(page.locator("#scenario-status")).to_contain_text("已恢復")
        page.locator("#workbench-free").click()
        expect(page.locator("#scenario-panel")).to_be_hidden()
    page.goto(origin + "/workbench.html?experience=staff#staff-tools")
    page.locator('#staff-tools [data-module="service"]').click()
    frame = page.frame_locator("#service-preview")
    expect(frame.locator("#login, #logout")).to_have_count(0)
    for tab in ("#bookingTab", "#careTab", "#repairTab"):
        frame.locator(tab).click()
        expect(frame.locator("#records")).to_be_visible()
    page.locator("#module-close").click()
    page.goto(origin + "/public-ai.html")
    assert page.locator("#public-ai-title").bounding_box()["width"] > 100
    fits(page)
    assert not errors, errors
    context.close()
    print(f"{width}×{height}: 角色、任務、休假、薪資、情境、售後、AI 介面與版面通過")


def check_model_fixture(browser):
    requests = []

    def fixture(route, url):
        headers = {"Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "POST, OPTIONS",
                   "Access-Control-Allow-Headers": "content-type, x-hongmao-demo-token"}
        if route.request.method == "OPTIONS":
            route.fulfill(status=204, headers=headers)
            return
        if url.path.endswith("/public-access"):
            route.fulfill(json={"token": "a" * 64}, headers=headers)
            return
        assert url.path.endswith("/public-model")
        body = route.request.post_data_json
        assert body["scenarioId"] == "staffing"
        requests.append(body)
        if len(requests) == 3:
            route.fulfill(status=503, json={"error": {"code": "MODEL_UNAVAILABLE"}}, headers=headers)
            return
        route.fulfill(json={"schemaVersion": 1, "requestId": body["requestId"],
                            "mode": "gemini-test" if len(requests) == 1 else "groq-test",
                            "result": {"answer": "瀏覽器替身回應", "recommendations": ["替身建議"]}}, headers=headers)

    context = browser.new_context(viewport={"width": 1440, "height": 900})
    mount(context, args.live_fixture, fixture)
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(origin + "/workbench.html?experience=staff")
    page.locator("#v3-assistant-launch").click()
    for question in ("尖峰如何分工？", "再多說一點", "測試錯誤"):
        page.locator("#v3-ai-question").fill(question)
        page.locator("#v3-ai-send").click()
        expect(page.locator("#v3-ai-send")).to_be_enabled()
    expect(page.locator("#v3-conversation")).to_contain_text("Gemini")
    expect(page.locator("#v3-conversation")).to_contain_text("Groq")
    expect(page.locator("#v3-conversation")).to_contain_text("未附知識檢索來源")
    expect(page.locator("#v3-ai-feedback")).to_contain_text("無法取得")
    assert "前一問：尖峰如何分工？" in requests[1]["question"]
    page.get_by_role("button", name="加入任務").last.click()
    expect(page.get_by_role("button", name="已加入任務")).to_be_disabled()
    page.locator("#v3-assistant-close").click()
    page.locator('[data-route="smart-tasks"]').click()
    expect(page.locator("#smart-task-list")).to_contain_text("跟進 AI 營運建議")
    page.locator('[data-view="manager"]').click()
    expect(page.locator("#v3-ai-records li")).to_have_count(2)
    page.locator('[data-route="scenarios"]').click()
    page.locator("[data-workbench-scenario]").first.click()
    page.locator("#v3-assistant-launch").click()
    expect(page.locator("#v3-conversation")).to_be_empty()
    assert not errors, errors
    context.close()
    print("AI 替身：問答、追問、模型標示、錯誤、無來源、加入任務及情境隔離通過")


with sync_playwright() as playwright:
    import shutil

    browser = playwright.chromium.launch(executable_path=shutil.which("chromium"), args=["--no-sandbox"])
    for dimensions_pair in dimensions:
        check_workbench(browser, *dimensions_pair)
    check_model_fixture(browser)
