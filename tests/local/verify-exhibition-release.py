"""Exercise the actual static build outputs; external routes are intercepted."""
import json
import mimetypes
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[2]
SHOW = "https://exhibition.example.test"
COCKPIT = "https://hongmao-ai-cockpit.pages.dev"
PROJECT = "https://fmaucoicgolaiwojdiiz.supabase.co"

with TemporaryDirectory() as tmp, sync_playwright() as p:
    out = Path(tmp)
    exhibition, cockpit = out / "exhibition", out / "cockpit"
    for script, target in [("build-exhibition.mjs", exhibition), ("build-ai-cockpit.mjs", cockpit)]:
        subprocess.run(["node", str(ROOT / "scripts" / script), str(target)], check=True)
    assert {entry.name for entry in exhibition.iterdir()} == {
        "index.html", "exhibition.html", "staff.html", "appointment-reminders.html",
        "service.html", "404.html", "assets", "_headers",
    }
    assert {entry.name for entry in cockpit.iterdir()} == {"index.html", "assets", "_headers"}
    config_file = cockpit / "assets/ai-cockpit-config.js"
    config = config_file.read_text()
    assert COCKPIT in config and "publishableKey: ''" in config and "exhibitionHome: ''" in config
    assert "/webhook/service-data" not in (exhibition / "service.html").read_text()
    assert "frame-ancestors https://hongmao-v2-exhibition.pages.dev" in (cockpit / "_headers").read_text()
    assert "Cache-Control: no-store" in (cockpit / "_headers").read_text()

    browser = p.chromium.launch(executable_path="/usr/bin/chromium", args=["--no-sandbox"])
    for width, height in [(1440, 900), (390, 844)]:
        context = browser.new_context(viewport={"width": width, "height": height})
        context.set_default_timeout(6000)
        blocked = []
        errors = []
        ai_requests = []
        configured = False

        def gate(route):
            request = route.request
            url = urlsplit(request.url)
            origin = url.scheme + "://" + url.netloc
            if origin in (SHOW, COCKPIT) and request.method == "GET":
                base = exhibition if origin == SHOW else cockpit
                path = base / (url.path.removeprefix("/") or "index.html")
                if not path.exists() and not path.suffix:
                    path = path.with_suffix(".html")
                if path == config_file and configured:
                    route.fulfill(content_type="text/javascript", body=config.replace(
                        "publishableKey: ''", "publishableKey: 'sb_publishable_fixture'"
                    ).replace("exhibitionHome: ''", f"exhibitionHome: '{SHOW}/'"))
                    return
                status = 200 if path.is_file() else 404
                if status == 404 and origin == SHOW and request.is_navigation_request():
                    path = exhibition / "404.html"
                if path.is_file():
                    headers = {}
                    if origin == SHOW:
                        headers["Content-Security-Policy"] = (base / "_headers").read_text().split(
                            "Content-Security-Policy: ", 1)[1].splitlines()[0]
                    route.fulfill(status=status, body=path.read_bytes(), headers=headers,
                                  content_type=mimetypes.guess_type(path.name)[0] or "application/octet-stream")
                    return
            if origin == "https://script.google.com" and request.is_navigation_request():
                blocked.append(url.path)
                route.fulfill(status=503, content_type="text/plain", body="External failure fixture")
                return
            if origin == PROJECT:
                cors = {
                    "access-control-allow-origin": COCKPIT,
                    "access-control-allow-methods": "OPTIONS, POST",
                    "access-control-allow-headers": "apikey, content-type, authorization",
                }
                if request.method == "OPTIONS":
                    route.fulfill(status=204, headers=cors)
                    return
                if url.path == "/auth/v1/token":
                    route.fulfill(status=200, headers=cors, json={"access_token": "fixture.mock.jwt", "expires_in": 3600})
                    return
                if url.path == "/functions/v1/hongmao-v2-ai":
                    body = request.post_data_json
                    ai_requests.append(body)
                    assert body["snapshot"]["inventory"]["replenishments"]
                    route.fulfill(status=400, headers=cors, json={
                        "schemaVersion": 1, "requestId": body["requestId"],
                        "error": {"code": "INVALID_REQUEST", "message": "展示快照不符合資料規格。"},
                    })
                    return
            errors.append(request.url)
            route.abort()

        context.route("**/*", gate)
        page = context.new_page()
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(SHOW + "/exhibition.html")
        expect(page.locator("#scenario-choices li")).to_have_count(4)
        scenario_links = [
            (link.get_attribute("href"), link.get_attribute("aria-label"))
            for link in page.locator("#scenario-choices a").all()
        ]
        assert len(scenario_links) == 8
        for href, label in scenario_links:
            title, role = label.split("｜")
            page.goto(SHOW + "/" + href.removeprefix("./"))
            expect(page.locator("#scenario-title")).to_have_text(title)
            panel = "#staff-panel" if role == "以店員開始" else "#manager-panel"
            expect(page.locator(panel)).to_be_visible()
        page.get_by_role("link", name="返回展覽首頁").click()
        page.get_by_role("link", name="開啟預約提醒展示").click()
        expect(page.get_by_role("heading", name="預約提醒展示")).to_be_visible()
        page.get_by_role("link", name="返回展覽首頁").click()
        page.get_by_role("link", name="開始店員體驗").click()
        expect(page.locator("#staff-panel")).to_be_visible()
        page.locator('#staff-tools [data-module="service"]').click()
        frame = page.frame_locator("#service-preview")
        expect(frame.locator("#updated")).to_contain_text("本機案件與預約資料")
        for tab in ("#bookingTab", "#careTab", "#repairTab"):
            frame.locator(tab).click()
            expect(frame.locator("#count")).to_contain_text("筆紀錄")
        expect(frame.locator("#logout")).to_be_hidden()
        page.locator("#module-dialog").get_by_role("button", name="關閉", exact=True).click()
        page.get_by_role("link", name="返回展覽首頁").click()
        page.get_by_role("link", name="查看組員系統").click()
        expect(page.locator("#manager-panel")).to_be_visible()
        expect(page.locator("#manager-partners")).to_contain_text("若外站無法使用")
        partners = page.locator("#manager-partners .partner-launch")
        expect(partners).to_have_count(2)
        for entry in partners.all():
            expect(entry).to_have_attribute("rel", "noopener noreferrer")
            with page.expect_popup() as new_tab:
                entry.click()
            popup = new_tab.value
            expect(popup.locator("body")).to_contain_text("External failure fixture")
            popup.close()
            expect(page.locator("#manager-panel")).to_be_visible()
        assert len(set(blocked)) == 2
        page.get_by_role("link", name="返回展覽首頁").click()
        page.locator('#scenario-choices a[href$="experience=manager&scenario=inventory"]').click()
        page.locator('#manager-tools [data-management="stock"]').click()
        beans = page.locator('[data-record="beans"]')
        beans.locator("summary").click()
        beans.get_by_role("button", name="建立補貨申請").click()
        expect(page.locator("#operation-status")).to_contain_text("補貨申請")
        page.locator("#module-dialog").get_by_role("button", name="關閉", exact=True).click()
        with page.expect_download() as captured:
            page.locator('[data-snapshot-export="scenario"]').click()
        payload = captured.value.path().read_bytes()
        assert json.loads(payload)["snapshot"]["inventory"]["replenishments"]
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        page.goto(SHOW + "/service.html")
        expect(page.locator("#login")).to_be_hidden()
        expect(page.locator("#logout")).to_be_hidden()
        page.get_by_role("link", name="返回工作台").click()
        expect(page.locator("#workbench-scenario-list li")).to_have_count(4)
        assert page.goto(SHOW + "/retired-link").status == 404
        page.get_by_role("link", name="返回展覽首頁").click()
        expect(page.locator("#workbench-scenario-list li")).to_have_count(4)
        page.goto(SHOW + "/exhibition.html")

        with page.expect_popup() as new_tab:
            page.get_by_role("link", name="開啟駕駛艙（新分頁）").click()
        ai = new_tab.value
        ai.on("pageerror", lambda error: errors.append(str(error)))
        expect(ai.locator("#cockpit-sign-in")).to_be_disabled()
        expect(ai.locator("#cockpit-exhibition-return")).to_be_hidden()
        configured = True
        ai.reload()
        expect(ai.locator("#cockpit-exhibition-return")).to_have_attribute("href", SHOW + "/")
        ai.locator("#cockpit-email").fill("host@example.test")
        ai.locator("#cockpit-password").fill("fixture-only")
        ai.locator("#cockpit-sign-in").click()
        expect(ai.locator("#cockpit-workspace")).to_be_visible()
        ai.locator("#handoff-file").set_input_files({
            "name": "snapshot.json", "mimeType": "application/json", "buffer": payload,
        })
        expect(ai.locator("#handoff-replenishments")).to_contain_text("若分析服務不接受補貨資料")
        ai.locator("#handoff-accept").click()
        assert not ai_requests
        ai.locator("#ai-run").click()
        expect(ai.locator("#ai-status")).to_contain_text("展示資料不符合資料規格")
        expect(ai.locator("#ai-results")).to_be_empty()
        assert len(ai_requests) == 1
        ai.locator("#handoff-reset").click()
        expect(ai.locator("#ai-source")).to_have_text("駕駛艙本機展示資料")
        assert ai.evaluate("document.documentElement.scrollWidth <= innerWidth")
        ai.get_by_role("link", name="返回展覽首頁").click()
        expect(ai.locator("#workbench-scenario-list li")).to_have_count(4)
        assert not errors, errors
        context.close()
        print(f"{width}x{height}: prepared package routes, service iframe/direct route, partner failure, 404, cockpit and replenishment rejection passed")
    browser.close()
