# AI 店長 API 契約 v1

T07-C.1 使用本機規則式測試回應，AI 服務尚未連線。`assets/ai-service.js` 集中保留端點，預設為 `null`。既有 CSP `connect-src 'none'` 不變。這份契約未套用至 V1 n8n。T07-C.3 的 Edge Function 測試準備、`gemini-test` 模式與啟用閘門見 [AI_EDGE_SETUP.md](AI_EDGE_SETUP.md)。以下原始 JSON 範例保留 `test` 模式。

## 資料來源與流程

- `aiSnapshotProvider.readSummary()` 每次按下分析或提問重新讀取 T07-B。營收、成本及訂單數重用同一統計函式。庫存、補貨、班表時段、留言、預約、維修、保養採白名單彙總。班表僅保留班次及缺勤數、尖峰需求、已排人數及缺口。
- `sourceUpdatedAt` 是本機資料實際寫入時間，`capturedAt` 是本次擷取時間。初始及未曾記錄時間的舊資料傳 `null`。售後與預約的範圍是當前本機清單，其他指標依快照中的展示營業日計算。無已取貨時平均客單價為 `null`。
- 未接入的 Google Sheets 營運／排班、Supabase、客戶端訂單與預約及行銷自動化列為 `unavailable`。各外部來源未來應以各自的 `readSummary` 提供者產生明確來源、涵蓋期間、時區、口徑及資料時點，再在後端依核准欄位組合。重疊資料不得直接相加。
- 快照排除姓名、薪資、顧客聯絡資訊及留言原文。自訂問題限 300 字，提醒勿輸入個資，固定問答只在本機。真正串接前，代理仍須對問題做敏感內容檢查或遮罩並限制長度。

## 傳輸、錯誤與權限

- 核准後由瀏覽器向同來源後端代理送 `POST`、`Content-Type: application/json`，代理驗證會話、角色、來源及資料環境，才向隔離 n8n 測試工作流轉送。展示角色及 URL 參數不得作為正式驗證。
- 前端驗證版本、請求識別、操作型別、日期、時間、統計值及回應結構。回應全部按純文字渲染。後端須再次以嚴格白名單驗證整個包絡、欄位及長度，拒絕未核准來源與多餘欄位。輸出陣列每類至多 40 項，每段文字至多 2,000 字。代理必須驗證版本與環境，避免以正式查詢替代展示快照。
- 本機測試逾時預設 8 秒，採 `AbortController`。分析與問答同時最多一筆，處理中停用按鈕。逾時、網路、未授權、限流、服務或格式錯誤可手動重新送出，每次產生新的請求 ID。自動重試關閉，避免重覆耗用模型配額。最近一次成功分析及時間保存在本機，舊紀錄一直附時間，來源變更時提示重新分析。
- 同來源部署不需要跨來源 CORS。代理按允許來源核對 `Origin`，另須使用可靠會話驗證與 CSRF 防護。若未來採不同來源，須先核准明確 origins、POST／OPTIONS、內容類型與憑證傳遞，避免萬用來源配合 cookie，並逐案調整 CSP。本階段不放寬網路政策。
- 建議測試環境每個已驗證會話每分鐘最多 6 次且僅 1 筆進行中，再依實測配額調整。超限回 429 與 `Retry-After`。代理依請求 ID 短期去重。錯誤訊息使用可公開文字，不帶堆疊、憑證或外部請求原文。

## 後續隔離 n8n 測試工作流

1. 經核准後使用獨立測試工作流與測試 Webhook，僅由受控代理存取。測試時由管理端短暫開啟監聽，代理保存 Webhook 位址及驗證憑證。公開網址本身不能充當驗證，與 V1 即時簡報及提醒流程保持隔離。
2. 接收後先驗證會話授權、測試環境、資料來源、欄位白名單與請求規格，再經已核准模型產生結構化 JSON。模型憑證放在服務端或 n8n Credentials。測試回應使用 `mode: "test"`；正式模式另行授權。測試延遲超過前端時限時應先建立隔離環境的逾時預算，再調整用戶端設定。
3. 工作流只產出分析和建議，禁止連接寫入、補貨、調班、通知、行銷或訂單執行節點。使用 `Respond to Webhook` 以 JSON 封裝通過驗證的回應，錯誤回傳固定公開訊息。失敗時保留本機營運資料與既有固定簡報。
4. T07-C.2 前請提供隔離 n8n／代理環境、核准模型及費用、已核准測試來源和服務端憑證配置方式。未具備前保持預設本機測試。

## JSON Request 完整範例

問答使用相同包絡，將 `operation` 改為 `question` 並填入 `question`，其餘仍擷取當時的營運快照。以下為瀏覽器測試擷取的虛構資料。

```json
{
  "schemaVersion": 1,
  "requestId": "ed35f6c01d47569ed3b8a6f5d0bc9fdc",
  "operation": "analysis",
  "question": null,
  "snapshot": {
    "source": "local-demo",
    "sourceUpdatedAt": "2026-12-04T12:55:18.011Z",
    "capturedAt": "2026-12-04T12:55:18.148Z",
    "displayDate": "2026-12-04",
    "period": {
      "startDate": "2026-12-04",
      "endDate": "2026-12-04",
      "timeZone": "Asia/Taipei"
    },
    "sources": [
      {
        "source": "local-demo",
        "state": "available"
      },
      {
        "source": "sheets-operations",
        "state": "unavailable"
      },
      {
        "source": "sheets-workforce",
        "state": "unavailable"
      },
      {
        "source": "supabase-service",
        "state": "unavailable"
      },
      {
        "source": "customer-workflows",
        "state": "unavailable"
      },
      {
        "source": "marketing-automation",
        "state": "unavailable"
      }
    ],
    "definitions": {
      "orders": "當日建立且未取消",
      "revenue": "以完成取貨日認列，同筆只認列一次，幣別 TWD",
      "profit": "已取貨營收減去同批訂單明細的商品成本",
      "average": "已取貨營收除以同日已取貨筆數，無已取貨時為 null",
      "workforce": "以展示日尖峰時段逐時點比較未缺勤班次及展示需求",
      "appointments": "目前本機預約清單全量，含未來預約",
      "service": "目前本機維修與保養清單全量"
    },
    "sales": {
      "revenue": 8460,
      "cost": 3417,
      "profit": 5043,
      "orderCount": 28,
      "pickedUpCount": 23,
      "averageOrderValue": 367.82608695652175,
      "orderStates": {
        "已取貨": 23,
        "待確認": 3,
        "已確認": 2
      }
    },
    "inventory": {
      "alertCount": 2,
      "items": [
        {
          "product": "示範烘焙咖啡豆",
          "quantity": 0,
          "safety": 6,
          "target": 18,
          "status": "缺料"
        },
        {
          "product": "示範濾紙",
          "quantity": 2,
          "safety": 5,
          "target": 12,
          "status": "低於安全庫存"
        },
        {
          "product": "示範手沖咖啡",
          "quantity": 18,
          "safety": 8,
          "target": 25,
          "status": "正常"
        }
      ],
      "replenishments": []
    },
    "workforce": {
      "shiftCount": 3,
      "absentCount": 0,
      "slots": [
        {
          "time": "11:00",
          "required": 2,
          "assigned": 3,
          "gap": 0
        },
        {
          "time": "12:00",
          "required": 2,
          "assigned": 3,
          "gap": 0
        },
        {
          "time": "13:00",
          "required": 2,
          "assigned": 3,
          "gap": 0
        },
        {
          "time": "14:00",
          "required": 2,
          "assigned": 3,
          "gap": 0
        }
      ]
    },
    "customerService": {
      "pendingMessages": 2,
      "appointments": {
        "待處理": 1
      },
      "repairs": {
        "待處理": 1
      },
      "maintenanceDue": 1,
      "maintenanceCount": 2
    },
    "missingData": [
      "Google Sheets 營運",
      "Google Sheets 排班",
      "Supabase 售後",
      "客戶端訂單與預約",
      "行銷自動化"
    ],
    "limitations": [
      "本機虛構展示資料，無跨裝置同步。",
      "資料區間以展示營業日為準；售後與預約為本機清單全量，未限定在該日。"
    ]
  }
}
```

## JSON Response 完整範例

問答沿用相同成功包絡，`result.answer` 必須是非空純文字。分析模式的 `answer` 為 `null`。前端不執行內容，僅呈現文字。

```json
{
  "schemaVersion": 1,
  "requestId": "ed35f6c01d47569ed3b8a6f5d0bc9fdc",
  "mode": "test",
  "result": {
    "summary": "展示日共 28 筆訂單，已取貨 23 筆。",
    "findings": [
      {
        "area": "sales",
        "text": "展示營收 $8,460，成本 $3,417，毛利 $5,043；已取貨 23 筆。"
      },
      {
        "area": "inventory",
        "text": "展示庫存異常 2 項；已有 0 筆展示補貨申請。"
      },
      {
        "area": "workforce",
        "text": "目前檢查的展示尖峰時段人力皆達需求。"
      },
      {
        "area": "customerService",
        "text": "待處理留言 2 則、預約 1 筆、待處理維修 1 件、到期保養 1 項。"
      }
    ],
    "risks": [
      {
        "source": "本機展示庫存",
        "reason": "有 2 項低於安全庫存或缺料。",
        "priority": "high",
        "action": "先盤點異常品項，再由店長審查補貨量。"
      },
      {
        "source": "本機展示客服與售後",
        "reason": "有待處理留言、預約或售後事項。",
        "priority": "medium",
        "action": "核對預約與保養時程，依急迫性安排人工跟進。"
      }
    ],
    "recommendations": [
      "先盤點異常品項，再由店長審查補貨量。",
      "核對預約與保養時程，依急迫性安排人工跟進。"
    ],
    "missingData": [
      "Google Sheets 營運",
      "Google Sheets 排班",
      "Supabase 售後",
      "客戶端訂單與預約",
      "行銷自動化"
    ],
    "limitations": [
      "本機虛構展示資料，無跨裝置同步。",
      "資料區間以展示營業日為準；售後與預約為本機清單全量，未限定在該日。",
      "規則式測試回應，未呼叫 AI。僅供人工判讀，不執行營運操作。"
    ],
    "generatedAt": "2026-12-04T12:55:19.050Z",
    "answer": null
  }
}
```

## JSON 錯誤範例

HTTP 429，搭配 `Retry-After: 30`。相同錯誤包絡適用於 `UNAVAILABLE`、`TIMEOUT`、`INVALID_REQUEST`、`INVALID_RESPONSE`、`UNAUTHORIZED`、`NETWORK`。

```json
{
  "schemaVersion": 1,
  "requestId": "0123456789abcdef0123456789abcdef",
  "error": {
    "code": "RATE_LIMITED",
    "message": "分析服務目前已達頻率上限，請稍後再試。"
  }
}
```
