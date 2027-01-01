import assert from 'node:assert/strict'
import test from 'node:test'
import { usage, type Ledger, type Repository } from './ticket.ts'

const query = { owner: 'team', repository: 'aiur', identifier: '5698', snapshot: 'S1' }
function sample(input: number, gaps: string[] = []): Repository {
  return {
    id: 'A',
    index: new Map([['5698', 'ticket-a']]),
    cells: new Map([['ticket-a', { input, output: 30, gaps }]]),
    compacted: false,
  }
}
const other: Repository = { id: 'B', index: new Map([['5698', 'ticket-b']]), cells: new Map(), compacted: false }
function ledger(a = sample(120), b = other): Ledger {
  return {
    resolve(owner, repository, snapshot) {
      if (owner !== 'team') return
      if (repository === 'aiur' && snapshot === 'S2') return sample(150)
      if (snapshot !== 'S1') return
      if (repository === 'aiur') return a
      if (repository === 'other') return b
    },
    permits: (id, action) => id === 'A' && action === 'usage:read',
  }
}

test('same ticket number, separate repository grants and retained identities', () => {
  const lookup = { ...query, repository: 'other' }
  const denied = ledger(sample(120), {
    id: 'B', compacted: false,
    get index(): never { return assert.fail('read forbidden index') },
    get cells(): never { return assert.fail('read forbidden cells') },
  })
  assert.equal(usage.ticket(lookup, denied), 'forbidden')
  const permitted = { ...ledger(), permits: () => true }
  assert.equal(usage.ticket(lookup, permitted), 'noRecord')
  const compacted = { ...other, index: null, get cells(): never { return assert.fail('read orphan cells') } }
  assert.equal(usage.ticket(lookup, { ...ledger(sample(120), compacted), permits: () => true }), 'compacted')
})

test('partial compaction never reports a missing ticket as no usage', () => {
  const read = (repo: Repository) =>
    usage.ticket({ ...query, repository: 'other' }, { ...ledger(sample(120), repo), permits: () => true })
  const index = new Map([['9000', 'ticket-c']])
  assert.equal(read({ ...other, index }), 'noRecord')
  assert.equal(read({ ...other, index, compacted: true }), 'compacted')
  assert.equal(read({ ...other, compacted: true }), 'compacted')
})

test('a retained total in a partly compacted repository is readable but never complete', () => {
  const read = (gaps: string[], compacted = true) => usage.ticket(query, ledger({ ...sample(120, gaps), compacted }))
  for (const [gaps, expected] of [[[], ['compacted']], [['missing interval'], ['missing interval', 'compacted']]]) {
    const result = read(gaps)
    assert.ok(typeof result !== 'string')
    assert.deepEqual(result.coverage, { complete: false, gaps: expected })
    assert.deepEqual(result.totals, { tokens: { input: 120, output: 30 } })
  }
  // A host that leaves the flag out has not ruled out retired usage.
  const { compacted: _, ...unstated } = sample(120)
  const unknown = usage.ticket(query, ledger(unstated as Repository))
  assert.ok(typeof unknown !== 'string')
  assert.equal(unknown.coverage.complete, false)
  const whole = read([], false)
  assert.ok(typeof whole !== 'string')
  assert.deepEqual(whole.coverage, { complete: true, gaps: [] })
})

test('S1 retains its original totals after S2 and a missing snapshot never falls forward', () => {
  const source = ledger()
  for (const [snapshot, input] of [['S2', 150], ['S1', 120]] as const) {
    const result = usage.ticket({ ...query, snapshot }, source)
    assert.ok(typeof result !== 'string')
    assert.deepEqual(result.totals.tokens, { input, output: 30 })
    assert.equal(result.ticket.repositoryId, 'A')
    assert.equal(result.ticket.id, 'ticket-a')
    assert.equal(result.snapshot, snapshot)
    assert.deepEqual(result.coverage, { complete: true, gaps: [] })
  }
  assert.equal(usage.ticket({ ...query, snapshot: 'missing' }, source), 'unavailable')
})

test('preserve incomplete coverage and distinguish read errors from absence', () => {
  const result = usage.ticket(query, ledger(sample(120, ['missing interval'])))
  assert.ok(typeof result !== 'string')
  assert.deepEqual(result.coverage, { complete: false, gaps: ['missing interval'] })
  assert.equal(usage.ticket(query, ledger(sample(-1))), 'unavailable')
  assert.equal(usage.ticket(query, { ...ledger(), resolve() { throw new Error('offline') } }), 'unavailable')
})
