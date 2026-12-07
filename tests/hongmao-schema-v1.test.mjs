import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Script } from 'node:vm';
import { requestValidationIssue, validateRequest } from '../supabase/functions/hongmao-v2-ai/contract.mjs';
import { createHandler } from '../supabase/functions/hongmao-v2-ai/handler.mjs';

const docs = readFileSync(new URL('../AI_API.md', import.meta.url), 'utf8');
const [example, responseExample] = [...docs.matchAll(/```json\r?\n([\s\S]*?)\r?\n```/g)]
  .map(match => JSON.parse(match[1]));
const code = readFileSync(new URL('../n8n/validate-demo-request.js', import.meta.url), 'utf8');
const compileNode = source => new Script('(function () {\n' + source + '\n})()');
const validator = compileNode(code);
const replenishmentValidator = compileNode(code.replace('const ACCEPT_REPLENISHMENTS = false;', 'const ACCEPT_REPLENISHMENTS = true;'));
const updatedAtLabel = '本機來源更新時間（初始或舊版資料）';
const averageLabel = '平均客單價（無已取貨訂單）';

function callNode(body, envelope = {}, allowReplenishments = false) {
  const item = { body, executionMode: 'test', headers: { 'content-type': 'application/json; charset=utf-8' }, ...envelope };
  const node = allowReplenishments ? replenishmentValidator : validator;
  const result = node.runInNewContext({ $input: { first: () => ({ json: item }) } }, { timeout: 500 });
  return JSON.parse(JSON.stringify(result[0].json));
}

function incident(b) {
  b.snapshot.sourceUpdatedAt = null;
  b.snapshot.missingData.push(updatedAtLabel);
  b.snapshot.sales = {
    ...b.snapshot.sales, pickedUpCount: 24, revenue: 8400, profit: 4983, averageOrderValue: 350,
    orderStates: { 已取貨: 24, 待確認: 3, 已確認: 1 }
  };
}

function noPickups(b) {
  Object.assign(b.snapshot.sales, { pickedUpCount: 0, revenue: 0, cost: 0, profit: 0, averageOrderValue: null });
}

const question = text => b => Object.assign(b, { operation: 'question', question: text });
const cases = [
  ['public fixture', () => {}, null],
  ['PM regression – null timestamp, 24 pickups, 350 average and the sixth label', incident, null],
  ['both contextual missing notes', b => { incident(b); noPickups(b); b.snapshot.missingData.push(averageLabel); }, null],
  ['null timestamp without optional note', b => { b.snapshot.sourceUpdatedAt = null; }, null],
  ['zero pickups without optional note', noPickups, null],
  ['sparse counts', b => { b.snapshot.customerService.repairs = {}; }, null],
  ['unfixed display date', b => {
    b.snapshot.displayDate = b.snapshot.period.startDate = b.snapshot.period.endDate = '2026-12-05';
  }, null],
  ['valid question', question('庫存風險如何？'), null],
  ['numeric schema version', b => { b.schemaVersion = '1'; }, 'REQUEST_SHAPE'],
  ['all-zero correlation ID', b => { b.requestId = '0'.repeat(32); }, 'REQUEST_SHAPE'],
  ['required external note', b => b.snapshot.missingData.pop(), 'DATA_NOTES'],
  ['duplicate note', b => b.snapshot.missingData.push(b.snapshot.missingData[0]), 'DATA_NOTES'],
  ['timestamp note contradicts timestamp', b => b.snapshot.missingData.push(updatedAtLabel), 'DATA_NOTES'],
  ['average note contradicts pickups', b => b.snapshot.missingData.push(averageLabel), 'DATA_NOTES'],
  ['fixed limitation required', b => b.snapshot.limitations.pop(), 'DATA_NOTES'],
  ['duplicate limitation', b => { b.snapshot.limitations[1] = b.snapshot.limitations[0]; }, 'DATA_NOTES'],
  ['extra limitation', b => b.snapshot.limitations.push('目前未提供昨日營收、歷史同期資料及營收目標。'), 'REQUEST_SHAPE'],
  ['exact Chinese punctuation', b => { b.snapshot.definitions.revenue = b.snapshot.definitions.revenue.replace('，', ','); }, 'REQUEST_SHAPE'],
  ['fractional inventory', b => { b.snapshot.inventory.items[1].quantity = 2.5; }, 'REQUEST_SHAPE'],
  ['negative inventory', b => { b.snapshot.inventory.items[0].quantity = -1; }, 'REQUEST_SHAPE'],
  ['inventory label must match quantity', b => { b.snapshot.inventory.items[0].status = '正常'; }, 'INVENTORY_POLICY'],
  ['arbitrary workforce time', b => { b.snapshot.workforce.slots[0].time = '08:05'; }, 'REQUEST_SHAPE'],
  ['workforce over-assignment', b => { b.snapshot.workforce.slots[0].assigned = 4; }, 'WORKFORCE_TOTALS'],
  ['unapproved order status', b => { b.snapshot.sales.orderStates.製作中 = 1; }, 'REQUEST_SHAPE'],
  ['unapproved appointment status', b => { b.snapshot.customerService.appointments.已完成 = 1; }, 'REQUEST_SHAPE'],
  ['unapproved repair status', b => { b.snapshot.customerService.repairs.已確認 = 1; }, 'REQUEST_SHAPE'],
  ['order sum', b => { b.snapshot.sales.orderCount++; }, 'SALES_TOTALS'],
  ['no rounding before validation', b => { b.snapshot.sales.averageOrderValue = 367.83; }, 'SALES_TOTALS'],
  ['exclusive money tolerance', b => { Object.assign(b.snapshot.sales, { cost: 8460, profit: 0.000001 }); }, 'SALES_TOTALS'],
  ['no revenue without pickups', b => { noPickups(b); b.snapshot.sales.revenue = 1; b.snapshot.sales.profit = 1; }, 'SALES_TOTALS'],
  ['question length in UTF-16', question('🐱'.repeat(151)), 'REQUEST_SHAPE'],
  ['question containing bearer pattern', question('Bearer fixture-only'), 'QUESTION_POLICY'],
  ['question containing URL', question('https://example.test'), 'QUESTION_POLICY']
];

for (const [name, change, expected] of cases) {
  test('Edge and n8n agree: ' + name, () => {
    const body = structuredClone(example);
    change(body);
    const n8n = callNode(body);
    assert.equal(requestValidationIssue(body), expected);
    assert.equal(validateRequest(body), n8n.valid);
    assert.equal(n8n.valid, expected === null);
    if (expected) {
      assert.equal(n8n.validationCategory, expected);
      assert.deepEqual(Object.keys(n8n).sort(), ['response', 'valid', 'validationCategory']);
      assert.deepEqual(n8n.response, {
        schemaVersion: 1,
        requestId: name === 'all-zero correlation ID' ? '0'.repeat(32) : example.requestId,
        error: { code: 'INVALID_REQUEST', message: '請求不符合展示資料規格。' }
      });
    }
  });
}

test('n8n bundle is generated from the current Edge request rules', () => {
  const generator = new URL('../scripts/build-n8n-validator.mjs', import.meta.url);
  execFileSync(process.execPath, [generator.pathname, '--check']);
});

test('both endpoints apply a matching replenishment policy', () => {
  const body = structuredClone(example);
  body.snapshot.inventory.replenishments.push({ product: '示範烘焙咖啡豆', quantity: 18, status: '待處理' });
  for (const enabled of [false, true]) {
    assert.equal(validateRequest(body, enabled), enabled);
    assert.equal(callNode(body, {}, enabled).valid, enabled);
  }
  body.snapshot.inventory.replenishments[0].productId = 'fixture-direct-id';
  assert.equal(validateRequest(body, true), false);
  assert.equal(callNode(body, {}, true).valid, false);
});

test('n8n requires the test Webhook envelope and reports only a fixed category on failure', () => {
  for (const envelope of [
    { executionMode: undefined }, { executionMode: 'production' }, { body: undefined },
    { body: JSON.stringify(example) }, { headers: { 'content-type': 'text/plain' } }
  ]) {
    const result = callNode(example, envelope);
    assert.equal(result.valid, false);
    assert.equal(result.validationCategory, 'WEBHOOK_ENVELOPE');
    assert.equal(result.response.error.code, 'INVALID_REQUEST');
  }
});

test('PM snapshot reaches Gemini mock through the real n8n bundle without changing downstream inputs', async () => {
  const body = structuredClone(example);
  incident(body);
  const origin = 'https://fixture.test';
  let completed = 0;
  const handler = createHandler({
    config: { origins: [origin], enabled: true, upstreamMode: 'gemini-test', timeoutMs: 1000 },
    identify: async () => ({ userId: 'fixture', sessionId: 'fixture' }),
    claim: async () => 'accepted',
    complete: async () => { completed++; },
    upstream: async value => {
      const result = callNode(value);
      assert.deepEqual(Object.keys(result).sort(), ['ai_input', 'derived_input', 'request', 'valid']);
      assert.equal(result.valid, true);
      assert.deepEqual(result.request, body);
      assert.deepEqual(JSON.parse(result.ai_input), body);
      assert.deepEqual(JSON.parse(result.derived_input), {
        inventory: [
          { product: '示範烘焙咖啡豆', safetyGap: 6, toTarget: 18 },
          { product: '示範濾紙', safetyGap: 3, toTarget: 10 },
          { product: '示範手沖咖啡', safetyGap: 0, toTarget: 7 }
        ],
        maxWorkforceGap: 0
      });
      return Response.json({ ...responseExample, mode: 'gemini-test' });
    }
  });
  const response = await handler(new Request('https://fixture.test/edge', {
    method: 'POST', headers: { Origin: origin, Authorization: 'Bearer mock.jwt.sig', 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  }));
  assert.equal(response.status, 200);
  assert.equal(completed, 1);
  const result = await response.json();
  assert.equal(result.mode, 'gemini-test');
  assert.equal(result.requestId, example.requestId);
  assert.match(result.result.summary, /已取貨 24 筆/);
  assert.deepEqual(result.result.missingData, body.snapshot.missingData);
});
