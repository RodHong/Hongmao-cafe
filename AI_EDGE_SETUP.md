# T07-C.3e 獨立 Supabase 專案部署手冊

## 1. 適用範圍

本手冊供專案負責人後續在 Supabase Dashboard 手動部署，目標是 `hongmao-coffee-v2`，Project ref **`fmaucoicgolaiwojdiiz`**。每次執行 SQL、設定 Secrets 或部署函式前，都要核對 Dashboard 網址中的 `/project/fmaucoicgolaiwojdiiz/`。SQL Editor 中的資料庫名稱通常是 `postgres`，無法以此區分專案。V1 的 Supabase 專案、正式站及既有部署都不在本手冊的操作範圍。

Hosted Edge 只在系統提供的 `SUPABASE_URL` 為 `https://fmaucoicgolaiwojdiiz.supabase.co`，且 `DENO_DEPLOYMENT_ID` 所屬專案也是該 ref 時，才可能啟用。兩項均不可用自訂設定替代。Supabase 預設注入的專案級高權限憑證仍屬 hosted runtime 的信任範圍，程式不讀取或使用其值。只有獨立 V2 專案可接受這個風險。V2 專案只存放隔離測試帳號、展示用中繼資料與 V2 憑證。請勿把 V1、正式通知或其他系統的憑證帶入該專案。[Supabase Edge Function Secrets](https://supabase.com/docs/guides/functions/secrets)

## 2. Dashboard 部署前檢查

1. 開啟 [V2 Supabase Dashboard](https://supabase.com/dashboard/project/fmaucoicgolaiwojdiiz)。確認 Data API 仍啟用、新表自動授予 API 權限仍關閉、public 新表自動 RLS 仍啟用。確認 Data API 的 **Exposed schemas** 不含 `hongmao_v2_ai_private`。保留既有 API 設定。
2. 在 **Edge Functions** 與 **Secrets** 檢查 slug `hongmao-v2-ai` 與 `HONGMAO_V2_AI_*` 名稱。若同名物件已存在，停止並核對來源。檢查是否有不屬於 V2 展示的自訂憑證，只看名稱和用途。
3. 用預定的部署角色，在 **SQL Editor → New query** 貼上新版 [部署前唯讀 SQL](supabase/review/preflight_hongmao_v2_ai.sql)。新版只回傳一列，四組檢查分別位於四欄，避免 SQL Editor 只顯示末組查詢。這份查詢只讀系統目錄和權限。
4. `conflicts` 和 `public_blockers` 均須為 `[]`。`auth_columns` 須有五筆，兩個布林欄均為 true。`deployer_checks` 須顯示預定部署角色，所有布林欄均為 true。任何阻擋或查無結果時暫停 migration，保留 AI 停用。

### 自動 RLS 函式出現在 PUBLIC 檢查

Supabase 官方文件示範 `rls_auto_enable()` 以 `RETURNS event_trigger` 和 `SECURITY DEFINER` 搭配 `ddl_command_end`，為 `public` 新表啟用 RLS。Supabase 也提供 Dashboard 一鍵設定。PostgreSQL 預設授予新函式 `PUBLIC EXECUTE`，因此即使關閉 Data API 自動授權，特定函式仍可能有 PUBLIC 權限。專案中的實際擁有者、函式型別及 ACL 以唯讀查詢為準。[Supabase 事件觸發器](https://supabase.com/docs/guides/database/postgres/event-triggers) · [Dashboard 一鍵設定](https://supabase.com/blog/supabase-security-2025-retro) · [PostgreSQL 預設權限](https://www.postgresql.org/docs/17/ddl-priv.html)

1. 貼上 [自動 RLS 唯讀診斷 SQL](supabase/review/diagnose_auto_rls.sql)。確認 `found=true`、`routine_kind=f`、`return_type=event_trigger`，記錄 `security_definer`、擁有者、ACL 的授權者及依賴的事件觸發器。預期看到啟用中的 `ddl_command_end`，並涵蓋 `CREATE TABLE`。常見啟用值 `O` 適用於一般工作階段，`A` 為一律啟用。另核對 `owning_extensions` 及部署者是否具有授權能力。若型別、依賴或管理權限與預期不符，先向 Supabase 確認，維持停用。
2. 一般 PostgreSQL 事件觸發路徑依函式 OID 叫用已安裝的觸發器，觸發當下不重新檢查造成 DDL 的角色是否有該函式的 EXECUTE。經確認為上述專用函式後，可評估只撤除這一個函式的 PUBLIC EXECUTE，並保留事件觸發器、擁有者、函式定義及已核准角色的明示授權。個別明示或繼承的 EXECUTE 可能仍存在，須另外核對，不批次撤銷。此結論依 PostgreSQL 實作及本機測試，Supabase 托管專案上的實際驗證需另行授權。[PostgreSQL 事件觸發行為](https://www.postgresql.org/docs/17/event-trigger-definition.html) · [PostgreSQL 17 EventTriggerInvoke](https://github.com/postgres/postgres/blob/REL_17_STABLE/src/backend/commands/event_trigger.c)
3. 若取得專案負責人核准，且確認原 ACL 只有函式擁有者授予的一筆普通 PUBLIC EXECUTE，可由原授權者先在 V2 專案執行下列**整段回滾演練**。先確認測試表名未被占用。演練會暫時更動 ACL 和建立空表，在同一交易內回滾。確認 `public_execute=false`、`rls_enabled=true`，再重跑診斷確認原 ACL 與 trigger 仍存在。若觸發器為 Supabase 管理物件且現有角色無權處理，請交由 Supabase 確認，不移轉擁有權。

```sql
begin;
set local lock_timeout = '3s';
revoke execute on function public.rls_auto_enable() from public restrict;
create table public.hongmao_v2_rls_probe_20261205 (id integer);
select
  exists (
    select 1 from pg_catalog.pg_proc p
    cross join lateral pg_catalog.aclexplode(coalesce(p.proacl, pg_catalog.acldefault('f', p.proowner))) a
    where p.oid = 'public.rls_auto_enable()'::pg_catalog.regprocedure
      and a.grantee = 0 and a.privilege_type = 'EXECUTE'
  ) as public_execute,
  c.relrowsecurity as rls_enabled
from pg_catalog.pg_class c
where c.oid = 'public.hongmao_v2_rls_probe_20261205'::pg_catalog.regclass;
rollback;
```

4. 只有演練通過並另獲准套用時，才單獨保留該筆 `REVOKE EXECUTE … FROM PUBLIC RESTRICT`，記錄當前 ACL、授權者及 trigger。再跑完整 preflight，四組皆符合才執行 V2 migration。若需回復這一筆已核准的變更，由同一授權者執行 `grant execute on function public.rls_auto_enable() to public;`，比對有效 ACL 和 trigger。若原 `proacl` 為 NULL，恢復的是相同的有效授權，目錄可能記為明示 ACL。ACL 修正與 V2 migration 分開管理，V2 回滾腳本只處理 V2 物件。

不在 preflight 或 migration 加入函式白名單。保留自動 RLS 及平台物件，避免更動其他函式、全域預設權限和既有角色。若 ACL 修正受阻或演練未通過，部署仍暫停。

## 3. 一次性資料庫部署

確認步驟 2 通過後，用相同角色在 V2 SQL Editor 貼上完整的 [migration SQL](supabase/migrations/20261204000200_hongmao_v2_ai_isolation.sql)。整份在一個交易內執行。只套用這個檔案。名稱衝突、Auth 可見性不足或 runtime 有未核准的權限時，整筆中止。手動貼 SQL 並不更新 Supabase CLI migration 歷史。請在交接紀錄註明手動套用的 commit，避免日後重複執行。

| 物件 | 權限及用途 |
| --- | --- |
| `hongmao_v2_ai_private.manager_allowlist`、`admission_requests` | 私有 schema、明確啟用 RLS、無對外政策。分別存測試帳號 UUID 與入場中繼資料。 |
| `hongmao_v2_ai_owner` | NOLOGIN。擁有私有 schema、表及入場函式。獲一個私有布林 Auth 檢查函式的 EXECUTE，無新增 Auth 表權限。 |
| `active_auth_session(uuid,uuid)` | 部署者擁有的固定 SQL 函式，沿用部署者已有的 Auth 可見性。只供 V2 owner 核對指定使用者、工作階段、到期與停權狀態。固定 search_path、無動態 SQL、無資料列回傳。 |
| `hongmao_v2_ai_runtime` | 預設 NOLOGIN。只獲私有 schema USAGE 及 `claim`／`complete` EXECUTE。無角色繼承、Auth 或 V2 表讀寫、建角色、建資料庫或 BYPASSRLS。 |
| Data API | 無公開 RPC。新物件顯式撤去 PUBLIC、anon、authenticated、service_role 權限。RLS 由 migration 自行啟用，不依賴 public 自動 RLS 或自動 grants。 |

套用後，在 SQL Editor 貼上 [部署後唯讀檢查 SQL](supabase/review/verify_hongmao_v2_ai.sql)。兩張表須啟用 RLS，兩個角色均應不可登入且無額外旗標，三種 API 角色均應無 schema 存取，runtime 只能執行 `claim`／`complete`，V2 owner 則有 `active_auth_session` 執行權。若其他 migration 曾被部署，先比對本手冊列出的物件和版本，避免用新腳本覆蓋既有物件。

## 4. 部署 Edge Function，保持停用

1. 在 **Edge Functions → Secrets** 先設定 `HONGMAO_V2_AI_ENABLED=false` 和 `HONGMAO_V2_AI_ACCEPT_REPLENISHMENTS=false`。可在沒有 DB CA、密碼或 n8n 金鑰的情況下部署停用版本。
2. 在 **Edge Functions → Deploy a new function → Via Editor** 建立 slug `hongmao-v2-ai`，以 [Dashboard 單檔](edge-dashboard/index.mjs) 的完整內容取代編輯器預設 `index.ts`。該檔由下列原始檔打包，保留固定版本的 PostgreSQL 套件匯入。部署後在該函式的 **Details** 關閉舊版 **Verify JWT with legacy secret** 閘道檢查，使應用自己的精確 CORS 預檢及 Auth 驗證能執行。正式 AI 開關此時仍為 false。JWT 由函式呼叫指定 V2 Auth 的 `/auth/v1/user` 驗證，隨後再驗證角色與工作階段。[Supabase Dashboard 部署說明](https://supabase.com/docs/guides/functions/quickstart-dashboard)
3. CLI 可作為 Dashboard 編輯器的替代部署方式。在專案 repo 根目錄，以已獲授權的 Supabase CLI 執行下方單一函式部署指令，核對目標 ref。從交付版本取得全部來源檔並保留原路徑。兩種部署方式擇一。

```sh
supabase functions deploy hongmao-v2-ai --project-ref fmaucoicgolaiwojdiiz --no-verify-jwt
```

| 完整來源檔 | 用途 |
| --- | --- |
| [index.ts](supabase/functions/hongmao-v2-ai/index.ts) | Hosted 專案、Auth、TLS PostgreSQL 及 n8n 流量。 |
| [database-tls.mjs](supabase/functions/hongmao-v2-ai/database-tls.mjs) | 解析資料庫 CA，設定嚴格 TLS 與主機名稱。 |
| [isolation.mjs](supabase/functions/hongmao-v2-ai/isolation.mjs) | 專案與專用 DB 連線格式檢查。 |
| [handler.mjs](supabase/functions/hongmao-v2-ai/handler.mjs) | CORS、逾時、入場限制、上游請求及錯誤。 |
| [contract.mjs](supabase/functions/hongmao-v2-ai/contract.mjs) | Schema v1、匿名展示資料白名單、數值核算。 |

從來源重製 Dashboard 檔案（Deno 2.9）：

```sh
deno bundle --platform deno --external 'npm:postgres@3.4.7' --no-lock \
  --output edge-dashboard/index.mjs supabase/functions/hongmao-v2-ai/index.ts
```

## 5. Secrets 與後續分階段驗收

| 名稱 | 值或用途 |
| --- | --- |
| `SUPABASE_URL`、`DENO_DEPLOYMENT_ID` | Supabase 自動設定，勿建立同名自訂值。 |
| `HONGMAO_V2_AI_ENABLED` | `false`。只有在後續隔離串接驗收獲核准時才可暫時設為 `true`。 |
| `HONGMAO_V2_AI_ACCEPT_REPLENISHMENTS` | `false`。非空補貨狀態已通過 C.3c n8n 測試，仍須在 V2 全鏈路驗收後才能開啟。 |
| `HONGMAO_V2_AI_AUTH_PUBLISHABLE_KEY` | V2 的 Publishable Key，格式 `sb_publishable_…`。於 Dashboard 取得，不用 legacy anon JWT 或 service role。 |
| `HONGMAO_V2_AI_DATABASE_URL` | 儲存專用 runtime DSN。Direct 範例 `postgresql://hongmao_v2_ai_runtime:<encoded-password>@db.fmaucoicgolaiwojdiiz.supabase.co:5432/postgres`。Transaction pooler 範例 `postgresql://hongmao_v2_ai_runtime.fmaucoicgolaiwojdiiz:<encoded-password>@<V2-region-host>.pooler.supabase.com:6543/postgres`。請用 Dashboard **Connect** 提供的實際 V2 host。密碼需 URL 編碼，不加 URL query。TLS 必須驗證伺服器憑證。 |
| `HONGMAO_V2_AI_DATABASE_CA_PEM` | 必填。從指定 V2 專案 **Database Settings → SSL Configuration → Download Certificate** 取得官方 CA，將完整 PEM 存入 **Edge Functions → Secrets**。接受實際換行或字面 `\n`，可包含多張 CA 憑證。保留 BEGIN／END CERTIFICATE，請勿附加私鑰或其他檔案內容。 |
| `HONGMAO_V2_AI_ALLOWED_ORIGINS` | 明確核准的 HTTPS 測試 origin，逗號分隔，不帶路徑、尾斜線或萬用字元。 |
| `HONGMAO_V2_AI_WEBHOOK_URL` | `https://darkhong.app.n8n.cloud/webhook-test/hongmao-v2-ai-test`。 |
| `HONGMAO_V2_AI_WEBHOOK_KEY` | 專案負責人在 Dashboard Secrets 設定，作為服務端 `X-Hongmao-AI-Key`。16–256 字元，只收英數、底線與連字號。勿放入 SQL Editor、原始碼或對話。 |
| `HONGMAO_V2_AI_UPSTREAM_MODE` | 以 n8n Schema v1 實際模式為準，只接受 `test` 或 `gemini-test`。 |

未列出的 Supabase 內建服務角色金鑰與管理連線只保留給平台管理用途。移除舊草案的 `HONGMAO_V2_AI_AUTH_ORIGIN` 設定需求，Auth 來源固定於 V2 專案。

### T07-C.3f 更新已部署的 V2 函式

1. 開啟 ref 為 `fmaucoicgolaiwojdiiz` 的 Dashboard，核對 `HONGMAO_V2_AI_ENABLED=false`，新增前述 CA Secret。沿用現有 V2 專用 runtime 的 DSN，保持與 Dashboard **Connect → Transaction pooler** 一致的 DNS host、6543 埠和角色。DSN 不加 `sslmode`、`sslrootcert` 或其他 query 參數。
2. 在 **Edge Functions → hongmao-v2-ai** 開啟現有函式的程式碼編輯器，用本次提交的 [Dashboard 單檔](edge-dashboard/index.mjs) 更新現有 `index.ts` 並儲存部署。保留現有 slug、Auth 設定、來源白名單與停用開關。已驗收的 migration、ACL、測試帳號及角色均沿用。
3. 以下方停用測試重跑 204／503／403。這些狀態只能驗證 CORS 與服務停用，停用時不會嘗試資料庫連線。負責人先前用 `postgres:18` 的 psql 從新加坡 transaction pooler 執行 `verify-full`，系統 CA 驗證失敗，指定 Dashboard CA 後已完成 TLS 1.3。Supabase Hosted Edge 使用新版程式與 CA 的實際握手仍待另行核准的驗收。驗收前保持停用。

postgres.js 3.4.7 的 npm 入口會把 `ssl` 物件傳給 Node 相容層的 `tls.connect()`。程式先以 `node:crypto` 解析 PEM 並核對 CA 類型，再傳入 `ca`、從已驗證 DSN 取得的 `servername` 與 `rejectUnauthorized: true`。CA 缺漏或格式錯誤時回覆通用 503。TLS 握手失敗會停止入場驗證，不會呼叫 n8n 或回傳／記錄憑證、DSN 或密碼。Deno 2.9.6 已通過本機 PostgreSQL wire TLS 測試，托管 runtime 版本及實際 Supavisor 連線仍需驗收。[Supabase PostgreSQL SSL](https://supabase.com/docs/guides/platform/ssl-enforcement) · [postgres.js 3.4.7 TLS 實作](https://github.com/porsager/postgres/blob/v3.4.7/src/connection.js) · [Deno Node TLS API](https://docs.deno.com/api/node/tls/)

### T07-C.3g 同步 Edge 與 n8n Schema v1

1. PM 與 PO 使用同一提交的 [Dashboard 單檔](edge-dashboard/index.mjs) 和 [n8n 完整驗證節點](n8n/validate-demo-request.js)。校對專案為 V2 且 `HONGMAO_V2_AI_ENABLED=false`，更新現有 Edge Function。此版修改了 Edge 請求規則，因此須重新部署 Edge Function。沿用現有 migration、DB CA、角色、與 CORS／Auth 設定。
2. 只在核准的 V2 隔離 n8n 測試工作流，將完整檔案覆蓋貼入「驗證展示請求」Code 節點，使用 **Run Once for All Items**，保留既有 Webhook test 入口與獨立 Header Auth。確認失敗分支 Respond to Webhook 使用 `$json.response` 和 HTTP 400。成功分支照原設定讀取 `request`、`ai_input`、`derived_input`。內部問題分流仍可讀 `valid`。
3. 補貨驗收預設兩端關閉。保持 Edge 的 `HONGMAO_V2_AI_ACCEPT_REPLENISHMENTS=false` 及 Code 節點的 `ACCEPT_REPLENISHMENTS = false`。如另獲核准驗收非空補貨，兩端須使用相同旗標。n8n 節點的固定旗標不會讀取 Edge Secrets。
4. 維持 AI 停用，先重跑 CORS 204、停用 503、未授權來源 403。可在隔離 Code 節點以虛構 fixture 驗證：原始契約範例、`sourceUpdatedAt=null` 加第六個標籤、無取貨加客單價標籤皆通過，矛盾標籤與全零 ID 拒絕。新版只在獲准的測試窗口才進行 Edge → test Webhook → Gemini 全鏈路測試，使用新的非全零 `requestId`。確認成功 JSON、去識別資料及 400 回應包絡後恢復停用。

本機測試用 Node VM 執行完整 n8n 部署檔以驗證流程介面，並以 Gemini 替身核對回應。Hosted n8n 執行及連線驗收由 PM 與 PO 操作。重製 n8n 程式請執行 `node scripts/build-n8n-validator.mjs`，以 `node --test tests/*.test.mjs` 核對兩端判定與生成檔。

**停用部署驗收。** 只設定核准的測試 origin，`HONGMAO_V2_AI_ENABLED` 維持 false。用同一 origin 發送 POST 應得 503 `UNAVAILABLE`，不需要真實 JWT 或 n8n 聆聽。非核准 origin 須得 403 且沒有 `Access-Control-Allow-Origin`。允許來源的合法預檢應得 204。OPTIONS 只驗證 CORS，不能進入 AI 工作流。

以下指令僅供停用部署完成後驗收。將 `origin` 換成已列入 Secrets 的受控頁面來源。

```sh
origin=https://v2-test.example.org
edge=https://fmaucoicgolaiwojdiiz.supabase.co/functions/v1/hongmao-v2-ai
curl -i -X OPTIONS "$edge" -H "Origin: $origin" -H 'Access-Control-Request-Method: POST'
curl -i -X POST "$edge" -H "Origin: $origin" -H 'Content-Type: application/json' -d '{}'
curl -i -X POST "$edge" -H 'Origin: https://blocked.example.org' -H 'Content-Type: application/json' -d '{}'
```

**首次部署需要建立測試身分及 DB 登入時。** T07-C.3f 的 V2 已完成這兩項，更新函式時跳過本段。從 V2 Dashboard **Authentication → Users** 建立受控測試帳號，使用已核准的私有聯絡方式。切勿把展示角色、網址參數或帳號 metadata 當成授權。以原部署角色在 SQL Editor 執行下列交易，UUID 改成核准的 V2 Auth UUID。

```sql
begin;
grant hongmao_v2_ai_owner to current_user with admin false, inherit false, set true granted by current_user;
set local role hongmao_v2_ai_owner;
insert into hongmao_v2_ai_private.manager_allowlist (user_id, enabled)
values ('<核准的 V2 Auth UUID>'::uuid, true);
reset role;
revoke hongmao_v2_ai_owner from current_user granted by current_user;
commit;
```

由負責人用可信的交互式 `psql` 連到 V2 並以 `\password hongmao_v2_ai_runtime` 設定不回顯的專用密碼，再執行 `alter role hongmao_v2_ai_runtime login;`。不要把密碼貼進 SQL Editor 查詢紀錄。只將 DSN 放到本 V2 專案的 Dashboard Secrets。核對 DB 的 `session_user` 與 `current_user` 均為專用 runtime、TLS 可信、Auth JWT 與工作階段撤銷均可驗證，才進行下一步。若 Dashboard 帳戶不能安全設定 runtime 密碼或 pooler 驗證失敗，保持停用。

**另行核准全鏈路測試。** 驗收窗口由負責人手動開始 n8n test Webhook 聆聽，再暫開 V2 開關。以隔離快照覆蓋合法店長、未授權帳號、無效／撤銷工作階段、跨專案 JWT、惡意欄位、六次限流、同時一筆、重複 requestId、25 秒逾時及錯誤備援。確認 Gemini 模式標示與數值一致性。測完關閉服務並停止聆聽。上游完成狀態不明時保留入場鎖，確認終止後才以 V2 owner 交易依精確 session、user、request ID 完成紀錄。

**網站維持展示模式。** `assets/ai-service.js` 端點保持空值，`staff.html` 維持 `connect-src 'none'`。若後續另獲授權接上受控前端，須先接妥真實 V2 Auth session provider、設定精確的 V2 Edge origin 與測試頁 CSP。展示情境始終只走本機規則式分析。

### 安全驗收與前端整合交接

[C.3h／C.4a 驗收與整合方案](V2_AI_ACCEPTANCE.md) 區分 PM 已完成的遠端驗收與本機 PostgreSQL 的併發、限流、撤銷測試，並列出 PO 複驗步驟。PO 已恢復 `HONGMAO_V2_AI_ENABLED=false`。前端建議另設獨立 HTTPS origin 供主持人操作，待 PM 核准後開發。

### 真實 AI 展示駕駛艙

[T07-C.4b 獨立部署文件](AI_COCKPIT_DEPLOYMENT.md) 提供只含駕駛艙的建置方式、PO 手動驗收、會話與活動配額的審查條件。本輪重用現有 Edge Function，維持其授權、限流與停用設定。駕駛艙的獨立 origin 加入 CORS 白名單及啟用服務均待 PO 核准。

## 6. 精確回滾

1. 核對 V2 ref，將 `HONGMAO_V2_AI_ENABLED` 設為 `false`，停止 V2 n8n 測試聆聽，撤下核准測試頁的連線設定。若已授予 runtime 登入，以 V2 部署角色執行 `alter role hongmao_v2_ai_runtime nologin password null;`。
2. 排空 V2 Edge／pooler 連線。SQL Editor 可執行 `select pid from pg_catalog.pg_stat_activity where usename = 'hongmao_v2_ai_runtime';`，結果應為零列。必要時只處理已逐筆核對的 V2 PID。若 V2 allowlist 或入場資料需保留，按核准流程先備份。
3. 用原部署角色在 V2 SQL Editor 執行完整的 [精確回滾 SQL](supabase/review/rollback_hongmao_v2_ai.sql)。只移除四個私有函式、兩張表、私有 schema 與兩個 V2 角色，無 CASCADE。若出現不預期的相依關係，交易會整筆失敗，請檢查衝突後再決定處理方式。
4. 在 V2 Dashboard 移除確認屬於本次部署的 `hongmao-v2-ai` 與本次新增的 `HONGMAO_V2_AI_*` Secrets。只停用本次測試用途所建立的身分，保留其他 Auth 使用者及設定。再次執行部署前唯讀查詢，確認物件、角色均已移除。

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
