import { requestIdValid, validateRequest, upstreamResult, withVerifiedMetrics } from './contract.mjs';

export async function readBoundedJson(message, maxBytes) {
  if (!/^application\/json(?:\s*;|$)/i.test(message.headers.get('content-type') ?? '')) throw new Error('content-type');
  if (Number(message.headers.get('content-length')) > maxBytes) throw new Error('body-size');
  const reader = message.body?.getReader();
  if (!reader) throw new Error('missing-body');
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let text = '';
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) throw new Error('body-size');
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } finally {
    // Do not wait on a slow client's stream cancellation.
    void reader.cancel().catch(() => {});
  }
}

export function createHandler({ config, identify, claim, complete, upstream }) {
  return async request => {
    const origin = request.headers.get('origin');
    const allowed = Boolean(origin && config.origins.includes(origin));
    const headers = new Headers({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', Vary: 'Origin' });
    if (allowed) headers.set('Access-Control-Allow-Origin', origin);
    let requestId = null;
    const error = (status, code, message) => new Response(JSON.stringify({
      schemaVersion: 1, requestId, error: { code, message }
    }), { status, headers });

    if (!allowed) return error(403, 'UNAUTHORIZED', '此網站來源未獲授權。');
    if (request.method === 'OPTIONS') {
      const requestedHeaders = (request.headers.get('access-control-request-headers') ?? '')
        .split(',').filter(Boolean).map(header => header.trim().toLowerCase());
      if (request.headers.get('access-control-request-method') !== 'POST' ||
          requestedHeaders.some(header => !['authorization', 'content-type', 'apikey'].includes(header))) {
        return error(403, 'UNAUTHORIZED', '跨來源請求未獲授權。');
      }
      headers.set('Access-Control-Allow-Methods', 'POST');
      headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type, apikey');
      return new Response(null, { status: 204, headers });
    }
    if (request.method !== 'POST') {
      headers.set('Allow', 'POST, OPTIONS');
      return error(405, 'INVALID_REQUEST', '此端點只接受 POST。');
    }
    if (!config.enabled) return error(503, 'UNAVAILABLE', 'Gemini 測試服務尚未啟用。');

    const token = request.headers.get('authorization') ?? '';
    if (token.length > 4096 || !/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/.test(token)) {
      return error(401, 'UNAUTHORIZED', '請使用有效的員工工作階段。');
    }

    let identity;
    try {
      identity = await identify(token.slice(7));
    } catch {
      return error(503, 'UNAVAILABLE', '身分驗證服務暫時無法使用。');
    }
    if (!identity) return error(401, 'UNAUTHORIZED', '工作階段無效或已到期。');
    if (identity.role !== 'manager') return error(403, 'UNAUTHORIZED', '僅授權店長可使用 Gemini 測試。');

    let input;
    try {
      input = await readBoundedJson(request, 32 * 1024);
    } catch {
      return error(400, 'INVALID_REQUEST', '請提供合法且未超過大小限制的 JSON。');
    }
    if (requestIdValid(input?.requestId)) requestId = input.requestId;
    if (!validateRequest(input, config.acceptReplenishments)) {
      return error(400, 'INVALID_REQUEST', '展示快照或問題內容不符合核准的測試規格。');
    }

    let admission;
    try {
      admission = await claim(identity, requestId);
    } catch {
      return error(503, 'UNAVAILABLE', '使用限制暫時無法驗證。');
    }
    if (admission === 'unauthorized') return error(403, 'UNAUTHORIZED', '工作階段或店長授權已失效。');
    if (admission === 'duplicate') return error(409, 'INVALID_REQUEST', '此分析請求已使用過。');
    if (admission === 'busy') return error(429, 'RATE_LIMITED', '目前有一筆分析尚未確認完成。');
    if (admission === 'limited') {
      headers.set('Retry-After', '60');
      return error(429, 'RATE_LIMITED', '每個工作階段每分鐘最多六次分析。');
    }
    if (admission !== 'accepted') return error(503, 'UNAVAILABLE', '使用限制暫時無法驗證。');

    // An uncertain upstream outcome keeps the reservation. An aborted HTTP request
    // does not prove that n8n has stopped running.
    const signal = AbortSignal.timeout(config.timeoutMs);
    try {
      const response = await upstream(input, signal);
      if (!response.ok) {
        // The workflow's known pre-model rejection can release its reservation.
        if (response.status === 400) {
          const body = await readBoundedJson(response, 128 * 1024);
          if (body?.schemaVersion === 1 && body.requestId === requestId && body.error?.code === 'INVALID_REQUEST') {
            await complete(identity, requestId);
            return error(400, 'INVALID_REQUEST', '測試工作流未接受此展示快照。');
          }
        }
        void response.body?.cancel().catch(() => {});
        return error(502, 'UNAVAILABLE', '測試工作流暫時無法使用。');
      }
      let body;
      try {
        body = await readBoundedJson(response, 128 * 1024);
      } catch (cause) {
        if (signal.aborted) throw cause;
        return error(502, 'INVALID_RESPONSE', '測試工作流未回傳有效 JSON。');
      }
      if (config.webhookKey && JSON.stringify(body).includes(config.webhookKey)) {
        return error(502, 'INVALID_RESPONSE', '測試工作流回應未通過安全校驗。');
      }
      const result = upstreamResult(body, input, config.upstreamMode);
      if (!result) return error(502, 'INVALID_RESPONSE', '測試工作流回應未通過格式校驗。');
      await complete(identity, requestId);
      return new Response(JSON.stringify({
        schemaVersion: 1, requestId, mode: 'gemini-test', result: withVerifiedMetrics(result, input.snapshot)
      }), { headers });
    } catch {
      return signal.aborted
        ? error(504, 'TIMEOUT', 'Gemini 測試逾時，請使用本機備援。')
        : error(502, 'UNAVAILABLE', '無法確認測試工作流結果，請使用本機備援。');
    }
  };
}
