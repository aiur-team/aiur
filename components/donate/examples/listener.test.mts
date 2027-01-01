// The week resets on Friday 25 December 2026 at 15:30 UTC, so the first default tier opens on Tuesday at 15:30.
// Real: tick, allowance, reminder, readingStatus and previewAttention. In the handback test also the lead's desk, its
// files and the return line.
// Simulated: the donor's setup, the clock, the device, the Listener's setting and target, the checkouts, every reading,
// the names of the windows, the settled totals and GitHub. No source supplies such a name or total today.
// No client, queue, timer or pickup runs here.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createDesk, openDesk } from '../../work-claims/examples/desk.mts'
// @ts-expect-error The existing estimate is plain JavaScript.
import { allowance } from '../allowance.mjs'
import { openLead } from '../desk.mts'
import { formatReturn, operationFor, prepare } from '../pickup.ts'
// @ts-expect-error The existing reminder is plain JavaScript.
import { reminder } from '../preview.mjs'
import { tick, type Host, type Terms, type Usage } from './listener.mts'

const utc = (text: string) => Date.parse('2026-12-' + text + 'Z'), iso = (ms: number) => new Date(ms).toISOString()
const minute = 60_000, hour = 60 * minute, day = 24 * hour, week = 7 * 24 * 60
const friday = utc('25T15:30'), tuesday = utc('22T15:30'), later = tuesday + hour
const adapter = { verified: true, ping: false, wake: true, queue: false, steer: false }
type Reading = Usage['reading']

const short = (end: number, window = 'short 1') => [{ window, minutes: 300, reset: iso(end), remainingPercent: 100 }]
/** What the estimate says by itself about a total that somebody hands to it. */
function alone({ observedAt, paidFallback, reset, remainingPercent, otherWindows }: Reading, donatedPercent: number, now: number) {
  const others = otherWindows.map(other => ({ reset: other.reset, remainingPercent: other.remainingPercent, donatedPercent: 0 }))
  return allowance({ observedAt, paidFallback, reset, remainingPercent, donatedPercent, otherWindows: others }, now)
}

/** The donor's side on Tuesday at 15:30, with the whole allowance left. Each test changes what the next check reads. */
function donor() {
  const world = {
    now: tuesday, device: 'ready' as ReturnType<Host['device']>, checkouts: ['old'],
    listener: { attention: 'immediate', target: 'idle', adapter } as ReturnType<Host['listener']>,
    terms: {
      active: true, untilMs: utc('31T00:00'), account: 'mine', windows: [week, 300],
      periods: [{ startMs: utc('20T00:00'), endMs: utc('31T00:00') }], everyMs: hour, limits: {},
    } as Terms,
    account: 'mine', total: { account: 'mine', settled: ['old'], points: new Map([['week 52', 0], ['short 1', 0]]) },
    reading: {} as Partial<Reading>, age: 0, reads: 0,
  }
  const whole = { paidFallback: false, window: 'week 52', minutes: week, reset: iso(friday), remainingPercent: 100, otherWindows: short(tuesday + 2 * hour) }
  const reading = (): Reading => ({ observedAt: iso(world.now - world.age), ...whole, ...world.reading })
  const host: Host = {
    now: () => world.now, terms: () => world.terms, device: () => world.device, listener: () => world.listener, checkouts: () => world.checkouts,
    async usage() {
      world.reads++
      return { account: world.account, reading: reading(), total: world.total }
    },
  }
  /** A new reading, and the whole total of this week. */
  const show = (change: Partial<Reading> = {}, donated = 0) => {
    world.reading = change
    world.total.points.set('week 52', donated)
  }
  return { world, host, reading, show, check: () => tick(host) }
}
const go = (stopAtMs: number, notice = 'next safe boundary') => ({ status: 'check queue', stopAtMs, notice })
const wait = (reason: string, nextCheckMs: number | null) => ({ status: 'wait', reason, nextCheckMs })
const open = go(tuesday + 15 * minute), none = wait('no spare allowance', tuesday + 2 * hour)
const old = 'allowance: Refresh every provider reading. Each must be less than five minutes old and not from the future, and its reset must still be ahead. Check your clock too.'
const unnamed = 'source confirms no total for this window'
const lost = () => { throw Error('no answer') }

test('the first tier opens exactly 72 hours before the real reset, and a repeat gives the same answer', async () => {
  const { world, show, check } = donor()
  world.terms.windows = [week]
  show({ otherWindows: [] })
  // A check on Monday is not the check of the week. It names the real boundary.
  for (const now of [utc('21T09:00'), tuesday - 1]) {
    world.now = now
    assert.deepEqual(await check(), wait('no spare allowance', tuesday))
  }
  world.now = tuesday
  const before = structuredClone(world)
  for (let i = 0; i < 2; i++) assert.deepEqual(await check(), open)
  assert.deepEqual(world, { ...before, reads: before.reads + 2 })
})

test('the source of today waits with its reason, and the estimate and the reminder still work', async () => {
  const { world, host, reading, check } = donor()
  // It knows the percentage, length and reset of each window, and nothing about earlier donated use.
  const plain = () => {
    const { window: _week, otherWindows: [{ window: _short, ...other }], ...main } = reading()
    return { ...main, otherWindows: [other] }
  }
  host.usage = async () => ({ account: 'mine', reading: plain() })
  // The donor can read the same estimate with their own statement of 10 points, and add its next moment to a calendar.
  world.now = utc('22T14:00')
  assert.deepEqual(await check(), wait('source confirms no settled total', world.now + hour))
  const estimate = alone(plain(), 10, world.now)
  assert.equal(estimate.stopAt, null)
  assert.match(reminder(estimate, world.now), /\r\nDTSTART:20261222T153000Z\r\n/)
  world.now = tuesday
  assert.deepEqual(await check(), wait('source confirms no settled total', later))
  assert.equal(alone(plain(), 10, tuesday).stopAt, iso(tuesday + 15 * minute))
  // A simulated source that confirms the total for these windows reaches the queue check in the same tick.
  const { total } = world
  host.usage = async () => ({ account: 'mine', reading: reading(), total })
  assert.deepEqual(await check(), open)
  // The total without the names, or the names without the total, is not enough.
  host.usage = async () => ({ account: 'mine', reading: plain(), total })
  assert.deepEqual(await check(), wait(unnamed, later))
  host.usage = async () => ({ account: 'mine', reading: reading() })
  assert.deepEqual(await check(), wait('source confirms no settled total', later))
})

test('only the account that the donor agreed to counts, for the reading and for its total', async () => {
  const { world, check } = donor()
  for (const [usage, total] of [['work', 'mine'], ['mine', 'work'], ['work', 'work'], [undefined, undefined]] as unknown as string[][]) {
    world.account = usage
    world.total.account = total
    assert.deepEqual(await check(), wait('usage of another account', later))
  }
})

test('a reading with a missing, extra or swapped window is refused', async () => {
  const { world, show, check } = donor(), [other] = short(tuesday + 2 * hour)
  const refused = wait('reading has other windows than the subscription', later)
  // The short window holds 30 donated points. Without it the week alone would open.
  world.total.points.set('short 1', 30)
  assert.deepEqual(await check(), none)
  show({ otherWindows: [] })
  assert.deepEqual(await check(), refused)
  world.total.points.set('short 1', 0).set('short 2', 0)
  show({ otherWindows: [other, { ...other, window: 'short 2' }] })
  assert.deepEqual(await check(), refused)
  // With the short window first, its own tiers would be open all the time.
  show({ ...other, otherWindows: [{ window: 'week 52', minutes: week, reset: iso(friday + 2 * day), remainingPercent: 100 }] })
  assert.deepEqual(await check(), refused)
})

test('control: the end of the calendar week in place of the real reset misses the open tier', async () => {
  const { world, show, check } = donor(), sunday = utc('28T00:00')
  world.terms.windows = [week]
  show({ reset: iso(sunday), otherWindows: [] })
  assert.deepEqual(await check(), wait('no spare allowance', sunday - 3 * day))
  show({ otherWindows: [] })
  assert.deepEqual(await check(), open)
})

test('control: a new checkout that forgets earlier use reopens the estimate, and the check does not', async () => {
  const { world, reading, show, check } = donor()
  world.checkouts = ['old', 'new']
  world.total.settled = ['new']
  // It knows none or only 12 of the 30 points. The estimate alone cannot see what is missing.
  for (const own of [0, 12]) {
    show({ remainingPercent: 90 }, own)
    assert.equal(alone(reading(), own, tuesday).stopAt, iso(tuesday + 15 * minute))
    assert.deepEqual(await check(), wait('usage not settled in every checkout', later))
  }
  // The whole total uses up the cap. The short window is the next to change.
  world.total.settled = ['new', 'old']
  show({ remainingPercent: 90 }, 30)
  assert.deepEqual(await check(), none)
  show({ remainingPercent: 90 }, 29)
  assert.deepEqual(await check(), open)
  // The total may know more checkouts than the list. Donated points without any checkout contradict each other.
  world.checkouts = ['new']
  assert.deepEqual(await check(), open)
  world.checkouts = []
  assert.deepEqual(await check(), wait('donated use without a checkout', later))
  show()
  world.total.points.set('short 1', 1)
  assert.deepEqual(await check(), wait('donated use without a checkout', later))
  // Without any earlier use there is no checkout to settle.
  world.total.points.set('short 1', 0)
  assert.deepEqual(await check(), open)
})

test('a real handback, also a repeated one, neither settles nor refills: only the next total counts', async t => {
  const { world, show, check } = donor(), dir = mkdtempSync(join(tmpdir(), 'aiur-listener-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  // One pickup at the real desk, as the lead saves it. Only GitHub and the clock are simulated.
  const location = createDesk(join(dir, 'desk.sqlite'), '1241902373'), desk = openDesk(location, () => world.now)
  const files = ['components/a/one.ts'], scope = { issue: 7, title: 'One', caller: 'One result', files }, base = 'a'.repeat(40)
  const saved = prepare(scope, base, 57, world.now), op = operationFor(57, saved)
  const task = { action: 'acquire' as const, repoId: location.repoId, workKey: '7', holder: 'github-57', op, scopes: files, base,
    packetDigest: saved.packet, expectedGeneration: '0', ttlMs: day }
  writeFileSync(join(dir, 'location.json'), JSON.stringify(location))
  writeFileSync(join(dir, op + '.pickup.json'), JSON.stringify({ op, account: 57, task }))
  const pickup = desk.reserve(task)
  assert(typeof pickup === 'object' && desk.acknowledge(pickup))
  const at = iso(world.now), body = formatReturn({ issue: 7, op })
  const get = async (path: string) => path === 'issues/comments/1'
    ? { id: 1, user: { type: 'User', id: 57 }, created_at: at, updated_at: at, body, issue_url: 'https://api.github.com/repos/aiur-team/aiur/issues/7' }
    : path.startsWith('pulls?') ? [] : lost()
  // A new lead process each time. It reports no usage, so the host has nothing to add to the total.
  const handback = () => openLead(dir, { get, head: () => base, clock: () => world.now }).handback(1)

  // The pickup ran in its own checkout.
  world.checkouts = ['old', 'first']
  show({ remainingPercent: 90 }, 12)
  for (let i = 0; i < 2; i++) {
    assert.deepEqual(await handback(), { op, recorded: true })
    assert.equal(desk.lookup(op)?.status, 'returned')
    assert.deepEqual(await check(), wait('usage not settled in every checkout', later))
  }
  world.total.settled = ['old', 'first']
  for (const [donated, answer] of [[12, open], [30, none]] as const) {
    show({ remainingPercent: 90 }, donated)
    for (let i = 0; i < 2; i++) {
      assert.deepEqual(await check(), answer)
      assert.deepEqual(await handback(), { op, recorded: true })
    }
  }
})

test('control: a reset time that moves or is written in another way starts no new total', async () => {
  const { world, reading, show, check } = donor()
  world.terms.windows = [week]
  for (const reset of [iso(friday + 1000), iso(friday - 1000), '2026-12-25T15:30Z']) {
    world.now = Math.max(tuesday, Date.parse(reset) - 3 * day)
    world.total.points = new Map()
    // The same window keeps its name, and so its 30 points.
    show({ remainingPercent: 90, reset, otherWindows: [] }, 30)
    assert.deepEqual(await check(), wait('no spare allowance', Date.parse(reset) - 2 * day), reset)
    // A total that is stored under the text of the reset starts at zero again. It is not the total of this window.
    assert.equal(alone(reading(), 0, world.now).stopAt, iso(world.now + 15 * minute))
    world.total.points = new Map([[iso(friday), 30], [reset, 0]])
    assert.deepEqual(await check(), wait(unnamed, world.now + hour), reset)
  }
  // The old end has passed, but the window only moved. Time alone does not make a new week either.
  world.now = friday
  show({ remainingPercent: 90, reset: iso(friday + hour), otherWindows: [] }, 30)
  assert.deepEqual(await check(), wait('no spare allowance', friday + hour))
  // A source that cannot name its windows, or gives two the same name, settles nothing.
  world.now = tuesday
  world.terms.windows = [week, 300]
  world.total.points = new Map([['week 52', 0], ['short 1', 0], ['', 0], ['undefined', 0]])
  for (const change of [{ window: undefined }, { window: '' }, { window: 'short 1' }, { otherWindows: [{ ...short(tuesday + 2 * hour)[0], window: undefined }] }]) {
    world.reading = change
    assert.deepEqual(await check(), wait(unnamed, later), JSON.stringify(change))
  }
})

test('a new short window opens nothing while the week is exhausted, and a real new week starts again at its own tier', async () => {
  const { world, show, check } = donor(), { points } = world.total, reset = tuesday + 2 * hour
  // The week is exhausted by the cap, or by the reserve.
  for (const [remainingPercent, donated] of [[90, 30], [80, 5]]) {
    world.now = tuesday
    show({ remainingPercent }, donated)
    assert.deepEqual(await check(), none)
    // The old snapshot ends with its short window.
    world.now = reset
    assert.deepEqual(await check(), wait(old, reset + hour))
    points.set('short 2', 0)
    show({ remainingPercent, otherWindows: short(reset + 5 * hour, 'short 2') }, donated)
    assert.deepEqual(await check(), wait('no spare allowance', reset + 5 * hour))
  }
  show({ otherWindows: short(reset + 5 * hour, 'short 2') })
  assert.deepEqual(await check(), go(reset + 15 * minute))

  Object.assign(world.terms, { untilMs: friday + 30 * day, windows: [week], periods: [{ startMs: tuesday, endMs: friday + 30 * day }] })
  world.now = friday
  show({ remainingPercent: 90, otherWindows: [] }, 30)
  assert.deepEqual(await check(), wait(old, friday + hour))
  // The source names a new week but confirms only the 30 points of the old one.
  show({ window: 'week 53', reset: iso(friday + 7 * day), otherWindows: [] }, 30)
  assert.deepEqual(await check(), wait(unnamed, friday + hour))
  points.set('week 53', 0)
  assert.deepEqual(await check(), wait('no spare allowance', tuesday + 7 * day))
  world.now = tuesday + 7 * day
  assert.deepEqual(await check(), go(world.now + 15 * minute))
})

test('an unusable setup or clock stops before any usage is read, each with its own reason', async () => {
  const cases: [object, string][] = [
    [{ active: false }, 'consent ended'], [{ active: 'no' }, 'consent ended'], [{ untilMs: tuesday }, 'consent ended'], [{ untilMs: NaN }, 'consent ended'],
    ...[undefined, [null], [{ startMs: NaN, endMs: friday }], [{ startMs: tuesday }], [{ startMs: friday, endMs: tuesday - day }]]
      .map((periods): [object, string] => [{ periods }, 'permitted hours unknown']),
    ...[undefined, NaN, Infinity, '3600000', 0.5, 0, -hour].map((everyMs): [object, string] => [{ everyMs }, 'time between checks unknown']),
    ...[undefined, '', 5].map((account): [object, string] => [{ account }, 'agreed account unknown']),
    ...[undefined, [], [undefined], [0], String(week)].map((windows): [object, string] => [{ windows }, 'windows of the subscription unknown']),
    ...[undefined, null, [], true, 5, new Map([['maximumPercent', 10]]), { maximumPercent: undefined }, { maximumPercent: 10, reservePercent: undefined }]
      .map((limits): [object, string] => [{ limits }, 'limits unknown']),
  ]
  for (const [change, reason] of cases) {
    const { world, check } = donor()
    Object.assign(world.terms, change)
    assert.deepEqual([await check(), world.reads], [wait(reason, null), 0], reason + ' ' + JSON.stringify(change))
  }
  for (const [change, reason] of [[{ terms: () => undefined }, 'consent unknown'], [{ terms: lost }, 'consent unknown'],
    [{ now: lost }, 'clock unknown'], [{ now: () => NaN }, 'clock unknown']] as const) {
    const { world, host, check } = donor()
    Object.assign(host, change)
    assert.deepEqual([await check(), world.reads], [wait(reason, null), 0])
  }
})

test('what changes while the usage is read counts', async () => {
  for (const [change, answer] of [
    [{ terms: { ...donor().world.terms, active: false } }, wait('consent ended', null)], [{ device: 'busy' }, wait('device busy', later)],
    [{ checkouts: ['old', 'new'] }, wait('usage not settled in every checkout', later)],
    [{ now: tuesday + 5 * minute }, wait(old, later + 5 * minute)], [{ now: tuesday + minute }, go(tuesday + 16 * minute)],
  ] as const) {
    const { world, host, check } = donor(), { usage } = host
    host.usage = async () => {
      const answer = await usage()
      Object.assign(world, change)
      return answer
    }
    assert.deepEqual([await check(), world.reads], [answer, 1], JSON.stringify(change))
  }
  // The same holds if no usage arrives.
  const { world, host, check } = donor()
  host.usage = async () => { world.now += minute; return undefined }
  assert.deepEqual(await check(), wait('usage unknown', later + minute))
})

test('the permitted hours and the end of the consent bound the check, its stop time and the next check', async () => {
  const { world, show, check } = donor(), { terms } = world
  const evening = { startMs: tuesday + 3 * hour, endMs: tuesday + 5 * hour }, tomorrow = { startMs: tuesday + day, endMs: tuesday + 2 * day }
  // The order of the periods does not matter.
  for (const order of [[evening, tomorrow], [tomorrow, evening]]) {
    terms.periods = [...order, { startMs: tuesday - hour, endMs: tuesday }]
    world.reads = 0
    assert.deepEqual([await check(), world.reads], [wait('outside the permitted hours', evening.startMs), 0])
    terms.periods = [...order, { startMs: tuesday, endMs: tuesday + 5 * minute }]
    assert.deepEqual(await check(), go(tuesday + 5 * minute))
  }
  // Inside the second period its own end counts.
  terms.periods = [{ startMs: tuesday - hour, endMs: tuesday - minute }, { startMs: tuesday, endMs: tuesday + 6 * minute }, evening]
  assert.deepEqual(await check(), go(tuesday + 6 * minute))
  // Ten minutes before a short window resets is earlier still.
  show({ otherWindows: short(tuesday + 14 * minute) })
  assert.deepEqual(await check(), go(tuesday + 4 * minute))
  // The short window resets between the two periods, so the next check waits for the evening.
  show({}, 30)
  assert.deepEqual(await check(), wait('no spare allowance', evening.startMs))
  world.device = 'busy'
  assert.deepEqual(await check(), wait('device busy', evening.startMs))
  // No permitted check is left before the consent ends.
  terms.untilMs = evening.startMs
  assert.deepEqual(await check(), wait('device busy', null))
  world.device = 'ready'
  show()
  terms.untilMs = tuesday + 2 * minute
  assert.deepEqual(await check(), go(tuesday + 2 * minute))
  terms.periods = []
  assert.deepEqual(await check(), wait('outside the permitted hours', null))
})

test('usage that is unknown is not the same as no allowance, and a later check recovers', async () => {
  const { world, host, reading, show, check } = donor(), { usage, checkouts } = host
  for (const broken of [{ usage: async () => undefined }, { usage: async () => lost() }, { usage: lost }, { checkouts: () => undefined }, { checkouts: lost },
    // A snapshot without its other windows is no answer either.
    { usage: async () => ({ account: 'mine', total: world.total, reading: { ...reading(), otherWindows: undefined } }) }]) {
    Object.assign(host, broken)
    assert.deepEqual(await check(), wait('usage unknown', later))
    Object.assign(host, { usage, checkouts })
  }
  show({ remainingPercent: 80 })
  assert.deepEqual(await check(), none)
  show()
  assert.deepEqual(await check(), open)
})

test('each window is as old as its own time, and five minutes, the future or a past reset is refused', async () => {
  const { world, show, check } = donor(), [other] = short(tuesday + 2 * hour), refused = wait(old, later)
  for (const [age, answer] of [[299_999, open], [300_000, refused], [-1, refused]] as const) {
    world.age = age
    show()
    assert.deepEqual(await check(), answer, String(age))
    // The same limit for a short window that the source read at another moment than the week.
    world.age = 0
    show({ otherWindows: [{ ...other, observedAt: iso(tuesday - age) }] })
    assert.deepEqual(await check(), answer, String(age))
  }
  for (const change of [{ reset: iso(tuesday) }, { otherWindows: short(tuesday) }]) {
    show(change)
    assert.deepEqual(await check(), refused, JSON.stringify(change))
  }
  // A damaged time of its own does not fall back to the common one.
  for (const observedAt of ['yesterday', undefined]) {
    show({ otherWindows: [{ ...other, observedAt }] })
    assert.deepEqual(await check(), wait('allowance: Use a valid UTC time ending in Z.', later))
  }
})

test('the limits come from the setup and are never widened, and a refused estimate says why', async () => {
  const { world, show, check } = donor(), { terms } = world
  // A snapshot that brings its own wider limits changes nothing.
  show({ remainingPercent: 80, steps: [{ hours: 168, protectPercent: 0 }] } as Partial<Reading>)
  assert.deepEqual(await check(), none)
  show({ remainingPercent: 85 }, 10)
  assert.deepEqual(await check(), open)
  for (const limits of [{ maximumPercent: 10 }, { reservePercent: 85, maximumPercent: 15 }, { maximumPercent: 0 }]) {
    terms.limits = limits
    assert.deepEqual(await check(), none, JSON.stringify(limits))
  }
  // With 15 points donated, a cap of 10 is used up. Without the cap the default of 30 would open again.
  show({ remainingPercent: 100 }, 15)
  for (const [maximumPercent, answer] of [[10, none], [undefined, wait('limits unknown', null)]] as const) {
    terms.limits = { maximumPercent }
    assert.deepEqual(await check(), answer)
  }
  terms.limits = {}
  assert.deepEqual(await check(), open)
  // The setup cannot replace a part of the reading either, and a misspelled limit is no default.
  const paid = wait('allowance: Confirm no spendable credits or paid overage.', later)
  for (const [limits, change, points, answer] of [
    [{ paidFallback: false }, { paidFallback: true }, 0, paid], [{}, { paidFallback: true }, 0, paid],
    [{ donatedPercent: 0 }, { remainingPercent: 90 }, 30, none], [{ remainingPercent: 100 }, { remainingPercent: 80 }, 0, none],
    [{ reset: iso(friday - day) }, { remainingPercent: 80 }, 0, none], [{ observedAt: iso(tuesday) }, { observedAt: iso(tuesday - hour) }, 0, wait(old, later)],
    [{ otherWindows: [] }, { otherWindows: [{ ...short(tuesday + 2 * hour)[0], remainingPercent: 80 }] }, 0, none],
    [{ maxPercent: 5 }, {}, 0, wait('allowance: Unexpected allowance fields. Check the preview format.', later)],
    [{}, { remainingPercent: 85.5 }, 0, wait('allowance: Each window needs whole remaining and donated percentages from 0 to 100.', later)],
  ] as const) {
    terms.limits = limits as Terms['limits']
    show(change, points)
    assert.deepEqual(await check(), answer, JSON.stringify(limits))
  }
})

test('the Listener decides if this watch may be disturbed, idle or active', async () => {
  const { world, host, check } = donor(), queue = { ...adapter, queue: true }
  for (const [attention, target, tools, answer] of [
    ['immediate', 'idle', adapter, open], ['immediate', 'active', adapter, wait('listener unsupported event attention', later)],
    ['immediate', 'active', queue, open], ['queued', 'active', queue, go(tuesday + 15 * minute, 'next independent turn')],
    ['queued', 'idle', adapter, wait('listener unsupported event attention', later)], ['off', 'idle', adapter, wait('listener quiet', later)],
    ['immediate', 'pull', adapter, wait('listener explicit read only', later)],
    ['immediate', 'idle', { ...adapter, verified: false }, wait('listener unverified adapter', later)],
  ] as const) {
    Object.assign(world, { listener: { attention, target, adapter: tools }, reads: 0 })
    assert.deepEqual([await check(), world.reads], [answer, answer.status === 'wait' ? 0 : 1], attention + ' ' + target)
  }
  for (const silent of [lost, () => undefined]) {
    host.listener = silent
    assert.deepEqual(await check(), wait('listener unknown', later))
  }
})

test('a device that is busy or does not answer waits for the next agreed check', async () => {
  for (const [device, reason] of [[() => 'busy' as const, 'device busy'], [() => undefined, 'device unknown'], [lost, 'device unknown']] as const) {
    const { world, host, check } = donor()
    host.device = device
    assert.deepEqual([await check(), world.reads], [wait(reason, later), 0])
  }
})
