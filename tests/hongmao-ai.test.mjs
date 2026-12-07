import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createHandler } from '../supabase/functions/hongmao-v2-ai/handler.mjs';
import { approvedHostedProject, dedicatedDatabaseUrl, v2ProjectOrigin, v2ProjectRef } from '../supabase/functions/hongmao-v2-ai/isolation.mjs';

const apiDoc = await readFile(new URL('../AI_API.md', import.meta.url), 'utf8');
const [example, reply] = [...apiDoc.matchAll(/```json\n([\s\S]*?)\n```/g)].map(match => JSON.parse(match[1]));
const origin = 'https://preview.example.test';
const testKey = 'synthetic_mock_not_a_key';
const verifiedManager = { userId: 'mock-user', sessionId: 'mock-session' };

function request(body = example, options = {}) {
  const { method = 'POST', headers = {} } = options;
  return new Request('https://edge.example.test/functions/v1/hongmao-v2-ai', {
    method, headers: { Origin: origin, Authorization: 'Bearer mock.jwt.sig', 'Content-Type': 'application/json', ...headers },
    body: method === 'POST' ? JSON.stringify(body) : undefined
  });
}

function fixture(overrides = {}) {
  const calls = { upstream: 0, claims: 0, complete: 0 };
  const handler = createHandler({
    config: { origins: [origin], enabled: true, acceptReplenishments: false, timeoutMs: 100,
      upstreamMode: 'test', webhookKey: testKey, ...overrides.config },
    identify: overrides.identify ?? (async () => verifiedManager),
    claim: async (...args) => {
      calls.claims++;
      return overrides.claim ? overrides.claim(...args) : 'accepted';
    },
    complete: async () => { calls.complete++; },
    upstream: async (...args) => {
      calls.upstream++;
      return overrides.upstream ? overrides.upstream(...args) : Response.json(reply);
    }
  });
  return { handler, calls };
}

test('the C.1 example works; the API labels Gemini and replaces contradictory narrative metrics', async () => {
  const wrong = structuredClone(reply);
  wrong.result.summary = '待處理顧客留言 1 筆';
  wrong.result.findings[3].text = '待處理顧客留言 1 筆';
  const { handler, calls } = fixture({ upstream: async () => Response.json(wrong) });
  const response = await handler(request());
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('access-control-allow-origin'), origin);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const body = await response.json();
  assert.equal(body.mode, 'gemini-test');
  assert.match(body.result.summary, /留言 2 筆/);
  assert.match(body.result.findings[3].text, /留言 2 筆/);
  assert.match(body.result.findings[0].text, /8,460/);
  assert.match(body.result.limitations.join(' '), /沒有前期比較資料/);
  assert.deepEqual(calls, { upstream: 1, claims: 1, complete: 1 });
});

test('disabled, missing/invalid auth, staff roles and expired sessions cannot reach upstream', async () => {
  for (const [options, req, status] of [
    [{ config: { enabled: false } }, request(), 503],
    [{}, request(example, { headers: { Authorization: '' } }), 401],
    [{ identify: async () => null }, request(), 401],
    [{ claim: async () => 'unauthorized' }, request(), 403],
    [{ identify: async () => { throw new Error(testKey); } }, request(), 503]
  ]) {
    const { handler, calls } = fixture(options);
    const result = await handler(req);
    assert.equal(result.status, status);
    assert.doesNotMatch(await result.text(), new RegExp(testKey));
    assert.equal(calls.upstream, 0);
  }
});

test('CORS whitelists exact origins, method and headers', async () => {
  const { handler, calls } = fixture();
  const denied = await handler(request(example, { headers: { Origin: origin + '.example.org' } }));
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get('access-control-allow-origin'), null);
  const options = headers => request(example, { method: 'OPTIONS', headers });
  const allowed = await handler(options({ 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization, content-type, apikey' }));
  assert.equal(allowed.status, 204);
  assert.equal(allowed.headers.get('access-control-allow-credentials'), null);
  assert.equal((await handler(options({ 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'X-Hongmao-AI-Key' }))).status, 403);
  assert.equal((await handler(request(example, { method: 'GET' }))).status, 405);
  assert.equal(calls.claims, 0);
});

test('full snapshot whitelist rejects extra fields, bad counts, unapproved sources and private or too-long questions', async () => {
  const { handler, calls } = fixture();
  const changes = [
    data => { data.snapshot.inventory.items[0].contact = 'not allowed'; },
    data => { data.snapshot.sales.profit += 1; },
    data => { data.snapshot.sources[1].state = 'available'; },
    data => { data.snapshot.workforce.slots[0].gap = 999; },
    data => { data.snapshot.customerService.repairs['私人資料'] = 2; },
    data => { data.snapshot.inventory.items[0].product = '陌生品項'; },
    data => { data.operation = 'question'; data.question = '請聯絡 0912-345-678'; },
    data => { data.operation = 'question'; data.question = '請聯絡 test@example.test'; },
    data => { data.operation = 'question'; data.question = '問'.repeat(301); },
    data => { data.operation = 'question'; data.question = '大'.repeat(33_000); }
  ];
  for (const change of changes) {
    const data = structuredClone(example);
    change(data);
    const response = await handler(request(data));
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error.code, 'INVALID_REQUEST');
  }
  assert.equal(calls.claims, 0);
  assert.equal(calls.upstream, 0);
});

test('non-empty replenishments are gated and accepted only in the approved anonymous shape', async () => {
  const data = structuredClone(example);
  data.snapshot.inventory.replenishments.push({ product: '示範烘焙咖啡豆', quantity: 18, status: '待處理' });
  assert.equal((await fixture().handler(request(data))).status, 400);
  const { handler, calls } = fixture({ config: { acceptReplenishments: true } });
  assert.equal((await handler(request(data))).status, 200);
  data.snapshot.inventory.replenishments[0].productId = 'beans';
  assert.equal((await handler(request(data))).status, 400);
  assert.equal(calls.upstream, 1);
});

test('duplicate, in-flight, over-limit and unavailable admission are rejected before n8n', async () => {
  for (const [state, status] of [['duplicate', 409], ['busy', 429], ['limited', 429], ['isolation_failed', 503], ['unknown', 503]]) {
    const { handler, calls } = fixture({ claim: async () => state });
    const response = await handler(request());
    assert.equal(response.status, status);
    if (state === 'limited') assert.equal(response.headers.get('retry-after'), '60');
    assert.equal(calls.upstream, 0);
  }
});

test('only a trusted pre-model 400 or a validated success releases the admission', async () => {
  const invalid = fixture({ upstream: async () => Response.json({
    schemaVersion: 1, requestId: example.requestId, error: { code: 'INVALID_REQUEST', message: testKey }
  }, { status: 400 }) });
  const response = await invalid.handler(request());
  assert.equal(response.status, 400);
  assert.doesNotMatch(await response.text(), new RegExp(testKey));
  assert.equal(invalid.calls.complete, 1);

  for (const [upstream, status] of [
    [async () => Response.json({ secret: testKey }, { status: 403 }), 502],
    [async () => Response.json({ ...reply, mode: 'unknown' }), 502],
    [async () => Response.json({ ...reply, requestId: 'wrong' }), 502],
    [async () => Response.json({ ...reply, result: { ...reply.result, answer: testKey } }), 502],
    [async (_, signal) => new Promise((_, reject) => {
      // Keep the Node test event loop alive while waiting for AbortSignal.timeout.
      const timer = setTimeout(() => reject(new Error('unexpected delay')), 500);
      signal.addEventListener('abort', () => { clearTimeout(timer); reject(signal.reason); }, { once: true });
    }), 504]
  ]) {
    const { handler, calls } = fixture({ upstream, config: { timeoutMs: 25 } });
    const result = await handler(request());
    assert.equal(result.status, status);
    assert.doesNotMatch(await result.text(), new RegExp(testKey));
    assert.equal(calls.upstream, 1);
    assert.equal(calls.complete, 0);
  }
});

test('custom question uses the same authenticated, read-only contract', async () => {
  const input = { ...example, operation: 'question', question: '庫存風險如何？' };
  const { handler } = fixture({ upstream: async payload => {
    assert.deepEqual(payload, input);
    return Response.json({ ...reply, result: { ...reply.result, answer: '建議核對庫存異常。' } });
  } });
  const response = await handler(request(input));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).result.answer, '建議核對庫存異常。');
});


test('V2 connection accepts only a scoped role on the same project without DSN overrides', () => {
  const direct = 'postgresql://hongmao_v2_ai_runtime:fixture-only@db.example.supabase.co:5432/postgres';
  const pooled = 'postgresql://hongmao_v2_ai_runtime.example:fixture-only@aws-0-test.pooler.supabase.com:6543/postgres';
  assert.equal(dedicatedDatabaseUrl(direct, 'example'), direct);
  assert.equal(dedicatedDatabaseUrl(pooled, 'example'), pooled);
  for (const invalid of [direct.replace('hongmao_v2_ai_runtime', 'postgres'),
    direct.replace('db.example', 'db.other'), pooled.replace('runtime.example', 'runtime.other'),
    pooled.replace('6543', '5432'), direct + '?sslmode=disable', direct.replace('supabase.co', 'example.org')]) {
    assert.equal(dedicatedDatabaseUrl(invalid, 'example'), null);
  }
});

test('hosted Edge and its deployment ID must both belong to the dedicated V2 project', () => {
  const deployment = v2ProjectRef + '_00000000-0000-0000-0000-000000000001_1';
  assert.equal(approvedHostedProject(v2ProjectOrigin, deployment), true);
  for (const [origin, id] of [
    ['https://other.supabase.co', deployment],
    [v2ProjectOrigin + '.example.test', deployment],
    [v2ProjectOrigin + '/', deployment],
    [v2ProjectOrigin, deployment.replace(v2ProjectRef, 'other')],
    [v2ProjectOrigin, deployment.replace(v2ProjectRef, v2ProjectRef + 'x')],
    [v2ProjectOrigin, v2ProjectRef + '__1'],
    [v2ProjectOrigin, deployment + '_extra'],
    [v2ProjectOrigin, '']
  ]) assert.equal(approvedHostedProject(origin, id), false);
});

test('database TLS failures return a generic 503 before calling n8n', async () => {
  const { handler, calls } = fixture({
    claim: async () => {
      throw new Error('certificate verification failed: postgres://fixture:fixture@db.invalid/postgres');
    }
  });
  const response = await handler(request());
  assert.equal(response.status, 503);
  assert.deepEqual((await response.json()).error, {
    code: 'UNAVAILABLE', message: '使用限制暫時無法驗證。'
  });
  assert.deepEqual(calls, { upstream: 0, claims: 1, complete: 0 });
});
