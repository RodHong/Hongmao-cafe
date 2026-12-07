import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createMockReminderTransport, createReminderDemo, reminderFixture, reminderHour, reminderRetryDelay
} from '../assets/appointment-reminder-demo.mjs';

const start = reminderFixture.startsAt;
const consent = { line: true, email: false };
const backup = { line: true, email: true };
const off = { line: false, email: false };
const jobs = demo => demo.view().intents;
const statuses = demo => Object.fromEntries(jobs(demo).map(job => [job.kind, job.status]));

function ready(transport, preference = consent) {
  const demo = createReminderDemo({ transport });
  demo.setConsent(preference);
  assert.equal(demo.confirm(), true);
  return demo;
}

test('confirmation and 24-hour and 1-hour reminders are sent only when due', async () => {
  const demo = ready();
  assert.deepEqual(statuses(demo), { confirmed: 'queued', before24: 'queued', before1: 'queued' });
  assert.equal(await demo.processDue(), 1);
  demo.advanceTo(start - 24 * reminderHour - 1);
  assert.equal(await demo.processDue(), 0);
  demo.advanceTo(start - 24 * reminderHour);
  assert.equal(await demo.processDue(), 1);
  demo.advanceTo(start - reminderHour);
  assert.equal(await demo.processDue(), 1);
  assert.deepEqual(statuses(demo), { confirmed: 'accepted', before24: 'accepted', before1: 'accepted' });
  assert.ok(jobs(demo).every(job => job.attempts.length === 1 && job.attempts[0].channel === 'LINE'));
});

test('appointments can be confirmed without consent and opt-in cannot replay confirmation', async () => {
  const demo = ready(undefined, off);
  assert.equal(await demo.processDue(), 0);
  assert.deepEqual(statuses(demo), { confirmed: 'suppressed' });
  demo.setConsent(consent);
  assert.deepEqual(statuses(demo), { confirmed: 'suppressed', before24: 'queued', before1: 'queued' });
  assert.equal(await demo.processDue(), 0);
});

test('rescheduling skips prior revision, sends a change notice and replaces reminder times', async () => {
  const demo = ready();
  await demo.processDue();
  const newStart = start + 48 * reminderHour;
  assert.equal(demo.reschedule(newStart), true);
  assert.equal(demo.reschedule(newStart), false);
  assert.equal(await demo.processDue(), 1);
  assert.deepEqual(jobs(demo).map(job => job.status),
    ['accepted', 'superseded', 'superseded', 'accepted', 'queued', 'queued']);
  demo.advanceTo(start - 24 * reminderHour);
  assert.equal(await demo.processDue(), 0);
  demo.advanceTo(newStart - 24 * reminderHour);
  assert.equal(await demo.processDue(), 1);
  assert.equal(jobs(demo).at(-2).revision, 2);
});

test('cancellation is sent once and clears reminders while later actions remain closed', async () => {
  const demo = ready();
  await demo.processDue();
  assert.equal(demo.cancel(), true);
  assert.equal(demo.cancel(), false);
  assert.equal(demo.reschedule(start + 48 * reminderHour), false);
  assert.equal(await demo.processDue(), 1);
  demo.advanceTo(start);
  assert.equal(await demo.processDue(), 0);
  assert.deepEqual(statuses(demo), {
    confirmed: 'accepted', before24: 'superseded', before1: 'superseded', cancelled: 'accepted'
  });
});

test('withdrawal invalidates queued reminders and cancels any Email permission', async () => {
  const demo = ready(undefined, backup);
  await demo.processDue();
  demo.setConsent(off);
  demo.advanceTo(start - 24 * reminderHour);
  assert.equal(await demo.processDue(), 0);
  assert.deepEqual(demo.view().consent, off);
  assert.deepEqual(statuses(demo), { confirmed: 'accepted', before24: 'suppressed', before1: 'suppressed' });
  assert.equal(demo.cancel(), true);
  assert.equal(await demo.processDue(), 0);
  assert.equal(jobs(demo).at(-1).status, 'suppressed');
});

test('withdrawal during an in-flight attempt prevents backup dispatch', async () => {
  const attempts = [];
  let finish;
  const demo = ready({ send: async attempt => {
    attempts.push(attempt);
    return new Promise(resolve => { finish = resolve; });
  } }, backup);
  const run = demo.processDue();
  assert.equal(await demo.processDue(), 0);
  demo.setConsent(off);
  finish('unavailable');
  await run;
  assert.deepEqual(attempts.map(attempt => attempt.channel), ['LINE']);
  assert.equal(jobs(demo)[0].status, 'failed');
});

test('only a definite LINE failure can fall back to expressly consented Email', async () => {
  for (const [mode, preference, expected, channels] of [
    ['unavailable', backup, 'accepted', ['LINE', 'Email']],
    ['unavailable', consent, 'failed', ['LINE']],
    ['unknown', backup, 'unknown', ['LINE']]
  ]) {
    const demo = ready(createMockReminderTransport(mode), preference);
    await demo.processDue();
    assert.equal(await demo.processDue(), 0);
    const job = jobs(demo)[0];
    assert.equal(job.status, expected);
    assert.deepEqual(job.attempts.map(attempt => attempt.channel), channels);
  }
  const thrown = ready({ send: async () => { throw new Error('network outcome unknown'); } }, backup);
  await thrown.processDue();
  assert.equal(jobs(thrown)[0].status, 'unknown');
  assert.equal(jobs(thrown)[0].attempts.length, 1);
});

test('retryable failure uses a bounded delay and the same channel idempotency key', async () => {
  const calls = [];
  const demo = ready({ send: async attempt => {
    calls.push(attempt);
    return calls.length === 1 ? 'retryable' : 'accepted';
  } }, backup);
  await demo.processDue();
  assert.equal(jobs(demo)[0].status, 'retry_wait');
  assert.equal(await demo.processDue(), 0);
  demo.advanceTo(reminderFixture.clock + reminderRetryDelay);
  assert.equal(await demo.processDue(), 1);
  assert.equal(await demo.processDue(), 0);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].idempotencyKey, calls[1].idempotencyKey);
  assert.ok(calls.every(call => call.environment === 'demo' && call.channel === 'LINE'));
});

test('stale reminders expire rather than bundling two reminders or re-opening completed slots', async () => {
  const demo = ready();
  await demo.processDue();
  demo.advanceTo(start - reminderHour);
  assert.equal(await demo.processDue(), 1);
  assert.equal(statuses(demo).before24, 'expired');
  assert.equal(statuses(demo).before1, 'accepted');
  demo.advanceTo(start);
  assert.equal(await demo.processDue(), 0);
  assert.equal(demo.cancel(), false);
});

test('re-enabling consent only restores future unsent reminder jobs', async () => {
  const demo = ready();
  await demo.processDue();
  demo.setConsent(off);
  demo.setConsent(consent);
  assert.equal(await demo.processDue(), 0);
  assert.deepEqual(statuses(demo), { confirmed: 'accepted', before24: 'queued', before1: 'queued' });
});

test('transport rejects non-fixture environments and recipients', async () => {
  const transport = createMockReminderTransport();
  await assert.rejects(transport.send({ environment: 'production', channel: 'LINE', recipient: '展示收件者 L01' }));
  await assert.rejects(transport.send({ environment: 'demo', channel: 'Email', recipient: 'other' }));
  await assert.rejects(transport.send({ environment: 'demo', channel: 'toString', recipient: undefined }));
});
