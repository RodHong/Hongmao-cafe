import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const destination = process.argv[2];
if (!destination) throw new Error('Usage: node scripts/build-exhibition.mjs <empty-output-directory>');
const out = resolve(destination);
await mkdir(out, { recursive: true });
if ((await readdir(out)).length) throw new Error('The output directory must be empty.');
await mkdir(resolve(out, 'assets'));

const assets = [
  'staff.css', 'workbench.css', 'workbench.js', 'exhibition.css', 'smart-tasks.css', 'appointment-reminders.css',
  'staff.js', 'demo-data.js', 'demo-operations.js', 'demo-scenarios.js', 'scenario-workbench.js',
  'smart-tasks.js', 'smart-task-center.js', 'partner-systems.js',
  'ai-snapshot.js', 'ai-snapshot-contract.js', 'ai-snapshot-handoff.js', 'ai-snapshot-channel.js', 'ai-snapshot-export.js',
  'ai-service.js', 'ai-ui.js', 'appointment-reminder-demo.mjs', 'appointment-reminders-ui.mjs'
];
const files = {
  'exhibition.html': 'exhibition.html',
  'staff.html': 'staff.html',
  'appointment-reminders.html': 'appointment-reminders.html',
  ...Object.fromEntries(assets.map(name => ['assets/' + name, 'assets/' + name]))
};
for (const [output, source] of Object.entries(files)) {
  await copyFile(new URL('../' + source, import.meta.url), resolve(out, output));
}

const workspace = await readFile(new URL('../staff.html', import.meta.url), 'utf8');
await writeFile(resolve(out, 'index.html'), workspace.replace('<html lang="zh-Hant">', '<html lang="zh-Hant" data-workbench="spa">')
  .replace('烘貓咖啡｜員工平台', '烘貓咖啡｜企業營運工作台'));

// Keep the existing same-origin iframe and data bridge, while packaging only
// the exhibition branch of the service page. The production source stays intact.
let service = await readFile(new URL('../service.html', import.meta.url), 'utf8');
for (const [pattern, replacement] of [
  [/^const embeddedDemo = .*;$/m, 'const embeddedDemo = true;'],
  [/^const API=.*;$/m, ''],
  [/^async function requestData\(\).*$/m, "async function requestData(){throw Error('展覽僅提供虛構資料。');}"],
  [/^  document.body.classList.add\('embedded-demo'\);$/m, "  document.body.classList.toggle('embedded-demo', parent !== window);"],
  [/^  document.querySelector\('header a'\).hidden = true;$/m, "  document.querySelector('header a').hidden = parent !== window;"],
  [/^  requestSnapshot\(\);$/m, `  requestSnapshot();
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !event.defaultPrevented) {
      parent.postMessage({ type: 'hongmao-demo-close' }, location.origin);
    }
  });`]
]) {
  if (!pattern.test(service)) throw new Error('The service page changed. Review its exhibition-only packaging.');
  service = service.replace(pattern, replacement);
}
await writeFile(resolve(out, 'service.html'), service);
await writeFile(resolve(out, '_headers'), `/*
  Content-Security-Policy: connect-src 'none'; form-action 'none'; frame-src 'self' https://hongmao-ai-cockpit.pages.dev; frame-ancestors 'self'; object-src 'none'; base-uri 'none'
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
`);
await writeFile(resolve(out, '404.html'), `<!doctype html>
<html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>找不到展示頁面｜烘貓咖啡</title>
<link rel="stylesheet" href="/assets/staff.css">
<main class="panel">
<h1>找不到這個展示頁面</h1>
<p>這個連結可能已變更，請從展示首頁重新選擇體驗。</p>
<a class="logout" href="/">返回展覽首頁</a>
</main></html>
`);
