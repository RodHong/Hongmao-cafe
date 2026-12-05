// supabase/functions/hongmao-v2-ai/index.ts
import postgres from "npm:postgres@3.4.7";

// supabase/functions/hongmao-v2-ai/contract.mjs
var oneOf = (...values) => (value) => values.includes(value);
var object = (shape) => (value) => record(value) && Object.keys(value).length === Object.keys(shape).length && Object.entries(shape).every(([key, check]) => Object.hasOwn(value, key) && check(value[key]));
var record = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
var list = (test, max) => (value) => Array.isArray(value) && value.length <= max && value.every(test);
var count = (value) => Number.isSafeInteger(value) && value >= 0 && value <= 1e9;
var money = (value) => typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= 1e9;
var date = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
var timestamp = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value) && date(value.slice(0, 10)) && Number.isFinite(Date.parse(value));
var states = (...allowed) => (value) => record(value) && Object.entries(value).every(([key, amount]) => allowed.includes(key) && count(amount));
var emptyRequestId = "0".repeat(32);
var requestIdValid = (value) => typeof value === "string" && /^[a-f0-9]{32}$/.test(value) && value !== emptyRequestId;
var jsonContentType = (value) => typeof value === "string" && /^application\/json(?:\s*;|$)/i.test(value);
var products = [
  "\u793A\u7BC4\u70D8\u7119\u5496\u5561\u8C46",
  "\u793A\u7BC4\u6FFE\u7D19",
  "\u793A\u7BC4\u624B\u6C96\u5496\u5561"
];
var sources = [
  "local-demo",
  "sheets-operations",
  "sheets-workforce",
  "supabase-service",
  "customer-workflows",
  "marketing-automation"
];
var externalMissingLabels = [
  "Google Sheets \u71DF\u904B",
  "Google Sheets \u6392\u73ED",
  "Supabase \u552E\u5F8C",
  "\u5BA2\u6236\u7AEF\u8A02\u55AE\u8207\u9810\u7D04",
  "\u884C\u92B7\u81EA\u52D5\u5316"
];
var missingUpdatedAt = "\u672C\u6A5F\u4F86\u6E90\u66F4\u65B0\u6642\u9593\uFF08\u521D\u59CB\u6216\u820A\u7248\u8CC7\u6599\uFF09";
var missingAverage = "\u5E73\u5747\u5BA2\u55AE\u50F9\uFF08\u7121\u5DF2\u53D6\u8CA8\u8A02\u55AE\uFF09";
var missingLabels = [
  ...externalMissingLabels,
  missingUpdatedAt,
  missingAverage
];
var limits = [
  "\u672C\u6A5F\u865B\u69CB\u5C55\u793A\u8CC7\u6599\uFF0C\u7121\u8DE8\u88DD\u7F6E\u540C\u6B65\u3002",
  "\u8CC7\u6599\u5340\u9593\u4EE5\u5C55\u793A\u71DF\u696D\u65E5\u70BA\u6E96\uFF1B\u552E\u5F8C\u8207\u9810\u7D04\u70BA\u672C\u6A5F\u6E05\u55AE\u5168\u91CF\uFF0C\u672A\u9650\u5B9A\u5728\u8A72\u65E5\u3002"
];
var definitions = {
  orders: oneOf("\u7576\u65E5\u5EFA\u7ACB\u4E14\u672A\u53D6\u6D88"),
  revenue: oneOf("\u4EE5\u5B8C\u6210\u53D6\u8CA8\u65E5\u8A8D\u5217\uFF0C\u540C\u7B46\u53EA\u8A8D\u5217\u4E00\u6B21\uFF0C\u5E63\u5225 TWD"),
  profit: oneOf("\u5DF2\u53D6\u8CA8\u71DF\u6536\u6E1B\u53BB\u540C\u6279\u8A02\u55AE\u660E\u7D30\u7684\u5546\u54C1\u6210\u672C"),
  average: oneOf("\u5DF2\u53D6\u8CA8\u71DF\u6536\u9664\u4EE5\u540C\u65E5\u5DF2\u53D6\u8CA8\u7B46\u6578\uFF0C\u7121\u5DF2\u53D6\u8CA8\u6642\u70BA null"),
  workforce: oneOf("\u4EE5\u5C55\u793A\u65E5\u5C16\u5CF0\u6642\u6BB5\u9010\u6642\u9EDE\u6BD4\u8F03\u672A\u7F3A\u52E4\u73ED\u6B21\u53CA\u5C55\u793A\u9700\u6C42"),
  appointments: oneOf("\u76EE\u524D\u672C\u6A5F\u9810\u7D04\u6E05\u55AE\u5168\u91CF\uFF0C\u542B\u672A\u4F86\u9810\u7D04"),
  service: oneOf("\u76EE\u524D\u672C\u6A5F\u7DAD\u4FEE\u8207\u4FDD\u990A\u6E05\u55AE\u5168\u91CF")
};
var slotTime = oneOf("11:00", "12:00", "13:00", "14:00");
var product = oneOf(...products);
var inventoryItem = object({
  product,
  quantity: count,
  safety: count,
  target: count,
  status: oneOf("\u7F3A\u6599", "\u4F4E\u65BC\u5B89\u5168\u5EAB\u5B58", "\u6B63\u5E38")
});
var replenishment = object({
  product,
  quantity: (value) => count(value) && value > 0,
  status: oneOf("\u5F85\u8655\u7406")
});
var snapshotShape = object({
  source: oneOf("local-demo"),
  sourceUpdatedAt: (value) => value === null || timestamp(value),
  capturedAt: timestamp,
  displayDate: date,
  period: object({
    startDate: date,
    endDate: date,
    timeZone: oneOf("Asia/Taipei")
  }),
  sources: list(object({
    source: oneOf(...sources),
    state: oneOf("available", "unavailable")
  }), sources.length),
  definitions: object(definitions),
  sales: object({
    revenue: (value) => money(value) && value >= 0,
    cost: (value) => money(value) && value >= 0,
    profit: money,
    orderCount: count,
    pickedUpCount: count,
    averageOrderValue: (value) => value === null || money(value) && value >= 0,
    orderStates: states("\u5F85\u78BA\u8A8D", "\u5DF2\u78BA\u8A8D", "\u5DF2\u53D6\u8CA8", "\u5DF2\u53D6\u6D88")
  }),
  inventory: object({
    alertCount: count,
    items: list(inventoryItem, products.length),
    replenishments: list(replenishment, products.length)
  }),
  workforce: object({
    shiftCount: count,
    absentCount: count,
    slots: list(object({
      time: slotTime,
      required: count,
      assigned: count,
      gap: count
    }), 4)
  }),
  customerService: object({
    pendingMessages: count,
    appointments: states("\u5F85\u8655\u7406", "\u5DF2\u78BA\u8A8D"),
    repairs: states("\u5F85\u8655\u7406", "\u8655\u7406\u4E2D", "\u5DF2\u5B8C\u6210", "\u5DF2\u53D6\u6D88"),
    maintenanceDue: count,
    maintenanceCount: count
  }),
  missingData: list(oneOf(...missingLabels), missingLabels.length),
  limitations: list(oneOf(...limits), limits.length)
});
var requestShape = object({
  schemaVersion: oneOf(1),
  requestId: requestIdValid,
  operation: oneOf("analysis", "question"),
  question: (value) => value === null || typeof value === "string" && value.trim() && value.length <= 300,
  snapshot: snapshotShape
});
function privateQuestion(question) {
  return /[@＠]|(?:[+＋]?\d[\s().-]*){7,}|[A-Z]\d{9}|\bU[a-f0-9]{32}\b|(?:電話|手機|姓名|聯絡人|地址|LINE\s*(?:USER\s*)?ID|電子郵件|密碼|TOKEN|API\s*KEY|薪資明細)\s*[:：=]|(?:https?:\/\/|\b(?:sk-|eyJ)[A-Za-z0-9_-]{12})/iu.test(question.normalize("NFKC")) || /AIza[\w-]{20,}|\bBearer\s+\S+/i.test(question);
}
var distinct = (rows, field) => new Set(rows.map((row) => row[field])).size === rows.length;
var closeMoney = (a, b) => Math.abs(a - b) < 1e-6;
var inventoryStatus = (item) => item.quantity === 0 ? "\u7F3A\u6599" : item.quantity < item.safety ? "\u4F4E\u65BC\u5B89\u5168\u5EAB\u5B58" : "\u6B63\u5E38";
function requestValidationIssue(input, acceptReplenishments = false) {
  if (!requestShape(input)) return "REQUEST_SHAPE";
  if (JSON.stringify(input).length > 32e3) return "REQUEST_SIZE";
  const { snapshot: s, question, operation } = input;
  if (operation === "analysis" ? question !== null : question === null || privateQuestion(question)) return "QUESTION_POLICY";
  if (s.period.startDate !== s.displayDate || s.period.endDate !== s.displayDate || s.sourceUpdatedAt !== null && Date.parse(s.sourceUpdatedAt) > Date.parse(s.capturedAt)) return "DATE_RANGE";
  if (s.sources.length !== sources.length || !distinct(s.sources, "source") || s.sources.some((row) => row.state !== (row.source === "local-demo" ? "available" : "unavailable"))) return "SOURCE_POLICY";
  const missing = new Set(s.missingData);
  if (missing.size !== s.missingData.length || !externalMissingLabels.every((label) => missing.has(label)) || missing.has(missingUpdatedAt) && s.sourceUpdatedAt !== null || missing.has(missingAverage) && s.sales.pickedUpCount !== 0 || !limits.every((label) => s.limitations.includes(label))) return "DATA_NOTES";
  if (!closeMoney(s.sales.profit, s.sales.revenue - s.sales.cost) || Object.entries(s.sales.orderStates).reduce((total, [key, value]) => key === "\u5DF2\u53D6\u6D88" ? total : total + value, 0) !== s.sales.orderCount || (s.sales.pickedUpCount === 0 ? s.sales.averageOrderValue !== null || s.sales.revenue !== 0 || s.sales.cost !== 0 : s.sales.averageOrderValue === null || !closeMoney(s.sales.averageOrderValue, s.sales.revenue / s.sales.pickedUpCount))) return "SALES_TOTALS";
  const { items, replenishments } = s.inventory;
  if (!distinct(items, "product") || items.some((item) => item.safety > item.target || item.status !== inventoryStatus(item)) || s.inventory.alertCount !== items.filter((item) => item.status !== "\u6B63\u5E38").length || !acceptReplenishments && replenishments.length || !distinct(replenishments, "product") || replenishments.some((row) => !items.some((item) => item.product === row.product))) return "INVENTORY_POLICY";
  const { shiftCount, absentCount, slots } = s.workforce;
  if (absentCount > shiftCount || !distinct(slots, "time") || slots.some((slot) => slot.assigned > shiftCount - absentCount || slot.gap !== Math.max(0, slot.required - slot.assigned))) return "WORKFORCE_TOTALS";
  return s.customerService.maintenanceDue > s.customerService.maintenanceCount ? "SERVICE_TOTALS" : null;
}
function validateRequest(input, acceptReplenishments) {
  return requestValidationIssue(input, acceptReplenishments) === null;
}
var text = (value) => typeof value === "string" && value.trim().length > 0 && value.length <= 2e3;
var area = oneOf("sales", "inventory", "workforce", "customerService");
var resultShape = object({
  summary: text,
  findings: list(object({
    area,
    text
  }), 40),
  risks: list(object({
    source: text,
    reason: text,
    priority: oneOf("high", "medium", "low"),
    action: text
  }), 40),
  recommendations: list(text, 40),
  missingData: list(text, 40),
  limitations: list(text, 40),
  generatedAt: timestamp,
  answer: (value) => value === null || text(value)
});
function upstreamResult(body, request, upstreamMode2) {
  if (!object({
    schemaVersion: oneOf(1),
    requestId: oneOf(request.requestId),
    mode: oneOf(upstreamMode2),
    result: resultShape
  })(body) || (request.operation === "analysis" ? body.result.answer !== null : body.result.answer === null)) return null;
  return body.result;
}
var sum = (values) => Object.values(values).reduce((total, count2) => total + count2, 0);
var formatMoney = new Intl.NumberFormat("zh-TW", {
  maximumFractionDigits: 2
});
var twd = (value) => "NT$" + formatMoney.format(value);
function withVerifiedMetrics(result, snapshot) {
  const { sales, inventory, workforce, customerService } = snapshot;
  const messages = customerService.pendingMessages;
  const summary = "\u5C55\u793A\u65E5\u8A02\u55AE " + sales.orderCount + " \u7B46\u3001\u5DF2\u53D6\u8CA8 " + sales.pickedUpCount + " \u7B46\u3001\u5F85\u8655\u7406\u9867\u5BA2\u7559\u8A00 " + messages + " \u7B46\u3002";
  return {
    ...result,
    summary,
    findings: [
      {
        area: "sales",
        text: "\u5DF2\u53D6\u8CA8\u71DF\u6536 " + twd(sales.revenue) + "\u3001\u6210\u672C " + twd(sales.cost) + "\u3001\u6BDB\u5229 " + twd(sales.profit) + "\u3001\u5E73\u5747\u5BA2\u55AE\u50F9 " + (sales.averageOrderValue === null ? "\u7F3A\u5C11\u8CC7\u6599" : twd(sales.averageOrderValue)) + "\u3002"
      },
      {
        area: "inventory",
        text: "\u5EAB\u5B58\u7570\u5E38 " + inventory.alertCount + " \u9805\u3001\u5F85\u8655\u7406\u5C55\u793A\u88DC\u8CA8\u7533\u8ACB " + inventory.replenishments.length + " \u7B46\u3002"
      },
      {
        area: "workforce",
        text: "\u5C55\u793A\u73ED\u6B21 " + workforce.shiftCount + "\u3001\u7F3A\u52E4 " + workforce.absentCount + "\u3001\u5C16\u5CF0\u4EBA\u529B\u4E0D\u8DB3\u6642\u6BB5 " + workforce.slots.filter((slot) => slot.gap > 0).length + " \u500B\u3002"
      },
      {
        area: "customerService",
        text: "\u5F85\u8655\u7406\u7559\u8A00 " + messages + " \u7B46\u3001\u5C55\u793A\u9810\u7D04 " + sum(customerService.appointments) + " \u7B46\u3001\u7DAD\u4FEE " + sum(customerService.repairs) + " \u4EF6\u3001\u5230\u671F\u4FDD\u990A " + customerService.maintenanceDue + " \u7B46\u3002"
      }
    ],
    missingData: snapshot.missingData,
    limitations: [
      "\u672C\u6A5F\u865B\u69CB\u5C55\u793A\u5FEB\u7167\uFF0C\u975E\u6B63\u5F0F\u71DF\u904B\u8CC7\u6599\u3002",
      "\u672C\u6B21\u6C92\u6709\u524D\u671F\u6BD4\u8F03\u8CC7\u6599\uFF0C\u4E0D\u80FD\u7528\u4F86\u63A8\u7B97\u71DF\u6536\u6210\u9577\u7387\u3002",
      "\u71DF\u904B\u6578\u5B57\u7531\u7A0B\u5F0F\u8A08\u7B97\uFF1B\u6A21\u578B\u5EFA\u8B70\u8207\u554F\u7B54\u4ECD\u9700\u4EBA\u5DE5\u6838\u5C0D\u3002"
    ]
  };
}

// supabase/functions/hongmao-v2-ai/handler.mjs
async function readBoundedJson(message, maxBytes) {
  if (!jsonContentType(message.headers.get("content-type"))) throw new Error("content-type");
  if (Number(message.headers.get("content-length")) > maxBytes) throw new Error("body-size");
  const reader = message.body?.getReader();
  if (!reader) throw new Error("missing-body");
  const decoder = new TextDecoder("utf-8", {
    fatal: true
  });
  let text2 = "";
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) throw new Error("body-size");
      text2 += decoder.decode(value, {
        stream: true
      });
    }
    return JSON.parse(text2 + decoder.decode());
  } finally {
    void reader.cancel().catch(() => {
    });
  }
}
function createHandler({ config: config2, identify: identify2, claim, complete, upstream }) {
  return async (request) => {
    const origin = request.headers.get("origin");
    const allowed = Boolean(origin && config2.origins.includes(origin));
    const headers = new Headers({
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      Vary: "Origin"
    });
    if (allowed) headers.set("Access-Control-Allow-Origin", origin);
    let requestId = null;
    const error = (status, code, message) => new Response(JSON.stringify({
      schemaVersion: 1,
      requestId,
      error: {
        code,
        message
      }
    }), {
      status,
      headers
    });
    if (!allowed) return error(403, "UNAUTHORIZED", "\u6B64\u7DB2\u7AD9\u4F86\u6E90\u672A\u7372\u6388\u6B0A\u3002");
    if (request.method === "OPTIONS") {
      const requestedHeaders = (request.headers.get("access-control-request-headers") ?? "").split(",").filter(Boolean).map((header) => header.trim().toLowerCase());
      if (request.headers.get("access-control-request-method") !== "POST" || requestedHeaders.some((header) => ![
        "authorization",
        "content-type",
        "apikey"
      ].includes(header))) {
        return error(403, "UNAUTHORIZED", "\u8DE8\u4F86\u6E90\u8ACB\u6C42\u672A\u7372\u6388\u6B0A\u3002");
      }
      headers.set("Access-Control-Allow-Methods", "POST");
      headers.set("Access-Control-Allow-Headers", "Authorization, Content-Type, apikey");
      return new Response(null, {
        status: 204,
        headers
      });
    }
    if (request.method !== "POST") {
      headers.set("Allow", "POST, OPTIONS");
      return error(405, "INVALID_REQUEST", "\u6B64\u7AEF\u9EDE\u53EA\u63A5\u53D7 POST\u3002");
    }
    if (!config2.enabled) return error(503, "UNAVAILABLE", "Gemini \u6E2C\u8A66\u670D\u52D9\u5C1A\u672A\u555F\u7528\u3002");
    const token = request.headers.get("authorization") ?? "";
    if (token.length > 4096 || !/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/.test(token)) {
      return error(401, "UNAUTHORIZED", "\u8ACB\u4F7F\u7528\u6709\u6548\u7684\u54E1\u5DE5\u5DE5\u4F5C\u968E\u6BB5\u3002");
    }
    let identity;
    try {
      identity = await identify2(token.slice(7));
    } catch {
      return error(503, "UNAVAILABLE", "\u8EAB\u5206\u9A57\u8B49\u670D\u52D9\u66AB\u6642\u7121\u6CD5\u4F7F\u7528\u3002");
    }
    if (!identity) return error(401, "UNAUTHORIZED", "\u5DE5\u4F5C\u968E\u6BB5\u7121\u6548\u6216\u5DF2\u5230\u671F\u3002");
    let input;
    try {
      input = await readBoundedJson(request, 32 * 1024);
    } catch {
      return error(400, "INVALID_REQUEST", "\u8ACB\u63D0\u4F9B\u5408\u6CD5\u4E14\u672A\u8D85\u904E\u5927\u5C0F\u9650\u5236\u7684 JSON\u3002");
    }
    if (requestIdValid(input?.requestId)) requestId = input.requestId;
    if (!validateRequest(input, config2.acceptReplenishments)) {
      return error(400, "INVALID_REQUEST", "\u5C55\u793A\u5FEB\u7167\u6216\u554F\u984C\u5167\u5BB9\u4E0D\u7B26\u5408\u6838\u51C6\u7684\u6E2C\u8A66\u898F\u683C\u3002");
    }
    let admission2;
    try {
      admission2 = await claim(identity, requestId);
    } catch {
      return error(503, "UNAVAILABLE", "\u4F7F\u7528\u9650\u5236\u66AB\u6642\u7121\u6CD5\u9A57\u8B49\u3002");
    }
    if (admission2 === "unauthorized") return error(403, "UNAUTHORIZED", "\u5DE5\u4F5C\u968E\u6BB5\u6216\u5E97\u9577\u6388\u6B0A\u5DF2\u5931\u6548\u3002");
    if (admission2 === "duplicate") return error(409, "INVALID_REQUEST", "\u6B64\u5206\u6790\u8ACB\u6C42\u5DF2\u4F7F\u7528\u904E\u3002");
    if (admission2 === "busy") return error(429, "RATE_LIMITED", "\u76EE\u524D\u6709\u4E00\u7B46\u5206\u6790\u5C1A\u672A\u78BA\u8A8D\u5B8C\u6210\u3002");
    if (admission2 === "limited") {
      headers.set("Retry-After", "60");
      return error(429, "RATE_LIMITED", "\u6BCF\u500B\u5DE5\u4F5C\u968E\u6BB5\u6BCF\u5206\u9418\u6700\u591A\u516D\u6B21\u5206\u6790\u3002");
    }
    if (admission2 !== "accepted") return error(503, "UNAVAILABLE", "\u4F7F\u7528\u9650\u5236\u66AB\u6642\u7121\u6CD5\u9A57\u8B49\u3002");
    const signal = AbortSignal.timeout(config2.timeoutMs);
    try {
      const response = await upstream(input, signal);
      if (!response.ok) {
        if (response.status === 400) {
          const body2 = await readBoundedJson(response, 128 * 1024);
          if (body2?.schemaVersion === 1 && body2.requestId === requestId && body2.error?.code === "INVALID_REQUEST") {
            await complete(identity, requestId);
            return error(400, "INVALID_REQUEST", "\u6E2C\u8A66\u5DE5\u4F5C\u6D41\u672A\u63A5\u53D7\u6B64\u5C55\u793A\u5FEB\u7167\u3002");
          }
        }
        void response.body?.cancel().catch(() => {
        });
        return error(502, "UNAVAILABLE", "\u6E2C\u8A66\u5DE5\u4F5C\u6D41\u66AB\u6642\u7121\u6CD5\u4F7F\u7528\u3002");
      }
      let body;
      try {
        body = await readBoundedJson(response, 128 * 1024);
      } catch (cause) {
        if (signal.aborted) throw cause;
        return error(502, "INVALID_RESPONSE", "\u6E2C\u8A66\u5DE5\u4F5C\u6D41\u672A\u56DE\u50B3\u6709\u6548 JSON\u3002");
      }
      if (config2.webhookKey && JSON.stringify(body).includes(config2.webhookKey)) {
        return error(502, "INVALID_RESPONSE", "\u6E2C\u8A66\u5DE5\u4F5C\u6D41\u56DE\u61C9\u672A\u901A\u904E\u5B89\u5168\u6821\u9A57\u3002");
      }
      const result = upstreamResult(body, input, config2.upstreamMode);
      if (!result) return error(502, "INVALID_RESPONSE", "\u6E2C\u8A66\u5DE5\u4F5C\u6D41\u56DE\u61C9\u672A\u901A\u904E\u683C\u5F0F\u6821\u9A57\u3002");
      await complete(identity, requestId);
      return new Response(JSON.stringify({
        schemaVersion: 1,
        requestId,
        mode: "gemini-test",
        result: withVerifiedMetrics(result, input.snapshot)
      }), {
        headers
      });
    } catch {
      return signal.aborted ? error(504, "TIMEOUT", "Gemini \u6E2C\u8A66\u903E\u6642\uFF0C\u8ACB\u4F7F\u7528\u672C\u6A5F\u5099\u63F4\u3002") : error(502, "UNAVAILABLE", "\u7121\u6CD5\u78BA\u8A8D\u6E2C\u8A66\u5DE5\u4F5C\u6D41\u7D50\u679C\uFF0C\u8ACB\u4F7F\u7528\u672C\u6A5F\u5099\u63F4\u3002");
    }
  };
}

// supabase/functions/hongmao-v2-ai/database-tls.mjs
import { X509Certificate } from "node:crypto";
var certificateBlock = /-----BEGIN CERTIFICATE-----\n(?:[A-Za-z0-9+/=]+\n)+-----END CERTIFICATE-----/g;
function databaseTlsOptions(databaseUrl2, caPem) {
  if (!databaseUrl2 || typeof caPem !== "string" || caPem.length > 32768) return null;
  const bundle = caPem.replaceAll("\\n", "\n").replaceAll("\r\n", "\n").trim();
  const certificates = bundle.match(certificateBlock);
  if (!certificates || bundle.replace(certificateBlock, "").trim() !== "") return null;
  try {
    if (!certificates.every((pem) => new X509Certificate(pem).ca)) return null;
    return {
      ca: certificates,
      servername: new URL(databaseUrl2).hostname,
      rejectUnauthorized: true
    };
  } catch {
    return null;
  }
}

// supabase/functions/hongmao-v2-ai/isolation.mjs
var v2ProjectRef = "fmaucoicgolaiwojdiiz";
var v2ProjectOrigin = "https://" + v2ProjectRef + ".supabase.co";
function approvedHostedProject(origin, deploymentId) {
  if (origin !== v2ProjectOrigin || typeof deploymentId !== "string") return false;
  const [project, functionId, version, extra] = deploymentId.split("_");
  return project === v2ProjectRef && Boolean(functionId) && /^[0-9]+$/.test(version ?? "") && extra === void 0;
}
function dedicatedDatabaseUrl(value, projectRef) {
  if (typeof projectRef !== "string" || !/^[a-z0-9]+$/.test(projectRef)) return null;
  try {
    const url = new URL(value);
    const user = decodeURIComponent(url.username);
    if (![
      "postgres:",
      "postgresql:"
    ].includes(url.protocol) || !url.password || url.pathname !== "/postgres" || url.search || url.hash) return null;
    const direct = url.hostname === "db." + projectRef + ".supabase.co" && url.port === "5432" && user === "hongmao_v2_ai_runtime";
    const pooler = /^[a-z0-9-]+\.pooler\.supabase\.com$/.test(url.hostname) && url.port === "6543" && user === "hongmao_v2_ai_runtime." + projectRef;
    return direct || pooler ? url.href : null;
  } catch {
    return null;
  }
}

// supabase/functions/hongmao-v2-ai/index.ts
var env = (name) => Deno.env.get(name) ?? "";
var uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function parseOrigin(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.origin === value ? value : null;
  } catch {
    return null;
  }
}
var hostedV2 = approvedHostedProject(env("SUPABASE_URL"), env("DENO_DEPLOYMENT_ID"));
var authKey = env("HONGMAO_V2_AI_AUTH_PUBLISHABLE_KEY");
var databaseUrl = dedicatedDatabaseUrl(env("HONGMAO_V2_AI_DATABASE_URL"), v2ProjectRef);
var databaseTls = databaseTlsOptions(databaseUrl, env("HONGMAO_V2_AI_DATABASE_CA_PEM"));
var webhookKey = env("HONGMAO_V2_AI_WEBHOOK_KEY");
var webhookUrl = env("HONGMAO_V2_AI_WEBHOOK_URL");
var upstreamMode = env("HONGMAO_V2_AI_UPSTREAM_MODE");
var configuredOrigins = env("HONGMAO_V2_AI_ALLOWED_ORIGINS").split(",").map((value) => value.trim()).filter(Boolean);
var origins = configuredOrigins.map(parseOrigin).filter((value) => Boolean(value));
var approvedTestUrl = "https://darkhong.app.n8n.cloud/webhook-test/hongmao-v2-ai-test";
var config = {
  origins,
  enabled: hostedV2 && env("HONGMAO_V2_AI_ENABLED") === "true" && Boolean(databaseTls && /^sb_publishable_[\w-]+$/.test(authKey)) && /^[A-Za-z0-9_-]{16,256}$/.test(webhookKey) && webhookUrl === approvedTestUrl && [
    "test",
    "gemini-test"
  ].includes(upstreamMode) && origins.length > 0 && origins.length === configuredOrigins.length,
  acceptReplenishments: env("HONGMAO_V2_AI_ACCEPT_REPLENISHMENTS") === "true",
  webhookKey,
  upstreamMode,
  timeoutMs: 25e3
};
var sql = config.enabled && databaseUrl && databaseTls ? postgres(databaseUrl, {
  ssl: databaseTls,
  debug: false,
  onnotice: () => {
  },
  prepare: false,
  max: 1,
  connect_timeout: 3,
  idle_timeout: 10
}) : null;
async function identify(token) {
  const reply = await fetch(v2ProjectOrigin + "/auth/v1/user", {
    headers: {
      apikey: authKey,
      Authorization: "Bearer " + token
    },
    redirect: "error",
    signal: AbortSignal.timeout(3e3)
  });
  if (reply.status === 401 || reply.status === 403) return null;
  if (!reply.ok) throw new Error("auth unavailable");
  const user = await reply.json();
  try {
    const segment = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const claims = JSON.parse(atob(segment));
    if (!uuid.test(user.id) || claims.sub !== user.id || claims.role !== "authenticated" || typeof claims.session_id !== "string" || !uuid.test(claims.session_id) || !Number.isFinite(claims.exp) || claims.exp <= Date.now() / 1e3) return null;
    return {
      userId: user.id,
      sessionId: claims.session_id
    };
  } catch {
    return null;
  }
}
async function admission(operation, identity, requestId) {
  if (!sql) throw new Error("admission storage disabled");
  return await sql.begin(async (session) => {
    await session`set local statement_timeout = '3500ms'`;
    const [role] = await session`select current_user as active, session_user as connected`;
    if (role?.active !== "hongmao_v2_ai_runtime" || role.connected !== role.active) throw new Error("unexpected database role");
    const { userId, sessionId } = identity;
    if (operation === "claim") {
      const [row2] = await session`select hongmao_v2_ai_private.claim(${userId}::uuid,${sessionId}::uuid,${requestId}) as state`;
      return row2?.state;
    }
    const [row] = await session`select hongmao_v2_ai_private.complete(${userId}::uuid,${sessionId}::uuid,${requestId}) as done`;
    return row?.done;
  });
}
Deno.serve(createHandler({
  config,
  identify,
  claim: (identity, requestId) => admission("claim", identity, requestId),
  complete: async (identity, requestId) => {
    if (await admission("complete", identity, requestId) !== true) throw new Error("admission could not be released");
  },
  upstream: (request, signal) => fetch(webhookUrl, {
    method: "POST",
    redirect: "error",
    signal,
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "X-Hongmao-AI-Key": webhookKey
    },
    body: JSON.stringify(request)
  })
}));
