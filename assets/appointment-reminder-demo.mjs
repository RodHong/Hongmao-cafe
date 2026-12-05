export const reminderHour = 60 * 60 * 1000;
export const reminderRetryDelay = 5 * 60 * 1000;
export const reminderTitles = Object.freeze({
  confirmed: '預約成立', before24: '預約前 24 小時', before1: '預約前 1 小時',
  rescheduled: '改期確認', cancelled: '取消確認'
});
export const reminderStatuses = Object.freeze({
  queued: '待發送', sending: '傳輸中', retry_wait: '等待重試', accepted: '替身已受理',
  failed: '傳輸失敗', unknown: '結果不明', suppressed: '未發送', superseded: '已作廢', expired: '已過期'
});
export const reminderFixture = Object.freeze({
  caseId: 'DEMO-R102', service: '設備保養', timeZone: 'Asia/Taipei',
  clock: Date.parse('2026-12-08T09:00:00+08:00'),
  startsAt: Date.parse('2026-12-11T14:00:00+08:00')
});
const recipients = Object.freeze({ LINE: '展示收件者 L01', Email: '展示備援 E01' });
const outcomes = ['accepted', 'unavailable', 'retryable', 'unknown'];
const notSent = new Set(['queued', 'retry_wait']);
const formatter = new Intl.DateTimeFormat('zh-TW', {
  timeZone: reminderFixture.timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});

export const reminderTime = value => formatter.format(value);

function buildMessage(kind, appointment) {
  const when = reminderTime(appointment.startsAt);
  const action = {
    confirmed: `預約已成立，服務時間為 ${when}。`,
    before24: `預約前提醒，服務時間為 ${when}。`,
    before1: `預約即將開始，服務時間為 ${when}。`,
    rescheduled: `已確認改期，新服務時間為 ${when}。`,
    cancelled: `已確認取消原訂 ${when} 的預約。`
  };
  return `【烘貓咖啡｜展示】\n${appointment.service} · ${appointment.caseId}\n${action[kind]}\n通知偏好可於預約管理頁關閉。`;
}

// Adapter contract: async send({ environment, channel, recipient, idempotencyKey, message }).
// Hosted adapters will resolve server-owned recipients and credentials only after separate approval.
export function createMockReminderTransport(lineMode = 'accepted') {
  const accepted = new Set();
  let outcome = 'accepted';
  const adapter = {
    setLineMode(mode) {
      if (!outcomes.includes(mode)) throw new RangeError('無效的替身模式。');
      outcome = mode;
    },
    async send({ environment, channel, recipient, idempotencyKey }) {
      if (environment !== 'demo' || !Object.hasOwn(recipients, channel) || recipient !== recipients[channel]) {
        throw new Error('替身僅接受預設虛構收件者。');
      }
      if (accepted.has(idempotencyKey)) return 'accepted';
      const result = channel === 'LINE' ? outcome : 'accepted';
      if (result === 'accepted') accepted.add(idempotencyKey);
      return result;
    }
  };
  adapter.setLineMode(lineMode);
  return adapter;
}

export function createReminderDemo({ transport = createMockReminderTransport(), fixture = reminderFixture } = {}) {
  const { clock: firstTime, ...details } = fixture;
  const appointment = { ...details, status: 'draft', revision: 0 };
  const intents = new Map();
  const activity = [];
  let now = firstTime;
  let consent = { line: false, email: false };
  let inProgress = false;

  function record(text) {
    activity.push({ at: now, text });
  }

  function enqueue(kind, dueAt, expiresAt) {
    const key = `demo:${appointment.caseId}:${appointment.revision}:${kind}`;
    if (intents.has(key)) return;
    intents.set(key, {
      key, kind, revision: appointment.revision, dueAt, expiresAt,
      message: buildMessage(kind, appointment), status: consent.line ? 'queued' : 'suppressed',
      attempts: [], reason: consent.line ? '' : '沒有 LINE 通知同意'
    });
  }

  function scheduleReminders() {
    if (appointment.status !== 'confirmed' || !consent.line) return;
    const start = appointment.startsAt;
    for (const [kind, due, end] of [
      ['before24', start - 24 * reminderHour, start - reminderHour],
      ['before1', start - reminderHour, start]
    ]) {
      if (due < now) continue;
      const key = `demo:${appointment.caseId}:${appointment.revision}:${kind}`;
      const previous = intents.get(key);
      if (previous?.status === 'suppressed' && !previous.attempts.length) {
        Object.assign(previous, { status: 'queued', dueAt: due, reason: '' });
      } else {
        enqueue(kind, due, end);
      }
    }
  }

  function invalidateQueued(status, reason) {
    for (const job of intents.values()) {
      if (notSent.has(job.status)) Object.assign(job, { status, reason });
    }
  }

  const eligible = job => consent.line && job.revision === appointment.revision &&
    (job.kind === 'cancelled' ? appointment.status === 'cancelled' : appointment.status === 'confirmed');

  async function attempt(job, channel) {
    const entry = { channel, at: now, recipient: recipients[channel], outcome: 'unknown' };
    job.attempts.push(entry);
    try {
      const result = await transport.send({
        environment: 'demo', channel, recipient: entry.recipient,
        idempotencyKey: job.key + ':' + channel, message: job.message
      });
      if (outcomes.includes(result)) entry.outcome = result;
    } catch {
      // A thrown error cannot establish that the provider rejected delivery.
    }
    return entry.outcome;
  }

  async function dispatch(job) {
    job.status = 'sending';
    let result = await attempt(job, 'LINE');
    if (result === 'unavailable' && eligible(job) && consent.email && now < job.expiresAt) {
      result = await attempt(job, 'Email');
      job.status = result === 'accepted' ? 'accepted' : result === 'unknown' ? 'unknown' : 'failed';
    } else if (result === 'retryable' && eligible(job) && job.attempts.length < 2 &&
               now + reminderRetryDelay < job.expiresAt) {
      job.status = 'retry_wait';
      job.dueAt = now + reminderRetryDelay;
    } else {
      job.status = result === 'accepted' ? 'accepted' : result === 'unknown' ? 'unknown' : 'failed';
    }
    record(reminderTitles[job.kind] + ' · ' + job.attempts.at(-1).channel + ' · ' + reminderStatuses[job.status]);
  }

  return {
    view() {
      return structuredClone({ appointment, now, consent, intents: [...intents.values()], activity, inProgress });
    },
    preview(kind) {
      if (!Object.hasOwn(reminderTitles, kind)) throw new RangeError('無效的預覽。');
      return buildMessage(kind, appointment);
    },
    setConsent({ line, email }) {
      if (typeof line !== 'boolean' || typeof email !== 'boolean' || (email && !line)) {
        throw new RangeError('Email 備援須與 LINE 主通知分別同意。');
      }
      if (line === consent.line && email === consent.email) return;
      consent = { line, email };
      record(line ? '案件通知同意已更新' : '已撤回案件通知同意');
      if (line) scheduleReminders();
      else invalidateQueued('suppressed', '已撤回案件通知同意');
    },
    confirm() {
      if (appointment.status !== 'draft' || appointment.startsAt <= now) return false;
      Object.assign(appointment, { status: 'confirmed', revision: 1 });
      record('已確認預約');
      enqueue('confirmed', now, appointment.startsAt);
      scheduleReminders();
      return true;
    },
    reschedule(startsAt) {
      if (appointment.status !== 'confirmed' || now >= appointment.startsAt || !Number.isSafeInteger(startsAt) ||
          startsAt <= now || startsAt === appointment.startsAt) return false;
      invalidateQueued('superseded', '預約已改期');
      appointment.startsAt = startsAt;
      appointment.revision++;
      record('已確認改期 · ' + reminderTime(startsAt));
      enqueue('rescheduled', now, startsAt);
      scheduleReminders();
      return true;
    },
    cancel() {
      if (appointment.status !== 'confirmed' || now >= appointment.startsAt) return false;
      invalidateQueued('superseded', '預約已取消');
      appointment.status = 'cancelled';
      appointment.revision++;
      record('已確認取消預約');
      enqueue('cancelled', now, now + 24 * reminderHour);
      return true;
    },
    advanceTo(value) {
      if (!Number.isSafeInteger(value) || value < now) throw new RangeError('展示時鐘不可倒退。');
      now = value;
    },
    async processDue() {
      if (inProgress) return 0;
      inProgress = true;
      let sent = 0;
      try {
        const queue = [...intents.values()].filter(job => notSent.has(job.status) && job.dueAt <= now)
          .sort((a, b) => a.dueAt - b.dueAt);
        for (const job of queue) {
          if (!notSent.has(job.status)) continue;
          if (!eligible(job)) Object.assign(job, { status: 'suppressed', reason: '案件版本或同意已變更' });
          else if (now >= job.expiresAt) Object.assign(job, { status: 'expired', reason: '已超過發送時窗' });
          else {
            await dispatch(job);
            sent++;
          }
        }
        return sent;
      } finally {
        inProgress = false;
      }
    }
  };
}
