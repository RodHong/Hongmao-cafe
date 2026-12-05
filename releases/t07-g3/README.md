# T07-G.3 成果發表候選包

| ZIP | 安裝位置 | 發布前設定 |
| --- | --- | --- |
| [hongmao-v2-exhibition.zip](hongmao-v2-exhibition.zip) | 新核定的公開展覽 Cloudflare Pages 專案 | 無。根目錄為展覽首頁。 |
| [hongmao-ai-cockpit.zip](hongmao-ai-cockpit.zip) | 既有 hongmao-ai-cockpit 獨立 Pages 專案 | 產物中的核定 origin 已填，PO 在本機設定 V2 Publishable Key 及核定的展覽首頁網址。 |

核對 [SHA256SUMS.txt](SHA256SUMS.txt) 後解壓。以解壓後含 `index.html` 與 `_headers` 的目錄做 Direct Upload。完整部署順序、PowerShell 指令、T08 驗收與回滾見 [成果發表操作手冊](../../EXHIBITION_RUNBOOK.md#t07-g3-成果發表候選版)。

從同一 Git 提交重建靜態目錄：

```sh
node scripts/build-n8n-validator.mjs --check
node scripts/build-exhibition.mjs <empty-exhibition-directory>
node scripts/build-ai-cockpit.mjs <empty-cockpit-directory>
python3 tests/local/verify-exhibition-release.py
```
