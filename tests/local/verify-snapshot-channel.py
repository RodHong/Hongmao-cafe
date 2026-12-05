"""Verify the cross-origin handshake with real browser windows and local build files."""
import argparse
import json
import mimetypes
import subprocess
from datetime import datetime, timedelta, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[2]
SHOW = "https://hongmao-v2-exhibition.pages.dev"
COCKPIT = "https://hongmao-ai-cockpit.pages.dev"
AUTH = "https://fmaucoicgolaiwojdiiz.supabase.co"
parser = argparse.ArgumentParser()
parser.add_argument("--screenshots", type=Path)
args = parser.parse_args()


def sign_in(page):
    page.locator("#cockpit-email").fill("host@example.test")
    page.locator("#cockpit-password").fill("fixture-only")
    page.locator("#cockpit-sign-in").click()
    expect(page.locator("#cockpit-workspace")).to_be_visible()


def capture(locator, name):
    if args.screenshots:
        args.screenshots.mkdir(parents=True, exist_ok=True)
        locator.screenshot(path=args.screenshots / name, animations="disabled")


with TemporaryDirectory() as tmp, sync_playwright() as p:
    out = Path(tmp)
    exhibition, cockpit = out / "exhibition", out / "cockpit"
    for script, target in [("build-exhibition.mjs", exhibition), ("build-ai-cockpit.mjs", cockpit)]:
        subprocess.run(["node", str(ROOT / "scripts" / script), str(target)], check=True)
    config = (cockpit / "assets/ai-cockpit-config.js").read_text().replace(
        "publishableKey: ''", "publishableKey: 'sb_publishable_fixture'"
    )
    browser = p.chromium.launch(executable_path="/usr/bin/chromium", args=[
        "--no-sandbox", "--disable-background-timer-throttling", "--disable-renderer-backgrounding",
        "--disable-backgrounding-occluded-windows",
    ])
    for width, height in [(1440, 900), (390, 844)]:
        context = browser.new_context(viewport={"width": width, "height": height})
        context.set_default_timeout(7000)
        context.add_init_script("""window.packetLog = [];
          window.addEventListener('message', event => {
            if (event.data?.channel === 'hongmao-v2-snapshot-v1') packetLog.push(event.data);
          });""")
        receiver_available = True
        requests = {"auth": 0, "gemini": 0, "logout": 0}
        errors = []

        def route_request(route):
            url = urlsplit(route.request.url)
            origin = url.scheme + "://" + url.netloc
            if origin in (SHOW, COCKPIT) and route.request.method == "GET":
                base = exhibition if origin == SHOW else cockpit
                file = base / (url.path.lstrip("/") or "index.html")
                if file.name == "ai-cockpit-config.js" and origin == COCKPIT:
                    route.fulfill(content_type="text/javascript", body=config)
                    return
                if file.name == "ai-snapshot-receiver.js" and not receiver_available:
                    route.fulfill(content_type="text/javascript", body="function createCockpitSnapshotReceiver() { return { clear() {}, showPending() {} }; }")
                    return
                if file.is_file():
                    route.fulfill(content_type=mimetypes.guess_type(file.name)[0] or "text/plain", body=file.read_bytes())
                    return
            if origin == AUTH:
                headers = {
                    "access-control-allow-origin": COCKPIT,
                    "access-control-allow-methods": "POST, OPTIONS",
                    "access-control-allow-headers": "apikey, authorization, content-type",
                }
                if route.request.method == "OPTIONS":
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
                    requests["gemini"] += 1
            errors.append(route.request.url)
            route.abort()

        context.route("**/*", route_request)
        guest = context.new_page()
        guest.on("pageerror", lambda error: errors.append(str(error)))
        guest.goto(SHOW + "/staff.html?experience=manager&scenario=staffing")
        capture(guest.locator("#scenario-panel"), f"scenario-send-{width}.png")
        with guest.expect_popup() as popup:
            guest.locator('[data-snapshot-send="scenario"]').click()
        ai = popup.value
        ai.on("pageerror", lambda error: errors.append(str(error)))
        expect(ai.locator("#cockpit-snapshot-notice")).to_contain_text("登入後")
        expect(ai.locator("#handoff-preview")).to_be_hidden()
        expect(guest.locator('#scenario-panel [data-snapshot-export-status]')).to_contain_text("主持人登入")
        assert requests == {"auth": 0, "gemini": 0, "logout": 0}
        assert not urlsplit(ai.url).query and not urlsplit(ai.url).fragment
        sign_in(ai)
        expect(ai.locator("#handoff-summary")).to_contain_text("缺勤 2 人")
        expect(ai.locator("#handoff-summary")).to_contain_text("尖峰人力不足 4 個時段")
        expect(ai.locator("#handoff-metadata")).to_contain_text("一鍵交接")
        expect(ai.locator("#ai-run")).to_be_disabled()
        assert ai.evaluate("document.documentElement.scrollWidth <= innerWidth")
        capture(ai.locator(".cockpit-handoff"), f"cockpit-review-{width}.png")

        # Repeat the actual data packet from the bound opener. Its challenge was consumed.
        original = ai.evaluate("Array.from(packetLog.find(packet => packet.step === 'snapshot').bytes ? "
                               "new Uint8Array(packetLog.find(packet => packet.step === 'snapshot').bytes) : [])")
        handshake = ai.evaluate("({ id: packetLog.find(p => p.step === 'snapshot').id,"
                                " nonce: packetLog.find(p => p.step === 'snapshot').nonce })")
        ai.locator("#handoff-accept").click()
        expect(ai.locator("#ai-run")).to_be_enabled()
        guest.evaluate("""({handshake, original}) => {
            cockpitWindow.postMessage(snapshotChannel.packet('snapshot', handshake.id, {
              nonce: handshake.nonce, bytes: Uint8Array.from(original).buffer
            }), snapshotChannel.cockpit);
            cockpitWindow.postMessage(snapshotChannel.packet('test-barrier', handshake.id), snapshotChannel.cockpit);
        }""", {"handshake": handshake, "original": original})
        ai.wait_for_function("() => packetLog.some(p => p.step === 'test-barrier')")
        expect(ai.locator("#ai-run")).to_be_enabled()

        # The named tab stays on the same session after navigating the original exhibition tab.
        guest.goto(SHOW + "/staff.html?experience=manager&scenario=inventory")
        guest.locator('[data-snapshot-send="manager"]').click()
        expect(ai.locator("#handoff-metadata")).to_contain_text("商品庫存不足及補貨申請")
        expect(ai.locator("#ai-run")).to_be_disabled()
        assert len(context.pages) == 2 and requests["auth"] == 1 and requests["gemini"] == 0

        if width == 1440:
            # A same-origin unrelated window cannot use the pinned opener identity. Synthetic
            # MessageEvents let us isolate the two checks without allowing an actual foreign site.
            for origin, source in [("https://wrong.example.test", "opener"), (SHOW, "window")]:
                rejected_id = ai.evaluate(f"""origin => {{
                    const id = crypto.randomUUID();
                    dispatchEvent(new MessageEvent('message', {{
                      origin, source: {source}, data: snapshotChannel.packet('offer', id)
                    }}));
                    opener.postMessage(snapshotChannel.packet('test-barrier', id), snapshotChannel.exhibition);
                    return id;
                }}""", origin)
                guest.wait_for_function("(id) => packetLog.some(p => p.step === 'test-barrier' && p.id === id)", arg=rejected_id)
                assert guest.evaluate("(id) => !packetLog.some(p => p.step === 'ready' && p.id === id)", rejected_id)

            def post_invalid(raw_bytes):
                result = guest.evaluate("""bytes => new Promise(resolve => {
                    const id = crypto.randomUUID();
                    const listener = event => {
                      const packet = event.data;
                      if (event.origin !== snapshotChannel.cockpit || packet?.id !== id) return;
                      if (packet.step === 'ready') {
                        cockpitWindow.postMessage(snapshotChannel.packet('snapshot', id, {
                          nonce: packet.nonce, bytes: Uint8Array.from(bytes).buffer
                        }), snapshotChannel.cockpit);
                      } else if (packet.step === 'done') {
                        removeEventListener('message', listener);
                        resolve(packet.result);
                      }
                    };
                    addEventListener('message', listener);
                    setTimeout(() => { removeEventListener('message', listener); resolve('timeout'); }, 3000);
                    cockpitWindow.postMessage(snapshotChannel.packet('offer', id), snapshotChannel.cockpit);
                })""", list(raw_bytes))
                assert result == "rejected"
                expect(ai.locator("#handoff-metadata")).to_contain_text("商品庫存不足及補貨申請")

            forged = json.loads(bytes(original))
            forged["snapshot"]["unexpected"] = "fixture"
            post_invalid(json.dumps(forged).encode())
            post_invalid(b"x" * (32768 + 1))
            stale = json.loads(bytes(original))
            stale["snapshot"]["capturedAt"] = (datetime.now(timezone.utc) - timedelta(minutes=31)).isoformat(timespec="seconds")
            stale["snapshot"]["sourceUpdatedAt"] = None
            post_invalid(json.dumps(stale).encode())

        ai.locator("#cockpit-sign-out").click()
        expect(ai.locator("#cockpit-sign-in")).to_be_enabled()
        expect(ai.locator("#handoff-preview")).to_be_hidden()
        expect(ai.locator("#cockpit-snapshot-notice")).to_be_hidden()
        sign_in(ai)
        expect(ai.locator("#handoff-preview")).to_be_hidden()
        expect(ai.locator("#ai-source")).to_have_text("駕駛艙本機展示資料")
        ai.close()

        if width == 1440:
            receiver_available = False
            with guest.expect_popup() as unresponsive:
                guest.locator('[data-snapshot-send="scenario"]').click()
            unresponsive.value.close()
            expect(guest.locator('#scenario-panel [data-snapshot-export-status]')).to_contain_text("駕駛艙已關閉")
            with guest.expect_popup() as unresponsive:
                guest.locator('[data-snapshot-send="scenario"]').click()
            guest.evaluate("""() => {
                const now = performance.now.bind(performance);
                performance.now = () => now() + 13000;
            }""")
            expect(guest.locator('#scenario-panel [data-snapshot-export-status]')).to_contain_text("交接逾時")
            unresponsive.value.close()

        # With no open connected tab, a blocked popup leaves the existing JSON fallback usable.
        guest.evaluate("window.open = () => null")
        guest.locator('[data-snapshot-send="scenario"]').click()
        expect(guest.locator('#scenario-panel [data-snapshot-export-status]')).to_contain_text("瀏覽器封鎖")
        with guest.expect_download() as download:
            guest.locator('[data-snapshot-export="scenario"]').click()
        assert json.loads(download.value.path().read_bytes())["source"]["scenario"] == "inventory"
        assert requests == {"auth": 2, "gemini": 0, "logout": 1}
        assert not errors, errors
        context.close()
        print(f"{width}x{height}: real cross-origin windows, login gate, nonce consumption, same-session reuse, logout, and JSON fallback passed")
    browser.close()
