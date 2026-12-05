# T07-C.4b 真實 AI 展示駕駛艙

## 展示入口及權限

- 自由體驗沿用原站一鍵切換、情境與本機規則式模擬。真實 AI 另由專用 HTTPS origin 開啟，主持人先用獨立 V2 展示帳號登入，來賓在監督下於同一裝置操作。
- 登入僅證明有 V2 Auth 工作階段。店長權限在每次 Edge 請求由現有服務端驗證及 allowlist 決定。第一次分析前畫面會標明權限待服務端驗證，403 會清除頁面會話並提示主持人重新登入。
- 瀏覽器僅持有記憶體內的 access token，沒有 refresh token 持久化、Cookie 或自動刷新。明確登出會清空結果與 token、取消等待，並呼叫 V2 Auth 本工作階段登出。重新整理或離頁會清掉頁面記憶體；已發出的 JWT 或上游作業仍可能在既有服務端到期條件前有效。交班請使用「結束並登出」。
- AI 分析與問答共用一個請求鎖。成功顯示 Gemini 真實測試及虛構資料，失敗會保留上一筆成功結果的來源標示並顯示錯誤。真實結果與問答不保存到本機瀏覽器。自由體驗仍可獨立使用模擬。

## PO 核准後的部署建議

1. 從 repository 根目錄產生靜態包：`node scripts/build-ai-cockpit.mjs /tmp/hongmao-cockpit-release`。輸出目錄須為空。產物只有獨立頁面、所需資源與安全回應標頭。只上傳該輸出目錄，避免將整個 GitHub 專案部署到駕駛艙 origin。
2. 優先評估獨立 Cloudflare Pages 專案，以 Direct Upload 或既有核准流程發布。固定一個專用 `https://<project>.pages.dev` 或自訂網域。暫存預覽網址與既有 `rodhong.github.io` 不作為上線 origin。Pages 可讀取包內 `_headers`。部署前由 PO 核對當期方案、費用與團隊權限。GitHub Pages 相同主機的不同路徑不能隔離來源。[Cloudflare Pages Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/) · [Cloudflare Pages 回應標頭](https://developers.cloudflare.com/pages/configuration/headers/)
3. 在**輸出目錄**的 `assets/ai-cockpit-config.js` 填入核准 origin（無尾斜線）與獨立 V2 的 `sb_publishable_…`。其餘帳密由主持人在瀏覽器輸入，Webhook Key、資料庫密碼與 Service Role 憑證都留在既有服務端。Repo 設定維持空值。G.1 版另有選填的 `exhibitionHome`，只在 PO 核定展示首頁的 HTTPS URL 後設定，不帶查詢參數或片段。部署包含固定 V2 連線 CSP，Cloudflare 再以 HTTP `frame-ancestors 'none'` 防嵌入。實際部署後用瀏覽器確認 CSP、origin 與 Config 無快取問題。
4. 保持 `HONGMAO_V2_AI_ENABLED=false`，另獲批准時由 PO 將**唯一核定 origin**加入 V2 Edge CORS，核對 V2 專用帳號與既有 allowlist。使用一般 V2 測試帳號與店長帳號先驗證 Auth、記憶體會話、未啟用 503、登出與重整。服務停用時會先回 503，因此店長與非店長的真實 Edge 判定只能在另獲批准的驗收窗口重測。
5. 如 PO 核准進一步的端對端驗收，才按部署手冊開啟隔離測試 Webhook 及 V2，驗證授權店長成功、一般帳號 403、失效 401。核對成功結果仍標示虛構展示資料、來源狀態、缺失與人工核對提醒。結束時先恢復 AI 停用並登出測試會話。C.3h 的遠端併發、限流與撤銷複驗維持在 T08。

## T07-G.2 手動快照交接

- 執行 `node scripts/build-n8n-validator.mjs --check` 確認瀏覽器驗證器與現有 Schema v1 一致。靜態包包含快照契約、檔案驗證與匯入控制器，沿用現有 Auth、CSP、CORS 及 Edge 設定。
- 部署前在 AI 停用下走一次 [展示操作手冊](EXHIBITION_RUNBOOK.md) 的匯入流程。外層固定格式為 `hongmao-exhibition-snapshot`、`schemaVersion: 1`、`dataVersion: v2-demo-data-v1`、固定來源欄位及原始快照。瀏覽器允許結構有效的展示補貨明細；實際上游允許與否依照現有 Edge 及 n8n 的補貨政策。
- 只把原始 `snapshot` 放入分析或問答請求。主持人須確認檔案來源、時間及摘要，因 JSON 檔未經簽章。送出前再次檢查 30 分鐘有效期。重置匯入快照會清除分析與問答並維持登入。
- 獨立駕駛艙與展示站的重置各自生效，匯出檔留在裝置。提供 `exhibitionHome` 前先核對網址，未設定時使用安全預設。

## PM 遠端驗收結案

PM 確認部署版本為 `671cb95197c829f2e730a0e485f3181dd3216646`，使用獨立 Cloudflare Pages origin。安全標頭、設定檔 `no-store`、新舊 CORS 來源隔離的 204／503／403 均通過。主持人登入、AI 停用提示及維持無模擬替代、網頁 Gemini 分析與庫存問答、登出後會話及結果清除均驗收通過。分析由快照擷取至生成結果約 12 秒。PO 已恢復 `HONGMAO_V2_AI_ENABLED=false`。[正式展示入口](https://hongmao-ai-cockpit.pages.dev)

遠端併發、頻率限制、伺服器端工作階段撤銷，以及成果發表期間持續接收 Webhook 的部署驗收移至 T08。T08 核對持續可用的隔離 Webhook、受控呼叫來源、服務開關與回滾，沿用經核准的展示資料範圍。

## 60 分鐘工作階段與活動配額 100 次

- **現行本機上限**：自登入起取 access token 有效期與 60 分鐘的較短值。已開啟的瀏覽器到期後清掉 token。這是展示交班的 UI 上限，重複登入可形成新會話，尚未提供活動級時間限制。
- **待審伺服端絕對期限**：由 PO 確定活動起迄，為 V2 主持帳號／已核准會話設定期限。Supabase time-boxed session 的可用性與效果須依目前方案核對，時限可在刷新時才檢查。若必須保證舊 JWT 也在截止時間停止入場，建議在現有 `claim` 交易比較資料庫時間、已核定活動截止與 Auth 會話建立時間加 60 分鐘，與目前會話有效性檢查並行。不以 URL、瀏覽器時間或重登延長活動截止。[Supabase Auth 工作階段](https://supabase.com/docs/guides/auth/sessions)
- **待審活動總配額**：建議用 V2 私有 schema 的活動／主持人關聯與一筆活動計數，於現有入場交易檢查合格角色、有效期、重複請求及既有限流後，原子保留 1 次。先入場才送 n8n，跨工作階段及主機共用 100 次，計數耗盡時回 429，不呼叫上游。以已接受入場為計費基準，逾時等結果不明時不自動返還；計數重置及例外須由 PO 審閱。實作涉及 DB migration 與服務端設計，須核准後另做，本版未寫入遠端配額。

## 版面驗收證據

以下截圖為本機 Chromium，以執行時攔截模擬 Auth 與 Gemini 成功回應，未使用遠端憑證或服務。執行 `python3 tests/local/verify-ai-cockpit.py --screenshots <output>` 可重製。

- [主持人登入](docs/ai-cockpit/login-desktop.png)
- [1440 px](docs/ai-cockpit/cockpit-1440.png) · [768 px](docs/ai-cockpit/cockpit-768.png) · [390 px](docs/ai-cockpit/cockpit-390.png) · [320 px](docs/ai-cockpit/cockpit-320.png)

## T07-G.3 候選交付

`scripts/build-ai-cockpit.mjs` 的輸出保留核定的 `https://hongmao-ai-cockpit.pages.dev`，Publishable Key 與展覽首頁 URL 留空。包含 G.2 匯入及補貨旗標提示。公開展示另由 `scripts/build-exhibition.mjs` 打包，兩個輸出各自部署至核定專案。部署、回滾和持續 Webhook 待驗收規格見 [成果發表操作手冊](EXHIBITION_RUNBOOK.md#t07-g3-成果發表候選版)。
