import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'

test('local and V1 branch links resolve without a legacy checkout', () => {
  const files = readdirSync('docs', { recursive: true }).filter(f => f.endsWith('.md')).map(f => join('docs', f))
  for (const file of ['README.md', 'AGENTS.md', 'CLAUDE.md', 'CONTRIBUTING.md', 'V1.md', ...files]) {
    const text = readFileSync(file, 'utf8')
    for (const [,path] of text.matchAll(/(?:\]\(|^\[[^\]\n]+\]:\s+)([^\s)#]+)/gm)) {
      const branch = /^https:\/\/github\.com\/aiur-team\/aiur\/(?:blob|tree)\/v1\/(.+)$/.exec(path)
      if (!branch && /^<?https?:\/\//.test(path)) continue
      const target = join(branch ? '.' : dirname(file), decodeURIComponent(branch?.[1] ?? path))
      assert(!target.startsWith('..') && existsSync(target), file + ' links to ' + path)
    }
  }
})
