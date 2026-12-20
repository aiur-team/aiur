// Characterize V0 at 7d439b730386fd73a7b2a322912acb2931861850 with Node 24.
// In-memory reducer only. No provider calls, persistence, dispatch or real approvals.
import assert from 'node:assert/strict'
import {start, change} from '../../../../../src/priv/workflow_engine/engine.mts'
import {requestLadder} from '../../../../../src/priv/workflow_engine/ladder.mts'

const now = '2026-12-19T00:00:00Z'
const ticket = {id:'id', identifier:'id', title:'id', url:'url'}

// A and B feed C. Only C may release D. An invalid hard dependency fails at start.
const stages = ['a','b','c','d'].map((id,i) => ({
  id, lane:'same', work:id, needs:[[],[],['a','b'],['c']][i]
}))
const graph = {version:1, id:'check', stages}
const cyclic = structuredClone(graph)
cyclic.stages[0].needs = ['c']
assert.throws(() => start(ticket, cyclic, now), /cyclic dependency/)

const run = start(ticket, graph, now)
const current = (stage:string) => run.attempts.find(a => a.id === run.current[stage])!
const claim = (stage:string) => {
  const attempt = run.current[stage]
  change(run, {op:'claim', attempt}, now)
  return {attempt, token:current(stage).lease!.token}
}
const done = (stage:string) => change(run, {op:'complete', ...claim(stage), output:stage}, now)
assert.deepEqual(Object.keys(run.current).sort(), ['a','b'])
done('b')
const b = run.current.b
assert.equal(run.current.c, undefined)

// Identical observable output and the same reason each time. The history cap
// bounds recent context. It does not limit the number of returns in this reducer.
for (let i=1; i<=12; i++) {
  done('a')
  const previous = claim('c')
  change(run, {op:'send_back', ...previous, to:'a', reason:'same issue'}, now)
  assert.equal(run.current.b, b)
  assert.equal(current('b').status, 'completed')
  assert.equal(current('a').round, i+1)
  assert.equal(current('a').status, 'ready')
  assert.equal(current('a').feedback?.rationale, 'same issue')
  assert.equal(run.current.c, undefined)
  assert.equal(run.current.d, undefined)
  assert.throws(() => change(run, {op:'complete', ...previous, output:'c'}, now), /superseded/)
}
const completedA = run.attempts.filter(a => a.stage === 'a' && a.status === 'completed')
assert.equal(completedA.length, 12)
assert(completedA.every(a => a.output === 'a'))
assert.equal(run.attempts.length, 26)
assert.deepEqual(current('a').earlier_rounds?.map(r => r.round), [3,4,5,6,7,8,9,10,11,12])
console.log('12 identical returns. A ready for round 13. 26 attempts recorded. 10 earlier A rounds attached.')
done('a')
done('c')
assert.equal(run.attempts.filter(a => a.stage === 'b').length, 1)
assert.equal(current('d').status, 'ready')
console.log('Cycle rejected. B completed once. 12 late completions rejected. Completing A and C released D.')

// The revision identifies the definition. The same definition can yield
// different effective reviewers and skipped stages, stored on each instance.
const initial = start(ticket, requestLadder, now, [], 'stages')
const final = start(ticket, requestLadder, now, [], 'final')
const skip = start(ticket, requestLadder, now, ['mock'], 'final')
assert.equal(initial.revision, '4cf17c274dbbd7fb963b4f5400721afa09cb7d6ade3abb89be384951adb71c09')
assert.equal(final.revision, initial.revision)
assert.equal(skip.revision, initial.revision)
assert.deepEqual(initial.reviewers, {mock_review:'requester', prototype_review:'requester', implementation_review:'requester'})
assert.deepEqual(final.reviewers, {mock_review:'agent', prototype_review:'agent', implementation_review:'requester'})
assert.deepEqual(skip.reviewers, {prototype_review:'agent', implementation_review:'requester'})
assert.deepEqual(skip.skipped, ['mock','mock_review'])
console.log('One request ladder revision. Three effective review plans.')
