import {
  createMockReminderTransport, createReminderDemo, reminderHour, reminderRetryDelay, reminderStatuses,
  reminderTime, reminderTitles
} from './appointment-reminder-demo.mjs';

const $ = id => document.getElementById(id);
const status = $('demo-status');
const transportMode = $('line-mode');
const preview = $('template');
const consentLine = $('consent-line');
const consentEmail = $('consent-email');
const captions = { draft: '待確認', confirmed: '已確認', cancelled: '已取消' };
const attemptOutcome = {
  accepted: '替身已受理', unavailable: '確定失敗', retryable: '暫時失敗', unknown: '結果不明'
};
let transport;
let demo;
let busy = false;

function node(tag, text, className) {
  const item = document.createElement(tag);
  item.textContent = text;
  if (className) item.className = className;
  return item;
}

function render() {
  const { appointment, now, consent, intents, activity } = demo.view();
  const confirmed = appointment.status === 'confirmed';
  $('case-id').textContent = appointment.caseId + ' · 虛構案件';
  $('appointment-status').textContent = captions[appointment.status];
  $('appointment-time').textContent = reminderTime(appointment.startsAt);
  $('demo-clock').textContent = reminderTime(now);
  $('message-preview').textContent = demo.preview(preview.value);
  $('confirm').disabled = busy || appointment.status !== 'draft' || now >= appointment.startsAt;
  $('reschedule').disabled = busy || !confirmed || now >= appointment.startsAt;
  $('cancel').disabled = busy || !confirmed || now >= appointment.startsAt;
  $('go-24').disabled = busy || !confirmed || appointment.startsAt - 24 * reminderHour < now;
  $('go-1').disabled = busy || !confirmed || appointment.startsAt - reminderHour < now;
  for (const id of ['advance', 'tick', 'reset-demo', 'line-mode']) $(id).disabled = busy;
  $('withdraw').disabled = busy || !consent.line;
  consentLine.disabled = busy || appointment.status === 'cancelled';
  consentEmail.disabled = consentLine.disabled || !consent.line;
  consentLine.checked = consent.line;
  consentEmail.checked = consent.email;

  $('history-count').textContent = intents.length + ' 筆通知';
  $('history-empty').hidden = Boolean(intents.length);
  $('history-list').replaceChildren(...intents.slice().reverse().map(job => {
    const row = document.createElement('li');
    const title = document.createElement('div');
    title.className = 'history-line';
    title.append(
      node('strong', reminderTitles[job.kind] + ' · 版本 ' + job.revision),
      node('span', reminderStatuses[job.status], 'tag')
    );
    row.append(title, node('small', '排程 ' + reminderTime(job.dueAt) + (job.reason ? ' · ' + job.reason : '')));
    if (job.attempts.length) {
      const attempts = document.createElement('ul');
      attempts.className = 'history-attempts';
      attempts.append(...job.attempts.map(attempt => node('li',
        `${reminderTime(attempt.at)} · ${attempt.channel} · ${attempt.recipient} · ${attemptOutcome[attempt.outcome]}`)));
      row.append(attempts);
    }
    return row;
  }));
  $('activity').hidden = !activity.length;
  $('activity-list').replaceChildren(...activity.slice().reverse().map(entry =>
    node('li', reminderTime(entry.at) + ' · ' + entry.text)));
}

function reset() {
  transport = createMockReminderTransport();
  demo = createReminderDemo({ transport });
  transportMode.value = 'accepted';
  preview.value = 'confirmed';
  status.textContent = '可先勾選通知同意，再確認預約。';
  render();
}

async function run(action) {
  if (busy) return;
  busy = true;
  try {
    action();
    status.textContent = '正在檢查到期通知…';
    render();
    const count = await demo.processDue();
    status.textContent = count ? `本輪執行 ${count} 筆本機通知，結果見通知歷程。` : '本輪沒有可發送的通知。';
  } finally {
    busy = false;
    render();
  }
}

$('reset-demo').addEventListener('click', reset);
preview.addEventListener('change', render);
transportMode.addEventListener('change', () => transport.setLineMode(transportMode.value));
consentLine.addEventListener('change', () => {
  demo.setConsent({ line: consentLine.checked, email: consentLine.checked && consentEmail.checked });
  status.textContent = consentLine.checked ? '已啟用此案件 LINE 通知。' : '已關閉此案件所有通知。';
  render();
});
consentEmail.addEventListener('change', () => {
  demo.setConsent({ line: true, email: consentEmail.checked });
  status.textContent = consentEmail.checked ? '已同意 Email 備援。' : '已取消 Email 備援。';
  render();
});
$('withdraw').addEventListener('click', () => {
  demo.setConsent({ line: false, email: false });
  status.textContent = '已撤回同意，待發送的通知已停止。';
  render();
});
$('confirm').addEventListener('click', () => run(() => { demo.confirm(); preview.value = 'confirmed'; }));
$('reschedule').addEventListener('click', () => run(() => {
  demo.reschedule(demo.view().appointment.startsAt + 48 * reminderHour);
  preview.value = 'rescheduled';
}));
$('cancel').addEventListener('click', () => run(() => { demo.cancel(); preview.value = 'cancelled'; }));
for (const [id, hours] of [['go-24', 24], ['go-1', 1]]) {
  $(id).addEventListener('click', () => run(() => {
    demo.advanceTo(demo.view().appointment.startsAt - hours * reminderHour);
    preview.value = hours === 24 ? 'before24' : 'before1';
  }));
}
$('advance').addEventListener('click', () => run(() => demo.advanceTo(demo.view().now + reminderRetryDelay)));
$('tick').addEventListener('click', () => run(() => {}));
reset();

// The same-origin workbench mounts this presentation in a persistent modal.
if (window.frameElement?.id === 'workbench-reminders') {
  document.querySelector('a[href="./exhibition.html"]').hidden = true;
  document.documentElement.classList.add('reminders-embedded');
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    const modal = window.parent.document.querySelector('#module-dialog');
    const frame = window.parent.document.querySelector('#workbench-reminders');
    if (frame?.contentWindow === window && modal?.open && !frame.hidden) modal.close();
  });
}
