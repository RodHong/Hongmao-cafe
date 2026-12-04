# T07-C.3 Gemini 測試中介層

## 架構與開放條件

Supabase Edge Function 適合擔任測試中介層。GitHub Pages 只負責展示，無法保管 Webhook 密鑰或驗證真實員工會話。Edge Functions 可沿用 Supabase Auth 與 PostgreSQL，並將密鑰保留在伺服器端，暫無需引入新付費服務；現有專案的 Auth 配置、Edge Functions 配額與可用的隔離測試環境仍需負責人確認。

```text
核准測試頁 + Supabase Auth JWT
  → hongmao-ai Edge Function
  → Supabase Auth 驗證 + PostgreSQL claim（店長、會話、去重與限流）
  → n8n 測試 Webhook（只傳白名單展示快照 + 伺服器密鑰）
  → 驗證 Schema v1 → 程式產生關鍵數字 → 回傳 gemini-test
```

- Edge Function 預設停用，僅允許指定的 `/webhook-test/hongmao-v2-ai-test`。不跟隨重新導向，沒有正式 Webhook 備用位址。展覽登入、`localStorage` 與客戶端角色皆無法授權。
- 先由同一 Supabase 專案的 Auth `/auth/v1/user` 驗證使用者 JWT，再核對該 JWT 的 `sub`、`role`、期限及 `session_id`。店長授權使用管理者設定的 `app_metadata.hongmao_role=manager`，不使用可由使用者變更的 `user_metadata`。資料庫入場 RPC 另核對 `auth.sessions` 仍存在且未失效，並確認同一使用者仍是未被封禁的店長。
- CORS 只允許明確登記的 HTTPS origin、POST／OPTIONS 和 `Authorization`、`Content-Type`、`apikey`。瀏覽器不傳 Cookie。Origin 無法包含路徑，GitHub Pages 同一 hostname 下的儲存庫頁面視為同源。優先使用專屬的受控測試 origin。既有 CSP 仍為 `connect-src 'none'`。
- 入場紀錄只存 session ID、user ID、request ID 與時間，沒有業務資料、問題或回應。SQL 使用會話層級交易鎖與唯一索引，每會話滾動 60 秒最多 6 次，最多一筆進行中，同一會話不可重播 requestId。只有服務端角色可執行 RPC。
- 上游逾時 25 秒，前端 Gemini 預算 38 秒（含驗證與入場工序），不重試。成功且通過驗證的回應或可確認的上游 400 `INVALID_REQUEST` 會釋放預約。網路中斷、錯誤回應、程序中止等無法確定上游已結束時，保留鎖並提供本機備援。負責人只能在 n8n 確認執行已終止後，於隔離專案中以精確的 user、session 與 request ID 呼叫 `hongmao_ai_complete`。保留已結束記錄直至會話退役，並規劃只清理已結束且會話已不存在的舊紀錄。
- 請求限 32 KiB、上游 JSON 限 128 KiB。快照採精確鍵集合、型別、允許的展示商品及來源、數值關係驗證，拒絕結構外欄位。自訂問題最多 300 個 Unicode 字元，拒絕常見電話、Email、LINE ID、連絡欄位、連結及金鑰格式。自由文字無法保證偵測所有真實姓名，僅限受控測試員輸入虛構營運問題。不要啟用請求／回應內容記錄。
- n8n 請保留 Schema v1，應用安全的固定錯誤訊息，勿回顯 header、token 或密鑰。代理不轉送原始上游錯誤，並拒絕含密鑰的上游結果。早期驗證錯誤若尚未取得有效 requestId，回傳 null。重播傳 409，仍使用既有 `INVALID_REQUEST` 包絡。

## 環境變數

在隔離 Supabase 專案的 Edge Functions Secrets 設定。使用已存在的伺服器預設憑證，實際值只在受控管理介面保存。

| 變數 | 用途 |
| --- | --- |
| `SUPABASE_URL` | 這個隔離 Supabase 專案的 HTTPS origin。 |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase 提供的伺服器端服務角色密鑰，用於 Auth 與入場 RPC；不得放在前端。 |
| `HONGMAO_AI_ALLOWED_ORIGINS` | 核准的 HTTPS origins，以逗號分隔，無路徑、無萬用字元。 |
| `HONGMAO_AI_WEBHOOK_URL` | 只接受本次指定的 n8n `webhook-test` URL。 |
| `HONGMAO_AI_WEBHOOK_KEY` | 僅伺服器持有；與 n8n 的 `X-Hongmao-AI-Key` 一致。入口接受 16～256 個 base64url 字元。 |
| `HONGMAO_AI_UPSTREAM_MODE` | 查驗 n8n 實際 Schema v1 回應的 `mode` 後填 `test` 或 `gemini-test`，未確認則維持停用。代理只在驗證通過後標示 `gemini-test`。 |
| `HONGMAO_AI_ACCEPT_REPLENISHMENTS` | 預設關閉。非空申請會被拒絕；n8n 驗證節點更新並通過隔離測試後才設 `true`。 |
| `HONGMAO_AI_ENABLED` | 預設關閉。只有安全驗收、測試監聽及回應契約確認後才在隔離環境設 `true`。 |

## 負責人手動驗收順序

1. 先確認隔離 Supabase 專案、角色授權及測試配額。確認該專案的 `auth.sessions` 結構及 JWT 閘道設定，再只套用 `supabase/migrations/20261204000100_hongmao_ai_admission.sql` 並部署 `hongmao-ai` 到該隔離專案，保留預設關閉。部署命令可用 `supabase functions deploy hongmao-ai --project-ref <隔離專案 ref>`。保留閘道與函式內驗證，先驗證當前 JWT 簽名模式相容性。
2. 由管理端透過 Supabase Admin 功能授權特定測試帳號的 `app_metadata`。驗證匿名、一般員工、撤銷的店長、過期與撤銷會話、一分鐘第七次、重複 ID、兩請求並發與跨來源拒絕。勿在 GitHub 或對話填 JWT、Webhook 金鑰或服務角色憑證。
3. 核對 n8n 測試流程僅用 Gemini 及回應節點，無通知或新增／寫入營運資料。手動開始監聽測試工作流，再設定隔離環境開關。以已驗證的測試店長提供合法的匿名展示請求。核對 Schema v1 回應、requestId、mode、錯誤及真實模型執行紀錄。測試端點可能要逐次重新監聽，先按 n8n 的實際監聽行為驗證。不得 publish。
4. 只有瀏覽器隔離驗收獲准後，才在測試版本將 `aiConfig.endpoint` 與 `aiConfig.edgeOrigin` 設為核准的 Edge Function URL／origin，必要時使用公用 `sb_publishable_…` 值；CSP 只新增此單一 origin。由既有或另獲核准的 Supabase Auth 會話控制器調用 `setAiGeminiTestSession(getAccessToken)`，並在登出與會話失效時清除。現在沒有正式員工會話控制器，這些設定維持空值。現有展覽入口仍使用本機。
5. 展示及測試驗收完成即停用開關與監聽。真實 Gemini 測試成功才顯示 Gemini 標記；無法使用時改為明確標示的本機規則式備援，失敗不重送模型請求。

## 補貨申請提供 n8n 的 Schema

預設頁面上的補貨申請在本機儲存為 `{ id, productId, quantity, state }`。`aiSnapshotProvider` 將商品 ID 轉為展示名稱，輸出 `snapshot.inventory.replenishments`。只送商品、數量、狀態，排除申請 ID、商品 ID 及員工資料。下列是本次中介層可啟用的展示結構；非空陣列在 n8n 驗收前保持關閉。

```json
{
  "type": "array",
  "maxItems": 3,
  "items": {
    "type": "object",
    "additionalProperties": false,
    "required": ["product", "quantity", "status"],
    "properties": {
      "product": {
        "type": "string",
        "enum": ["示範烘焙咖啡豆", "示範濾紙", "示範手沖咖啡"]
      },
      "quantity": { "type": "integer", "minimum": 1, "maximum": 1000000000 },
      "status": { "const": "待處理" }
    }
  }
}
```

另驗證相同商品最多一筆待處理申請，且商品同時出現在該快照的 `inventory.items`。空陣列有效。

```json
[
  { "product": "示範烘焙咖啡豆", "quantity": 18, "status": "待處理" }
]
```

## 數字一致性與已知界線

- 中介層檢查訂單狀態加總、毛利公式、平均客單價、庫存狀態及異常計數、人力缺口算式。以驗證後的展示快照取代模型的摘要、銷售、庫存、人力和售後數字。測試故意讓模型摘要把 2 筆寫成 1 筆，回傳仍為 2 筆。
- Gemini 的風險、建議及自由問答是自然語言，未證實每項數字正確，介面另標「待核對」。沒有前期比較資料時明示不可推算成長率。
- 後續可改用版本化的 `metricRefs` 讓模型選擇已核准的指標及期間，不輸出自由數字。服務端只接受快照中存在的 ID，按相同口徑補值；公式或比較值缺欄位時拒絕該結論，並對已知案例建立 golden test。快照來自展示瀏覽器，算式驗證無法證明資料是正式營運真值。
