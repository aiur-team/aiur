import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const tsc = fileURLToPath(new URL('../../../scripts/components/node_modules/typescript/bin/tsc', import.meta.url));
const entry = fileURLToPath(new URL('../src/index.mts', import.meta.url));
const output = mkdtempSync(join(tmpdir(), 'aiur-build-activity-types-'));

try {
  execFileSync(process.execPath, [tsc, '--strict', '--module', 'nodenext', '--target', 'es2022',
    '--declaration', '--emitDeclarationOnly', '--outDir', output, entry], { stdio: 'inherit' });
  for (const name of ['contract.d.mts', 'index.d.mts', 'transport.d.mts']) {
    const generated = join(output, name);
    const published = new URL(`../types/${name}`, import.meta.url);
    if (process.argv.includes('--write')) copyFileSync(generated, published);
    else assert.equal(readFileSync(published, 'utf8'), readFileSync(generated, 'utf8'),
      `Regenerate ${name} with npm run types:generate`);
  }
} finally {
  rmSync(output, { recursive: true, force: true });
}
