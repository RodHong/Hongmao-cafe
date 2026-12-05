# 成果發表操作手冊

## 自由體驗入口

從 `exhibition.html` 進入。各區可獨立開啟，來賓可自由選擇，不需要依序完成。

| 入口 | 展示內容與返回方式 |
| --- | --- |
| 顧客體驗 | 直接開啟本機預約提醒展示，操作單案同意、預約、改期、取消及訊息預覽，可回展覽首頁。獨立的正式顧客端網址仍待團隊核定。 |
| 店員工作台、店長管理中心 | 直接以虛構角色進入。使用「切換體驗身分」可在店員與店長之間切換，保留這次展示資料與任務進度。店長原有「店員工作台／店長管理中心」切換仍保留，該控制只換介面，維持原展示帳號。兩種角色均可從工作台返回展覽首頁。 |
| 企業營運情境 | 四個引導式情境維持原入口與起始資料。切換展示身分保留同一分頁的情境與進度。結束情境會清除該情境，返回入口。 |
| 組員既有系統 | 直接跳到店長工作台的「組員開發系統」區，沿用原有兩個展示連結。外站在新分頁開啟，關閉外站分頁即回工作台。外部展示資料有自己的重置與操作規範。 |
| 真實 AI 駕駛艙 | 核准的 Cloudflare Pages 入口在新分頁開啟，主持人協助登入。返回舊分頁即可續用原展示。駕駛艙新增選用的返回連結設定；專用部署包須由 PO 填入已核定的展示首頁 URL 才會顯示。已部署的 Cloudflare 版仍可透過原分頁返回。 |

工作台內的角色選擇只適用於虛構展示。正式店長由獨立駕駛艙與 Edge 驗證，本機店長身分不能登入該系統。

## 協作展示建議

1. 從首頁分別以店員、店長開啟同一來源的兩個自由體驗分頁。店員確認並完成取貨，店長可核對今日營收增加和總訂單口徑。需要在同一分頁展示時，使用體驗身分切換。
2. 在店員庫存畫面模擬消耗至缺料。智慧任務中心產生一筆通知，店員開始處理或轉交，店長看到同一筆進度與權責。店長調回安全庫存後，原任務自動解除。
3. 進入「尖峰時段突然缺少兩名員工」。店員看不到店長的專屬人力警示；切至店長後，可看到缺勤與各時段缺口。從既有班表恢復其中一位出勤者，確認警示在缺口消失後結案。
4. 情境內使用「一鍵重置本情境」，僅還原該分頁情境。自由體驗在店長「展示資料設定」選擇「重置展示資料」，同來源的自由體驗分頁會同步。獨立預約提醒頁另有本頁重置。外部組員系統、獨立駕駛艙及正式資料各自隔離。

## 在真實 AI 駕駛艙使用同一次展示操作的資料

1. 先操作展示，例如載入缺兩名員工的情境、模擬缺料，或讓店員完成取貨後切到店長。
2. 在情境面板或店長「AI 智慧營運分析」按「交由 Gemini 智慧分析」。瀏覽器會開啟或嘗試切換到 AI 駕駛艙分頁。若沒有切換，請手動選取駕駛艙分頁。
3. 若駕駛艙正在等待登入，先由主持人登入。已登入的連結分頁會直接顯示預覽。核對來源、台北擷取時間與到期時間、情境、展示營業日、版本及營運摘要。
4. 按「採用匯入快照」，再按「產生 Gemini 分析」或送出問答。請人工核對 AI 建議。展示補貨資料能否送出依現有 Edge／n8n 的補貨設定。
5. 要反映新操作，回原展覽分頁重新按下交接。下一位來賓開始前，可按「清除匯入並使用駕駛艙資料」，或由主持人「結束並登出」，清除快照與分析問答結果。

**手動備援**：遇到彈窗封鎖、分頁關閉、交接逾時、來源未獲核准或兩個網站版本不同步時，可按「匯出 AI 營運快照」，再到已登入的駕駛艙按「匯入 AI 營運快照」。下載的檔案留在裝置，請由主持人刪除。檔案與一鍵交接共用 UTF-8、32 KiB、擷取後 30 分鐘與 Schema v1 驗證。

**分頁與身分**：公開展示站 `https://hongmao-v2-exhibition.pages.dev` 僅與 `https://hongmao-ai-cockpit.pages.dev` 交接。兩端驗證精確 origin 與來源視窗，透過隨機挑戰值在 12 秒內完成一次握手。快照只進駕駛艙記憶體，登入前只顯示收件提示。快照不傳送帳密、JWT 或 API 憑證，也不經 URL 或瀏覽器持久儲存。快照未簽章，來源標籤及統計供主持人核對，不作為授權。

**重用限制**：首次請由展覽分頁按交接按鈕開啟駕駛艙，再登入一次。維持同一展覽分頁返回首頁或切換情境，可重用原駕駛艙與工作階段。手動開啟、與不同來源分頁連結、重新整理駕駛艙，或瀏覽器切斷 opener 關係時，既有工作階段可能無法沿用。可回原展覽分頁重開，或在已登入的駕駛艙使用手動匯入。瀏覽器是否將分頁帶到前景，由瀏覽器決定。

## PM／PO 驗收重點

- G.2 手動交接已由 PM 遠端驗收。T08.3a 核准部署後，先維持 AI 關閉，從兩個核定網址核對一鍵交接、工作階段重用、登出清除及手動備援。另獲准後才進行真實 Gemini 驗收。
- 駕駛艙部署時若需回程連結，`exhibitionHome` 填入 PO 核定的 HTTPS 展示首頁網址，不含帳密、查詢參數或片段。留空時專用部署包隱藏連結，可切回原分頁。

## 本機回歸方式

```sh
node --test tests/*.test.mjs
python3 tests/local/verify-exhibition-integration.py --screenshots docs/exhibition-integration
python3 tests/local/verify-ai-cockpit.py --screenshots /tmp/hongmao-snapshot-screens
```

[桌面入口](docs/exhibition-integration/hub-1440.png) · [手機入口](docs/exhibition-integration/hub-390.png)

[情境匯出（桌面）](docs/exhibition-snapshot/snapshot-export-1440.png) · [主持人匯入預覽（手機）](docs/exhibition-snapshot/snapshot-import-390.png)

## T07-G.3 成果發表候選版

### 頁面、功能與資料邊界

| 路徑 | 共用資源、入口與返回 |
| --- | --- |
| 展示站 `/`、`/exhibition.html` | 同一展示首頁。使用 `exhibition.css`、`staff.css` 與 `demo-scenarios.js`。導覽至自由體驗、四情境、組員系統和獨立 AI 駕駛艙。 |
| `/staff.html?experience=staff` | 一鍵進入店員工作台。總覽、智慧任務、今日待辦、訂單、留言、庫存、維修保養、預約與個人班表。頁首可切換展示身分、結束或返回展覽。 |
| `/staff.html?experience=manager` | 同一工作台的店長視圖。營運 KPI、趨勢、**本機規則式 AI**、庫存／補貨、班表、顧客、售後、重置及組員外鏈。店長在兩種介面切換時沿用展示登入。兩角色共用 `staff.*`、`demo-*`、智慧任務、快照與工作台 AI 資源。 |
| `/staff.html?experience=<角色>&scenario=<情境>` | staffing 缺兩人、inventory 缺料與補貨、backlog 待辦累積、decision 綜合決策。共用導航、獨立情境資料、角色切換、重置及匯出，隨時可返回。 |
| `/service.html?mode=embedded-demo&view=…` | 工作台同源售後視窗，維修、保養預約及保養紀錄。候選包固定使用展示資料，直開也無正式登入入口，並可回首頁。關閉視窗回原工作台。 |
| `/appointment-reminders.html` | `appointment-reminders*` 和 `appointment-reminder-demo.mjs` 提供同意、立案、改期、提醒、取消、撤回、預覽及通知歷程；LINE 與 Email 採本機替身。頁首回展覽。 |
| 駕駛艙 `https://hongmao-ai-cockpit.pages.dev/` | **Gemini 真實模型測試**獨立 origin。主持人於該站登入一次，同一會話進行分析／問答。重用 AI／快照資源，使用本機種子或匯入檔。回程連結由 PO 設定，也可關閉新分頁回原站。登入錯誤、未啟用、授權拒絕與分析失敗各自有提示；展示站仍可做本機規則式分析。 |
| 展示站未知路徑 | `404.html` 提供返回首頁。V1 的原始 `index.html`、`demo.html`、影片、正式資料及後端部署檔不在展覽包。 |

### 組員入口驗收

| 組員系統 | 目前狀態 | 遇到故障 |
| --- | --- | --- |
| Google Sheets／Apps Script 營運儀表板 | 組員已確認展示 URL、共用虛構資料及免 Google 登入。店長視圖新分頁開啟。店員專用新增銷售入口待提供。 | 關閉外站分頁，使用店長本機 KPI、庫存或補貨。 |
| Google Sheets／Apps Script 排班 | 組員已確認展示 URL、共用虛構資料及免 Google 登入。完整排班、人事與薪資入口只放在店長展示視圖。店員專用班表／請假／薪資外鏈待確認。 | 關閉外站分頁，使用本機班表或店長人力管理。 |
| 組員顧客端 | 獨立網址與公開範圍待核定。目前展覽首頁的顧客體驗指向本機預約提醒。 | 續用本機顧客流程展示。 |
| 行銷系統 | 展示網址、資料權限與可操作範圍待核定，候選版暫無入口。 | 由組員另行出示已核准的展示。 |

外站無法由展示站判斷登入或服務狀態。本機驗證以 503 替身檢查回程及備援，正式外站可用性由 PO 在 T08 實機確認。展示角色只影響入口呈現，外部共享資料與本機資料各自重置。

### 補貨快照與 Gemini

- 快照包含原本的 `inventory.replenishments`。非空且符合 Schema v1 可匯入預覽，但 Edge 的 `HONGMAO_V2_AI_ACCEPT_REPLENISHMENTS` 與 n8n 的 `ACCEPT_REPLENISHMENTS` 出貨預設均為關閉。任一端關閉，該請求即可能在該端回 400。遠端目前旗標由 PO 核對。
- 建議先用「缺兩人」或補貨申請建立前的新鮮快照實測 Gemini。建立補貨申請後，用店長本機規則式分析，或在駕駛艙明確切回本機種子資料。快照保留原始資料，不在檔案或送出前刪除補貨明細。
- 若 PM 核准展示非空補貨，於獨立 V2 隔離窗口核對兩邊旗標一致，驗證一次合法及非法補貨範例，再依驗收核定值恢復。G.3 無需為前端部署重發 Edge 或 n8n。
- JSON 未簽章。來源、時間與版本供人工核對；授權依獨立駕駛艙 Auth 與 Edge。公開展示來源無須列入 AI CORS。

### 部署順序與精簡 PO 操作

1. 核准並記錄兩個候選 ZIP 的 SHA-256。建議用新的 **Cloudflare Pages Direct Upload 專案**承載公開 V2 展示站，使用同一 Cloudflare 帳號與 GitHub 分支保存原始碼。現有 Github Pages 發佈來源繼續用 `main`；若改用 GitHub Pages 承載 V2，需另立 Pages 專案與獨立展示網址，保留既有 V1 設定。公開展示與駕駛艙應使用不同 origin。
2. AI 維持停用。將展覽 ZIP 解壓，先上傳至核定的新展覽 Pages 專案，檢查根路徑、直接連結、404 回首頁、CSP、售後視窗與站內返回。先記錄實際 HTTPS 展覽 URL，再發駕駛艙包。
3. 解壓駕駛艙 ZIP，保留核定 origin `https://hongmao-ai-cockpit.pages.dev`。在產物的 `assets/ai-cockpit-config.js` 填入 V2 Publishable Key 及核定 `exhibitionHome`，避免附帶帳密、query 或 fragment。部署至既有 `hongmao-ai-cockpit` Pages 專案的 `v2-redesign` production branch，保留目前線上部署 ID 作為回滾點。
4. 確認兩站用不同 origin，展覽站不需登入，駕駛艙只由主持人登入。先驗收停用狀態及快照匯入、採用、到期、清除、返回和外部入口。PM 核准隔離測試窗口後，再開啟指定 n8n test 監聽及真實 AI 驗收，完成立即恢復停用。
5. 成果發表持續收件為 T08 待決。現有 Edge 固定接受已核准的 `/webhook-test/…`，n8n 節點要求 `executionMode=test`。不應把短效測試監聽當成全場可用的端點。若需持續接收，另審 V2 專用啟用工作流與固定 production URL、對應執行模式及驗證、Header Auth、憑證輪替、CORS／Auth／配額與回滾，再排演連續收件。

Windows PowerShell 操作範例（由 PO 在核准後執行，公開展示專案名稱須替換為新核定值）：

```powershell
Get-FileHash .\hongmao-v2-exhibition.zip, .\hongmao-ai-cockpit.zip -Algorithm SHA256
Expand-Archive .\hongmao-v2-exhibition.zip .\v2-exhibition
Expand-Archive .\hongmao-ai-cockpit.zip .\v2-cockpit
npx wrangler@4.171.0 pages deploy .\v2-exhibition --project-name "<核定的公開展示專案>" --branch v2-redesign
notepad .\v2-cockpit\assets\ai-cockpit-config.js
npx wrangler@4.171.0 pages deploy .\v2-cockpit --project-name hongmao-ai-cockpit --branch v2-redesign
```

### T08 正式驗收清單

- [ ] 確認 Git 提交、ZIP SHA-256、公開展示 origin、駕駛艙 origin、兩個 Pages 部署 ID 與回滾點。正式 V1 不納入變更。
- [ ] 以桌面及手機確認首頁、兩角色、四情境、售後三分頁、預約替身、展覽／駕駛艙互返、外站新分頁、故障備援及 404。確認供訪客的設備使用一致瀏覽器來源並演練重置。
- [ ] 請組員核對兩個 Apps Script 展示網址在未登入視窗可用；記錄顧客及行銷缺項是否繼續維持待整合。
- [ ] 檢查已部署 HTTP CSP、設定檔 no-store、Origin 白名單。AI 停用驗收 CORS 204／503／403。測試無 JWT／錯誤角色及正式 Edge 的權限行為。
- [ ] 僅於核准窗口測試真實 Gemini 分析／問答、過期快照及補貨旗標一致性。檢查輸入輸出、去識別、併發、頻率限制、服務端會話撤銷及顯示口徑（訂單總數、已取貨筆數、平均客單價）。核對尖峰缺員／庫存風險和人工覆核說明。
- [ ] 審核長時間收件、異常替代與停止程序，核對活動時限及配額是否有伺服器端執行。尚未核准時以本機分析作為全場可用的備援。真實 LINE、Email 備援及其他發送功能保持延後。

### 回滾

1. 若涉及真實 AI，先由 PO 確認 `HONGMAO_V2_AI_ENABLED=false`，停止驗收用 n8n 監聽並登出主持會話。訪客改用展示站本機分析。
2. 在各自的 Cloudflare Pages 專案回到已記錄的前一筆可用 production 部署。若公開展示為首發且尚無前版，撤換公布的入口並停用該候選發布方式，切回預先測好的本機展示。駕駛艙保留原有已驗收版本作為回滾點。
3. 核對回滾後正確的 origin、返回路徑、停用提示與 V1 站點。如需回復由 PO 在 T08 另調的設定，依該次變更前記錄復原。保留原始碼提交與核對記錄。

### T08.3a 更新包上架前核對

1. 驗證 [本次兩份 ZIP 及 SHA-256](releases/t08-3a/README.md)，並記錄兩站上一個可回復部署。
2. 優先更新駕駛艙，保留已核定 origin，在本機部署目錄設定 V2 Publishable Key 與 `https://hongmao-v2-exhibition.pages.dev/` 為返回首頁。再更新公開展示站。版本不同步時可用手動 JSON。
3. 以現場瀏覽器實測首次未登入、原分頁連續切換情境、兩種上傳方式、關閉分頁後重試及手機分頁切換。核對外站回程、AI 停用提示與未採用時不得提交。若現場瀏覽器切斷跨站分頁連結，改用手動備援。
4. 只在核准窗口測試真實 Gemini，驗收後恢復停用。需回滾時恢復兩站已記錄的部署，手動 JSON 可繼續使用。
