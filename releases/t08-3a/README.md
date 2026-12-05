# T08.3a 一鍵快照交接候選包

- [AI 駕駛艙 ZIP](hongmao-ai-cockpit.zip) 用於既有 `hongmao-ai-cockpit` Pages 專案。核定 origin 已填入，PO 在解壓後的本機產物設定 V2 Publishable Key 及 `https://hongmao-v2-exhibition.pages.dev/` 為返回網址。
- [公開展示 ZIP](hongmao-v2-exhibition.zip) 用於既有 `hongmao-v2-exhibition` Pages 專案。解壓後選取含 `index.html` 與 `_headers` 的根目錄。
- 上傳前比對 [SHA256SUMS.txt](SHA256SUMS.txt)。更換兩站版本時，先更新駕駛艙，再更新展示站。先維持 AI 停用。部署、受控驗收及回滾見 [成果發表操作手冊](../../EXHIBITION_RUNBOOK.md#t083a-更新包上架前核對)。

重建指令：

```sh
node scripts/build-n8n-validator.mjs --check
node scripts/build-exhibition.mjs <empty-exhibition-directory>
node scripts/build-ai-cockpit.mjs <empty-cockpit-directory>
python3 tests/local/verify-snapshot-channel.py
```
