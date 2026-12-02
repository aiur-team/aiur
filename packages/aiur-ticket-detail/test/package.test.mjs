import test from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

test('every exported runtime and type entry exists', async () => {
  const manifest = JSON.parse(await readFile(resolve(packageRoot, 'package.json'), 'utf8'));
  for (const target of Object.values(manifest.exports).flatMap((entry) => [entry.default, entry.types])) {
    await access(resolve(packageRoot, target));
  }
});
