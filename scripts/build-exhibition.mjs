import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const destination = process.argv[2];
const liveStaffing = process.argv[3] === '--live-staffing';
if (!destination || process.argv.length > 4 || (process.argv[3] && !liveStaffing)) {
  throw new Error('Usage: node scripts/build-exhibition.mjs <empty-output-directory> [--live-staffing]');
}
const out = resolve(destination);
await mkdir(out, { recursive: true });
if ((await readdir(out)).length) throw new Error('The output directory must be empty.');
await mkdir(resolve(out, 'assets'));

const assets = [
  'exhibition-home-qr.svg', 'exhibition-greeting-cat.png', 'back-to-top.css', 'back-to-top.js',
  'exhibition-customer-qr.png', 'exhibition-staff-qr.png', 'exhibition-manager-qr.png',
  'staff.css', 'workbench.css', 'workbench.js', 'exhibition.css', 'smart-tasks.css', 'appointment-reminders.css',
  'staff.js', 'demo-data.js', 'demo-operations.js', 'demo-scenarios.js', 'scenario-workbench.js',
  'smart-tasks.js', 'smart-task-center.js', 'partner-systems.js',
  'ai-snapshot.js', 'ai-snapshot-contract.js', 'ai-snapshot-handoff.js',
  'public-ai.mjs', 'v3-assistant.mjs', 'appointment-reminder-demo.mjs', 'appointment-reminders-ui.mjs'
];
const files = {
  'exhibition.html': 'exhibition.html',
  'index.html': 'exhibition.html',
  'public-ai.html': 'public-ai.html',
  'appointment-reminders.html': 'appointment-reminders.html',
  ...Object.fromEntries(assets.map(name => ['assets/' + name, 'assets/' + name]))
};
for (const [output, source] of Object.entries(files)) {
  const input = new URL('../' + source, import.meta.url);
  if (output.endsWith('.html')) {
    const html = await readFile(input, 'utf8');
    await writeFile(resolve(out, output), withBackToTop(html));
  } else {
    await copyFile(input, resolve(out, output));
  }
}

function withBackToTop(html) {
  return html.replace('</head>', '  <link rel="stylesheet" href="./assets/back-to-top.css">\n  <script src="./assets/back-to-top.js" defer></script>\n</head>');
}

// The manager route uses a hash for navigation. A different panel ID keeps
// native fragment scrolling from pulling direct links below the page header.
let workspace = withBackToTop(await readFile(new URL('../staff.html', import.meta.url), 'utf8'));
if (liveStaffing) {
  workspace = workspace.replace('data-workbench="spa"', 'data-workbench="spa" data-live-ai="staffing"')
    .replace("connect-src 'none'", 'connect-src https://fmaucoicgolaiwojdiiz.supabase.co');
}
for (const path of ['workbench.html', 'staff.html']) {
  await writeFile(resolve(out, path), workspace);
}

// Keep the existing same-origin iframe and data bridge, while packaging only
// the exhibition branch of the service page. The production source stays intact.
let service = await readFile(new URL('../service.html', import.meta.url), 'utf8');
for (const [pattern, replacement] of [
  [/^const embeddedDemo = .*;$/m, 'const embeddedDemo = true;'],
  [/^const API=.*;$/m, ''],
  [/<section id="login"[^>]*>.*?<\/section>/, ''],
  [/<button id="logout"[^>]*>.*?<\/button>/, ''],
  [/\$\('login'\)\.hidden=true;|\$\('logout'\)\.textContent='正式資料登入';/g, ''],
  [/^async function requestData\(\).*$/m, ''],
  [/^async function load\(initial\).*$/m, ''],
  [/^\$\('form'\)\.addEventListener\(.*$/m, ''],
  [/^\$\('refresh'\)\.onclick=.*$/m, "$('refresh').onclick=showDemo;"],
  [/^\$\('backDemo'\)\.onclick=.*$/m, ''],
  [/^  \$\('logout'\)\.hidden = true;$/m, ''],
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
service = service.replace('<head>', "<head>\n<meta http-equiv=\"Content-Security-Policy\" content=\"connect-src 'none'\">");
await writeFile(resolve(out, 'service.html'), withBackToTop(service));
await writeFile(resolve(out, '_headers'), `/*
  Content-Security-Policy: form-action 'none'; frame-src 'self'; frame-ancestors 'self'; object-src 'none'; base-uri 'none'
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
