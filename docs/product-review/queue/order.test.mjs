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

test('the same open work appears once in the graph, queue and human view', () => {
  const graph = page.waves.flat().map(String)
  assert.deepEqual(graph.sort(), [...page.order].sort())
  const rows = doc.split('\n').filter(line => /^\| \*\*\d+\*\* · W/.test(line))
  assert.equal(rows.length, page.order.length)
  assert.doesNotMatch(doc, /## Next scoped work|## Donor tasks/)
  for (const [i,id] of page.order.entries()) {
    const item = page.donations[id]
    const wave = page.waves.findIndex(w => w.map(String).includes(id)) + 1
    assert.ok(rows[i].startsWith('| **' + (i + 1) + '** · W' + wave + ' | [#' + id + ']'), id)
    assert.equal(item.holds.length > 0, page.holds.includes(id), id)
    for (const path of item.files) assert.ok(rows[i].includes('`' + path + '`'), path)
    if (!item.files.length) assert.ok(page.holds.includes(id), id)
    for (const link of item.reports ?? []) assert.ok(rows[i].includes(link), link)
    if (item.question) assert.ok(rows[i].includes('Independent check'), id)
  }
  assert.equal(page.availability.queued, graph.length)
  if (page.mode === 'planning') assert.equal(page.availability.claimable, 0)
})

test('a report does not release files or take another position', () => {
  const reported = page.order.filter(id => page.donations[id].reports?.length)
  assert.ok(reported.length > 0)
  for (const id of reported) {
    const reports = page.donations[id].reports
    assert.equal(new Set(reports).size, reports.length)
    for (const link of reports) {
      assert.ok(link.startsWith('https://github.com/aiur-team/aiur/issues/' + id + '#issuecomment-'))
      assert.match(link, /#issuecomment-[1-9]\d+$/)
    }
  }
  assert.match(doc, /same turn/)
  assert.match(doc, /file hold/i)
  assert.match(doc, /changed inputs/i)
  assert.match(read('PICKUP.md'), /issue, question, inputs and result/)
})
