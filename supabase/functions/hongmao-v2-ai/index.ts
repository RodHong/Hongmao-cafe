import postgres from 'npm:postgres@3.4.7';
import { createHandler } from './handler.mjs';
import { dedicatedDatabaseUrl, privilegedEnvironmentNames } from './isolation.mjs';

const env = (name: string) => Deno.env.get(name) ?? '';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseOrigin(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.origin === value ? value : null;
  } catch {
    return null;
  }
}

const project = parseOrigin(env('HONGMAO_V2_AI_AUTH_ORIGIN'));
const ref = project?.match(/^https:\/\/([a-z0-9]+)\.supabase\.co$/)?.[1];
const authKey = env('HONGMAO_V2_AI_AUTH_PUBLISHABLE_KEY');
const databaseUrl = dedicatedDatabaseUrl(env('HONGMAO_V2_AI_DATABASE_URL'), ref);
const webhookKey = env('HONGMAO_V2_AI_WEBHOOK_KEY');
const webhookUrl = env('HONGMAO_V2_AI_WEBHOOK_URL');
const upstreamMode = env('HONGMAO_V2_AI_UPSTREAM_MODE');
const configuredOrigins = env('HONGMAO_V2_AI_ALLOWED_ORIGINS').split(',').map(value => value.trim()).filter(Boolean);
const origins = configuredOrigins.map(parseOrigin).filter((value): value is string => Boolean(value));
const approvedTestUrl = 'https://darkhong.app.n8n.cloud/webhook-test/hongmao-v2-ai-test';

// Hosted runtimes can inject privileged credentials at project scope.
// Check presence only; never load their values or allow an override.
const hasBroadCredentials = privilegedEnvironmentNames.some(name => Deno.env.has(name));
const config = {
  origins,
  enabled: !hasBroadCredentials && env('HONGMAO_V2_AI_ENABLED') === 'true' &&
    Boolean(ref && databaseUrl && /^sb_publishable_[\w-]+$/.test(authKey)) &&
    /^[A-Za-z0-9_-]{16,256}$/.test(webhookKey) && webhookUrl === approvedTestUrl &&
    ['test', 'gemini-test'].includes(upstreamMode) &&
    origins.length > 0 && origins.length === configuredOrigins.length,
  acceptReplenishments: env('HONGMAO_V2_AI_ACCEPT_REPLENISHMENTS') === 'true',
  webhookKey,
  upstreamMode,
  timeoutMs: 25_000
};

const sql = config.enabled && databaseUrl ? postgres(databaseUrl, {
  ssl: { rejectUnauthorized: true },
  prepare: false, max: 1, connect_timeout: 3, idle_timeout: 10
}) : null;

type Identity = { userId: string; sessionId: string };

async function identify(token: string): Promise<Identity | null> {
  const reply = await fetch(project + '/auth/v1/user', {
    headers: { apikey: authKey, Authorization: 'Bearer ' + token },
    redirect: 'error', signal: AbortSignal.timeout(3000)
  });
  if (reply.status === 401 || reply.status === 403) return null;
  if (!reply.ok) throw new Error('auth unavailable');
  const user = await reply.json();
  try {
    const segment = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const claims = JSON.parse(atob(segment));
    if (!uuid.test(user.id) || claims.sub !== user.id || claims.role !== 'authenticated' ||
        typeof claims.session_id !== 'string' || !uuid.test(claims.session_id) ||
        !Number.isFinite(claims.exp) || claims.exp <= Date.now() / 1000) return null;
    // V2 role authority is the private manager allowlist checked in claim(),
    // not a shared Auth role or any client-supplied metadata.
    return { userId: user.id, sessionId: claims.session_id };
  } catch {
    return null;
  }
}

async function admission(operation: 'claim' | 'complete', identity: Identity, requestId: string) {
  if (!sql) throw new Error('admission storage disabled');
  return await sql.begin(async session => {
    await session`set local statement_timeout = '3500ms'`;
    const [role] = await session`select current_user as active, session_user as connected`;
    if (role?.active !== 'hongmao_v2_ai_runtime' || role.connected !== role.active) throw new Error('unexpected database role');
    const { userId, sessionId } = identity;
    if (operation === 'claim') {
      const [row] = await session`select hongmao_v2_ai_private.claim(${userId}::uuid,${sessionId}::uuid,${requestId}) as state`;
      return row?.state;
    }
    const [row] = await session`select hongmao_v2_ai_private.complete(${userId}::uuid,${sessionId}::uuid,${requestId}) as done`;
    return row?.done;
  });
}

Deno.serve(createHandler({
  config, identify,
  claim: (identity: Identity, requestId: string) => admission('claim', identity, requestId),
  complete: async (identity: Identity, requestId: string) => {
    if (await admission('complete', identity, requestId) !== true) throw new Error('admission could not be released');
  },
  upstream: (request: unknown, signal: AbortSignal) => fetch(webhookUrl, {
    method: 'POST', redirect: 'error', signal,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Hongmao-AI-Key': webhookKey },
    body: JSON.stringify(request)
  })
}));
