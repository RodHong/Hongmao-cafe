'use strict';

let cockpitWindow;
let snapshotTransfer;
const manualFallback = '可改用同區的「匯出 AI 營運快照」，再到駕駛艙手動匯入。';

function finishSnapshotTransfer(message, error = false) {
  if (!snapshotTransfer) return;
  clearInterval(snapshotTransfer.timer);
  if (message) {
    localStatus(snapshotTransfer.status, message, error);
    if (workbenchEnabled && workbenchDrawer.open) {
      localStatus(workbenchDrawerStatus, error ? message : '', error);
    }
  }
  snapshotTransfer = null;
}

function sendSnapshotToCockpit(bytes, status) {
  if (snapshotTransfer) {
    localStatus(status, '正在交接快照，請等候駕駛艙回應。');
    return;
  }
  if (location.origin !== snapshotChannel.exhibition) {
    localStatus(status, '一鍵交接僅支援核定的公開展示站。' + manualFallback, true);
    return;
  }

  let peer;
  if (workbenchEnabled) {
    peer = openWorkbenchDrawer();
    if (!peer) {
      localStatus(status, '無法載入核定的駕駛艙側欄。' + manualFallback, true);
      return;
    }
  } else try {
    if (!cockpitWindow || cockpitWindow.closed) {
      cockpitWindow = window.open('', snapshotChannel.windowName);
      if (!cockpitWindow) {
        localStatus(status, '瀏覽器封鎖駕駛艙分頁。請允許開啟新分頁後重試。' + manualFallback, true);
        return;
      }
      try {
        if (cockpitWindow.location.href === 'about:blank' && cockpitWindow.opener === window) {
          cockpitWindow.location.replace(snapshotChannel.cockpit + '/');
        }
      } catch (error) {
        // A reused cockpit is cross-origin; only its handshake can identify it.
        if (error.name !== 'SecurityError') throw error;
      }
    }
    peer = cockpitWindow;
    cockpitWindow.focus();
  } catch {
    localStatus(status, '無法開啟或切換到駕駛艙分頁。' + manualFallback, true);
    return;
  }

  const id = crypto.randomUUID();
  const until = performance.now() + snapshotChannel.timeout;
  const tick = () => {
    if (!peer || peer.closed) {
      finishSnapshotTransfer('駕駛艙已關閉或瀏覽器隔離了分頁。請重試。' + manualFallback, true);
    } else if (performance.now() >= until) {
      finishSnapshotTransfer('交接逾時，未收到核定駕駛艙的確認。請確認分頁及部署版本。' + manualFallback, true);
    } else if (!snapshotTransfer.sent) {
      peer.postMessage(snapshotChannel.packet('offer', id), snapshotChannel.cockpit);
    }
  };
  snapshotTransfer = { id, until, status, peer, bytes: bytes.buffer, sent: false, timer: setInterval(tick, 250) };
  localStatus(status, workbenchEnabled ? '正在交接快照至駕駛艙側欄。' : '正在交接快照。若分頁未自動切換，請選取 AI 駕駛艙分頁。');
  tick();
}

window.addEventListener('message', event => {
  const transfer = snapshotTransfer;
  if (!transfer || event.origin !== snapshotChannel.cockpit || event.source !== transfer.peer ||
      performance.now() >= transfer.until || event.data?.id !== transfer.id) return;
  const packet = event.data;
  if (!transfer.sent && snapshotChannel.matches(packet, 'ready', ['nonce']) && snapshotChannel.validId(packet.nonce)) {
    transfer.sent = true;
    transfer.peer.postMessage(snapshotChannel.packet('snapshot', transfer.id, {
      nonce: packet.nonce, bytes: transfer.bytes
    }), snapshotChannel.cockpit);
    transfer.bytes = null;
  } else if (transfer.sent && snapshotChannel.matches(packet, 'done', ['result'])) {
    if (packet.result === 'review') finishSnapshotTransfer('駕駛艙已收到快照。請由主持人核對及採用。');
    else if (packet.result === 'sign-in') finishSnapshotTransfer('駕駛艙已收到快照。請由主持人登入後核對。');
    else if (packet.result === 'rejected') finishSnapshotTransfer('駕駛艙拒絕此快照，請重新擷取。' + manualFallback, true);
  }
});
window.addEventListener('pagehide', () => finishSnapshotTransfer());

for (const button of document.querySelectorAll('[data-snapshot-export], [data-snapshot-send]')) {
  button.addEventListener('click', () => {
    const scenario = demoStore.scenario()?.id ?? null;
    const entry = button.dataset.snapshotSend ?? button.dataset.snapshotExport;
    const allowed = entry === 'scenario'
      ? scenario !== null && !document.querySelector('#scenario-panel').hidden
      : account?.canManage && !managerPanel.hidden;
    if (!account || !allowed) return;

    const status = button.parentElement.querySelector('[data-snapshot-export-status]');
    try {
      const bytes = snapshotHandoff.encode(aiSnapshotProvider.readSummary(), managerPanel.hidden ? 'staff' : 'manager', scenario);
      if (button.hasAttribute('data-snapshot-send')) {
        sendSnapshotToCockpit(bytes, status);
        return;
      }
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'hongmao-ai-snapshot-' + (scenario ?? 'free') + '.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      localStatus(status, '已匯出虛構營運快照，可於 30 分鐘內交由主持人匯入。');
    } catch (error) {
      localStatus(status, error instanceof snapshotHandoff.HandoffError ? error.message : '無法擷取展示快照。', true);
    }
  });
}
