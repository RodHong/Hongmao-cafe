'use strict';

function createCockpitSnapshotReceiver(configured, isSignedIn) {
  const notice = document.querySelector('#cockpit-snapshot-notice');
  const peer = snapshotChannel.embedded ? window.parent : window.opener;
  let challenge = null;
  let pending = null;
  let expiryTimer;

  function clearPending() {
    pending = null;
    clearTimeout(expiryTimer);
    localStatus(notice, '');
  }

  function showPending() {
    const file = pending;
    clearPending();
    if (file) {
      try {
        snapshotHandoff.checkFreshness(file);
        cockpitHandoff.stage(file, '一鍵交接給 AI');
      } catch (error) {
        localStatus(notice, error.message + ' 也可使用「載入營運資料」。', true);
      }
    }
  }

  function reply(step, id, fields) {
    peer.postMessage(snapshotChannel.packet(step, id, fields), snapshotChannel.exhibition);
  }

  if (configured && location.origin === snapshotChannel.cockpit && peer) {
    if (snapshotChannel.embedded) {
      document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && !event.defaultPrevented) reply('drawer-close', crypto.randomUUID());
      });
    }
    window.addEventListener('message', event => {
      if (event.origin !== snapshotChannel.exhibition || event.source !== peer) return;
      const packet = event.data;
      const now = performance.now();
      if (snapshotChannel.matches(packet, 'offer')) {
        if (!challenge || challenge.id !== packet.id || now >= challenge.until) {
          challenge = { id: packet.id, nonce: crypto.randomUUID(), until: now + snapshotChannel.timeout };
        }
        reply('ready', packet.id, { nonce: challenge.nonce });
        return;
      }
      if (!snapshotChannel.matches(packet, 'snapshot', ['nonce', 'bytes']) || !challenge ||
          packet.id !== challenge.id || packet.nonce !== challenge.nonce || now >= challenge.until) return;

      // Consume the challenge before decoding so the same packet cannot be used twice.
      challenge = null;
      let file;
      try {
        if (!(packet.bytes instanceof ArrayBuffer)) throw new snapshotHandoff.HandoffError('schema');
        file = snapshotHandoff.decode(packet.bytes);
      } catch {
        reply('done', packet.id, { result: 'rejected' });
        return;
      }
      clearPending();
      pending = file;
      const signedIn = isSignedIn();
      if (signedIn) {
        showPending();
      } else {
        localStatus(notice, '已收到展示營運資料。主持人登入後即可檢視營運資料摘要並採用。');
        expiryTimer = setTimeout(() => {
          clearPending();
          localStatus(notice, '營運資料已過期，請回展示站重新傳送。', true);
        }, snapshotHandoff.expiresAt(file) - Date.now());
      }
      reply('done', packet.id, { result: signedIn ? 'review' : 'sign-in' });
    });
  }

  return {
    clear() {
      challenge = null;
      clearPending();
    },
    showPending
  };
}
