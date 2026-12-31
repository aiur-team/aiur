import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as tickets from '@aiur/group-tickets/acceptance'
import { closeIfCurrent } from '@aiur/group-tickets/close'
import { code, complete, historical, isLive, materialize, ticket } from './scenarios.mjs'

const counts = { vectors: 0, decisions: 0, yes: 0, no: 0, unknown: 0,
  steps: 0, earned: 0, partial: 0, closeCalls: 0, changedDuringClose: 0, confirmedWrites: 0,
  historical: 0, holds: 0, regressed: 0, ended: 0, inconclusive: 0 }
const known = new Set()
const failures = new Map()

for (const line of readFileSync(0, 'utf8').trimEnd().split('\n')) {
  const [type, labels, ...rest] = line.split(',')
  if (type === 'T') {
    const [r, t, v, n] = rest.slice(0, 4).map(Number)
    const expected = rest[4]
    const { result, original } = historical(tickets, labels, r, t, v, n)
    assert.equal(result.state, expected, line)
    counts.historical++
    counts[result.state === 'unknown' ? 'inconclusive' : result.state]++
    if (result.state === 'regressed') {
      assert.equal(result.at, v)
      assert.equal(result.reason, labels === 'F' ? 'check failed' : 'not switched on')
      assert(result.key.length)
      const key = JSON.stringify(original)
      if (failures.has(key)) assert.equal(failures.get(key), result.key)
      failures.set(key, result.key)
    }
    continue
  }
  assert.equal(type, 'C')
  const [expected, flags] = rest
  assert(!known.has(labels))
  known.add(labels)
  const { set, evidence } = materialize(labels)
  const active = [...labels].map((label, i) => ({ label, i })).filter(r => !'WX'.includes(r.label))
  assert.equal(active.length, flags.length)
  const answer = tickets.acceptance(ticket, set, evidence)
  assert.equal(code(answer.accepted), expected, line)
  assert.equal(answer.steps.map(s => code(s.met)).join(''), flags, line)
  counts.vectors++
  counts[expected === 'y' ? 'yes' : expected === 'n' ? 'no' : 'unknown']++
  for (const [offset, { label, i }] of active.entries()) {
    const step = answer.steps[offset]
    assert.equal(step.outcome, 'promise-' + i)
    counts.steps++
    if (isLive(label) && flags[offset] === 'y') {
      assert.equal(step.earned.receipt, 'receipt-' + i)
      assert.equal(step.earned.end.target, label === 'P' ? '/practice' : '/play')
      counts.earned++
    } else assert.equal(step.earned, undefined, line)
  }
  const partial = tickets.acceptance(ticket, { ...set, complete: false }, evidence)
  assert.equal(partial.accepted, null)
  assert.equal(partial.steps.length, 0)
  counts.partial++
  // Repeat and permute facts independently of the agreement and active list order.
  const again = tickets.acceptance(ticket, { ...set, agreements: [...set.agreements].reverse() },
    [...evidence].reverse().concat(evidence))
  assert.deepEqual(again, answer, line)
  const reversed = tickets.acceptance(ticket, { ...set, steps: [...set.steps].reverse() }, evidence)
  assert.equal(reversed.accepted, answer.accepted, line)
  assert.deepEqual(reversed.steps.reverse(), answer.steps, line)
  counts.decisions += 4
  const closed = complete(closeIfCurrent, answer.accepted, false)
  counts.closeCalls++
  assert.equal(closed.status, expected === 'y' ? 'Done' : 'withheld', line)
  assert.equal(closed.delivered, expected === 'y' ? true : null, line)
  assert.equal(closed.writes, expected === 'y' ? 1 : 0, line)
  counts.confirmedWrites += closed.writes
  if (expected === 'y') {
    const moved = complete(closeIfCurrent, answer.accepted, true)
    assert.deepEqual(moved, { status: 'uncertain', delivered: null, writes: 0 })
    counts.closeCalls++
    counts.changedDuringClose++
  }
}
assert.equal(counts.vectors, 24425)
assert.equal(counts.historical, 480)
assert.equal(failures.size, 4)
assert.equal(new Set(failures.values()).size, 4)
console.log(JSON.stringify({ counts, repairKeys: failures.size, differences: 0 }, null, 2))
