import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = file => readFileSync(new URL(file, import.meta.url), 'utf8')
const page = JSON.parse(read('queue.json'))
const doc = read('README.md')
const input = JSON.parse(read('sources.json'))

test('every open ticket has a single public position and a scope record', () => {
  const issues = input.issues.map(([id]) => String(id))
  assert.equal(page.order.length, issues.length)
  assert.deepEqual([...page.order].sort(), issues.sort())
  assert.deepEqual(Object.keys(page.donations).sort(), issues)
  assert.equal(page.revision, input.revision)
  assert.equal(page.base, input.base)
})

test('the preview preserves factory rank and lists every scoped file', () => {
  const preview = doc.split('## Next scoped work in factory order')[1].split('## Every remaining ticket')[0]
  const rows = preview.split('\n').filter(line => /^\| \d+ · P/.test(line))
  const free = page.order.filter(id => !page.holds.includes(id))
  assert.equal(rows.length, free.length)
  for (const [i, id] of free.entries()) {
    const position = page.order.indexOf(id) + 1
    assert.ok(rows[i].startsWith('| ' + position + ' · P' + page.priorities[id] + ' | [#' + id + ']'))
    const item = page.donations[id]
    assert.deepEqual(item.holds, [])
    assert.ok(item.files.length)
    for (const path of item.files) assert.ok(rows[i].includes('`' + path + '`'))
  }
  if (page.mode === 'planning') assert.equal(page.availability.claimable, 0)
})
