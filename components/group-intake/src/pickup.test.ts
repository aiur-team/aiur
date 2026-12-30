import assert from 'node:assert/strict'
import test from 'node:test'
import type { Ledger } from './outcomes.ts'
import { checkPickup, type Pickup, type PickupFacts } from './pickup.ts'

const work: Pickup = {
  project: 'game', actor: 'coordinator', grant: 'g', ref: 'save', version: 1, workKey: 'copy',
  ticket: '12', generation: '3', revision: '7',
}

function fixture(): PickupFacts {
  const step = { workKey: 'copy', ticket: '12', needs: ['save a copy'], turn: 1, conflicts: [], how: 'existing' as const }
  const ledger: Ledger = { messages: new Map(), outcomes: new Map([['save', { versions: [{
    source: 'private message', revision: 1, part: 'first', by: 'private author', atMs: 2,
    quote: 'private wording', summary: 'Save', check: 'Can reopen', withdrawn: false,
    steps: [step, { workKey: 'export', needs: ['export'], turn: 0, conflicts: [] }], released: { by: 'editor', atMs: 3 },
  }] }]]) }
  return {
    project: 'game', actor: 'coordinator', grant: 'g', access: 'publish', ledger, complete: true,
    link: { project: 'game', workKey: 'copy', ticket: '12', generation: '3', revision: '7',
      open: true, complete: true, consumers: ['save'], needs: ['save a copy', 'retain title'] },
  }
}

test('the saved success survives a withdrawal but the reservation must not', () => {
  const state = fixture()
  const version = state.ledger.outcomes.get('save')!.versions[0]
  const cached = checkPickup(work, state)
  assert.equal(cached, 'ready')
  version.withdrawn = true
  assert.equal(checkPickup(work, state), 'changed')
  assert.equal(cached, 'ready')
})

test('only the current released step can proceed under its own grant', () => {
  for (const field of ['project', 'actor', 'grant'] as const) {
    assert.equal(checkPickup({ ...work, [field]: 'other' }, fixture()), 'denied')
  }
  for (const field of ['project', 'actor', 'grant', 'ref', 'workKey', 'ticket', 'generation', 'revision'] as const) {
    assert.equal(checkPickup({ ...work, [field]: ' ' }, fixture()), 'invalid')
  }
  for (const version of [0, NaN, 1.5, Infinity]) assert.equal(checkPickup({ ...work, version }, fixture()), 'invalid')
  for (const access of ['history', 'denied', 'unknown'] as const) {
    const state = fixture()
    state.access = access
    Object.defineProperty(state, 'ledger', { get() { throw Error('read before authority') } })
    assert.equal(checkPickup(work, state), access === 'unknown' ? 'unavailable' : 'denied')
  }
  for (const field of ['project', 'workKey', 'ticket', 'generation', 'revision'] as const) {
    const state = fixture()
    state.link![field] = 'other'
    assert.equal(checkPickup(work, state), 'changed')
  }
  assert.equal(checkPickup(work, { ...fixture(), link: null }), 'unavailable')
  assert.equal(checkPickup({ ...work, ref: 'another' }, fixture()), 'changed')
  assert.equal(checkPickup({ ...work, ticket: 'another' }, fixture()), 'pending')
  assert.equal(checkPickup({ ...work, workKey: 'export' }, fixture()), 'pending')
  const corrected = fixture()
  const { versions } = corrected.ledger.outcomes.get('save')!
  versions.push(structuredClone(versions[0]))
  assert.equal(checkPickup(work, corrected), 'changed')
})

test('a dispute raised by another outcome stops only the disputed step', () => {
  const state = fixture()
  const rival = structuredClone(state.ledger.outcomes.get('save')!)
  const [step] = rival.versions[0].steps
  step.conflicts.push({ ref: work.ref, workKey: 'export' })
  state.ledger.outcomes.set('other', rival)
  assert.equal(checkPickup(work, state), 'ready')
  step.conflicts[0].workKey = 'copy'
  assert.equal(checkPickup(work, state), 'conflict')
  rival.versions[0].withdrawn = true
  assert.equal(checkPickup(work, state), 'ready')
  rival.versions[0].withdrawn = false
  step.conflicts.length = 0
  state.ledger.outcomes.get('save')!.versions[0].steps[0].conflicts.push({ ref: 'other', workKey: 'copy' })
  assert.equal(checkPickup(work, state), 'conflict')
})

test('the complete join is required even when the cached confirmation looks usable', () => {
  const drop: ((s: PickupFacts) => void)[] = [
    s => { s.complete = false },
    s => { delete s.ledger.outcomes.get(work.ref)!.versions[0].released },
    s => { s.ledger.outcomes.get(work.ref)!.versions[0].steps[0].why = 'response lost' },
    s => { delete s.ledger.outcomes.get(work.ref)!.versions[0].steps[0].how },
    s => { s.link!.complete = false },
    s => { s.link!.open = false },
    s => { s.link!.consumers = ['another'] },
    s => { s.link!.needs = ['retain title'] },
    s => { s.link!.generation = '4' },
    s => { s.grant = 'renewed' },
  ]
  let weakStarts = 0, checked = 0
  for (let mask = 0; mask < 2 ** drop.length; mask++) {
    const state = fixture()
    drop.forEach((change, bit) => { if (mask & (1 << bit)) change(state) })
    const before = structuredClone(state)
    assert.equal(checkPickup(work, state) === 'ready', mask === 0)
    assert.deepEqual(state, before)
    if (mask && state.ledger.outcomes.get(work.ref)!.versions[0].steps[0].ticket === work.ticket) weakStarts++
    checked++
  }
  assert.deepEqual([checked, weakStarts], [1024, 1023])
})
