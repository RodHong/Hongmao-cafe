import assert from 'node:assert/strict';
import postgres from 'npm:postgres@3.4.7';
import { databaseTlsOptions } from '../supabase/functions/hongmao-v2-ai/database-tls.mjs';

// A local PostgreSQL wire fixture answers only the TLS upgrade, startup and simple-query frames.
const wireFixture = `
  import { createServer } from 'node:net';
  import { createSecureContext, TLSSocket } from 'node:tls';
  import { readFileSync } from 'node:fs';
  const ssl = createSecureContext({ cert: readFileSync('server.pem'), key: readFileSync('server.key') });
  const server = createServer(socket => {
    socket.on('error', () => {});
    socket.once('data', request => {
      if (request.toString('hex') !== '0000000804d2162f') return socket.destroy();
      socket.write('S');
      const tls = new TLSSocket(socket, { isServer: true, secureContext: ssl });
      tls.on('error', () => {});
      tls.once('data', startup => {
        if (startup.readUInt32BE(4) !== 196608) return tls.destroy();
        tls.write(Buffer.from('5200000008000000005a0000000549', 'hex'));
        tls.once('data', query => {
          if (query[0] !== 81) return tls.destroy();
          tls.write(Buffer.from('430000000d53454c4543542031005a0000000549', 'hex'));
        });
      });
    });
  });
  server.listen(0, '127.0.0.1', () => console.log(server.address().port));
`;

function openssl(cwd: string, ...args: string[]) {
  const result = new Deno.Command('openssl', { cwd, args, stdout: 'null', stderr: 'piped' }).outputSync();
  assert.equal(result.code, 0, new TextDecoder().decode(result.stderr));
}

Deno.test('Postgres.js in Deno requires the configured CA and verifies the PostgreSQL TLS hostname', async () => {
  const dir = await Deno.makeTempDir();
  try {
    for (const name of ['root', 'untrusted']) {
      openssl(dir, 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
        '-subj', '/CN=' + name, '-addext', 'basicConstraints=critical,CA:TRUE',
        '-keyout', name + '.key', '-out', name + '.pem');
    }
    openssl(dir, 'req', '-newkey', 'rsa:2048', '-nodes', '-subj', '/CN=localhost',
      '-addext', 'subjectAltName=DNS:localhost', '-keyout', 'server.key', '-out', 'server.csr');
    openssl(dir, 'x509', '-req', '-in', 'server.csr', '-CA', 'root.pem', '-CAkey', 'root.key',
      '-copy_extensions', 'copy', '-days', '1', '-out', 'server.pem');

    const root = await Deno.readTextFile(dir + '/root.pem');
    const other = await Deno.readTextFile(dir + '/untrusted.pem');
    const leaf = await Deno.readTextFile(dir + '/server.pem');
    const expectedHost = 'postgres://localhost/postgres';
    const valid = databaseTlsOptions(expectedHost, root);
    assert.equal(valid?.rejectUnauthorized, true);
    assert.equal(valid?.servername, 'localhost');
    assert.deepEqual(databaseTlsOptions(expectedHost, root.replaceAll('\n', '\\n')), valid);
    assert.deepEqual(databaseTlsOptions(expectedHost, root.replaceAll('\n', '\r\n')), valid);
    assert.equal(databaseTlsOptions(expectedHost, root + other)?.ca.length, 2);
    for (const invalid of ['', 'not a certificate', leaf, root + 'not a certificate',
      '-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----']) {
      assert.equal(databaseTlsOptions(expectedHost, invalid), null);
    }

    const server = new Deno.Command('node', {
      cwd: dir, args: ['--input-type=module', '--eval', wireFixture], stdout: 'piped'
    }).spawn();
    const reader = server.stdout.getReader();
    try {
      const { value } = await reader.read();
      const port = Number(new TextDecoder().decode(value).trim());
      assert.ok(Number.isInteger(port) && port > 0);
      const query = async (ca: string, hostname = expectedHost) => {
        const ssl = databaseTlsOptions(hostname, ca);
        assert.ok(ssl);
        const sql = postgres(`postgres://fixture:fixture@127.0.0.1:${port}/postgres`, {
          ssl, fetch_types: false, prepare: false, connect_timeout: 2, max: 1
        });
        try {
          return await sql.unsafe('select 1').simple();
        } finally {
          await sql.end({ timeout: 0 });
        }
      };
      assert.equal((await query(root)).command, 'SELECT');
      await assert.rejects(query(other), /certificate|issuer|trust/i);
      await assert.rejects(query(root, 'postgres://wrong.example/postgres'), /certificate|hostname|name/i);
    } finally {
      server.kill();
      await reader.cancel();
      await server.status;
    }
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

Deno.test('Edge entry point stays unavailable before Auth when the CA is missing or malformed', async () => {
  const project = 'fmaucoicgolaiwojdiiz';
  const origin = 'https://example.test';
  const env = {
    SUPABASE_URL: `https://${project}.supabase.co`,
    DENO_DEPLOYMENT_ID: `${project}_fixture_1`,
    HONGMAO_V2_AI_DATABASE_URL: `postgres://hongmao_v2_ai_runtime:fixture-only@db.${project}.supabase.co:5432/postgres`,
    HONGMAO_V2_AI_AUTH_PUBLISHABLE_KEY: 'sb_publishable_fixture_only',
    HONGMAO_V2_AI_WEBHOOK_KEY: 'synthetic_mock_not_a_key',
    HONGMAO_V2_AI_WEBHOOK_URL: 'https://darkhong.app.n8n.cloud/webhook-test/hongmao-v2-ai-test',
    HONGMAO_V2_AI_UPSTREAM_MODE: 'test',
    HONGMAO_V2_AI_ALLOWED_ORIGINS: origin,
    HONGMAO_V2_AI_ENABLED: 'true',
    HONGMAO_V2_AI_DATABASE_CA_PEM: ''
  };
  const saved = Object.keys(env).map(name => [name, Deno.env.get(name)] as const);
  const serve = Deno.serve;
  const fetch = globalThis.fetch;
  let handler: ((request: Request) => Promise<Response>) | undefined;
  let outboundCalls = 0;
  try {
    for (const [name, value] of Object.entries(env)) Deno.env.set(name, value);
    Object.defineProperty(Deno, 'serve', { value: (callback: typeof handler) => { handler = callback; } });
    globalThis.fetch = () => {
      outboundCalls++;
      return Promise.reject(new Error('unexpected outbound call'));
    };

    for (const [scenario, pem] of [['missing', undefined], ['malformed', 'invalid CA fixture']] as const) {
      if (pem === undefined) Deno.env.delete('HONGMAO_V2_AI_DATABASE_CA_PEM');
      else Deno.env.set('HONGMAO_V2_AI_DATABASE_CA_PEM', pem);
      handler = undefined;
      const entry = new URL('../supabase/functions/hongmao-v2-ai/index.ts', import.meta.url);
      entry.searchParams.set('test', scenario);
      await import(entry.href);
      const captured = handler as ((request: Request) => Promise<Response>) | undefined;
      assert.ok(captured);
      const response = await captured(new Request('https://example.test/api', {
        method: 'POST', headers: { Origin: origin, Authorization: 'Bearer mock.jwt.sig' },
      }));
      assert.equal(response.status, 503);
      assert.deepEqual((await response.json()).error, {
        code: 'UNAVAILABLE', message: 'Gemini 測試服務尚未啟用。'
      });
    }
    assert.equal(outboundCalls, 0);
  } finally {
    Object.defineProperty(Deno, 'serve', { value: serve });
    globalThis.fetch = fetch;
    for (const [name, value] of saved) {
      if (value === undefined) Deno.env.delete(name);
      else Deno.env.set(name, value);
    }
  }
});
