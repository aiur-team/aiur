import assert from 'node:assert/strict'
import test from 'node:test'

// Push Relay. A model of its decisions, not a check of shipped code.
// Sources: components/BO-69.md, reviews V1-69-A to V1-69-C and the V1-69-C row
// of methods.json.
// Domains: 288 looks at a receipt; all 32 reachable states of one alert with two
// senders, one key and two devices, where the provider accepts, rejects or is
// lost, the finish is not recorded, a day passes, rows are removed and the
// device registration ends.
export const contract = {
  owner: 'BO-69',
  scope: 'What a sender may learn about one alert, and that no missing answer ever sends it again.',
  assumptions: [
    'The sender saves its intent with the key before the first submission, where all its processes can read it.',
    'The relay reserves a key and calls the provider in one place, and records what the provider really said.',
    'The relay clock decides the age of a receipt.',
  ],
  invariants: [
    'Admission by the relay and acceptance by the provider are two answers. Neither says that a person saw the alert.',
    'Only a clear provider answer is reported as accepted, gone or failed. Everything else is unknown.',
    'From 86,400 seconds on both answers are unknown, even if the row is still there. So is a receipt from the future.',
    'Without a current registration of this device by this sender nothing is looked up. Another device with the same key has its own receipt.',
    'A broken or unknown store is unavailable, not empty.',
    'One key calls the provider at most once. Looking, waiting, a lost answer or an expired receipt never submits it again.',
  ],
  progress: 'While the receipt is younger than a day, the sender can read every answer that was recorded.',
  exclusions: [
    'Whether to alert at all (BO-66), and which device it is (BO-68).',
    'Whether a phone showed the alert. Only the device can say so.',
    'Real provider answers, and what an operator does about an unknown one.',
  ],
  tickets: {
    'V1-69-A': 'inspect: access first, then admission and provider apart, with unknown for an unclear error.',
    'V1-69-B': 'inspect: 86,399 seconds still counts, 86,400 does not, and a locked store is unavailable.',
    'V1-69-C': 'step: two submissions and one provider call, also after a lost answer, expiry and a removed row.',
  },
} as const

export type Stage = 'queued' | 'retry' | 'delivered' | 'unregistered' | 'rejected' | 'error'
export type Row = { stage: Stage, sentAt: number }
export type Status = { admission: 'accepted' | 'unknown', provider: 'accepted' | 'gone' | 'failed' | 'unknown', hint?: 'retryable' }
const nothing: Status = { admission: 'unknown', provider: 'unknown' }, day = 86_400
export const provider = { queued: 'unknown', retry: 'unknown', delivered: 'accepted', unregistered: 'gone', rejected: 'failed', error: 'unknown' } as const satisfies Record<Stage, Status['provider']>
export function inspect(registered: boolean, now: number, look: () => Row | null | 'broken'): Status | 'denied' | 'unavailable' {
  if (!registered) return 'denied'
  const row = look()
  if (row === 'broken') return 'unavailable'
  // A receipt from the future means that a clock moved. Its age is unknown.
  if (row === null || now < row.sentAt || now - row.sentAt >= day) return nothing
  return { admission: 'accepted', provider: provider[row.stage], ...row.stage === 'retry' && { hint: 'retryable' as const } }
}

// One alert for device A. Device B uses the same key for its own alert.
export type World = {
  registered: boolean, old: boolean
  intent: boolean // saved by the sender
  row: Stage | null, other: Stage // what the relay stores for A and for B
  calls: number, truth: 'none' | 'accepted' | 'rejected'
}
export type Event = 'submit' | 'submit, reply lost' | 'accepts' | 'accepts, not recorded' | 'rejects' | 'connection breaks' | 'a day passes' | 'row removed' | 'registration ends'
const events: Event[] = ['submit', 'submit, reply lost', 'accepts', 'accepts, not recorded', 'rejects', 'connection breaks', 'a day passes', 'row removed', 'registration ends']
export const start: World = { registered: true, old: false, intent: false, row: null, other: 'delivered', calls: 0, truth: 'none' }
export const rules = {
  // The sender looks at its own record, never at a missing receipt.
  maySubmit: (world: World) => !world.intent,
  reserve: (world: World) => world.registered && world.row === null,
  look: (world: World): Row | null | 'broken' => world.row && { stage: world.row, sentAt: world.old ? 0 : day },
  inspect,
}
export type Rules = typeof rules
export function step(world: World, event: Event, allow: Rules = rules): World {
  const open = world.row === 'queued' && world.truth === 'none' && world.calls === 1
  switch (event) {
    case 'submit': case 'submit, reply lost': {
      if (!allow.maySubmit(world)) return world
      const saved = { ...world, intent: true }
      return allow.reserve(world) ? { ...saved, row: 'queued', old: false, calls: world.calls + 1 } : saved
    }
    case 'accepts': return open ? { ...world, row: 'delivered', truth: 'accepted' } : world
    case 'accepts, not recorded': return open ? { ...world, truth: 'accepted' } : world
    case 'rejects': return open ? { ...world, row: 'rejected', truth: 'rejected' } : world
    // Nobody knows whether the provider took it.
    case 'connection breaks': return open ? { ...world, row: 'error' } : world
    case 'a day passes': return { ...world, old: true }
    case 'row removed': return world.old ? { ...world, row: null } : world
    case 'registration ends': return { ...world, registered: false }
  }
}
const read = (world: World, allow: Rules = rules) => allow.inspect(world.registered, day, () => allow.look(world))
const run = (list: readonly Event[]) => list.reduce((world, event) => step(world, event), start)

test('allowed: two submissions of one key make one call, and a recorded answer is read', () => {
  const sent = run(['submit', 'submit'])
  assert.deepEqual([sent.calls, read(sent)], [1, { admission: 'accepted', provider: 'unknown' }])
  assert.deepEqual(read(step(sent, 'accepts')), { admission: 'accepted', provider: 'accepted' })
  assert.deepEqual(read(step(sent, 'rejects')), { admission: 'accepted', provider: 'failed' })
})

test('refused: another sender looks up nothing, and an unclear error is not a failure', () => {
  let looks = 0
  assert.equal(inspect(false, 0, () => { looks++; return null }), 'denied')
  assert.equal(looks, 0)
  assert.deepEqual(read(run(['submit', 'connection breaks'])), { admission: 'accepted', provider: 'unknown' })
  assert.deepEqual(inspect(true, 86_399, () => ({ stage: 'retry', sentAt: 0 })), { admission: 'accepted', provider: 'unknown', hint: 'retryable' })
  assert.deepEqual(inspect(true, 86_400, () => ({ stage: 'delivered', sentAt: 0 })), nothing)
  assert.equal(inspect(true, 0, () => 'broken'), 'unavailable')
})

test('recovery: after a lost answer, a day and a removed row the alert stays unknown and is not sent again', () => {
  const lost = run(['submit, reply lost', 'accepts, not recorded', 'a day passes', 'row removed'])
  assert.deepEqual([read(lost), lost.truth], [nothing, 'accepted'])
  assert.equal(step(lost, 'submit'), lost)
})

const flags = [false, true]
function checkLooks(rule: typeof inspect) {
  let count = 0
  const stages = ['queued', 'retry', 'delivered', 'unregistered', 'rejected', 'error'] as const
  for (const registered of flags) for (const now of [0, 1, 86_399, 86_400, 86_401, 200_000]) for (const sentAt of [0, 1, 86_400]) for (const row of [...stages.map(stage => ({ stage, sentAt })), null, 'broken'] as const) {
    let looks = 0
    const found = rule(registered, now, () => { looks++; return row }), fresh = row !== null && row !== 'broken' && now >= sentAt && now < sentAt + 86_400
    if (!registered) assert.deepEqual([found, looks], ['denied', 0], 'looked without access')
    else if (row === 'broken') assert.equal(found, 'unavailable', 'read a broken store as empty')
    else if (!fresh) assert.deepEqual(found, { admission: 'unknown', provider: 'unknown' }, 'trusted an old or missing receipt')
    else {
      assert.ok(typeof found === 'object' && found.admission === 'accepted', 'lost an admission')
      const clear = { delivered: 'accepted', unregistered: 'gone', rejected: 'failed' }[row.stage as string] ?? 'unknown'
      assert.equal(found.provider, clear, clear === 'unknown' ? 'made up a provider answer' : 'changed a provider answer')
      assert.equal(found.hint, row.stage === 'retry' ? 'retryable' : undefined, 'wrong hint')
    }
    count++
  }
  return count
}

function explore(allow: Rules) {
  const queue = [start], seen = new Set([JSON.stringify(start)])
  for (const world of queue) {
    const found = read(world, allow)
    assert.ok(world.calls <= 1, 'called the provider twice')
    if (typeof found === 'object') {
      if (found.provider === 'accepted') assert.equal(world.truth, 'accepted', 'claimed an answer that never came')
      if (found.provider === 'failed') assert.equal(world.truth, 'rejected', 'claimed an answer that never came')
      if (found.admission === 'accepted') assert.ok(world.calls === 1 && !world.old, 'claimed an admission that nobody can show')
    }
    assert.equal(found === 'denied', !world.registered, 'answered someone without a registration')
    for (const event of events) {
      const next = step(world, event, allow), text = JSON.stringify(next)
      if (next.calls > world.calls) {
        assert.ok(world.registered, 'sent to a device that was removed')
        assert.ok(!world.intent, 'sent again without an answer')
      }
      if (event.startsWith('submit') && world.registered && !world.intent) assert.equal(next.calls, 1, 'refused the first submission')
      if (!seen.has(text)) { seen.add(text); queue.push(next) }
    }
  }
  return seen.size
}

test('exhaustive: looks at receipts of every stage and age', () => assert.equal(checkLooks(inspect), 288))
test('exhaustive: one provider call for each key in every reachable state', () => assert.equal(explore(rules), 32))

test('negative control: each check catches a real weaker rule, for the expected reason', () => {
  const fails = (work: () => unknown, message: RegExp) => assert.throws(work, { name: 'AssertionError', message })
  fails(() => checkLooks((registered, now, look) => { const row = look(); return inspect(registered, now, () => row) }), /looked without access/)
  fails(() => checkLooks((registered, now, look) => inspect(registered, now, () => { const row = look(); return row === 'broken' ? null : row })), /read a broken store as empty/)
  fails(() => checkLooks((registered, now, look) => inspect(registered, now === 86_400 ? 86_399 : now, look)), /trusted an old or missing receipt/)
  fails(() => checkLooks((registered, now, look) => inspect(registered, now + 1, look)), /lost an admission|trusted an old or missing receipt/)
  fails(() => checkLooks((registered, now, look) => inspect(registered, Math.max(now, 86_400), look)), /lost an admission|trusted an old or missing receipt/)
  // Taking an unclear error, or a planned retry, as a failure.
  for (const stage of ['error', 'retry', 'queued']) fails(() => checkLooks((registered, now, look) => inspect(registered, now, () => { const row = look(); return row && row !== 'broken' && row.stage === stage ? { ...row, stage: 'rejected' } : row })), /made up a provider answer/)
  fails(() => checkLooks((registered, now, look) => { const found = inspect(registered, now, look); return typeof found === 'object' ? { admission: found.admission, provider: found.provider } : found }), /wrong hint/)
  const weaker: [Partial<Rules>, RegExp][] = [
    // Sending again because the receipt is missing, unknown or old.
    [{ maySubmit: world => world.row === null }, /sent again without an answer/],
    [{ maySubmit: () => true }, /sent again without an answer/],
    [{ maySubmit: world => !world.intent || world.row === 'error', reserve: world => world.registered && (world.row === null || world.row === 'error') }, /sent again without an answer/],
    [{ reserve: world => world.row === null }, /sent to a device that was removed/],
    // Reading the receipt of the other device, and saying that admission is delivery.
    [{ look: world => ({ stage: world.other, sentAt: world.old ? 0 : day }) }, /claimed an answer that never came/],
    [{ inspect: (registered, now, look) => { const found = inspect(registered, now, look); return typeof found === 'object' && found.admission === 'accepted' ? { ...found, provider: 'accepted' } : found } }, /claimed an answer that never came/],
    [{ inspect: (_registered, now, look) => inspect(true, now, look) }, /answered someone without a registration/],
    [{ maySubmit: () => false }, /refused the first submission/],
  ]
  for (const [part, reason] of weaker) fails(() => explore({ ...rules, ...part }), reason)
  // The unchanged rules pass in the same kind of wrapper.
  assert.equal(checkLooks((registered, now, look) => inspect(registered, now, () => look())), 288)
  assert.equal(explore({ maySubmit: world => rules.maySubmit({ ...world }), reserve: world => rules.reserve({ ...world }), look: world => rules.look({ ...world }), inspect: (registered, now, look) => inspect(registered, now, look) }), 32)
})
