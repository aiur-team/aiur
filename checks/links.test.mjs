import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'

test('local document links work without a legacy checkout', () => {
  const files = readdirSync('docs', { recursive: true }).filter(f => f.endsWith('.md')).map(f => join('docs', f))
  for (const file of ['README.md', 'AGENTS.md', 'V1.md', ...files]) {
    const text = readFileSync(file, 'utf8')
    for (const [,path] of text.matchAll(/(?:\]\(|^\[[^\]\n]+\]:\s+)([^\s)#]+)/gm)) {
      if (/^<?https?:\/\//.test(path)) continue
      const target = join(dirname(file), decodeURIComponent(path))
      assert(!target.startsWith('..') && existsSync(target), file + ' links to ' + path)
    }
  }
})
