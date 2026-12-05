import argparse
import json
import mimetypes
import re
from pathlib import Path

from playwright.sync_api import Error, expect, sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument("--screenshots", type=Path)
args = parser.parse_args()
root = Path(__file__).resolve().parents[2]
example_blocks = re.findall(r"```json\r?\n([\s\S]*?)\r?\n```", (root / "AI_API.md").read_text())
reply = json.loads(example_blocks[1])
host = "https://cockpit.example.test"
project = "https://fmaucoicgolaiwojdiiz.supabase.co"
jwt = "mock.jwt.fixture"
cors = {
    "access-control-allow-origin": host,
    "access-control-allow-methods": "OPTIONS, POST",
    "access-control-allow-headers": "apikey, content-type, authorization",
}


def sign_in(page):
    page.locator("#cockpit-email").fill("host@example.test")
    page.locator("#cockpit-password").fill("fixture-only")
    page.locator("#cockpit-sign-in").click()
    expect(page.locator("#cockpit-workspace")).to_be_visible()


def capture(page, name):
    if args.screenshots:
        args.screenshots.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=args.screenshots / (name + ".png"), full_page=True, animations="disabled")


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path="/usr/bin/chromium", args=["--no-sandbox"])
    for w, h in [(1440, 900), (768, 1024), (390, 844), (320, 740)]:
        page = browser.new_page(viewport={"width": w, "height": h})
        page.set_default_timeout(5000)
        calls = {"auth": 0, "edge": 0, "signout": 0}
        result_mode = "success"
        held = []
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))

        def route_request(route):
            request = route.request
            url = request.url
            if url.startswith(host + "/") and request.method == "GET":
                path = url[len(host) + 1:].split("?", 1)[0]
                if path == "assets/ai-cockpit-config.js" and result_mode != "unconfigured":
                    route.fulfill(content_type="text/javascript", body=
                        f"const cockpitDeployment={{origin:'{host}',publishableKey:'sb_publishable_fixture_only'}};")
                    return
                file = root / path
                if file.is_file():
                    route.fulfill(content_type=mimetypes.guess_type(file.name)[0] or "text/plain", body=file.read_bytes())
                    return
            if url.startswith(project + "/"):
                if request.method == "OPTIONS":
                    route.fulfill(status=204, headers=cors)
                    return
                assert request.method == "POST"
                if "/auth/v1/token?" in url:
                    calls["auth"] += 1
                    if result_mode == "login-error":
                        route.fulfill(status=400, headers=cors, json={"message": "hidden fixture error"})
                    else:
                        route.fulfill(status=200, headers=cors, json={
                            "access_token": jwt, "refresh_token": "fixture-unused-refresh",
                            "expires_in": 0.2 if result_mode == "expiry" else 3600})
                    return
                assert request.headers["authorization"] == "Bearer " + jwt
                if "/auth/v1/logout?" in url:
                    calls["signout"] += 1
                    route.fulfill(status=204, headers=cors)
                    return
                assert url == project + "/functions/v1/hongmao-v2-ai"
                calls["edge"] += 1
                payload = request.post_data_json
                assert payload["snapshot"]["source"] == "local-demo"
                assert payload["snapshot"]["sourceUpdatedAt"] is None
                assert len(payload["snapshot"]["missingData"]) == 6
                assert re.fullmatch("[a-f0-9]{32}", payload["requestId"]) and set(payload["requestId"]) != {"0"}
                if result_mode in ["pending", "timeout"]:
                    held.append((route, payload))
                    return
                if result_mode == "disabled":
                    route.fulfill(status=503, headers=cors, json={
                        "schemaVersion": 1, "requestId": None,
                        "error": {"code": "UNAVAILABLE", "message": "Gemini 測試服務尚未啟用。"}})
                    return
                if result_mode in ["unauthorized", "staff", "failure", "rate"]:
                    status = {"unauthorized": 401, "staff": 403, "failure": 502, "rate": 429}[result_mode]
                    route.fulfill(status=status, headers={**cors, "retry-after": "60"}, json={
                        "schemaVersion": 1, "requestId": payload["requestId"], "error": {
                            "code": "UNAUTHORIZED" if status in [401, 403] else "UNAVAILABLE",
                            "message": "隔離測試錯誤。"}})
                    return
                complete(route, payload)
                return
            route.abort()

        def complete(route, payload):
            route.fulfill(status=200, headers=cors, json={
                **reply, "mode": "gemini-test", "requestId": payload["requestId"], "result": {
                    **reply["result"], "missingData": payload["snapshot"]["missingData"],
                    "answer": "Gemini 問答替身結果。" if payload["operation"] == "question" else None}})

        page.route("**/*", route_request)
        url = host + "/ai-cockpit.html"
        result_mode = "unconfigured"
        page.goto(url)
        expect(page.locator("#cockpit-sign-in")).to_be_disabled()
        expect(page.locator("#cockpit-login-status")).to_contain_text("服務未啟用")
        assert calls == {"auth": 0, "edge": 0, "signout": 0}
        result_mode = "success"
        page.reload()
        if w == 1440:
            capture(page, "login-desktop")
        assert page.evaluate("document.documentElement.scrollWidth === innerWidth")
        sign_in(page)
        expect(page.locator("#ai-connection")).to_contain_text("首次分析由服務端驗證")
        assert page.evaluate("document.documentElement.scrollWidth === innerWidth")
        result_mode = "pending"
        page.locator("#ai-run").click()
        expect(page.locator("#ai-progress")).to_be_visible()
        expect(page.locator("#ai-ask")).to_be_disabled()
        page.evaluate("executeAi('analysis'); executeAi('question');")
        assert calls["edge"] == 1
        pending, payload = held.pop()
        result_mode = "success"
        complete(pending, payload)
        expect(page.locator("#ai-history-time")).to_contain_text("Gemini 真實模型測試回應")
        expect(page.locator("#ai-results")).to_contain_text("資料不足")
        expect(page.locator("#ai-progress")).to_be_hidden()
        assert page.evaluate("document.documentElement.scrollWidth === innerWidth")
        capture(page, f"cockpit-{w}")
        page.get_by_role("button", name="目前庫存有哪些風險？", exact=True).click()
        expect(page.locator("#ai-answer")).to_contain_text("Gemini 問答替身結果")
        assert page.evaluate("localStorage.length === 0 && sessionStorage.length === 0")
        if w == 1440:
            result_mode = "disabled"
            page.locator("#ai-run").click()
            expect(page.locator("#ai-connection")).to_have_text("服務未啟用")
            expect(page.locator("#ai-status")).to_contain_text("仍顯示上次成功")
            result_mode = "failure"
            page.locator("#ai-run").click()
            expect(page.locator("#ai-connection")).to_contain_text("分析失敗")
            expect(page.locator("#ai-history-time")).not_to_contain_text("規則式")
            result_mode = "rate"
            page.locator("#ai-run").click()
            expect(page.locator("#ai-status")).to_contain_text("分析頻率受限")
        if w == 768:
            result_mode = "pending"
            page.locator("#ai-run").click()
            expect(page.locator("#ai-progress")).to_be_visible()
        page.locator("#cockpit-sign-out").click()
        if w == 768:
            pending, payload = held.pop()
            try:
                complete(pending, payload)
            except Error:
                pass  # Fetch was already aborted by logout.
        expect(page.locator("#cockpit-workspace")).to_be_hidden()
        expect(page.locator("#ai-results")).to_be_empty()
        expect(page.locator("#cockpit-sign-in")).to_be_enabled()
        assert calls["signout"] == 1

        result_mode = "staff"
        sign_in(page)
        page.locator("#ai-run").click()
        expect(page.locator("#cockpit-login-status")).to_contain_text("沒有真實 AI 展示權限")
        expect(page.locator("#cockpit-workspace")).to_be_hidden()
        expect(page.locator("#ai-results")).to_be_empty()
        assert calls["signout"] == 2

        if w == 1440:
            result_mode = "login-error"
            page.locator("#cockpit-email").fill("host@example.test")
            page.locator("#cockpit-password").fill("invalid-fixture")
            page.locator("#cockpit-sign-in").click()
            expect(page.locator("#cockpit-login-status")).to_contain_text("登入失敗")
            expect(page.locator("#cockpit-password")).to_have_value("")
            result_mode = "expiry"
            sign_in(page)
            expect(page.locator("#cockpit-login-status")).to_contain_text("已到期")
            result_mode = "unauthorized"
            sign_in(page)
            page.locator("#ai-run").click()
            expect(page.locator("#cockpit-login-status")).to_contain_text("已失效")
            result_mode = "timeout"
            sign_in(page)
            # Preserve a real browser AbortSignal timeout while avoiding a 38-second test.
            page.evaluate("""aiGeminiClient = createGeminiTestClient(cockpitAuth.accessToken, {
                ...cockpitConfig, geminiTimeoutMs: 200
            })""")
            page.locator("#ai-run").click()
            expect(page.locator("#ai-status")).to_contain_text("逾時")
            expect(page.locator("#ai-results")).to_be_empty()
            assert page.evaluate("!aiBusy")
            unreturned, _ = held.pop()
            try:
                unreturned.abort()
            except Error:
                pass  # The real client timeout already aborted fetch.
            result_mode = "success"
            page.reload()
            expect(page.locator("#cockpit-workspace")).to_be_hidden()
            assert page.evaluate("cockpitAuth.accessToken() === null && localStorage.length === 0 && sessionStorage.length === 0")
        assert not errors, errors
        page.close()
        print(f"{w}x{h}: responsive, mock login/Gemini success and Q&A, single submit, no token persistence, logout, and staff denial passed")

    page = browser.new_page()
    page.route("**/*", route_request)
    page.goto(host + "/staff.html?experience=manager")
    page.locator("#ai-run").click()
    expect(page.locator("#ai-history-time")).to_contain_text("本機規則式")
    assert page.evaluate("aiGeminiClient === null && aiConfig.endpoint === null")
    assert page.evaluate("typeof cockpitAuth === 'undefined'")
    print("Free-experience role switch still uses local simulation; cockpit credential controller is absent.")
    browser.close()
