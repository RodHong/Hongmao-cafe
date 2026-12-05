'use strict';

const cockpitProject = 'https://fmaucoicgolaiwojdiiz.supabase.co';
const cockpitSessionLimit = 60 * 60 * 1000;
const cockpitLogin = document.querySelector('#cockpit-login');
const cockpitEmail = document.querySelector('#cockpit-email');
const cockpitPassword = document.querySelector('#cockpit-password');
const cockpitLoginButton = document.querySelector('#cockpit-sign-in');
const cockpitLogout = document.querySelector('#cockpit-sign-out');
const cockpitLoginStatus = document.querySelector('#cockpit-login-status');
const cockpitPanel = document.querySelector('#cockpit-workspace');
const cockpitSessionStatus = document.querySelector('#cockpit-session');
const cockpitConfigured = window.location.protocol === 'https:' &&
  cockpitDeployment.origin === window.location.origin &&
  window.location.origin !== 'https://rodhong.github.io' &&
  /^sb_publishable_[\w-]+$/.test(cockpitDeployment.publishableKey);

const cockpitConfig = Object.freeze({
  endpoint: cockpitProject + '/functions/v1/hongmao-v2-ai',
  edgeOrigin: cockpitProject,
  publishableKey: cockpitDeployment.publishableKey
});

function configureCockpitReturn() {
  if (snapshotChannel.embedded) return;
  const link = document.querySelector('#cockpit-exhibition-return');
  const href = cockpitDeployment.exhibitionHome;
  if (href) {
    try {
      const url = new URL(href);
      if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return;
      link.href = url.href;
      link.rel = 'noreferrer';
    } catch {
      return;
    }
  } else if (window.location.pathname.endsWith('/ai-cockpit.html')) {
    link.href = './exhibition.html';
  } else {
    return;
  }
  link.hidden = false;
}

configureCockpitReturn();

function createCockpitAuth(onChange) {
  let session = null;
  let signInRequest = null;
  let expiryTimer;
  const authHeaders = { apikey: cockpitDeployment.publishableKey };

  function clear(reason = '') {
    const token = session?.token;
    session = null;
    clearTimeout(expiryTimer);
    signInRequest?.abort();
    signInRequest = null;
    onChange(null, reason, true);
    return token;
  }

  function accessToken() {
    if (session && Date.now() >= session.expiresAt) clear('主持人工作階段已到期，請重新登入。');
    return session?.token ?? null;
  }

  function revoke(token) {
    if (!token) return Promise.resolve();
    return fetch(cockpitProject + '/auth/v1/logout?scope=local', {
      method: 'POST', headers: { ...authHeaders, Authorization: 'Bearer ' + token },
      credentials: 'omit', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(8000)
    }).then(response => {
      if (!response.ok && response.status !== 401) throw new Error('logout unavailable');
    });
  }

  return {
    accessToken,
    clear,
    revoke,
    async signIn(email, password) {
      if (!cockpitConfigured || signInRequest || session) return;
      const request = new AbortController();
      signInRequest = request;
      try {
        const response = await fetch(cockpitProject + '/auth/v1/token?grant_type=password', {
          method: 'POST', headers: { ...authHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password }), credentials: 'omit', cache: 'no-store', redirect: 'error',
          signal: AbortSignal.any([request.signal, AbortSignal.timeout(8000)])
        });
        if (!response.ok) throw new AiServiceError('UNAUTHORIZED', '登入失敗，請確認專用 V2 展示帳號或稍後重試。');
        const { access_token: token, expires_in: seconds } = await response.json();
        if (typeof token !== 'string' || token.length > 4096 || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token) ||
            typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) {
          throw new Error('invalid auth response');
        }
        if (signInRequest !== request || request.signal.aborted) return;
        const lifetime = Math.min(seconds * 1000, cockpitSessionLimit);
        session = { token, expiresAt: Date.now() + lifetime };
        expiryTimer = setTimeout(() => clear('主持人工作階段已到期，請重新登入。'), lifetime);
        onChange(session.expiresAt, '');
      } catch (error) {
        if (signInRequest !== request) return;
        onChange(null, error instanceof AiServiceError ? error.message : '登入服務暫時無法使用，請稍後重試。');
      } finally {
        if (signInRequest === request) signInRequest = null;
      }
    }
  };
}

const cockpitSnapshotReceiver = createCockpitSnapshotReceiver(cockpitConfigured, () => !cockpitPanel.hidden);
const cockpitAuth = createCockpitAuth((expiresAt, reason, cleared) => {
  if (cleared) cockpitSnapshotReceiver.clear();
  const signedIn = expiresAt !== null;
  cockpitPanel.hidden = !signedIn;
  cockpitLogout.hidden = !signedIn;
  cockpitLogin.hidden = signedIn;
  cockpitSessionStatus.textContent = signedIn
    ? '主持人已登入 · ' + aiFormatTime(new Date(expiresAt).toISOString()) + ' 到期'
    : cockpitConfigured ? '等待主持人登入' : '服務未啟用';
  setAiGeminiTestSession(signedIn ? cockpitAuth.accessToken : null, cockpitConfig);
  if (signedIn) {
    aiConnection.textContent = '主持人已登入。首次分析由服務端驗證管理權限。';
    aiRunButton.focus();
    cockpitSnapshotReceiver.showPending();
  }
  localStatus(cockpitLoginStatus, reason, Boolean(reason));
});

if (!cockpitConfigured) {
  for (const input of [cockpitEmail, cockpitPassword, cockpitLoginButton]) input.disabled = true;
  localStatus(cockpitLoginStatus, '服務未啟用。此頁須部署於核准的獨立 HTTPS 網址，由主持人配置後登入。');
}
refreshAiMetadata();
aiShowBusy(false);

cockpitLogin.addEventListener('submit', async event => {
  event.preventDefault();
  if (!cockpitConfigured || cockpitLoginButton.disabled) return;
  const email = cockpitEmail.value;
  const password = cockpitPassword.value;
  cockpitLogin.reset();
  cockpitLoginButton.disabled = true;
  localStatus(cockpitLoginStatus, '正在驗證主持人工作階段…');
  await cockpitAuth.signIn(email, password);
  cockpitLoginButton.disabled = false;
});

cockpitLogout.addEventListener('click', async () => {
  const token = cockpitAuth.clear();
  localStatus(cockpitLoginStatus, '已清除此裝置的工作階段。');
  const revoke = cockpitAuth.revoke(token);
  cockpitLoginButton.disabled = true;
  try {
    await revoke;
  } catch {
    localStatus(cockpitLoginStatus, '已登出此頁。遠端登出未確認，請通知主持人。', true);
  } finally {
    cockpitLoginButton.disabled = false;
    cockpitEmail.focus();
  }
});
document.addEventListener('hongmao-cockpit-auth-rejected', event => {
  const token = cockpitAuth.clear(event.detail === 403
    ? '此帳號沒有真實 AI 展示權限，請用授權的主持帳號重新登入。'
    : '工作階段已失效，請重新登入。');
  void cockpitAuth.revoke(token).catch(() => {});
  cockpitEmail.focus();
});
window.addEventListener('pagehide', () => {
  if (cockpitConfigured) cockpitAuth.clear();
});
