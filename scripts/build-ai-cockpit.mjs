import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const destination = process.argv[2];
if (!destination) throw new Error('Usage: node scripts/build-ai-cockpit.mjs <empty-output-directory>');
const out = resolve(destination);
await mkdir(out, { recursive: true });
if ((await readdir(out)).length) throw new Error('The output directory must be empty.');
await mkdir(resolve(out, 'assets'));

const files = {
  'ai-cockpit.html': 'index.html',
  ...Object.fromEntries([
    'staff.css', 'ai-cockpit.css', 'ai-cockpit-config.js', 'ai-cockpit.js',
    'demo-data.js', 'demo-operations.js', 'ai-snapshot.js', 'ai-snapshot-contract.js',
    'ai-snapshot-handoff.js', 'ai-snapshot-import.js', 'ai-snapshot-channel.js', 'ai-snapshot-receiver.js', 'ai-service.js', 'ai-ui.js'
  ].map(name => ['assets/' + name, 'assets/' + name]))
};
for (const [source, output] of Object.entries(files)) {
  await copyFile(new URL('../' + source, import.meta.url), resolve(out, output));
}

const configPath = resolve(out, 'assets/ai-cockpit-config.js');
const config = await readFile(configPath, 'utf8');
if (!config.includes("origin: ''") || !config.includes("publishableKey: ''")) {
  throw new Error('Expected the blank cockpit config template.');
}
await writeFile(configPath, config.replace("origin: ''", "origin: 'https://hongmao-ai-cockpit.pages.dev'"));

await writeFile(resolve(out, '_headers'), `/*
  Content-Security-Policy: frame-ancestors https://hongmao-v2-exhibition.pages.dev
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer

/assets/ai-cockpit-config.js
  Cache-Control: no-store
`);
