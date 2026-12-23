// Elapsed seconds for AddedToMergeQueueEvent, including reentries. No live inputs.
// Source and limitations in QUEUE.md. Optionally verify the complete pinned archive.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

export const arrivals = [
  688, 998, 2322, 4030, 4046, 4678, 5070, 6297, 7176, 8117, 8899,
  9360, 9862, 10165, 11435, 12508, 13311, 13643, 14098, 14664, 15715
]
assert.equal(arrivals.length, 21)
assert.deepEqual(arrivals, arrivals.toSorted((a, b) => a - b))

if (import.meta.main) {
  const bytes = readFileSync(process.argv[2])
  assert.equal(createHash('sha256').update(bytes).digest('hex'),
    '60842a889294925b594b84066b6a3cf214b83455a2b01118a6610bc39a2d1039')
  const trace = JSON.parse(bytes.toString())
  const {before_start: start, cutoff, switch: change} = trace.metadata
  const after = trace.landed_prs.filter(p => p.merged_at >= change && p.merged_at < cutoff)
  assert.equal(after.length, 3)
  assert(after.every(p => trace.runs.some(r => r.head_sha === p.merge_commit_sha && r.created_at < change)))
  const newer = trace.runs.filter(r => r.created_at >= change && r.created_at < cutoff)
  assert.equal(newer.length, 2)
  assert(newer.every(r => r.conclusion === null))
  const observed = trace.queue_timelines.flatMap(pr => pr.timelineItems.nodes
    .filter(e => e.__typename === 'AddedToMergeQueueEvent' && e.createdAt >= start && e.createdAt < cutoff)
    .map(e => (Date.parse(e.createdAt) - Date.parse(start)) / 1000))
  assert.deepEqual(observed.sort((a,b) => a-b), arrivals)
  console.log('Verified 21 additions and both switch-window controls.')
}
