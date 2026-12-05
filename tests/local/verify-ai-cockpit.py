import argparse
import json
import mimetypes
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path

from playwright.sync_api import Error, expect, sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument("--screenshots", type=Path)
args = parser.parse_args()
root = Path(__file__).resolve().parents[2]
example_blocks = re.findall(r"```json\r?\n([\s\S]*?)\r?\n```", (root / "AI_API.md").read_text())
reply = json.loads(example_blocks[1])
host = "https://cockpit.example.test"
exhibition_host = "https://exhibition.example.test"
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


def download_snapshot(page, source):
    with page.expect_download() as download:
        page.locator(f'[data-snapshot-export="{source}"]').click()
    return json.loads(download.value.path().read_bytes())


def upload_snapshot(page, value):
    page.locator("#handoff-file").set_input_files({
        "name": "snapshot.json", "mimeType": "application/json",
        "buffer": value if isinstance(value, bytes) else json.dumps(value, ensure_ascii=False).encode("utf-8"),
    })


def capture_handoff(page, width):
    if args.screenshots:
        # Keep the heading and imported-data review in a single viewport-width capture.
        page.locator(".cockpit-handoff").screenshot(
            path=args.screenshots / f"snapshot-import-{width}.png", animations="disabled")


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
        sent_snapshots = []
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))

        def route_request(route):
            request = route.request
            url = request.url

            if url.startswith((host + "/", exhibition_host + "/")) and request.method == "GET":
                path = url.split("/", 3)[3].split("?", 1)[0]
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
                sent_snapshots.append(payload["snapshot"])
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

        exhibit = browser.new_page(viewport={"width": w, "height": h})
        exhibit.route("**/*", route_request)
        exhibit.goto(exhibition_host + "/staff.html?experience=staff&scenario=staffing")
        staffing = download_snapshot(exhibit, "scenario")
        assert staffing["source"] == {"view": "staff", "scenario": "staffing"}
        assert staffing["snapshot"]["workforce"]["absentCount"] == 2
        assert any(slot["gap"] > 0 for slot in staffing["snapshot"]["workforce"]["slots"])
        assert exhibit.evaluate("document.documentElement.scrollWidth === innerWidth")
        exhibit.goto(exhibition_host + "/staff.html?experience=manager&scenario=inventory")
        inventory = download_snapshot(exhibit, "scenario")
        assert inventory["source"] == {"view": "manager", "scenario": "inventory"}
        assert inventory["snapshot"]["inventory"]["alertCount"] > 0
        assert any(row["status"] == "缺料" for row in inventory["snapshot"]["inventory"]["items"])
        if args.screenshots and w in (1440, 390):
            exhibit.locator("#scenario-panel").screenshot(
                path=args.screenshots / f"snapshot-export-{w}.png", animations="disabled")

        exhibit.goto(exhibition_host + "/staff.html?experience=manager")
        before = download_snapshot(exhibit, "manager")
        exhibit.goto(exhibition_host + "/staff.html?experience=staff")
        expect(exhibit.locator('[data-snapshot-export="manager"]')).to_be_hidden()
        exhibit.locator('#staff-tools [data-module="orders"]').click()
        row = exhibit.locator('[data-record="O-1204-01"]')
        row.locator("summary").click()
        row.get_by_role("button", name="確認訂單", exact=True).click()
        row.get_by_role("button", name="完成取貨", exact=True).click()
        expect(exhibit.locator("#operation-status")).to_contain_text("已取貨")
        exhibit.goto(exhibition_host + "/staff.html?experience=manager")
        after = download_snapshot(exhibit, "manager")
        assert after["source"] == {"view": "manager", "scenario": None}
        assert after["snapshot"]["sales"]["revenue"] > before["snapshot"]["sales"]["revenue"]
        assert after["snapshot"]["sales"]["pickedUpCount"] == before["snapshot"]["sales"]["pickedUpCount"] + 1
        assert after["snapshot"]["sourceUpdatedAt"]
        assert after["snapshot"]["sales"]["orderCount"] == before["snapshot"]["sales"]["orderCount"]
        exhibit.close()

        previous_calls = calls["edge"]
        invalid = {**staffing, "jwt": "fixture"}
        stale = {**staffing, "snapshot": {**staffing["snapshot"],
                 "sourceUpdatedAt": None,
                 "capturedAt": (datetime.now(timezone.utc) - timedelta(minutes=31)).strftime("%Y-%m-%dT%H:%M:%SZ")}}
        future = {**staffing, "snapshot": {**staffing["snapshot"],
                  "capturedAt": (datetime.now(timezone.utc) + timedelta(minutes=2)).strftime("%Y-%m-%dT%H:%M:%SZ")}}
        malformed_snapshot = json.loads(json.dumps(staffing))
        malformed_snapshot["snapshot"]["inventory"]["items"][0]["product"] = "private fixture"
        for bad, message in [
            (b"x" * 32769, "32 KiB"), (b"\xff", "UTF-8 JSON"), (b"{", "UTF-8 JSON"),
            (invalid, "Schema v1"), (malformed_snapshot, "Schema v1"),
            (stale, "已超過 30 分鐘"), (future, "擷取時間超前"),
        ]:
            upload_snapshot(page, bad)
            expect(page.locator("#handoff-status")).to_contain_text(message)
            expect(page.locator("#handoff-preview")).to_be_hidden()
            expect(page.locator("#ai-run")).to_be_disabled()
            assert calls["edge"] == previous_calls
        with page.expect_file_chooser() as chooser:
            page.locator("#handoff-select").click()
        assert chooser.value.element.get_attribute("id") == "handoff-file"
        upload_snapshot(page, staffing)
        assert page.evaluate("localStorage.length === 0 && sessionStorage.length === 0")
        expect(page.locator("#handoff-metadata")).to_contain_text("尖峰時段突然缺少兩名員工")
        expect(page.locator("#handoff-summary")).to_contain_text("缺勤 2 人")
        expect(page.locator("#handoff-metadata")).to_contain_text("v2-demo-data-v1 · Schema v1")
        expect(page.locator("#ai-run")).to_be_disabled()
        expect(page.locator("#ai-ask")).to_be_disabled()
        expect(page.locator("#ai-results")).to_be_empty()
        expect(page.locator("#ai-answer")).to_be_hidden()
        assert page.evaluate("document.documentElement.scrollWidth === innerWidth")
        capture_handoff(page, w)
        assert calls["edge"] == previous_calls
        page.locator("#handoff-accept").click()
        expect(page.locator("#ai-source")).to_contain_text("匯入快照 · 店員工作台")
        assert calls["edge"] == previous_calls
        page.locator("#ai-run").click()
        expect(page.locator("#ai-history-time")).to_contain_text("Gemini 真實模型測試回應")
        assert sent_snapshots[-1] == staffing["snapshot"]
        assert calls["edge"] == previous_calls + 1
        upload_snapshot(page, after)
        expect(page.locator("#handoff-metadata")).to_contain_text("自由體驗")
        page.locator("#handoff-accept").click()
        page.get_by_role("button", name="目前庫存有哪些風險？", exact=True).click()
        expect(page.locator("#ai-answer")).to_be_visible()
        assert sent_snapshots[-1] == after["snapshot"]
        if w == 1440:
            page.evaluate("""() => {
                const realNow = Date.now;
                Date.now = () => realNow() + 31 * 60 * 1000;
            }""")
            page.locator("#ai-run").click()
            expect(page.locator("#handoff-status")).to_contain_text("已超過 30 分鐘")
            expect(page.locator("#ai-run")).to_be_disabled()
            assert calls["edge"] == previous_calls + 2
        page.locator("#handoff-reset").click()
        expect(page.locator("#handoff-preview")).to_be_hidden()
        expect(page.locator("#ai-results")).to_be_empty()
        expect(page.locator("#ai-answer")).to_be_hidden()
        expect(page.locator("#ai-source")).to_have_text("駕駛艙本機展示資料")
        page.locator("#ai-run").click()
        expect(page.locator("#ai-history-time")).to_contain_text("Gemini 真實模型測試回應")
        assert sent_snapshots[-1]["sourceUpdatedAt"] is None
        assert calls["edge"] == previous_calls + 3
        if w == 390:
            upload_snapshot(page, inventory)
            expect(page.locator("#handoff-metadata")).to_contain_text("商品庫存不足")
            page.locator("#handoff-accept").click()
            page.locator("#ai-run").click()
            expect(page.locator("#ai-history-time")).to_contain_text("Gemini 真實模型測試回應")
            assert sent_snapshots[-1] == inventory["snapshot"]
        print(f"{w}x{h}: scenario and manager exports, shared order data, invalid/aged/oversized import, explicit submission, reset and source isolation passed")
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
        expect(page.locator("#handoff-preview")).to_be_hidden()
        expect(page.locator("#handoff-metadata")).to_be_empty()
        expect(page.locator("#ai-results")).to_be_empty()
        expect(page.locator("#cockpit-sign-in")).to_be_enabled()
        assert calls["signout"] == 1

        result_mode = "staff"
        sign_in(page)
        page.locator("#ai-run").click()
        expect(page.locator("#cockpit-login-status")).to_contain_text("沒有真實 AI 展示權限")
        expect(page.locator("#cockpit-workspace")).to_be_hidden()
        expect(page.locator("#handoff-preview")).to_be_hidden()
        expect(page.locator("#handoff-metadata")).to_be_empty()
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
