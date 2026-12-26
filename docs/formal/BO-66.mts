import assert from 'node:assert/strict'
import test from 'node:test'

// Notification Rules. A model of its decisions, not a check of shipped code.
// Sources: components/BO-66.md, reviews V1-66-A to V1-66-C and the V1-66-B row
// of methods.json.
// Domains: 1,296 pairs of alert keys; all 12,512 reachable states of one Request
// with two revisions and two devices, where the phone is paired twice, old events
// come again at any time, access and subscription end, and receipts get lost.
export const contract = {
  owner: 'BO-66',
  scope: 'Whether one paired device gets an alert for one revision of a Request, and when that alert is withdrawn.',
  assumptions: [
    'The host supplies the status and revision of the Request, project access, pairing and subscription at the moment of sending.',
    'Every admitted alert or withdrawal leaves a receipt at the relay. The sender knows when its own copy has a gap.',
    'A new pairing of a device gets a new number, and an old number never returns.',
  ],
  invariants: [
    'An alert goes only to a paired and subscribed device with access, for the current revision of an open Request.',
    'One pairing gets at most one alert and one withdrawal for each revision, however often an event is repeated.',
    'A withdrawal names an alert that this pairing really got. A new pairing never gets the withdrawal of an old one.',
    'With an unknown status or a gap in the receipts nothing is sent. The answer is to refresh.',
    'A preview changes nothing, and no decision here changes how an agent is woken.',
  ],
  progress: 'With a known status and complete receipts, a new open Request alerts each subscribed device once, and closing it withdraws each of those alerts.',
  exclusions: [
    'Sound, Focus and quiet hours. The device controls them.',
    'Whether a device showed or removed anything. A withdrawal is only a request.',
    'Delivery itself (BO-69), pairing (BO-68) and the Request (BO-15).',
  ],
  tickets: {
    'V1-66-A': 'preview: access, pairing, subscription and current revision decide, with a separate key for each pairing, revision and effect.',
    'V1-66-B': 'preview and step: one withdrawal for the original alert, and refresh when receipts are missing.',
    'V1-66-C': 'step traces: repeated events after a restart send nothing new, and a second pairing starts fresh.',
  },
} as const

export type Device = 'phone' | 'desk'
export type Receipt = { device: Device, pairing: number, rev: number, withdrawn: boolean }
export type Facts = {
  device: Device, event: 'needed' | 'closed', rev: number // the event as it was delivered, maybe late
  status: 'open' | 'closed' | 'unknown', current: number
  paired: boolean, pairing: number, access: boolean, subscribed: boolean
  receipts: readonly Receipt[] | 'incomplete'
}
export type Notice = 'skip' | 'refresh' | { effect: 'alert', key: string } | { effect: 'withdraw', key: string, original: string }
// Fields stay apart, because a name can contain any separator.
export const keyOf = (project: string, recipient: string, device: string, pairing: number, rev: number, effect: string) => JSON.stringify([project, recipient, device, pairing, rev, effect])
const key = ({ device, pairing, rev }: Facts, effect: string) => keyOf('p', 'u', device, pairing, rev, effect)
export function preview(facts: Facts): Notice {
  const { device, event, rev, status, current, paired, pairing, access, subscribed, receipts } = facts
  if (!paired || !access) return 'skip'
  if (status === 'unknown' || receipts === 'incomplete') return 'refresh'
  const mine = receipts.find(receipt => receipt.device === device && receipt.pairing === pairing && receipt.rev === rev), open = status === 'open' && rev === current
  if (event === 'needed') return open && subscribed && !mine ? { effect: 'alert', key: key(facts, 'alert') } : 'skip'
  return !open && mine && !mine.withdrawn ? { effect: 'withdraw', key: key(facts, 'withdraw'), original: key(facts, 'alert') } : 'skip'
}

// `sent` is what the relay really admitted. The sender may not know all of it.
export type World = {
  current: 1 | 2, open: boolean, known: boolean, access: boolean
  phone: { paired: boolean, pairing: 1 | 2, subscribed: boolean }
  complete: boolean, sent: readonly Receipt[]
}
export type Event = { type: 'deliver', device: Device, event: 'needed' | 'closed', rev: 1 | 2, receipt: 'kept' | 'lost' }
  | { type: 'answered' | 'new revision' | 'status lost' | 'status read' | 'access ends' | 'phone revoked' | 'phone paired again' | 'phone unsubscribes' | 'receipts read' }
export const start: World = { current: 1, open: true, known: true, access: true, phone: { paired: true, pairing: 1, subscribed: true }, complete: true, sent: [] }
export function facts(world: World, device: Device, event: 'needed' | 'closed', rev: number): Facts {
  const phone = device === 'phone' ? world.phone : { paired: true, pairing: 1, subscribed: true }
  return { device, event, rev, status: !world.known ? 'unknown' : world.open ? 'open' : 'closed', current: world.current, access: world.access, ...phone, receipts: world.complete ? world.sent : 'incomplete' }
}
export function step(world: World, event: Event, rule = preview): World {
  switch (event.type) {
    case 'answered': return { ...world, open: false }
    case 'new revision': return world.current === 1 && world.open ? { ...world, current: 2 } : world
    case 'status lost': return { ...world, known: false }
    case 'status read': return { ...world, known: true }
    case 'access ends': return { ...world, access: false }
    case 'phone revoked': return { ...world, phone: { ...world.phone, paired: false } }
    case 'phone paired again': return world.phone.paired ? world : { ...world, phone: { ...world.phone, paired: world.phone.pairing === 1, pairing: 2, subscribed: true } }
    case 'phone unsubscribes': return { ...world, phone: { ...world.phone, subscribed: false } }
    case 'receipts read': return { ...world, complete: true }
  }
  const { device, rev } = event, seen = facts(world, device, event.event, rev), notice = rule(seen)
  if (typeof notice === 'string') return world
  const next = { ...world, complete: world.complete && event.receipt === 'kept' }
  if (notice.effect === 'alert') return { ...next, sent: [...world.sent, { device, pairing: seen.pairing, rev, withdrawn: false }] }
  return { ...next, sent: world.sent.map(receipt => key({ ...seen, ...receipt }, 'alert') === notice.original ? { ...receipt, withdrawn: true } : receipt) }
}
const run = (events: readonly Event[]) => events.reduce((world, event) => step(world, event), start)
const deliver = (device: Device, event: 'needed' | 'closed', rev: 1 | 2 = 1, receipt: 'kept' | 'lost' = 'kept'): Event => ({ type: 'deliver', device, event, rev, receipt })

test('allowed: each subscribed device gets one alert, and the answer withdraws it once', () => {
  const both = run([deliver('phone', 'needed'), deliver('desk', 'needed'), deliver('phone', 'needed')])
  assert.equal(both.sent.length, 2)
  const closed = [{ type: 'answered' } as const, deliver('phone', 'closed'), deliver('phone', 'closed'), deliver('phone', 'needed')].reduce((world: World, event: Event) => step(world, event), both)
  assert.deepEqual(closed.sent.map(receipt => receipt.withdrawn), [true, false])
})

test('refused: an answered Request, an old revision, a device without subscription, and a withdrawal without an alert', () => {
  for (const before of [[{ type: 'answered' }], [{ type: 'new revision' }], [{ type: 'phone unsubscribes' }], [{ type: 'access ends' }], [{ type: 'phone revoked' }]] as const) {
    assert.deepEqual(run([...before, deliver('phone', 'needed')]).sent, [])
  }
  assert.deepEqual(run([deliver('desk', 'needed'), { type: 'answered' }, deliver('phone', 'closed')]).sent, [{ device: 'desk', pairing: 1, rev: 1, withdrawn: false }])
  assert.equal(preview(facts(run([{ type: 'status lost' }]), 'phone', 'needed', 1)), 'refresh')
})

test('recovery: a lost receipt holds until it is read, and a second pairing gets no old withdrawal', () => {
  const lost = run([deliver('phone', 'needed', 1, 'lost')])
  assert.equal(step(lost, deliver('phone', 'needed')), lost)
  const read = step(lost, { type: 'receipts read' })
  assert.equal(step(read, deliver('phone', 'needed')), read)
  const again = run([deliver('phone', 'needed'), { type: 'phone revoked' }, { type: 'phone paired again' }])
  const old = preview(facts(run([deliver('phone', 'needed')]), 'desk', 'needed', 1)), fresh = preview(facts(again, 'phone', 'needed', 1))
  assert.ok(typeof old === 'object' && typeof fresh === 'object' && old.key !== fresh.key)
  assert.equal(step(again, { type: 'answered' }).sent.length, 1)
  assert.deepEqual(step(step(again, { type: 'answered' }), deliver('phone', 'closed')).sent, again.sent)
})

function checkKeys(rule: typeof keyOf) {
  const parts = ['a', 'a/b', 'b', 'a","b'], all: { id: string, key: string }[] = []
  for (const project of ['p', 'p/a']) for (const recipient of ['a', 'a/a']) for (const device of parts.slice(0, 3)) for (const pairing of [1]) for (const [rev, effect] of [[1, 'alert'], [1, 'withdraw'], [11, 'alert']] as const) all.push({ id: [project, recipient, device, pairing, rev, effect].map(part => String(part).length + ':' + part).join(), key: rule(project, recipient, device, pairing, rev, effect) })
  for (const one of all) for (const two of all) assert.equal(one.key === two.key, one.id === two.id, 'two alerts share a key')
  return all.length ** 2
}

function explore(rule: typeof preview) {
  const events: Event[] = [...(['answered', 'new revision', 'status lost', 'status read', 'access ends', 'phone revoked', 'phone paired again', 'phone unsubscribes', 'receipts read'] as const).map(type => ({ type }))]
  for (const receipt of ['kept', 'lost'] as const) for (const event of ['needed', 'closed'] as const) events.push(deliver('phone', event, 1, receipt), deliver('phone', event, 2, receipt), deliver('desk', event, 1, receipt))
  const queue = [start], seen = new Set([JSON.stringify(start)])
  for (const world of queue) {
    for (const event of events) {
      const next = step(world, event, rule)
      if (event.type === 'deliver') {
        const { device, rev } = event, phone = device === 'phone', pairing = phone ? world.phone.pairing : 1
        const added = next.sent.length > world.sent.length, taken = next.sent.filter((receipt, index) => receipt.withdrawn && !world.sent[index]?.withdrawn)
        const mine = world.sent.filter(receipt => receipt.device === device && receipt.pairing === pairing && receipt.rev === rev), current = world.open && rev === world.current
        if (added || taken.length) {
          assert.ok(world.access && (!phone || world.phone.paired), 'sent to a device without access')
          assert.ok(world.known && world.complete, 'sent without knowing enough')
        }
        if (added) {
          assert.ok(current, 'alerted for something settled')
          assert.ok(!phone || world.phone.subscribed, 'alerted without a subscription')
          assert.equal(mine.length, 0, 'alerted twice')
        }
        if (taken.length) assert.ok(!current, 'withdrew an alert that is still needed')
        assert.ok(taken.length <= 1 && taken.every(receipt => receipt.device === device && receipt.pairing === pairing && receipt.rev === rev), 'withdrew the alert of someone else')
        // Whoever may be told is told, and nothing stays that should go.
        if (world.access && world.known && world.complete && (!phone || world.phone.paired)) {
          if (event.event === 'needed' && current && !mine.length && (!phone || world.phone.subscribed)) assert.ok(added, 'missed an alert')
          if (event.event === 'closed' && !current && mine.some(receipt => !receipt.withdrawn)) assert.equal(taken.length, 1, 'missed a withdrawal')
        }
      }
      const text = JSON.stringify(next)
      if (!seen.has(text)) { seen.add(text); queue.push(next) }
    }
    // A withdrawal has to name an alert, and never the same key.
    for (const device of ['phone', 'desk'] as const) for (const rev of [1, 2]) {
      const notice = rule(facts(world, device, 'closed', rev))
      if (typeof notice === 'object') assert.ok(notice.effect === 'withdraw' && notice.key !== notice.original && world.sent.some(receipt => receipt.device === device && receipt.rev === rev), 'withdrew nothing')
      const pairing = device === 'phone' ? world.phone.pairing : 1
      if (typeof notice === 'object') assert.ok(!world.sent.some(receipt => receipt.device === device && receipt.pairing === pairing && receipt.rev === rev && receipt.withdrawn), 'withdrew twice')
    }
  }
  return seen.size
}

test('exhaustive: no two alerts share a key', () => assert.equal(checkKeys(keyOf), 1296))
test('exhaustive: one alert and one withdrawal for each pairing and revision', () => assert.equal(explore(preview), 12_512))

test('negative control: each check catches a real weaker rule, for the expected reason', () => {
  const fails = (work: () => unknown, message: RegExp) => assert.throws(work, { name: 'AssertionError', message })
  fails(() => checkKeys((...parts) => parts.join('/')), /two alerts share a key/)
  fails(() => checkKeys((project, recipient, device, pairing, rev) => keyOf(project, recipient, device, pairing, rev, 'alert')), /two alerts share a key/)
  const weaker: [(seen: Facts) => Notice, RegExp][] = [
    // Trusting the event, not the state at the moment of sending.
    [seen => preview({ ...seen, status: seen.event === 'needed' && seen.status === 'closed' ? 'open' : seen.status }), /alerted for something settled/],
    [seen => preview({ ...seen, current: seen.event === 'needed' ? seen.rev : seen.current }), /alerted for something settled/],
    [seen => preview({ ...seen, status: seen.status === 'unknown' ? 'open' : seen.status }), /sent without knowing enough/],
    // Reading a gap as "nothing was sent".
    [seen => preview({ ...seen, receipts: seen.receipts === 'incomplete' ? [] : seen.receipts }), /sent without knowing enough/],
    [seen => preview({ ...seen, access: true }), /sent to a device without access/],
    [seen => preview({ ...seen, paired: true }), /sent to a device without access/],
    [seen => preview({ ...seen, subscribed: true }), /alerted without a subscription/],
    [seen => preview({ ...seen, receipts: seen.event === 'needed' && seen.receipts !== 'incomplete' ? [] : seen.receipts }), /alerted twice/],
    // Taking any pairing, or any device, as this one.
    [seen => preview({ ...seen, receipts: seen.receipts === 'incomplete' ? seen.receipts : seen.receipts.map(receipt => ({ ...receipt, pairing: seen.pairing })) }), /missed an alert|withdrew nothing/],
    [seen => preview({ ...seen, receipts: seen.receipts === 'incomplete' ? seen.receipts : seen.receipts.map(receipt => ({ ...receipt, device: seen.device })) }), /missed an alert|withdrew nothing/],
    [seen => seen.event === 'closed' ? preview({ ...seen, status: seen.status === 'open' ? 'closed' : seen.status }) : preview(seen), /withdrew an alert that is still needed/],
    [seen => preview({ ...seen, receipts: seen.receipts === 'incomplete' ? seen.receipts : seen.receipts.map(receipt => ({ ...receipt, withdrawn: false })) }), /withdrew twice/],
    [seen => seen.event === 'closed' ? 'skip' : preview(seen), /missed a withdrawal/],
  ]
  for (const [rule, reason] of weaker) fails(() => explore(rule), reason)
  // The unchanged rules pass in the same kind of wrapper.
  assert.equal(checkKeys((...parts) => keyOf(...parts)), 1296)
  assert.equal(explore(seen => preview({ ...seen })), 12_512)
})
