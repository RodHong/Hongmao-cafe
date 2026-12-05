import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createContext, runInContext } from 'node:vm';

const context = createContext({ document: { querySelector: () => null } });
for (const name of ['demo-data.js', 'demo-scenarios.js', 'smart-tasks.js']) {
  runInContext(readFileSync(new URL('../assets/' + name, import.meta.url), 'utf8'), context);
}
const setup = (scene = '') => scene ? context.scenarioSeed(scene) : context.initialDemoData();
const time = '2026-12-05T03:00:00.000Z';
const reconcile = data => {
  const result = context.reconcileSmartTasks(data, time);
  data.smartTasks = result.rows;
  return result;
};
const byKey = (data, key) => data.smartTasks.find(row => row.alert.key === key && !row.resolvedAt);
const update = (data, row, action, role) => context.updateSmartTask(data, row.id, action, role, time);

test('two sudden absences create one critical staffing task restricted to the manager', () => {
  const data = setup('staffing');
  reconcile(data);
  const task = byKey(data, 'staffing');
  assert.equal(task.alert.priority, 'critical');
  assert.match(task.alert.reason, /2 筆缺勤班次/);
  assert.match(task.alert.reason, /11:00 缺 1 人/);
  assert.equal(context.smartTaskVisible(task, 'staff'), false);
  assert.throws(() => update(data, task, 'start', 'staff'), /權責/);
  update(data, task, 'start', 'manager');
  for (const shift of data.shifts) shift.absent = false;
  reconcile(data);
  const closed = data.smartTasks.find(row => row.id === task.id);
  assert.equal(closed.status, 'completed');
  assert.equal(closed.resolvedAt, time);
});

test('out-of-stock and low-stock items generate separate tasks without repeated notices', () => {
  const data = setup('inventory');
  reconcile(data);
  assert.match(byKey(data, 'stock:beans').alert.title, /缺料/);
  assert.match(byKey(data, 'stock:filters').alert.title, /低於安全庫存/);
  const ids = Array.from(data.smartTasks, row => row.id);
  assert.equal(reconcile(data).changed, false);
  assert.deepEqual(Array.from(data.smartTasks, row => row.id), ids);
});

test('staff progress and handoff appear to the manager and lock staff actions', () => {
  const data = setup('inventory');
  reconcile(data);
  const task = byKey(data, 'stock:beans');
  assert.throws(() => update(data, task, 'complete', 'staff'), /狀態/);
  update(data, task, 'start', 'staff');
  assert.equal(byKey(data, 'stock:beans').status, 'working');
  update(data, task, 'transfer', 'staff');
  const transferred = byKey(data, 'stock:beans');
  assert.equal(transferred.assignedTo, 'manager');
  assert.equal(transferred.handedOffAt, time);
  assert.equal(context.smartTaskVisible(transferred, 'staff'), true);
  assert.equal(context.smartTaskActions(transferred, 'staff').length, 0);
  assert.throws(() => update(data, transferred, 'start', 'staff'), /權責/);
  update(data, transferred, 'start', 'manager');
  update(data, transferred, 'complete', 'manager');
  assert.equal(byKey(data, 'stock:beans').status, 'completed');
  assert.equal(reconcile(data).changed, false);
});

test('risk escalation reopens one occurrence; resolved-and-recurring risk creates a new one', () => {
  const data = setup();
  reconcile(data);
  const item = data.inventory.find(row => row.id === 'filters');
  const task = byKey(data, 'stock:filters');
  update(data, task, 'start', 'staff');
  update(data, task, 'complete', 'staff');
  item.quantity = 0;
  reconcile(data);
  assert.equal(byKey(data, task.alert.key).id, task.id);
  assert.equal(byKey(data, task.alert.key).status, 'pending');
  item.quantity = item.safety;
  reconcile(data);
  assert.equal(byKey(data, task.alert.key), undefined);
  item.quantity = 0;
  reconcile(data);
  assert.notEqual(byKey(data, task.alert.key).id, task.id);
  assert.equal(data.smartTasks.filter(row => row.alert.key === task.alert.key).length, 2);
});

test('backlog, due maintenance and same-or-next-day appointments use actual fixture conditions', () => {
  const data = setup('backlog');
  reconcile(data);
  for (const key of ['orders', 'messages', 'repairs', 'bookings']) assert.ok(byKey(data, key));
  assert.match(byKey(data, 'orders').alert.reason, /9 筆/);
  assert.match(byKey(data, 'bookings').alert.reason, /3 筆/);
  assert.equal(byKey(data, 'maintenance').alert.owner, 'manager');
  for (const repair of data.repairs) repair.booking_status = '已完成';
  for (const row of data.maintenance) row.reminder_status = '已提醒';
  for (const row of data.bookings) row.preferred_date = '2026-12-06';
  reconcile(data);
  for (const key of ['repairs', 'maintenance', 'bookings']) assert.equal(byKey(data, key), undefined);
});

test('scenario reset regenerates initial notifications without inheriting progress', () => {
  const first = setup('decision');
  reconcile(first);
  const task = byKey(first, 'orders');
  update(first, task, 'start', 'staff');
  assert.equal(byKey(first, 'orders').status, 'working');
  const reset = setup('decision');
  reconcile(reset);
  assert.equal(byKey(reset, 'orders').status, 'pending');
  const free = setup();
  reconcile(free);
  assert.equal(byKey(free, 'staffing'), undefined);
});
