const endpoint = 'https://fmaucoicgolaiwojdiiz.supabase.co/functions/v1/hongmao-v2-ai-demo';
const key = 'hongmao.v2.public.guest';
let token;
try { token = sessionStorage.getItem(key); } catch { /* Memory-only fallback. */ }

async function post(path, body, credential, signal) {
  const headers = { 'Content-Type': 'application/json' };
  if (credential) headers['X-Hongmao-Demo-Token'] = credential;
  const response = await fetch(endpoint + path, {
    method: 'POST', headers, credentials: 'omit', cache: 'no-store', redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(23_000)]),
    body: JSON.stringify(body)
  });
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error('AI request unavailable'), { code: data.error?.code });
  return data;
}

export async function requestPublicAi(operation, question, signal) {
  try {
    if (!token) {
      const opened = await post('/public-access', { action: 'open' }, null, signal);
      if (!/^[a-f0-9]{64}$/.test(opened.token ?? '')) throw new Error('Invalid AI session');
      token = opened.token;
      try { sessionStorage.setItem(key, token); } catch { /* Memory-only fallback. */ }
    }
    const requestId = crypto.randomUUID().replaceAll('-', '');
    const data = await post('/public-model', { operation, question, scenarioId: 'staffing', requestId }, token, signal);
    const content = operation === 'question' ? data.result?.answer : data.result?.summary;
    if (data.schemaVersion !== 1 || data.requestId !== requestId || !['gemini-test', 'groq-test'].includes(data.mode) ||
        typeof content !== 'string' || !content.trim() || content.length > 2000 ||
        !Array.isArray(data.result.recommendations) || data.result.recommendations.length > 3 ||
        !data.result.recommendations.every(line => typeof line === 'string' && line.length <= 1000)) {
      throw new Error('Invalid AI response');
    }
    return {
      requestId, text: content, recommendations: data.result.recommendations,
      model: data.mode === 'gemini-test' ? 'Gemini · gemini-3.1-flash-lite' : 'Groq · openai/gpt-oss-20b',
      // Only accept references supplied by the retrieval layer, never model prose.
      sources: Array.isArray(data.sources) ? data.sources.slice(0, 5).filter(source =>
        typeof source?.id === 'string' && source.id.length <= 120 &&
        typeof source?.title === 'string' && source.title.length <= 200) : []
    };
  } catch (error) {
    if (['SESSION_INACTIVE', 'VISITOR_REQUIRED'].includes(error?.code)) {
      token = undefined;
      try { sessionStorage.removeItem(key); } catch { /* Already memory-only. */ }
    }
    throw error;
  }
}
