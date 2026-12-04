# T07-C.3d Gemini 測試中介層與共用專案審查

## 部署判定

可將既有 `hongmao-coffee-ai` 列為共用 Auth／PostgreSQL 候選，前提是唯讀檢查無衝突、資料庫權限閘門通過，且執行容器只取得 V2 專用憑證。未檢查遠端專案設定，也未執行下列部署步驟。

**現階段不得啟用同專案的 Supabase hosted Edge Function。** Supabase 官方文件列出 hosted Edge 的專案級預設憑證，包括可繞過 RLS 的 `SUPABASE_SERVICE_ROLE_KEY`／`SUPABASE_SECRET_KEYS` 及直接 DB URL。V2 即使不讀取這些值，專案級注入本身仍可能在執行環境遭入侵時擴大到 V1。本版檢出相關環境變數名稱即保持停用，沒有覆寫旗標。也須由管理端審查其他注入的 V1 自訂祕密或共用管理憑證。不要為 V2 移除或輪替 V1 憑證。若無法提供只注入 V2 憑證的執行環境，保持本機展示；可另行評估既有受控 Deno 執行環境連回同一 Supabase 專案，毋須因此新增 Supabase 專案。[Supabase Edge Function Secrets](https://supabase.com/docs/guides/functions/secrets)

即便 PostgreSQL 帳號被限權，仍共用資料庫服務配額與系統目錄。物件名稱與可見的定義不是祕密隔離邊界。若 V1 在 SQL 定義中嵌入祕密、具有無法接受的共用配額風險，或必須撤銷 V1 既有權限才能通過，停止共用部署。

## 命名與最小權限

| 層級 | V2 名稱與權限 |
| --- | --- |
| Function | `hongmao-v2-ai`，只接受核准的 HTTPS 來源與展示快照，預設停用。 |
| 私有 schema | `hongmao_v2_ai_private`。不加入 PostgREST 暴露 schema，沒有 public RPC。 |
| 資料表 | `manager_allowlist` 與 `admission_requests` 均位於此 schema，啟用 RLS，無公開政策。只存 V2 授權 ID、入場／完成時間等中繼資料。 |
| SQL 函式 | 同 schema 的 `claim(uuid,uuid,text)`、`complete(uuid,uuid,text)` 只授權 V2 runtime；`runtime_isolated()` 是私有檢查。 |
| V2 runtime | `hongmao_v2_ai_runtime` 只有 V2 schema USAGE 及兩個入場函式 EXECUTE。預設 NOLOGIN，無繼承、建角色、建資料庫、BYPASSRLS 或 V2 表直接存取。 |
| V2 owner | `hongmao_v2_ai_owner` 為 NOLOGIN。擁有 V2 物件，僅獲 `auth.sessions` 的 `id,user_id,not_after` 與 `auth.users` 的 `id,banned_until` 欄位讀權。 |
| 自訂變數 | 全部使用 `HONGMAO_V2_AI_` 前綴，舊變數不讀取、不覆蓋。 |

共用 Auth 只提供身份。函式以專案公用 publishable key 驗證登入者 JWT，SQL 逐筆核對同一 Auth 使用者、仍有效的會話及 V2 私有允許清單。V1 的店長角色或使用者 metadata 不足以授權 V2，也不需要修改任何 Auth 全域設定。原部署管理員保留對兩個新角色的 ADMIN 能力，平時不繼承也不能直接 SET ROLE；需要維護時才暫時授權後復原。SQL 連線驗證 `current_user` 和 `session_user` 都是專用 runtime，使用 TLS 驗證伺服器、參數化查詢及交易內 statement timeout。程式不保管共用 Service Role 憑證。

`NOINHERIT` 不會移除 `PUBLIC` 授權。migration 在同一交易內檢查新 runtime 是否仍可透過有效權限存取非 V2 資料表、欄位、序列或執行函式，以及角色成員資格、建 schema／資料庫物件權限等。偵測到越界即整筆回滾；每筆 claim 再查權限漂移。此檢查不會撤銷任何既有 V1 權限。

保留此前限制：確切來源 CORS、不帶 Cookie、靜態頁 CSP 仍 `connect-src 'none'`、服務端欄位白名單、問題最多 300 字、每會話滾動 60 秒最多 6 次與同時 1 次、requestId 去重。上游逾時 25 秒且不重試，不確定上游結束時保留鎖。僅允許本機虛構快照與指定 n8n 測試 Webhook，禁止正式模型資料與業務異動。

## V2 專用環境設定

| 名稱 | 用途 |
| --- | --- |
| `HONGMAO_V2_AI_AUTH_ORIGIN` | 既有共用專案的 `https://<ref>.supabase.co`。 |
| `HONGMAO_V2_AI_AUTH_PUBLISHABLE_KEY` | 同專案公用 `sb_publishable_…` key，僅供 Auth 呼叫。 |
| `HONGMAO_V2_AI_DATABASE_URL` | V2 runtime 專用 PostgreSQL 密碼連線。只接受同專案 direct host、5432 與專用角色，或 Supavisor transaction pooler、6543 與 `hongmao_v2_ai_runtime.<ref>`。不接受可修改連線行為的 URL query 參數。 |
| `HONGMAO_V2_AI_ALLOWED_ORIGINS` | 明確的受控測試 HTTPS origins，逗號分隔。 |
| `HONGMAO_V2_AI_WEBHOOK_URL`、`HONGMAO_V2_AI_WEBHOOK_KEY` | 指定 n8n test Webhook URL 與僅服務端持有的 header key。 |
| `HONGMAO_V2_AI_UPSTREAM_MODE` | 核對 n8n Schema v1 的 `test` 或 `gemini-test`。 |
| `HONGMAO_V2_AI_ACCEPT_REPLENISHMENTS` | 預設關閉。C.3c 已由負責人確認 HTTP 200；仍需在核准的 V2 執行環境驗收後才允許非空。 |
| `HONGMAO_V2_AI_ENABLED` | 預設關閉，任何安全條件不符皆保持停用。 |

## 部署前唯讀檢查與部署 SQL

1. 以計畫中的部署管理帳號，在 SQL Editor 執行 `supabase/review/preflight_hongmao_v2_ai.sql`。它使用 READ ONLY transaction，只列名稱、欄位及 ACL 中繼資料。先確認衝突表空白、PostgreSQL 16 以上、所需 Auth 欄位和 grant option 都存在、PUBLIC 越界表空白。若舊 `hongmao_ai_private` 或 `public.hongmao_ai_*` 存在，不取用或清掉它。另在 Dashboard 唯讀確認舊／新 Edge Function slug 與自訂變數名稱，不查看或複製既有祕密值。如果已有 `hongmao-v2-ai` 或同名 V2 環境變數，停止並核對來源。
2. 確認能提供不注入共用高權限憑證的執行環境後，才單獨套用 `supabase/migrations/20261204000200_hongmao_v2_ai_isolation.sql`。不要使用會一併套用其他 migration 的部署方式。若 Supabase 管理帳號無法對上述 Auth 欄位授權，或 Auth RLS 使新 owner 查不到正確會話，停止。不得使用 Service Role、BYPASSRLS 或改 V1 政策解決。
3. 部署後先以受控管理帳號維護 V2 白名單。只填已確認的 Auth UUID；不修改 Auth 使用者角色或全域設定。用以下限縮的管理交易，實際 UUID 不寫入 Git。

```sql
begin;
grant hongmao_v2_ai_owner to current_user with admin true, inherit false, set true;
set local role hongmao_v2_ai_owner;
insert into hongmao_v2_ai_private.manager_allowlist (user_id, enabled)
values ('<核准的測試 Auth UUID>'::uuid, true);
reset role;
grant hongmao_v2_ai_owner to current_user with admin true, inherit false, set false;
commit;
```

4. 僅在上述條件通過後，用不回顯密碼的管理工具設定 runtime 專用密碼（例如受控 psql 的 `\password hongmao_v2_ai_runtime`），再 `ALTER ROLE hongmao_v2_ai_runtime LOGIN`。專用 DSN 只放在 V2 執行環境的祕密管理器。逐項驗證實際 Auth JWT、會話撤銷、V1 不可存取、授權店長、限流與重播。不得降低 TLS 驗證或對共用託管環境繞過憑證閘門。
5. 跨系統驗收完成才考慮在隔離環境設定 `HONGMAO_V2_AI_ENABLED`，由負責人手動開始 n8n 測試監聽。前端 `aiConfig` 和 CSP 只在另獲核准的測試頁設定精確 origin。未通過一步即維持停用。

## 精確回滾

1. 將 V2 執行環境的 `HONGMAO_V2_AI_ENABLED` 設為 false，保持測試前端端點空值，停止 V2 的測試監聽。只隔離這個新部署，不操作 V1 的 Functions、環境變數或 Auth。若尚未部署，無遠端物件可回滾。
2. 以部署帳號執行 `ALTER ROLE hongmao_v2_ai_runtime NOLOGIN PASSWORD NULL;`，停止 V2 程序、排空 V2 pool 並以 `pg_catalog.pg_stat_activity` 的 `usename = 'hongmao_v2_ai_runtime'` 確認無連線。若需要終止，只允許核對過的 V2 PID，禁止終止其他角色的連線。如需保留 V2 入場或授權紀錄，先依核准流程備份。
3. 在專案中單獨執行 `supabase/review/rollback_hongmao_v2_ai.sql`。交易只移除確切的 V2 函式、兩張表、私有 schema 和兩個 V2 角色，以及專為 V2 owner 新增的 Auth 欄位 grant。無 CASCADE，若有意外相依物件，整筆失敗並保留 V2 資料庫狀態，回報而不是擴大刪除。
4. 如已建立獨立命名的 `hongmao-v2-ai` 部署，只移除確認屬於本版的部署及 V2 專用 Secrets。再以唯讀查詢比較部署前的 V1 表、RLS、Auth 設定及 Functions 清單。原有 migration 檔已在本分支替換，腳本不修改遠端 migration ledger。

不確定 n8n 已停止時不釋放入場鎖，確認終止後可在 V2 owner 管理交易依精確 session、user、request ID 更新該筆 V2 入場紀錄，不能清除整批或重播請求。

## 補貨申請提供 n8n 的 Schema

預設頁面上的補貨申請在本機儲存為 `{ id, productId, quantity, state }`。`aiSnapshotProvider` 將商品 ID 轉為展示名稱，輸出 `snapshot.inventory.replenishments`。只送商品、數量、狀態，排除申請 ID、商品 ID 及員工資料。下列是本次中介層可啟用的展示結構；T07-C.3c 已由負責人確認非空陣列回 HTTP 200，Gemini 正確辨識既有請求並避免重複叫貨。此次未重跑遠端測試，入口旗標仍維持關閉，等待部署驗收。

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
