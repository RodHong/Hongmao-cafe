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
    assert download.value.suggested_filename.startswith("烘貓咖啡-營運資料-")
    return json.loads(download.value.path().read_bytes())


def upload_snapshot(page, value):
    page.locator("#handoff-file").set_input_files({
        "name": "snapshot.json", "mimeType": "application/json",
        "buffer": value if isinstance(value, bytes) else json.dumps(value, ensure_ascii=False).encode("utf-8"),
    })


def capture_handoff(page, width, case="snapshot-import"):
    if args.screenshots:
        # Keep the heading and imported-data review in a single viewport-width capture.
        page.locator(".cockpit-handoff").screenshot(
            path=args.screenshots / f"{case}-{width}.png", animations="disabled")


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
                if result_mode == "mismatched-response":
                    route.fulfill(status=200, headers=cors, json={"schemaVersion": 1, "requestId": "fixture-mismatch"})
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
                    "limitations": ["本機虛構展示快照，非正式營運資料。"],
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
        page.get_by_role("button", name="開始 AI 分析", exact=True).click()
        expect(page.locator("#ai-progress")).to_have_text("正在等待 AI 回應")
        expect(page.locator("#ai-progress")).to_be_visible()
        expect(page.get_by_role("button", name="詢問 AI", exact=True)).to_be_disabled()
        if args.screenshots and w in (1440, 390):
            page.locator("#manager-analysis > .panel").first.screenshot(
                path=args.screenshots / f"analysis-waiting-{w}.png", animations="disabled")
        page.evaluate("executeAi('analysis'); executeAi('question');")
        assert calls["edge"] == 1
        pending, payload = held.pop()
        result_mode = "success"
        complete(pending, payload)
        expect(page.locator("#ai-history-time")).to_contain_text("Gemini 真實模型測試回應")
        expect(page.locator("#ai-results")).to_contain_text("資料不足")
        expect(page.locator("#ai-results")).to_contain_text("本機虛構展示資料")
        expect(page.locator("#ai-results")).not_to_contain_text("快照")
        expect(page.locator("#ai-progress")).to_be_hidden()
        assert page.evaluate("document.documentElement.scrollWidth === innerWidth")
        capture(page, f"cockpit-{w}")
        cockpit_questions = page.locator(".ai-questions")
        expect(cockpit_questions.get_by_role("heading")).to_have_text("AI 營運問答")
        expect(cockpit_questions.locator(".tag")).to_have_text("主持人專用")
        expect(cockpit_questions).to_contain_text("使用虛構展示資料。AI 只提供建議，營運操作仍須由人員執行。")
        expect(cockpit_questions).not_to_contain_text("已完成 AI 問答")
        page.get_by_role("button", name="目前庫存有哪些風險？", exact=True).click()
        expect(page.locator("#ai-answer")).to_contain_text("Gemini 問答替身結果")
        expect(page.locator("#ai-answer")).to_contain_text("AI 建議（請核對）")
        expect(page.locator("#ai-question-status")).to_have_text("已完成 AI 問答")
        expect(cockpit_questions).not_to_contain_text("AI 示範")
        expect(cockpit_questions).not_to_contain_text("AI 建議（展示資料）")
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
        demo_questions = exhibit.locator(".ai-questions")
        expect(demo_questions.get_by_role("heading")).to_have_text("AI 營運問答")
        expect(demo_questions.locator(".tag")).to_have_text("AI 示範模式")
        expect(demo_questions).to_contain_text("使用虛構展示資料。AI 只提供建議，營運操作仍須由人員執行。")
        previous_edge_calls = calls["edge"]
        demo_questions.get_by_role("button", name="目前庫存有哪些風險？", exact=True).click()
        expect(demo_questions.locator("#ai-question-status")).to_have_text("已顯示 AI 示範回應")
        expect(demo_questions.locator("#ai-answer")).to_contain_text("AI 建議（展示資料）")
        expect(demo_questions).not_to_contain_text("已完成 AI 問答")
        expect(demo_questions).not_to_contain_text("AI 建議（請核對）")
        assert calls["edge"] == previous_edge_calls
        assert exhibit.evaluate("document.documentElement.scrollWidth === innerWidth")
        if args.screenshots and w in (1440, 390):
            demo_questions.screenshot(
                path=args.screenshots / f"question-demo-{w}.png", animations="disabled")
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
        for bad, message, case in [
            (b"x" * 32769, "檔案太大，請重新下載營運資料後再試一次。", "oversized-file"),
            (b"\xff", "無法讀取檔案", None),
            (b"{", "無法讀取檔案", "invalid-json"),
            (invalid, "檔案格式不符", None),
            (malformed_snapshot, "檔案格式不符", "schema-rejection"),
            (stale, "已超過 30 分鐘", None),
            (future, "資料整理時間晚於目前時間", None),
        ]:
            upload_snapshot(page, bad)
            expect(page.locator("#handoff-status")).to_contain_text(message)
            expect(page.locator("#handoff-mode")).to_be_hidden()
            expect(page.locator("#handoff-preview")).to_be_hidden()
            expect(page.locator("#handoff-accept")).to_be_hidden()
            expect(page.locator("#handoff-select")).to_be_enabled()
            expect(page.locator("#ai-source")).to_have_text("—")
            expect(page.locator("#ai-run")).to_be_disabled()
            assert calls["edge"] == previous_calls
            if case and w in (1440, 390):
                capture_handoff(page, w, case)
        with page.expect_file_chooser() as chooser:
            page.locator("#handoff-select").click()
        assert chooser.value.element.get_attribute("id") == "handoff-file"
        if w in (1440, 390):
            page.evaluate("""() => {
                const read = File.prototype.arrayBuffer;
                File.prototype.arrayBuffer = function () {
                    File.prototype.arrayBuffer = read;
                    return new Promise((resolve, reject) => {
                        window.finishFixtureRead = () => read.call(this).then(resolve, reject);
                    });
                };
            }""")
        upload_snapshot(page, staffing)
        if w in (1440, 390):
            expect(page.locator("#handoff-status")).to_have_text("正在載入營運資料，請稍候……")
            expect(page.locator("#handoff-mode")).to_be_hidden()
            expect(page.locator("#handoff-preview")).to_be_hidden()
            expect(page.locator("#handoff-select")).to_be_disabled()
            expect(page.locator("#handoff-reset")).to_be_enabled()
            expect(page.locator("#handoff-accept")).to_be_hidden()
            expect(page.locator("#ai-source")).to_have_text("—")
            expect(page.locator("#ai-run")).to_be_disabled()
            expect(page.locator("#ai-ask")).to_be_disabled()
            assert calls["edge"] == previous_calls
            capture_handoff(page, w, "reading")
            page.evaluate("() => finishFixtureRead()")
        assert page.evaluate("localStorage.length === 0 && sessionStorage.length === 0")
        expect(page.locator("#handoff-metadata")).to_contain_text("尖峰時段突然缺少兩名員工")
        expect(page.locator("#handoff-summary")).to_contain_text("缺勤 2 人")
        expect(page.locator("#handoff-mode")).to_have_text("已收到營運資料，等待確認")
        expect(page.locator("#handoff-status")).not_to_contain_text("正在載入營運資料")
        expect(page.locator("#handoff-select")).to_be_enabled()
        version = page.locator("#handoff-metadata > div").filter(has_text="營運資料版本")
        expect(version.locator("dd")).to_have_text("第 1 版")
        expect(page.locator("#handoff-metadata")).not_to_contain_text("v2-demo-data-v1")
        expect(page.locator("#ai-run")).to_be_disabled()
        expect(page.locator("#ai-ask")).to_be_disabled()
        expect(page.locator("#ai-results")).to_be_empty()
        expect(page.locator("#ai-answer")).to_be_hidden()
        assert page.evaluate("document.documentElement.scrollWidth === innerWidth")
        capture_handoff(page, w)
        assert calls["edge"] == previous_calls
        page.locator("#handoff-accept").click()
        expect(page.locator("#ai-source")).to_contain_text("已接收營運資料｜店員工作台")
        assert calls["edge"] == previous_calls
        page.locator("#ai-run").click()
        expect(page.locator("#ai-history-time")).to_contain_text("Gemini 真實模型測試回應")
        assert sent_snapshots[-1] == staffing["snapshot"]
        assert calls["edge"] == previous_calls + 1
        upload_snapshot(page, after)
        expect(page.locator("#handoff-metadata")).to_contain_text("自由體驗")
        page.locator("#handoff-accept").click()
        expect(page.locator("#handoff-status")).to_contain_text("另行送出分析或問答")
        page.locator("#ai-question").fill("目前庫存有哪些風險？")
        page.get_by_role("button", name="詢問 AI", exact=True).click()
        expect(page.locator("#ai-answer")).to_contain_text("Gemini 問答替身結果")
        expect(page.locator("#ai-question-status")).to_have_text("已完成 AI 問答")
        expect(page.locator("#ai-answer")).to_contain_text("AI 建議（請核對）")
        assert page.evaluate("document.documentElement.scrollWidth === innerWidth")
        assert sent_snapshots[-1] == after["snapshot"]
        assert calls["edge"] == previous_calls + 2
        if args.screenshots and w in (1440, 390):
            page.locator(".ai-questions").screenshot(
                path=args.screenshots / f"question-service-fixture-{w}.png", animations="disabled")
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
        if w in (1440, 390):
            result_mode = "mismatched-response"
            page.locator("#ai-run").click()
            expect(page.locator("#ai-status")).to_contain_text("目前無法完成分析，請重新整理後再試。")
            expect(page.locator("#ai-status")).not_to_contain_text("請求識別")
            if args.screenshots:
                page.locator("#manager-analysis > .panel").first.screenshot(
                    path=args.screenshots / f"response-error-{w}.png", animations="disabled")
            edge_before = calls["edge"]
            page.evaluate("""aiGeminiClient = createGeminiTestClient(cockpitAuth.accessToken, {
                ...cockpitConfig, endpoint: 'https://invalid.test/functions/v1/hongmao-v2-ai'
            })""")
            page.locator("#ai-run").click()
            expect(page.locator("#ai-status")).to_contain_text("AI 分析服務尚未完成設定，請聯絡系統管理員。")
            expect(page.locator("#ai-status")).not_to_contain_text("Supabase Edge Function")
            assert calls["edge"] == edge_before
            if args.screenshots:
                page.locator("#manager-analysis > .panel").first.screenshot(
                    path=args.screenshots / f"configuration-error-{w}.png", animations="disabled")
            page.evaluate("aiGeminiClient = createGeminiTestClient(cockpitAuth.accessToken, cockpitConfig)")
            result_mode = "success"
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
