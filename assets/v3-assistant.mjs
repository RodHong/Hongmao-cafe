import { requestPublicAi } from './public-ai.mjs';

const launch = document.querySelector('#v3-assistant-launch');
const panel = document.querySelector('#v3-assistant');
const close = document.querySelector('#v3-assistant-close');
const context = document.querySelector('#v3-assistant-context');
const log = document.querySelector('#v3-conversation');
const feedback = document.querySelector('#v3-ai-feedback');
const form = document.querySelector('#v3-ai-form');
const input = document.querySelector('#v3-ai-question');
const send = document.querySelector('#v3-ai-send');
const analyze = document.querySelector('#v3-ai-analyze');
const recordState = document.querySelector('#v3-ai-record-state');
const records = document.querySelector('#v3-ai-records');
const enabled = document.documentElement.dataset.liveAi === 'staffing';
let opener;
let pending;
let lastAnswer = '';
let lastQuestion = '';
const compact = matchMedia('(max-width: 720px)');

function updateWorkspaceFocus() {
  workspace.inert = !panel.hidden && compact.matches;
}

compact.addEventListener('change', updateWorkspaceFocus);

function openPanel(sop, source) {
  opener = source ?? launch;
  launch.setAttribute('aria-expanded', 'true');
  panel.hidden = false;
  document.body.classList.add('v3-assistant-open');
  if (!input.value && sop) input.placeholder = '例如：尖峰缺勤時，店員應先處理哪些工作？';
  else input.placeholder = '輸入問題或接續追問';
  input.focus({ preventScroll: true });
  updateWorkspaceFocus();
}

function closePanel() {
  panel.hidden = true;
  updateWorkspaceFocus();
  document.body.classList.remove('v3-assistant-open');
  launch.setAttribute('aria-expanded', 'false');
  if (opener?.isConnected && opener.getClientRects().length) opener.focus({ preventScroll: true });
  else launch.focus({ preventScroll: true });
}

function labelContext() {
  context.textContent = enabled
    ? '目前連線案例：午餐尖峰缺勤。尚未讀取工作台即時資料。'
    : '此預覽的線上 AI 服務尚未啟用。';
}

function setBusy(busy) {
  send.disabled = analyze.disabled = busy || !enabled;
  panel.setAttribute('aria-busy', String(busy));
}

function renderRecords() {
  let saved = [];
  try { saved = demoStore.read().v3AiWork ?? []; } catch { /* Workbench displays data error. */ }
  records.replaceChildren(...saved.slice(0, 5).map(row => {
    const item = element('li');
    item.append(element('strong', row.label), element('p', row.model + ' · ' + smartTaskTime.format(new Date(row.finishedAt)), 'muted'),
      element('p', row.summary));
    return item;
  }));
  recordState.textContent = pending ? '正在處理一筆 AI 請求。' :
    saved.length ? '最近完成的 AI 工作（固定缺勤案例）' : '尚無已完成的 AI 工作。';
}

function addMessage(label, text) {
  const card = element('article', null, 'v3-message');
  card.append(element('strong', label), element('p', text));
  log.append(card);
  while (log.children.length > 12) log.firstElementChild.remove();
  log.scrollTop = log.scrollHeight;
  return card;
}

function appendAnswer(result, workContext) {
  const card = addMessage(result.model, result.text);
  if (result.recommendations.length) {
    const list = element('ul');
    list.append(...result.recommendations.map(line => element('li', line)));
    card.append(list);
  }
  card.append(element('p', result.sources.length ? '檢索來源：' + result.sources.map(row => row.title).join('、')
    : '此回應未附知識檢索來源。', 'muted'));
  const create = element('button', '加入任務', 'logout');
  create.type = 'button';
  create.addEventListener('click', async () => {
    create.disabled = true;
    try {
      if (workContext !== demoStore.scenario()) throw new Error('此情境已變更。');
      const owner = currentSmartRole();
      const id = 'ai/' + result.requestId;
      const time = new Date().toISOString();
      await demoStore.update(data => {
        data.smartTasks ??= [];
        if (data.smartTasks.some(row => row.id === id)) return false;
        data.smartTasks.push({ id, manual: true, assignedTo: owner, status: 'pending', createdAt: time, updatedAt: time,
          alert: { key: id, title: '跟進 AI 營運建議', priority: 'normal', owner,
            reason: result.model + ' · 固定缺勤案例', suggestion: result.recommendations[0] ?? result.text, module: 'assistant' } });
      }, { preserveUpdatedAt: true });
      create.textContent = '已加入任務';
    } catch {
      feedback.textContent = '未能儲存任務，請再試一次。';
      create.disabled = false;
    }
  });
  card.append(create);
}

function followUp(question) {
  const previous = lastQuestion ? '前一問：' + lastQuestion.slice(0, 48) +
    '\n前一答：' + lastAnswer.slice(0, 64) + '\n追問：' : '';
  return previous && question.length + previous.length <= 300 ? previous + question : question;
}

async function run(operation) {
  if (!enabled || pending) return;
  const question = input.value.trim();
  if (operation === 'question' && !question) return;
  const request = new AbortController();
  const workContext = demoStore.scenario();
  pending = request;
  setBusy(true);
  renderRecords();
  feedback.textContent = '正在等待 AI 回應……';
  if (operation === 'question') {
    addMessage('你', question);
    input.value = '';
  }
  try {
    const result = await requestPublicAi(operation, operation === 'question' ? followUp(question) : null, request.signal);
    if (pending !== request || workContext !== demoStore.scenario()) return;
    lastQuestion = operation === 'question' ? question : '分析尖峰缺勤';
    lastAnswer = result.text;
    appendAnswer(result, workContext);
    feedback.textContent = '已收到 AI 回應。';
    try {
      await demoStore.update(data => {
        if (pending !== request || workContext !== demoStore.scenario()) return false;
        data.v3AiWork ??= [];
        data.v3AiWork.unshift({ requestId: result.requestId, label: operation === 'question' ? '營運問答' : '缺勤案例分析',
          model: result.model, finishedAt: new Date().toISOString(), summary: result.text.slice(0, 500) });
        data.v3AiWork.length = Math.min(5, data.v3AiWork.length);
      }, { preserveUpdatedAt: true });
    } catch {
      if (pending === request) feedback.textContent = '已收到 AI 回應，本機紀錄未能儲存。';
    }
  } catch {
    if (pending === request) {
      feedback.textContent = '目前無法取得 AI 回應，請稍後再試。';
      if (operation === 'question' && !input.value) input.value = question;
    }
  } finally {
    if (pending === request) {
      pending = null;
      setBusy(false);
      renderRecords();
    }
  }
}

launch.addEventListener('click', () => {
  delete launch.dataset.autoOpen;
  if (panel.hidden) openPanel(false, launch);
  else closePanel();
});
close.addEventListener('click', closePanel);
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !panel.hidden && panel.contains(document.activeElement)) closePanel();
});
document.addEventListener('click', event => {
  const trigger = event.target.closest('[data-open-assistant]');
  if (trigger) openPanel(trigger.dataset.openAssistant === 'sop', trigger);
});
window.addEventListener('hongmao-open-assistant', event => {
  openPanel(false, document.activeElement);
  addMessage(event.detail.task.alert.title, event.detail.task.alert.suggestion);
});
form.addEventListener('submit', event => {
  event.preventDefault();
  void run('question');
});
analyze.addEventListener('click', () => void run('analysis'));
window.addEventListener('hongmao-workbench-refresh', renderRecords);
window.addEventListener(demoResetEvent, () => {
  pending?.abort();
  pending = null;
  lastAnswer = lastQuestion = input.value = feedback.textContent = '';
  log.replaceChildren();
  setBusy(false);
  renderRecords();
});

labelContext();
setBusy(false);
renderRecords();
if (launch.dataset.autoOpen || new URLSearchParams(location.search).get('assistant') === 'open') launch.click();
