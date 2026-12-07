"""Test the two T09 build outputs on intercepted HTTPS origins."""
import argparse
import mimetypes
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[2]
SHOW = "https://hongmao-v2-exhibition.pages.dev"
AI = "https://hongmao-ai-cockpit.pages.dev"
AUTH = "https://fmaucoicgolaiwojdiiz.supabase.co"
FOREIGN = "https://unapproved.example.test"
parser = argparse.ArgumentParser()
parser.add_argument("--screenshots", type=Path)
args = parser.parse_args()


def capture(page, name):
    if args.screenshots:
        args.screenshots.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=args.screenshots / name)


def nav(page, key):
    if page.locator("#mobile-nav-toggle").is_visible():
        page.locator("#mobile-nav-toggle").click()
    page.locator(f'#workspace-nav [data-route="{key}"]').click()


def clean_width(page):
    assert page.evaluate("() => document.documentElement.scrollWidth <= innerWidth"), page.viewport_size


with TemporaryDirectory() as tmp, sync_playwright() as p:
    out = Path(tmp)
    exhibit, cockpit = out / "exhibit", out / "cockpit"
    for script, target in (("build-exhibition.mjs", exhibit), ("build-ai-cockpit.mjs", cockpit)):
        subprocess.run(["node", str(ROOT / "scripts" / script), str(target)], check=True)
    csp = {
        origin: (dir_ / "_headers").read_text().split("Content-Security-Policy: ", 1)[1].splitlines()[0]
        for origin, dir_ in [(SHOW, exhibit), (AI, cockpit)]
    }
    assert csp[AI] == f"frame-ancestors {SHOW}"
    assert "X-Frame-Options: DENY" not in (cockpit / "_headers").read_text()
    browser = p.chromium.launch(executable_path="/usr/bin/chromium", args=["--no-sandbox"])
    for width, height in [(1440, 900), (1024, 768), (390, 844), (320, 740)]:
        context = browser.new_context(viewport={"width": width, "height": height})
        context.set_default_timeout(7000)
        context.add_init_script("""window.channelLog = [];
          window.addEventListener('message', event => {
            if (event.data?.channel === 'hongmao-v2-snapshot-v1') channelLog.push(event.data);
          });""")
        requests = {"auth": 0, "edge": 0, "logout": 0, "frame": 0}
        errors = []

        def route_request(route):
            request = route.request
            url = urlsplit(request.url)
            origin = url.scheme + "://" + url.netloc
            if origin in (SHOW, AI) and request.method == "GET":
                dir_ = exhibit if origin == SHOW else cockpit
                file = dir_ / (url.path.lstrip("/") or "index.html")
                if file.name == "ai-cockpit-config.js" and origin == AI:
                    config = file.read_text().replace("publishableKey: ''", "publishableKey: 'sb_publishable_fixture'")
                    route.fulfill(content_type="text/javascript", body=config)
                    return
                if file.is_file():
                    if request.is_navigation_request() and origin == AI:
                        requests["frame"] += 1
                    route.fulfill(content_type=mimetypes.guess_type(file.name)[0] or "text/plain",
                                  headers={"content-security-policy": csp[origin]}, body=file.read_bytes())
                    return
            if origin == FOREIGN:
                route.fulfill(content_type="text/html", body=f'<iframe src="{AI}/"></iframe>')
                return
            if origin == "https://script.google.com":
                route.fulfill(status=503, content_type="text/plain", body="partner offline fixture")
                return
            if origin == AUTH:
                headers = {"access-control-allow-origin": AI, "access-control-allow-methods": "POST, OPTIONS",
                           "access-control-allow-headers": "apikey, authorization, content-type"}
                if request.method == "OPTIONS":
                    route.fulfill(status=204, headers=headers)
                    return
                if url.path == "/auth/v1/token":
                    requests["auth"] += 1
                    route.fulfill(status=200, headers=headers, json={"access_token": "fixture.mock.jwt", "expires_in": 3600})
                    return
                if url.path == "/auth/v1/logout":
                    requests["logout"] += 1
                    route.fulfill(status=204, headers=headers)
                    return
                if url.path == "/functions/v1/hongmao-v2-ai":
                    requests["edge"] += 1
                    route.fulfill(status=503, headers=headers, json={"schemaVersion": 1, "requestId": None,
                        "error": {"code": "UNAVAILABLE", "message": "Gemini 測試服務尚未啟用。"}})
                    return
            errors.append(request.url)
            route.abort()

        context.route("**/*", route_request)
        page = context.new_page()
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(SHOW)
        page.evaluate("() => window.noReload = true")
        expect(page.locator("#workbench-home")).to_be_visible()
        expect(page.locator("#workbench-revenue-row")).to_be_hidden()
        expect(page.locator('[data-route="salary"]')).to_be_hidden()
        clean_width(page)
        if width in (1440, 390):
            capture(page, f"home-{width}.png")
        nav(page, "staff-tools")
        for tool in ["orders", "messages", "stock", "service", "bookings", "shift"]:
            trigger = page.locator(f'#staff-tools [data-module="{tool}"]')
            trigger.click()
            expect(page.locator("#module-dialog")).to_be_visible()
            if tool == "service":
                service = page.frame_locator("#service-preview")
                expect(service.locator("#updated")).to_contain_text("本機案件與預約資料")
                for tab in ("#careTab", "#bookingTab", "#repairTab"):
                    service.locator(tab).click()
                    expect(service.locator("#count")).to_contain_text("筆紀錄")
            if tool == "service":
                service.locator("#search").press("Escape")
            else:
                page.locator("#module-close").focus()
                page.keyboard.press("Escape")
            expect(page.locator("#module-dialog")).to_be_hidden()
            expect(trigger).to_be_focused()

        nav(page, "smart-tasks")
        expect(page.locator("#smart-tasks")).to_be_visible()
        nav(page, "reminders")
        reminder = page.frame_locator("#workbench-reminders")
        expect(reminder.locator("#confirm")).to_be_visible()
        reminder.locator("#consent-line").check()
        reminder.locator("#confirm").click()
        expect(reminder.locator("#appointment-status")).to_have_text("已確認")
        reminder.locator("#go-24").click()
        reminder.locator("#tick").click()
        expect(reminder.locator("#history-list li").first).to_be_visible()
        reminder.locator("#reschedule").click()
        reminder.locator("#withdraw").click()
        reminder.locator("#cancel").click()
        expect(reminder.locator("#appointment-status")).to_have_text("已取消")
        reminder.locator("#reset-demo").click()
        expect(reminder.locator("#appointment-status")).to_have_text("待確認")
        reminder.locator("#confirm").press("Escape")
        expect(page.locator("#module-dialog")).to_be_hidden()

        page.locator("#exhibition-role-picker summary").click()
        page.locator('[data-exhibition-role="manager"]').click()
        expect(page.locator("#workbench-revenue-row")).to_be_visible()
        nav(page, "manager-trend")
        expect(page.locator("#manager-trend")).to_be_visible()
        for route, title in [("schedule", "人力與排班"), ("salary", "薪資明細"),
                             ("inventory", "庫存與補貨"), ("customers", "完整顧客管理")]:
            nav(page, route)
            expect(page.locator("#workbench-operation-title")).to_have_text(title)
            expect(page.locator("#workbench-operation-body details").first).to_be_visible()
            clean_width(page)
        page.locator('#switcher [data-view="staff"]').click()
        expect(page.locator("#staff-tasks")).to_be_visible()
        expect(page.locator("#account-role")).to_have_text("店長體驗身分")
        page.locator('#switcher [data-view="manager"]').click()
        expect(page.locator("#manager-trend")).to_be_visible()
        nav(page, "manager-analysis")
        help_text = "將目前營運資料交給 AI 駕駛艙。確認並採用資料後，再按「開始 AI 分析」。"
        manager_send = page.locator('[data-snapshot-send="manager"]')
        expect(manager_send).to_have_text("一鍵交接給 AI")
        expect(manager_send).to_have_accessible_description(help_text)
        clean_width(page)
        if width in (1440, 390):
            manager_send.scroll_into_view_if_needed()
            capture(page, f"manager-handoff-{width}.png")
        nav(page, "partners")
        links = page.locator("#manager-partners a.partner-launch")
        expect(links).to_have_count(2)
        if width == 1440:
            with page.expect_popup() as popup:
                links.first.click()
            expect(popup.value.locator("body")).to_have_text("partner offline fixture")
            popup.value.close()
            expect(page.locator("#manager-partners")).to_be_visible()
        nav(page, "scenarios")
        for scenario in ["inventory", "backlog", "decision", "staffing"]:
            page.locator(f'[data-workbench-scenario="{scenario}"]').click()
            expect(page.locator("#scenario-panel")).to_be_visible()
            page.locator("#scenario-reset").click()
            expect(page.locator("#scenario-status")).to_contain_text("已恢復")
        scenario_send = page.locator('[data-snapshot-send="scenario"]')
        expect(scenario_send).to_have_text("一鍵交接給 AI")
        expect(scenario_send).to_have_accessible_description(help_text)
        clean_width(page)
        if width in (1440, 390):
            scenario_send.scroll_into_view_if_needed()
            capture(page, f"scenario-handoff-{width}.png")
        scenario_send.click()
        frame = page.frame_locator("#workbench-cockpit")
        expect(frame.locator("#cockpit-snapshot-notice")).to_contain_text("登入後")
        expect(frame.locator("#handoff-preview")).to_be_hidden()
        expect(frame.locator("#cockpit-snapshot-notice")).to_contain_text("已收到展示營運資料")
        frame.locator("#cockpit-email").fill("host@example.test")
        frame.locator("#cockpit-password").fill("fixture-only")
        frame.locator("#cockpit-sign-in").click()
        expect(frame.locator("#handoff-summary")).to_contain_text("缺勤 2 人")
        expect(frame.locator("#handoff-summary")).to_contain_text("尖峰人力不足 4 個時段")
        assert requests == {"auth": 1, "edge": 0, "logout": 0, "frame": 1}
        expect(frame.locator("#ai-source")).to_have_text("已收到營運資料，等待確認")
        expect(frame.locator("#handoff-summary")).to_contain_text("營運資料摘要")
        expect(frame.locator("#handoff-metadata")).to_contain_text("資料整理時間")
        expect(frame.locator("#handoff-metadata")).to_contain_text("資料有效期限")
        expect(frame.locator("#handoff-metadata")).to_contain_text("營運資料版本")
        expect(frame.locator("#ai-run")).to_be_disabled()
        expect(page.locator("body")).not_to_contain_text("快照")
        expect(frame.locator("body")).not_to_contain_text("快照")
        assert frame.locator("body").evaluate("(body) => body.scrollWidth <= innerWidth")
        if width in (1440, 390):
            capture(page, f"drawer-{width}.png")
        frame.locator("#handoff-accept").click()
        expect(frame.locator("#handoff-mode")).to_have_text("目前使用的營運資料")
        expect(frame.locator("#handoff-status")).to_contain_text("另行送出分析或問答")
        expect(frame.locator("#ai-source")).to_have_text("已接收營運資料｜店長管理中心")
        expect(frame.locator("#ai-run")).to_be_enabled()
        assert requests["edge"] == 0
        if width == 1440:
            child = page.locator("#workbench-cockpit").element_handle().content_frame()
            for origin, source in [(FOREIGN, "parent"), (SHOW, "window")]:
                rejected = child.evaluate(f"""origin => {{
                    const id = crypto.randomUUID();
                    dispatchEvent(new MessageEvent('message', {{ origin, source: {source},
                      data: snapshotChannel.packet('offer', id) }}));
                    parent.postMessage(snapshotChannel.packet('test-barrier', id), snapshotChannel.exhibition);
                    return id;
                }}""", origin)
                page.wait_for_function("(id) => channelLog.some(p => p.step === 'test-barrier' && p.id === id)", arg=rejected)
                assert page.evaluate("(id) => !channelLog.some(p => p.step === 'ready' && p.id === id)", rejected)
            original = child.evaluate("""() => {
                const {id, nonce, bytes} = channelLog.find(p => p.step === 'snapshot');
                return {id, nonce, bytes: Array.from(new Uint8Array(bytes))};
            }""")
            page.evaluate("""data => {
                const peer = document.querySelector('#workbench-cockpit').contentWindow;
                peer.postMessage(snapshotChannel.packet('snapshot', data.id, {
                    nonce: data.nonce, bytes: Uint8Array.from(data.bytes).buffer
                }), snapshotChannel.cockpit);
                peer.postMessage(snapshotChannel.packet('test-barrier', data.id), snapshotChannel.cockpit);
            }""", original)
            child.wait_for_function("() => channelLog.some(p => p.step === 'test-barrier')")
            expect(frame.locator("#ai-run")).to_be_enabled()
            outcome = page.evaluate("""bytes => new Promise(resolve => {
              const peer = document.querySelector('#workbench-cockpit').contentWindow;
              const id = crypto.randomUUID();
              const old = JSON.parse(new TextDecoder().decode(Uint8Array.from(bytes)));
              old.snapshot.capturedAt = new Date(Date.now() - 31 * 60 * 1000).toISOString();
              old.snapshot.sourceUpdatedAt = null;
              const listener = event => {
                if (event.origin !== snapshotChannel.cockpit || event.source !== peer || event.data?.id !== id) return;
                if (event.data.step === 'ready') peer.postMessage(snapshotChannel.packet('snapshot', id, {
                  nonce: event.data.nonce, bytes: new TextEncoder().encode(JSON.stringify(old)).buffer
                }), snapshotChannel.cockpit);
                if (event.data.step === 'done') {
                  removeEventListener('message', listener);
                  resolve(event.data.result);
                }
              };
              addEventListener('message', listener);
              setTimeout(() => { removeEventListener('message', listener); resolve('timeout'); }, 3000);
              peer.postMessage(snapshotChannel.packet('offer', id), snapshotChannel.cockpit);
            })""", original["bytes"])
            assert outcome == "rejected"
            expect(frame.locator("#ai-run")).to_be_enabled()
            frame.locator("#ai-run").click()
            expect(frame.locator("#ai-connection")).to_have_text("服務未啟用")

        page.locator("#workbench-drawer-close").click()
        expect(page.locator("#workbench-drawer")).to_be_hidden()
        nav(page, "ai")
        expect(frame.locator("#cockpit-workspace")).to_be_visible()
        assert requests["auth"] == requests["frame"] == 1
        frame.locator("#handoff-reset").click()
        expect(frame.locator("#handoff-preview")).to_be_hidden()
        frame.locator("#ai-question").press("Escape")
        expect(page.locator("#workbench-drawer")).to_be_hidden()
        page.locator('[data-workbench-scenario="inventory"]').click()
        page.locator('[data-snapshot-send="scenario"]').click()
        expect(frame.locator("#handoff-metadata")).to_contain_text("商品庫存不足及補貨申請")
        frame.locator("#cockpit-sign-out").click()
        expect(frame.locator("#handoff-preview")).to_be_hidden()
        expect(frame.locator("#cockpit-workspace")).to_be_hidden()
        assert requests["auth"] == requests["logout"] == requests["frame"] == 1
        page.locator("#workbench-drawer-close").click()
        clean_width(page)
        assert page.evaluate("() => window.noReload && performance.getEntriesByType('navigation').length === 1")
        if width == 1440:
            outsider = context.new_page()
            with outsider.expect_console_message(
                predicate=lambda message: "frame-ancestors" in message.text
            ):
                outsider.goto(FOREIGN)
            expect(outsider.frame_locator("iframe").locator("#cockpit-login")).to_have_count(0)
        assert not errors, errors
        context.close()
        print(f"{width}x{height}: SPA, roles, six operations, reminders, workspaces, partners and persistent secure AI drawer passed")
    browser.close()
