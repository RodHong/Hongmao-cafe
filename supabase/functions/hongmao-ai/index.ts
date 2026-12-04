import { createHandler } from './handler.mjs';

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

const project = parseOrigin(env('SUPABASE_URL'));
const serverKey = env('SUPABASE_SERVICE_ROLE_KEY');
const webhookKey = env('HONGMAO_AI_WEBHOOK_KEY');
const webhookUrl = env('HONGMAO_AI_WEBHOOK_URL');
const upstreamMode = env('HONGMAO_AI_UPSTREAM_MODE');
const configuredOrigins = env('HONGMAO_AI_ALLOWED_ORIGINS').split(',').map(value => value.trim()).filter(Boolean);
const origins = configuredOrigins.map(parseOrigin).filter((value): value is string => Boolean(value));
const approvedTestUrl = 'https://darkhong.app.n8n.cloud/webhook-test/hongmao-v2-ai-test';

const config = {
  origins,
  enabled: env('HONGMAO_AI_ENABLED') === 'true' && Boolean(project && serverKey) &&
    /^[A-Za-z0-9_-]{16,256}$/.test(webhookKey) && webhookUrl === approvedTestUrl &&
    ['test', 'gemini-test'].includes(upstreamMode) &&
    origins.length > 0 && origins.length === configuredOrigins.length,
  acceptReplenishments: env('HONGMAO_AI_ACCEPT_REPLENISHMENTS') === 'true',
  webhookKey,
  upstreamMode,
  timeoutMs: 25_000
};

type Identity = { userId: string; sessionId: string; role: string };

async function identify(token: string): Promise<Identity | null> {
  const reply = await fetch(project + '/auth/v1/user', {
    headers: { apikey: serverKey, Authorization: 'Bearer ' + token },
    redirect: 'error', signal: AbortSignal.timeout(3000)
  });
  if (reply.status === 401 || reply.status === 403) return null;
  if (!reply.ok) throw new Error('auth unavailable');
  const user = await reply.json();
  try {
    // Only inspect claims from the same token after Supabase Auth has verified it.
    const segment = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const claims = JSON.parse(atob(segment));
    if (!uuid.test(user.id) || claims.sub !== user.id || claims.role !== 'authenticated' ||
        typeof claims.session_id !== 'string' || !uuid.test(claims.session_id) ||
        !Number.isFinite(claims.exp) || claims.exp <= Date.now() / 1000) return null;
    return { userId: user.id, sessionId: claims.session_id, role: user.app_metadata?.hongmao_role === 'manager' ? 'manager' : 'staff' };
  } catch {
    return null;
  }
}

async function rpc(name: string, identity: Identity, requestId: string) {
  const reply = await fetch(project + '/rest/v1/rpc/' + name, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(3500),
    headers: { apikey: serverKey, Authorization: 'Bearer ' + serverKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_user: identity.userId, p_session: identity.sessionId, p_request: requestId })
  });
  if (!reply.ok) throw new Error('admission storage unavailable');
  return await reply.json();
}

Deno.serve(createHandler({
  config, identify,
  claim: (identity: Identity, requestId: string) => rpc('hongmao_ai_claim', identity, requestId),
  complete: async (identity: Identity, requestId: string) => {
    if (await rpc('hongmao_ai_complete', identity, requestId) !== true) throw new Error('admission could not be released');
  },
  upstream: (request: unknown, signal: AbortSignal) => fetch(webhookUrl, {
    method: 'POST', redirect: 'error', signal,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Hongmao-AI-Key': webhookKey },
    body: JSON.stringify(request)
  })
}));
