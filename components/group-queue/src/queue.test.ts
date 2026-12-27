import assert from 'node:assert/strict'
import test from 'node:test'
import { editQueue, type QueueEdit, type QueueStore } from './queue.ts'

const account = { alias: 'team', provider: 'provider', accountRef: 'pool', host: 'rack' }
const current = {
  queue: 'main', revision: 'r4', order: ['P/42', 'Q/42'], holds: ['Q/42'],
  weights: { P: 7, Q: 3 }, weeklyBps: { team: { P: 6000, Q: 4000 } },
  projects: { 'P/42': 'P', 'Q/42': 'Q' },
  accounts: [account, { ...account, alias: 'desk', host: 'workstation' }, { ...account, alias: 'other', provider: 'second' }],
}
const edit: QueueEdit = {
  queue: 'main', key: 'alice-1', expected: 'r4', preview: true,
  order: ['P/42', 'Q/42'], holds: ['Q/42'], weights: { P: 7, Q: 3 }, weeklyBps: { team: { P: 4000, Q: 6000 } },
}
const owner: QueueStore = { allowed: queue => queue === 'main', read: () => current }
const diff = (...changed: string[]) => ({ revision: 'r4', changed })

test('preview a whole revision and report weekly shares separately from effort, order and holds', () => {
  const before = structuredClone({ current, edit })
  assert.deepEqual(editQueue(edit, owner), diff('weeklyBps'))
  assert.deepEqual(editQueue({ ...edit, weeklyBps: { team: { P: 4001, Q: 6000 } } }, owner), 'invalid')
  assert.deepEqual({ current, edit }, before)
})

test('a weekly share cannot allocate quota to a misspelled or inherited project', () => {
  for (const project of ['QQ', 'constructor', '__proto__']) {
    const weeklyBps = { team: { P: 4000, [project]: 6000 } }
    assert.equal(editQueue({ ...edit, weeklyBps }, owner), 'invalid')
  }
})

const baseline = { ...edit, weeklyBps: current.weeklyBps }

test('count aliases of one verified account together, even on different hosts', () => {
  function shares(alias: string, amount: number) {
    const weeklyBps: Record<string, Record<string, number>> = Object.create(null)
    weeklyBps.team = { P: 6000 }
    weeklyBps[alias] = { Q: amount }
    return { ...edit, weeklyBps }
  }
  assert.equal(editQueue(shares('desk', 5000), owner), 'invalid')
  assert.deepEqual(editQueue(shares('desk', 4000), owner), diff('weeklyBps'))
  assert.deepEqual(editQueue(shares('other', 5000), owner), diff('weeklyBps'))
  for (const alias of ['missing', 'constructor', '__proto__']) {
    assert.equal(editQueue(shares(alias, 0), owner), 'invalid')
  }
  for (const accountRef of ['different', undefined, '']) {
    const accounts = [...current.accounts, { ...account, accountRef }]
    assert.equal(editQueue(edit, { ...owner, read: () => ({ ...current, accounts }) }), 'invalid')
  }
  const accounts = [...current.accounts, { ...account }]
  assert.deepEqual(editQueue(edit, { ...owner, read: () => ({ ...current, accounts }) }), diff('weeklyBps'))
})

test('project scope distinguishes two tasks numbered 42. Repetition or a missing binding fails', () => {
  assert.deepEqual(editQueue(baseline, owner), diff())
  const order = ['Q/42', 'P/42']
  assert.deepEqual(editQueue({ ...baseline, order }, owner), diff('order'))
  assert.deepEqual(editQueue({ ...baseline, weights: { P: 6, Q: 4 } }, owner), diff('weights'))
  assert.deepEqual(editQueue({ ...baseline, weights: { P: 1, Q: 1 } }, owner), diff('weights'))
  assert.deepEqual(editQueue({ ...edit, order, holds: [] }, owner), diff('order', 'holds', 'weeklyBps'))
  for (const order of [['P/42', 'P/42'], ['42'], ['P/42', 'X/1'], ['constructor'], ['']]) {
    assert.equal(editQueue({ ...edit, order }, owner), 'invalid')
  }
  assert.equal(editQueue({ ...edit, holds: ['Q/42', 'Q/42'] }, owner), 'invalid')
  assert.equal(editQueue({ ...edit, holds: ['X/1'] }, owner), 'invalid')
  assert.equal(editQueue({ ...edit, weights: { P: 2 } }, owner), 'invalid')
})

test('zero weekly allowance is valid. Weights must be positive. Neither accepts fractions or unsafe integers', () => {
  assert.deepEqual(editQueue({ ...edit, weeklyBps: { team: { P: 10_000, Q: 0 } } }, owner), diff('weeklyBps'))
  for (const n of [-1, 0.5, NaN, Infinity, 2 ** 53]) {
    assert.equal(editQueue({ ...edit, weights: { P: n, Q: 3 } }, owner), 'invalid')
    assert.equal(editQueue({ ...edit, weeklyBps: { team: { P: n } } }, owner), 'invalid')
  }
  assert.equal(editQueue({ ...edit, weights: { P: 0, Q: 3 } }, owner), 'invalid')
})

test('the whole candidate is required. Additive metadata cannot bypass required field validation', () => {
  const expanded = { ...edit, reason: 'move the repair first' }
  assert.deepEqual(editQueue(expanded, owner), diff('weeklyBps'))
  for (const bad of [
    { key: '' }, { expected: '' }, { preview: false }, { holds: undefined }, { order: null },
    { weights: [] }, { weights: { P: '7', Q: 3 } }, { weeklyBps: [] }, { weeklyBps: undefined },
    { weeklyBps: { team: null } }, { weeklyBps: { team: { P: '5' } } },
  ]) assert.equal(editQueue({ ...edit, ...bad } as QueueEdit, owner), 'invalid')
})

test('recheck the current grant for every preview. A denied caller gets no read or diff', () => {
  let allowed = false, reads = 0
  const scoped = {
    allowed: (q: string) => q === 'main' && allowed,
    read(q: string) {
      assert.equal(q, 'main')
      reads++
      allowed = false
      return current
    },
  }
  assert.equal(editQueue(edit, scoped), 'denied')
  assert.equal(editQueue(edit, { ...scoped, allowed() { throw Error('grant unavailable') } }), 'denied')
  allowed = true
  assert.equal(editQueue({ ...edit, queue: 'another' }, scoped), 'denied')
  assert.equal(reads, 0)
  assert.equal(editQueue(edit, scoped), 'denied')
  assert.equal(editQueue(edit, scoped), 'denied')
  assert.equal(reads, 1)
})

test('a rival share edit invalidates a pending move. Preview again against the new allocation', () => {
  // The authority alone advances the revision. Both editors use the same read-only port.
  let head = current
  const reads: string[] = []
  const store = { ...owner, read() { reads.push(head.revision); return head } }
  const move = { ...baseline, key: 'bob-1', order: ['Q/42', 'P/42'] }
  assert.deepEqual(editQueue(move, store), diff('order'))
  assert.deepEqual(editQueue(edit, store), diff('weeklyBps'))
  assert.equal(head.revision, 'r4')
  assert.deepEqual(head.weeklyBps.team, { P: 6000, Q: 4000 })
  head = { ...current, revision: 'r5', weeklyBps: { team: { P: 4000, Q: 6000 } } }
  assert.equal(editQueue(move, store), 'conflict')
  assert.deepEqual(editQueue({ ...move, expected: 'r5', weeklyBps: head.weeklyBps }, store),
    { revision: 'r5', changed: ['order'] })
  assert.deepEqual(head.weeklyBps.team, { P: 4000, Q: 6000 })
  head = { ...current, revision: 'r6' }
  assert.equal(editQueue(move, store), 'conflict')
  assert.deepEqual(reads, ['r4', 'r4', 'r5', 'r5', 'r6'])
})

test('missing or mismatched authority cannot confirm the reviewed queue', () => {
  for (const value of [undefined, { ...current, queue: 'other' }]) {
    assert.equal(editQueue(edit, { ...owner, read: () => value }), 'conflict')
  }
  const offline = { ...owner, read() { throw Error('offline') } }
  assert.equal(editQueue(edit, offline), 'conflict')
  for (const field of ['order', 'holds', 'weights', 'weeklyBps', 'accounts', 'projects']) {
    const partial = { ...current, [field]: undefined }
    assert.equal(editQueue(edit, { ...owner, read: () => partial }), 'conflict')
  }
  assert.deepEqual(editQueue(edit, owner), diff('weeklyBps'))
})

test('reordering hold keys or changing record representation leaves policy unchanged', () => {
  const held = { ...current, holds: ['P/42', 'Q/42'] }
  const same = { ...baseline, holds: held.holds.toReversed(), weights: { Q: 3, P: 7 },
    weeklyBps: { team: { Q: 4000, P: 6000 } } }
  assert.deepEqual(editQueue(same, { ...owner, read: () => held }), diff())
  const weights = Object.assign(Object.create(null), same.weights)
  assert.deepEqual(editQueue({ ...baseline, weights }, owner), diff())
})

test('compare previews across two pools, four aliases, seven amounts, four weights and two orders', () => {
  const aliases = ['team', 'desk', 'other', 'missing']
  const amounts = [-1, 0, .5, 4000, 5000, 6000, 10_001]
  let checked = 0, valid = 0
  for (const first of aliases) for (const second of aliases) {
    // In this fixture only "other" draws on the second account.
    const shared = (first === 'other') === (second === 'other')
    for (const a of amounts) for (const b of amounts) {
      const weeklyBps: Record<string, Record<string, number>> = { [first]: { P: a } }
      weeklyBps[second] = { ...weeklyBps[second], Q: b }
      const accepted = first !== 'missing' && second !== 'missing' &&
        [a, b].every(n => [0, 4000, 5000, 6000].includes(n)) && (!shared || a + b <= 10_000)
      for (const P of [0, 1.5, 3, 7]) for (const reversed of [false, true]) {
        const order = reversed ? ['Q/42', 'P/42'] : ['P/42', 'Q/42']
        const actual = editQueue({ ...edit, order, weights: { P, Q: 3 }, weeklyBps }, owner)
        checked++
        if (!accepted || ![3, 7].includes(P)) {
          assert.equal(actual, 'invalid')
          continue
        }
        const fields = []
        if (reversed) fields.push('order')
        if (P === 3) fields.push('weights')
        if (first !== 'team' || second !== 'team' || a !== 6000 || b !== 4000) fields.push('weeklyBps')
        assert.deepEqual(actual, diff(...fields))
        valid++
      }
    }
  }
  assert.deepEqual([checked, valid], [6272, 516])
})
