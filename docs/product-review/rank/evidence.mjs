// Compare the recorded issue events with the pinned first-parent history.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const read = path => readFileSync(path, 'utf8')
const here = file => read(new URL(file, import.meta.url))
const plan = 'docs/research/2026-12-15-aiur-v1-component-review/implementation/'
const tickets = JSON.parse(read(plan + 'graph.json')).tickets
const tracker = JSON.parse(read(plan + 'tracker.json'))
const { accepted } = JSON.parse(read('components/donate/project.json'))
export const order = JSON.parse(read(plan + 'launch/order.json')).flatMap(block => block.tickets)
export const { open, capturedUTC } = JSON.parse(here('open.json'))
export const game = JSON.parse(here('game.json'))
export const landed = new Map()
const byMerge = new Map()
for (const part of [1,2,3]) {
  const [head, ...facts] = here('landings-'+part+'.csv').trimEnd().split('\n')
  assert.equal(head,'ticket,mergedPR,commit,referenced,merged,closed')
  for (const line of facts) {
    const [id, request, sha, refAt, merged, closed] = line.split(',')
    assert(/^[0-9a-f]{40}$/.test(sha))
    assert(!landed.has(id) && !open.includes(Number(id)))
    assert(Number(refAt) > 0 && Number(refAt) <= Number(merged))
    assert(Number(merged) <= Number(closed) && Number(closed)*1000 <= Date.parse(capturedUTC))
    if (accepted[id]) assert.equal(accepted[id], Number(request))
    if (byMerge.has(request)) assert.equal(byMerge.get(request), sha)
    byMerge.set(request, sha)
    landed.set(id, { request, sha, closed: Number(closed) })
  }
}
assert.equal(byMerge.size, 216)
assert.equal(new Set(byMerge.values()).size, 216)
assert.equal(landed.size,261)
assert.equal(new Set(open).size,24)
assert.equal(new Set(order).size,285)
assert.equal(order.length,285)
assert.equal(Object.keys(accepted).length,44)
assert(Object.keys(accepted).every(id => landed.has(id)))

const source = new Map()
for (const t of tickets) {
  assert.equal(t.tracker,tracker.issues[t.id])
  assert.equal(t.owner_paths.length,1)
  source.set(t.owner_paths[0],String(t.tracker))
}
assert.equal(source.size,285)
const added = new Map(), removed = new Map()
let revision, timestamp
for (const row of read(process.argv[2]).split('\n')) {
  if (row.startsWith('@')) {
    const parts = row.slice(1).split(' ')
    revision = parts[0]
    timestamp = parts[1]
    continue
  }
  const [change, path] = row.split('\t')
  const id = source.get(path)
  if (!id) continue
  if (change === 'A') {
    assert(!added.has(id))
    added.set(id, revision)
    const observation = landed.get(id)
    if (observation) {
      assert.equal(revision, observation.sha)
      assert(Number(timestamp) <= observation.closed)
    }
  }
  if (change === 'D') removed.set(id,revision)
}
assert.equal(added.size,262)
for (const id of landed.keys()) assert(added.has(id))
assert.deepEqual([...added.keys()].filter(id=>!landed.has(id)),['9064'])
assert.deepEqual([...removed.keys()],['9091'])
assert.equal(removed.get('9091'),'4c82a3fb6c33bd02cfffa473d1075c76cb43e931')
const num = key => String(tracker.issues[key])
const rank = new Map(order.map((id,index)=>[id,index+1]))
export const rows = tickets.map(t => {
  const id = num(t.id)
  const closed = landed.has(id)
  assert.equal(!closed,open.includes(t.tracker))
  return { id, rank:rank.get(t.id), needs:t.depends_on.map(num), closed }
})
assert.equal(rows.flatMap(x=>x.needs).length,tracker.verified_edges)
export const expected = order.map(num)
assert.equal(rows.length,expected.length)
