# T09 單頁工作台候選部署包

- [公開展示站 ZIP](hongmao-v2-exhibition.zip) 用於 `hongmao-v2-exhibition.pages.dev`。包含根路徑工作台、舊展示入口與本機功能。
- [獨立 AI 駕駛艙 ZIP](hongmao-ai-cockpit.zip) 用於 `hongmao-ai-cockpit.pages.dev`。核定 origin 預填，Publishable Key 及回程網址由 PO 在部署目錄設定。
- 解壓前比對 [SHA256SUMS.txt](SHA256SUMS.txt)。上架與回滾見 [操作手冊](../../EXHIBITION_RUNBOOK.md#po-候選包與回滾)。

```sh
node scripts/build-exhibition.mjs <empty-exhibition-directory>
node scripts/build-ai-cockpit.mjs <empty-cockpit-directory>
python3 tests/local/verify-workbench.py
```
