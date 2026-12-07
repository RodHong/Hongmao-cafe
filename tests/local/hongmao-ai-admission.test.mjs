import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { createHandler } from '../../supabase/functions/hongmao-v2-ai/handler.mjs';

const migration = readFileSync(new URL('../../supabase/migrations/20261204000200_hongmao_v2_ai_isolation.sql', import.meta.url), 'utf8');
const apiDoc = readFileSync(new URL('../../AI_API.md', import.meta.url), 'utf8');
const snapshot = JSON.parse(apiDoc.match(/```json\r?\n([\s\S]*?)\r?\n```/)[1]);
const userId = '00000000-0000-0000-0000-000000000001';
const sessionId = n => '00000000-0000-0000-0001-' + String(n).padStart(12, '0');
const requestId = n => n.toString(16).padStart(32, '0');
const runtime = 'set session authorization hongmao_v2_ai_runtime;';
const docker = (args, input) => execFileSync('docker', args, { input, encoding: 'utf8', timeout: 15_000 }).trim();

async function waitFor(check, reason) {
  const end = Date.now() + 8_000;
  while (Date.now() < end) {
    if (check()) return;
    await delay(50);
  }
  assert.fail(reason);
}

test('isolated PostgreSQL 18 admission and Edge HTTP mappings', { timeout: 75_000 }, async t => {
  // Fresh local container only. No ports, mounts, host network, or remote credentials.
  const container = docker(['run', '--pull=never', '--rm', '-d', '--network=none',
    '-e', 'POSTGRES_PASSWORD=' + randomBytes(24).toString('hex'), 'postgres:18']);
  t.after(() => docker(['rm', '-f', container]));
  const execArgs = ['exec', '-i', container, 'psql', '-XqAt', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres'];
  const sql = query => docker(execArgs, query + '\n');
  const asRuntime = query => sql(runtime + query);
  const claim = (s, n) => `select hongmao_v2_ai_private.claim('${userId}','${s}','${requestId(n)}');`;
  const complete = (s, n) => `select hongmao_v2_ai_private.complete('${userId}','${s}','${requestId(n)}');`;
  const admissionCount = s => sql(`select count(*) from hongmao_v2_ai_private.admission_requests where session_id = '${s}';`);
  async function edgeAttempt(session, n) {
    const origin = 'https://fixture.test';
    let upstreamCalls = 0;
    const handler = createHandler({
      config: { origins: [origin], enabled: true, timeoutMs: 1000 },
      identify: async () => ({ userId, sessionId: session }),
      claim: async () => asRuntime(claim(session, n)),
      complete: async () => { throw new Error('rejected requests must not be completed'); },
      upstream: async () => { upstreamCalls++; throw new Error('unexpected upstream call'); }
    });
    const response = await handler(new Request(origin + '/edge', {
      method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', Authorization: 'Bearer mock.jwt.sig' },
      body: JSON.stringify({ ...snapshot, requestId: requestId(n) })
    }));
    assert.equal(upstreamCalls, 0);
    return response;
  }

  // Wait for the final postgres server, not the image's temporary bootstrap server.
  await waitFor(() => {
    const result = spawnReady(container);
    return result === 0;
  }, 'Local PostgreSQL did not start.');
  sql(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create table auth.users (id uuid primary key, banned_until timestamptz);
    create table auth.sessions (id uuid primary key, user_id uuid references auth.users, not_after timestamptz);
    alter table auth.users enable row level security;
    alter table auth.sessions enable row level security;
    insert into auth.users values ('${userId}', null);
    insert into auth.sessions values ${[1, 2, 3, 4].map(n => "('" + sessionId(n) + "','" + userId + "',null)").join(',')};
  `);
  sql(migration);
  sql(`insert into hongmao_v2_ai_private.manager_allowlist values ('${userId}', true);`);

  await t.test('competing connections serialize and a second session remains independent', async () => {
    const s = sessionId(1);
    let output = '';
    const first = spawn('docker', execArgs, { stdio: ['pipe', 'pipe', 'inherit'] });
    const finished = once(first, 'close');
    first.stdout.on('data', chunk => { output += chunk; });
    first.stdin.write(runtime + 'begin;\n' + claim(s, 1) + '\n');
    try {
      await waitFor(() => output.trim() === 'accepted', 'First claim did not acquire the transaction lock.');
      const second = spawn('docker', ['exec', '-i', '-e', 'PGAPPNAME=hongmao_admission_peer', ...execArgs.slice(2)],
        { stdio: ['pipe', 'pipe', 'inherit'] });
      const secondResult = once(second, 'close');
      let peerOutput = '';
      second.stdout.on('data', chunk => { peerOutput += chunk; });
      second.stdin.end(runtime + claim(s, 2) + '\n');
      try {
        await waitFor(() => sql(`select exists (
          select 1 from pg_locks l join pg_stat_activity a on a.pid=l.pid
          where a.application_name='hongmao_admission_peer' and l.locktype='advisory' and not l.granted
        );`) === 't', 'Second connection did not block on the same transaction lock.');
        assert.equal(asRuntime(claim(sessionId(4), 3)), 'accepted');
        assert.equal(asRuntime(complete(sessionId(4), 3)), 't');
        first.stdin.end('commit;\n');
        assert.deepEqual(await finished, [0, null]);
        assert.deepEqual(await secondResult, [0, null]);
        assert.equal(peerOutput.trim(), 'busy');
      } finally {
        if (!second.killed && second.exitCode === null) second.kill();
      }
    } finally {
      if (!first.stdin.destroyed) first.stdin.end();
      await finished;
    }
    assert.equal(admissionCount(s), '1');
    const busy = await edgeAttempt(s, 4);
    assert.equal(busy.status, 429);
    assert.equal(busy.headers.get('retry-after'), null);
    assert.equal(asRuntime(complete(s, 1)), 't');
    assert.equal(asRuntime(claim(s, 5)), 'accepted');
    assert.equal(asRuntime(complete(s, 5)), 't');
  });

  await t.test('six completed admissions count toward the rolling limit', async () => {
    const s = sessionId(2);
    for (let n = 11; n <= 16; n++) {
      assert.equal(asRuntime(claim(s, n)), 'accepted');
      assert.equal(asRuntime(complete(s, n)), 't');
    }
    const limited = await edgeAttempt(s, 17);
    assert.equal(limited.status, 429);
    assert.equal(limited.headers.get('retry-after'), '60');
    assert.equal(admissionCount(s), '6');
    assert.equal(asRuntime(claim(s, 11)), 'duplicate');
    // Move one released fixture outside the window instead of waiting a minute.
    sql(`update hongmao_v2_ai_private.admission_requests
      set admitted_at = clock_timestamp() - interval '61 seconds'
      where session_id = '${s}' and request_id = '${requestId(11)}';`);
    assert.equal(asRuntime(claim(s, 17)), 'accepted');
    assert.equal(asRuntime(complete(s, 17)), 't');
    assert.equal(admissionCount(s), '7');
  });

  await t.test('revoked database session denies even if the Auth stand-in still returns identity', async () => {
    const s = sessionId(3);
    assert.equal(asRuntime(claim(s, 21)), 'accepted');
    sql(`delete from auth.sessions where id = '${s}';`);
    const denied = await edgeAttempt(s, 22);
    assert.equal(denied.status, 403);
    assert.equal(admissionCount(s), '1');
    assert.equal(asRuntime(complete(s, 22)), 'f');
    assert.equal(asRuntime(complete(s, 21)), 't');
    assert.equal((await edgeAttempt(s, 23)).status, 403);
    assert.equal(admissionCount(s), '1');
  });
});

function spawnReady(container) {
  try {
    execFileSync('docker', ['exec', container, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres'],
      { stdio: 'ignore', timeout: 2000 });
    return 0;
  } catch {
    return 1;
  }
}
