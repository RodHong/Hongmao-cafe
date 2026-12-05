'use strict';

const aiConfig = Object.freeze({
  endpoint: null, // Only configure the approved Supabase test Edge Function.
  edgeOrigin: null,
  publishableKey: null,
  timeoutMs: 8000,
  geminiTimeoutMs: 38000
});

const aiAreas = ['sales', 'inventory', 'workforce', 'customerService'];
const aiPriorities = ['high', 'medium', 'low'];
const aiErrorCodes = ['UNAVAILABLE', 'TIMEOUT', 'INVALID_REQUEST', 'INVALID_RESPONSE', 'RATE_LIMITED', 'UNAUTHORIZED', 'NETWORK'];

class AiServiceError extends Error {
  constructor(code, message, httpStatus, publicMessage) {
    super(message);
    this.code = code;
    this.httpStatus = httpStatus;
    this.publicMessage = publicMessage;
  }
}

const aiText = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 2000;
const aiList = (value, valid) => Array.isArray(value) && value.length <= 40 && value.every(valid);
const aiDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const aiTimestamp = value => typeof value === 'string' && /T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));
const aiCount = value => Number.isSafeInteger(value) && value >= 0;
const aiCounts = value => value && typeof value === 'object' && !Array.isArray(value) && Object.values(value).every(aiCount);
const aiMoney = value => typeof value === 'number' && Number.isFinite(value);

function validateAiRequest(request) {
  const snapshot = request?.snapshot;
  const sales = snapshot?.sales;
  const inventory = snapshot?.inventory;
  const workforce = snapshot?.workforce;
  const service = snapshot?.customerService;
  const period = snapshot?.period;
  if (request?.schemaVersion !== 1 || !aiText(request.requestId) ||
      !['analysis', 'question'].includes(request.operation) ||
      (request.operation === 'analysis' ? request.question !== null : !aiText(request.question) || request.question.length > 300) ||
      snapshot?.source !== 'local-demo' || !aiDate(snapshot.displayDate) ||
      !aiTimestamp(snapshot.capturedAt) || !(snapshot.sourceUpdatedAt === null || aiTimestamp(snapshot.sourceUpdatedAt)) ||
      !aiDate(period?.startDate) || !aiDate(period?.endDate) || period.startDate > period.endDate || !aiText(period.timeZone) ||
      !aiList(snapshot.sources, entry => entry && Object.values(aiSources).some(source => source.source === entry.source) &&
        ['available', 'unavailable'].includes(entry.state)) ||
      !snapshot.definitions || !Object.values(snapshot.definitions).every(aiText) ||
      !sales || ![sales.revenue, sales.cost, sales.profit].every(aiMoney) ||
      ![sales.orderCount, sales.pickedUpCount].every(aiCount) || !aiCounts(sales.orderStates) ||
      !(sales.averageOrderValue === null || aiMoney(sales.averageOrderValue)) ||
      !aiCount(inventory?.alertCount) ||
      !Array.isArray(inventory.items) || !inventory.items.every(item => item && aiText(item.product) &&
        [item.quantity, item.safety, item.target].every(aiCount) && aiText(item.status)) ||
      !Array.isArray(inventory.replenishments) || !inventory.replenishments.every(item => item && aiText(item.product) &&
        aiCount(item.quantity) && aiText(item.status)) ||
      !aiCount(workforce?.shiftCount) || !aiCount(workforce.absentCount) ||
      !aiList(workforce.slots, slot => slot && aiText(slot.time) && [slot.required, slot.assigned, slot.gap].every(aiCount)) ||
      !aiCount(service?.pendingMessages) || !aiCounts(service.appointments) || !aiCounts(service.repairs) ||
      !aiCount(service.maintenanceDue) || !aiCount(service.maintenanceCount) ||
      !aiList(snapshot.missingData, aiText) || !aiList(snapshot.limitations, aiText)) {
    throw new AiServiceError('INVALID_REQUEST', '營運資料不完整，請確認展示資料後再試。');
  }
}

function validateAiResponse(body, request, expectedMode) {
  if (body?.schemaVersion !== 1 || body.requestId !== request.requestId) {
    throw new AiServiceError('INVALID_RESPONSE', '服務回應版本或請求識別不符。', undefined,
      '目前無法完成分析，請重新整理後再試。');
  }
  if (body.error) {
    const code = aiErrorCodes.includes(body.error.code) ? body.error.code : 'INVALID_RESPONSE';
    throw new AiServiceError(code, aiText(body.error.message) ? body.error.message : '服務回傳無效的錯誤內容。');
  }
  const result = body.result;
  if (body.mode !== expectedMode || !result || !aiTimestamp(result.generatedAt) ||
      !aiText(result.summary) || !aiList(result.findings, finding =>
        finding && aiAreas.includes(finding.area) && aiText(finding.text)) ||
      !aiList(result.risks, risk => risk && [risk.source, risk.reason, risk.action].every(aiText) &&
        aiPriorities.includes(risk.priority)) ||
      !aiList(result.recommendations, aiText) || !aiList(result.missingData, aiText) ||
      !aiList(result.limitations, aiText) ||
      (request.operation === 'question' ? !aiText(result.answer) : result.answer !== null)) {
    throw new AiServiceError('INVALID_RESPONSE', '服務回應格式不完整。');
  }
  return result;
}

function createAiClient({ transport, timeoutMs = aiConfig.timeoutMs, mode = 'test' }) {
  return {
    async run(request, signal) {
      validateAiRequest(request);
      const controller = new AbortController();
      let timer;
      try {
        const expired = new Promise((_, reject) => {
          timer = setTimeout(() => {
            reject(new AiServiceError('TIMEOUT', '分析服務逾時，請手動重新分析。'));
            controller.abort();
          }, timeoutMs);
        });
        const payload = await Promise.race([transport(request, signal ? AbortSignal.any([controller.signal, signal]) : controller.signal), expired]);
        return validateAiResponse(payload, request, mode);
      } catch (error) {
        if (error instanceof AiServiceError) throw error;
        throw new AiServiceError('NETWORK', '分析服務無法連線，請稍後再試。');
      } finally {
        clearTimeout(timer);
      }
    }
  };
}

async function aiHttpTransport(request, signal, getAccessToken, config = aiConfig) {
  if (!config.endpoint || !config.edgeOrigin || typeof getAccessToken !== 'function') {
    throw new AiServiceError('UNAVAILABLE', '尚未設定核准的 Gemini 測試服務。');
  }
  const endpoint = new URL(config.endpoint);
  if (endpoint.origin !== 'https://fmaucoicgolaiwojdiiz.supabase.co' || endpoint.origin !== config.edgeOrigin ||
      endpoint.pathname !== '/functions/v1/hongmao-v2-ai' || endpoint.username || endpoint.password ||
      endpoint.search || endpoint.hash ||
      (config.publishableKey && !/^sb_publishable_[\w-]+$/.test(config.publishableKey))) {
    throw new AiServiceError('UNAVAILABLE', 'Gemini 端點必須使用已核准的 Supabase Edge Function。', undefined,
      'AI 分析服務尚未完成設定，請聯絡系統管理員。');
  }
  // This callback must be sourced from the real Auth session. The proxy
  // independently verifies the token and role; exhibit roles grant no access.
  const token = await getAccessToken();
  if (typeof token !== 'string' || token.length > 4096 || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) {
    throw new AiServiceError('UNAUTHORIZED', '請重新驗證員工工作階段。');
  }
  signal.throwIfAborted();
  const headers = {
    'Content-Type': 'application/json', Accept: 'application/json', Authorization: 'Bearer ' + token
  };
  if (config.publishableKey) headers.apikey = config.publishableKey;
  const response = await fetch(endpoint, {
    method: 'POST', credentials: 'omit', redirect: 'error', cache: 'no-store',
    headers, body: JSON.stringify(request), signal
  });
  const isJson = response.headers.get('Content-Type')?.includes('application/json');
  const body = isJson ? await response.json().catch(() => null) : null;
  if (!response.ok) {
    const status = response.status;
    if ([401, 403].includes(status)) throw new AiServiceError('UNAUTHORIZED', '此會話沒有分析服務權限。', status);
    if (status === 409) throw new AiServiceError('DUPLICATE', '此請求已使用，請核對前一次分析。', status);
    if (status === 429) {
      const delay = response.headers.get('retry-after');
      const wait = /^[1-9]\d{0,2}$/.test(delay ?? '') ? `請在 ${delay} 秒後重試。` : '請等待目前請求完成或稍後重試。';
      throw new AiServiceError('RATE_LIMITED', '分析頻率受限。' + wait, status);
    }
    if (status === 503 && body?.schemaVersion === 1 && body.requestId === null &&
        body.error?.code === 'UNAVAILABLE' && body.error.message === 'Gemini 測試服務尚未啟用。') {
      throw new AiServiceError('DISABLED', '真實 AI 尚未啟用，請聯絡展示主持人。', status);
    }
    if (body?.schemaVersion === 1 && body.requestId === request.requestId &&
        aiErrorCodes.includes(body.error?.code) && aiText(body.error.message)) {
      throw new AiServiceError(body.error.code, body.error.message, status);
    }
    throw new AiServiceError('UNAVAILABLE', '分析服務回應異常，請稍後再試。');
  }
  if (!body) throw new AiServiceError('INVALID_RESPONSE', '服務未回傳有效 JSON。');
  return body;
}

function createGeminiTestClient(getAccessToken, config = aiConfig) {
  return createAiClient({
    transport: (request, signal) => aiHttpTransport(request, signal, getAccessToken, config),
    mode: 'gemini-test', timeoutMs: config.geminiTimeoutMs ?? aiConfig.geminiTimeoutMs
  });
}

async function aiTestTransport(request, signal) {
  await new Promise(resolve => setTimeout(resolve, 250));
  if (signal.aborted) throw new AiServiceError('TIMEOUT', '測試回應已取消。');
  const { sales, inventory, workforce, customerService, missingData, limitations } = request.snapshot;
  const gaps = workforce.slots.filter(slot => slot.gap);
  const appointments = Object.values(customerService.appointments).reduce((sum, count) => sum + count, 0);
  const repairPending = customerService.repairs['待處理'] ?? 0;
  const findings = [
    { area: 'sales', text: '展示營收 ' + money(sales.revenue) + '，成本 ' + money(sales.cost) + '，毛利 ' + money(sales.profit) + '；已取貨 ' + sales.pickedUpCount + ' 筆。' },
    { area: 'inventory', text: '展示庫存異常 ' + inventory.alertCount + ' 項；已有 ' + inventory.replenishments.length + ' 筆展示補貨申請。' },
    { area: 'workforce', text: gaps.length ? '展示人力不足時段：' + gaps.map(slot => slot.time + ' 缺 ' + slot.gap + ' 人').join('、') : '目前檢查的展示尖峰時段人力皆達需求。' },
    { area: 'customerService', text: '待處理留言 ' + customerService.pendingMessages + ' 則、預約 ' + appointments + ' 筆、待處理維修 ' + repairPending + ' 件、到期保養 ' + customerService.maintenanceDue + ' 項。' }
  ];
  const risks = [];
  if (inventory.alertCount) risks.push({ source: '本機展示庫存', reason: '有 ' + inventory.alertCount + ' 項低於安全庫存或缺料。', priority: inventory.items.some(item => item.status === '缺料') ? 'high' : 'medium', action: '先盤點異常品項，再由店長審查補貨量。' });
  if (gaps.length) risks.push({ source: '本機展示班表', reason: gaps.length + ' 個尖峰時段人力不足。', priority: 'high', action: '核對缺勤與可支援時段後再安排人員。' });
  if (customerService.pendingMessages || repairPending || customerService.maintenanceDue || customerService.appointments['待處理']) {
    risks.push({ source: '本機展示客服與售後', reason: '有待處理留言、預約或售後事項。', priority: 'medium', action: '核對預約與保養時程，依急迫性安排人工跟進。' });
  }
  risks.sort((a, b) => aiPriorities.indexOf(a.priority) - aiPriorities.indexOf(b.priority));
  const recommendations = risks.length ? risks.map(risk => risk.action) : ['持續確認新進訂單與待交接事項。'];
  let answer = null;
  if (request.operation === 'question') {
    const key = [
      [/庫存|缺料|補貨/, 'inventory'], [/營收|毛利|訂單/, 'sales'],
      [/人力|排班|缺勤/, 'workforce'], [/預約|售後|維修|留言|保養/, 'customerService']
    ].find(([pattern]) => pattern.test(request.question))?.[1];
    answer = key ? findings.find(item => item.area === key).text
      : /優先/.test(request.question) ? recommendations[0]
        : '本機測試僅支援營收、庫存、人力與售後的規則式摘要，這個問題需待真正 AI 串接。';
  }
  return {
    schemaVersion: 1, requestId: request.requestId, mode: 'test',
    result: {
      summary: '展示日共 ' + sales.orderCount + ' 筆訂單，已取貨 ' + sales.pickedUpCount + ' 筆。',
      findings, risks, recommendations, missingData,
      limitations: [...limitations, '規則式測試回應，未呼叫 AI。僅供人工判讀，不執行營運操作。'],
      generatedAt: new Date().toISOString(), answer
    }
  };
}
