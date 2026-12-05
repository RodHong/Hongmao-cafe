const oneOf = (...values) => value => values.includes(value);
const object = shape => value => record(value) && Object.keys(value).length === Object.keys(shape).length &&
  Object.entries(shape).every(([key, check]) => Object.hasOwn(value, key) && check(value[key]));
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const list = (test, max) => value => Array.isArray(value) && value.length <= max && value.every(test);
const count = value => Number.isSafeInteger(value) && value >= 0 && value <= 1_000_000_000;
const money = value => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 1_000_000_000;
const date = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const timestamp = value => typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value) &&
  date(value.slice(0, 10)) && Number.isFinite(Date.parse(value));
const states = (...allowed) => value => record(value) &&
  Object.entries(value).every(([key, amount]) => allowed.includes(key) && count(amount));

const emptyRequestId = '0'.repeat(32);
export const requestIdValid = value => typeof value === 'string' && /^[a-f0-9]{32}$/.test(value) && value !== emptyRequestId;
export const jsonContentType = value => typeof value === 'string' && /^application\/json(?:\s*;|$)/i.test(value);
const products = ['示範烘焙咖啡豆', '示範濾紙', '示範手沖咖啡'];
const sources = ['local-demo', 'sheets-operations', 'sheets-workforce', 'supabase-service', 'customer-workflows', 'marketing-automation'];
const externalMissingLabels = ['Google Sheets 營運', 'Google Sheets 排班', 'Supabase 售後', '客戶端訂單與預約', '行銷自動化'];
const missingUpdatedAt = '本機來源更新時間（初始或舊版資料）';
const missingAverage = '平均客單價（無已取貨訂單）';
const missingLabels = [...externalMissingLabels, missingUpdatedAt, missingAverage];
const limits = ['本機虛構展示資料，無跨裝置同步。', '資料區間以展示營業日為準；售後與預約為本機清單全量，未限定在該日。'];
const definitions = {
  orders: oneOf('當日建立且未取消'),
  revenue: oneOf('以完成取貨日認列，同筆只認列一次，幣別 TWD'),
  profit: oneOf('已取貨營收減去同批訂單明細的商品成本'),
  average: oneOf('已取貨營收除以同日已取貨筆數，無已取貨時為 null'),
  workforce: oneOf('以展示日尖峰時段逐時點比較未缺勤班次及展示需求'),
  appointments: oneOf('目前本機預約清單全量，含未來預約'),
  service: oneOf('目前本機維修與保養清單全量')
};
const slotTime = oneOf('11:00', '12:00', '13:00', '14:00');
const product = oneOf(...products);
const inventoryItem = object({
  product, quantity: count, safety: count, target: count, status: oneOf('缺料', '低於安全庫存', '正常')
});
const replenishment = object({
  product, quantity: value => count(value) && value > 0, status: oneOf('待處理')
});
const snapshotShape = object({
  source: oneOf('local-demo'),
  sourceUpdatedAt: value => value === null || timestamp(value), capturedAt: timestamp,
  displayDate: date, period: object({ startDate: date, endDate: date, timeZone: oneOf('Asia/Taipei') }),
  sources: list(object({ source: oneOf(...sources), state: oneOf('available', 'unavailable') }), sources.length),
  definitions: object(definitions),
  sales: object({
    revenue: value => money(value) && value >= 0, cost: value => money(value) && value >= 0, profit: money,
    orderCount: count, pickedUpCount: count, averageOrderValue: value => value === null || (money(value) && value >= 0),
    orderStates: states('待確認', '已確認', '已取貨', '已取消')
  }),
  inventory: object({ alertCount: count, items: list(inventoryItem, products.length), replenishments: list(replenishment, products.length) }),
  workforce: object({
    shiftCount: count, absentCount: count,
    slots: list(object({ time: slotTime, required: count, assigned: count, gap: count }), 4)
  }),
  customerService: object({
    pendingMessages: count, appointments: states('待處理', '已確認'),
    repairs: states('待處理', '處理中', '已完成', '已取消'), maintenanceDue: count, maintenanceCount: count
  }),
  missingData: list(oneOf(...missingLabels), missingLabels.length),
  limitations: list(oneOf(...limits), limits.length)
});
const requestShape = object({
  schemaVersion: oneOf(1), requestId: requestIdValid, operation: oneOf('analysis', 'question'),
  question: value => value === null || (typeof value === 'string' && value.trim() && value.length <= 300),
  snapshot: snapshotShape
});

function privateQuestion(question) {
  return /[@＠]|(?:[+＋]?\d[\s().-]*){7,}|[A-Z]\d{9}|\bU[a-f0-9]{32}\b|(?:電話|手機|姓名|聯絡人|地址|LINE\s*(?:USER\s*)?ID|電子郵件|密碼|TOKEN|API\s*KEY|薪資明細)\s*[:：=]|(?:https?:\/\/|\b(?:sk-|eyJ)[A-Za-z0-9_-]{12})/iu.test(question.normalize('NFKC')) ||
    /AIza[\w-]{20,}|\bBearer\s+\S+/i.test(question);
}

const distinct = (rows, field) => new Set(rows.map(row => row[field])).size === rows.length;
const closeMoney = (a, b) => Math.abs(a - b) < 0.000001;
const inventoryStatus = item => item.quantity === 0 ? '缺料' : item.quantity < item.safety ? '低於安全庫存' : '正常';

export function requestValidationIssue(input, acceptReplenishments = false) {
  if (!requestShape(input)) return 'REQUEST_SHAPE';
  if (JSON.stringify(input).length > 32_000) return 'REQUEST_SIZE';
  const { snapshot: s, question, operation } = input;
  if (operation === 'analysis' ? question !== null : question === null || privateQuestion(question)) return 'QUESTION_POLICY';
  if (s.period.startDate !== s.displayDate || s.period.endDate !== s.displayDate ||
      (s.sourceUpdatedAt !== null && Date.parse(s.sourceUpdatedAt) > Date.parse(s.capturedAt))) return 'DATE_RANGE';
  if (s.sources.length !== sources.length || !distinct(s.sources, 'source') ||
      s.sources.some(row => row.state !== (row.source === 'local-demo' ? 'available' : 'unavailable'))) return 'SOURCE_POLICY';
  const missing = new Set(s.missingData);
  if (missing.size !== s.missingData.length || !externalMissingLabels.every(label => missing.has(label)) ||
      (missing.has(missingUpdatedAt) && s.sourceUpdatedAt !== null) ||
      (missing.has(missingAverage) && s.sales.pickedUpCount !== 0) ||
      !limits.every(label => s.limitations.includes(label))) return 'DATA_NOTES';
  if (!closeMoney(s.sales.profit, s.sales.revenue - s.sales.cost) ||
      Object.entries(s.sales.orderStates).reduce((total, [key, value]) =>
        key === '已取消' ? total : total + value, 0) !== s.sales.orderCount ||
      (s.sales.pickedUpCount === 0
        ? s.sales.averageOrderValue !== null || s.sales.revenue !== 0 || s.sales.cost !== 0
        : s.sales.averageOrderValue === null || !closeMoney(s.sales.averageOrderValue, s.sales.revenue / s.sales.pickedUpCount))) return 'SALES_TOTALS';
  const { items, replenishments } = s.inventory;
  if (!distinct(items, 'product') || items.some(item => item.safety > item.target || item.status !== inventoryStatus(item)) ||
      s.inventory.alertCount !== items.filter(item => item.status !== '正常').length ||
      (!acceptReplenishments && replenishments.length) || !distinct(replenishments, 'product') ||
      replenishments.some(row => !items.some(item => item.product === row.product))) return 'INVENTORY_POLICY';
  const { shiftCount, absentCount, slots } = s.workforce;
  if (absentCount > shiftCount || !distinct(slots, 'time') || slots.some(slot =>
    slot.assigned > shiftCount - absentCount || slot.gap !== Math.max(0, slot.required - slot.assigned))) return 'WORKFORCE_TOTALS';
  return s.customerService.maintenanceDue > s.customerService.maintenanceCount ? 'SERVICE_TOTALS' : null;
}

// End of standalone n8n request contract.
export function validateRequest(input, acceptReplenishments) {
  return requestValidationIssue(input, acceptReplenishments) === null;
}

const text = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 2000;
const area = oneOf('sales', 'inventory', 'workforce', 'customerService');
const resultShape = object({
  summary: text, findings: list(object({ area, text }), 40),
  risks: list(object({ source: text, reason: text, priority: oneOf('high', 'medium', 'low'), action: text }), 40),
  recommendations: list(text, 40), missingData: list(text, 40), limitations: list(text, 40),
  generatedAt: timestamp, answer: value => value === null || text(value)
});

export function upstreamResult(body, request, upstreamMode) {
  if (!object({ schemaVersion: oneOf(1), requestId: oneOf(request.requestId), mode: oneOf(upstreamMode), result: resultShape })(body) ||
      (request.operation === 'analysis' ? body.result.answer !== null : body.result.answer === null)) return null;
  return body.result;
}

const sum = values => Object.values(values).reduce((total, count) => total + count, 0);
const formatMoney = new Intl.NumberFormat('zh-TW', { maximumFractionDigits: 2 });
const twd = value => 'NT$' + formatMoney.format(value);

// These metrics are deterministic. The model only supplies risk, recommendation and answer prose.
export function withVerifiedMetrics(result, snapshot) {
  const { sales, inventory, workforce, customerService } = snapshot;
  const messages = customerService.pendingMessages;
  const summary = '展示日訂單 ' + sales.orderCount + ' 筆、已取貨 ' + sales.pickedUpCount +
    ' 筆、待處理顧客留言 ' + messages + ' 筆。';
  return {
    ...result,
    summary,
    findings: [
      { area: 'sales', text: '已取貨營收 ' + twd(sales.revenue) + '、成本 ' + twd(sales.cost) +
        '、毛利 ' + twd(sales.profit) + '、平均客單價 ' + (sales.averageOrderValue === null ? '缺少資料' : twd(sales.averageOrderValue)) + '。' },
      { area: 'inventory', text: '庫存異常 ' + inventory.alertCount + ' 項、待處理展示補貨申請 ' + inventory.replenishments.length + ' 筆。' },
      { area: 'workforce', text: '展示班次 ' + workforce.shiftCount + '、缺勤 ' + workforce.absentCount +
        '、尖峰人力不足時段 ' + workforce.slots.filter(slot => slot.gap > 0).length + ' 個。' },
      { area: 'customerService', text: '待處理留言 ' + messages + ' 筆、展示預約 ' + sum(customerService.appointments) +
        ' 筆、維修 ' + sum(customerService.repairs) + ' 件、到期保養 ' + customerService.maintenanceDue + ' 筆。' }
    ],
    missingData: snapshot.missingData,
    limitations: ['本機虛構展示快照，非正式營運資料。', '本次沒有前期比較資料，不能用來推算營收成長率。', '營運數字由程式計算；模型建議與問答仍需人工核對。']
  };
}
