import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import assert from 'node:assert/strict';

await mkdir(new URL('../dist/', import.meta.url), { recursive: true });
for (const name of ['frame', 'regions', 'view']) {
  const source = await readFile(new URL(`../src/${name}.mts`, import.meta.url), 'utf8');
  const output = stripTypeScriptTypes(source).replace(/[ \t]+$/gm, '').trimStart();
  await writeFile(new URL(`../dist/${name}.mjs`, import.meta.url), output);
}

const dashboard = new URL('../../../src/priv/static/aiur-ticket-detail/frame.mjs', import.meta.url);
const frame = await readFile(new URL('../dist/frame.mjs', import.meta.url), 'utf8');
if (process.argv.includes('--sync-dashboard')) {
  await mkdir(new URL('./', dashboard), { recursive: true });
  await writeFile(dashboard, frame);
}
if (process.argv.includes('--check-dashboard')) {
  assert.equal(await readFile(dashboard, 'utf8'), frame, 'Run npm run sync:dashboard from packages/aiur-ticket-detail');
}
