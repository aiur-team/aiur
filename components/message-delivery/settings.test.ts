import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { changeMode, type Authority, type Change, type Current, type Setting } from './settings.ts'

const owner = { role: 'owner', id: 'creator' } as const, agent = { role: 'agent', id: 'A' } as const
type Actor = { role: 'owner' | 'agent', id: string }
type Rules = Pick<Current, 'locked' | 'limit' | 'selfMinimum'>
const row = (mode: Setting['mode'], revision = 1, notice: Setting['notice'] = null): Setting => ({ mode, revision, notice })
const key = (...parts: string[]) => JSON.stringify(parts)
const C = key('A', 'channel', 'C'), D = key('A', 'channel', 'D'), R = key('A', 'run', 'r1')
const w1 = key('A', 'watch', 'r1', 'w1'), w2 = key('A', 'watch', 'r1', 'w2')

// Simulated settings authority. It keeps the objects it is given, holds one
// count per scope, and reads the owner's rules for a run again on every call.
function settings(rows: Record<string, Setting>, pending: Record<string, number> = {}, rules: Rules = { locked: false },
  held: Record<string, number> = {}) {
  const saved = new Map(Object.entries(rows)), owned = { rules }
  return { owned, get: (scope: string) => saved.get(scope), attempt(actor: Actor, change: Change) {
    return changeMode(change, { transact(scope, apply) {
      const [listener, kind, run] = JSON.parse(scope)
      const { result, save } = apply({ setting: saved.get(scope), pending: pending[scope] ?? 0, held: held[scope], ...owned.rules,
        inherited: kind === 'watch' ? saved.get(key(listener, 'run', run)) : undefined }, actor)
      if (save) saved.set(scope, save)
      return result
    } })
  } }
}
function set(store: ReturnType<typeof settings>, actor: Actor, change: Change) {
  const result = store.attempt(actor, change)
  assert.ok(typeof result === 'object')
  return result
}
const chat = (requested: 'steer' | 'sync' | 'async' | 'mute', expectedRevision: number, channel = 'C') =>
  ({ listener: 'A', channel, requested, expectedRevision })
const event = (requested: 'off' | 'queued' | 'immediate', expectedRevision: number, watch?: string) =>
  ({ listener: 'A', run: 'r1', watch, requested, expectedRevision })

test('A lowers C, D stays on Sync, and an old restoration or a locked C changes nothing', () => {
  const store = settings({ [C]: row('sync'), [D]: row('sync') }, { [C]: 3 }, { locked: false, selfMinimum: 'async' })
  assert.deepEqual(set(store, agent, chat('async', 1)), { changed: true, requested: 'async', effective: 'async',
    previous: 'sync', reason: 'changed', revision: 2, pending: 3, notice: null })
  assert.deepEqual([store.get(C), store.get(D)], [row('async', 2), row('sync')])
  for (const actor of [agent, owner]) {
    assert.deepEqual(set(store, actor, chat('sync', 1)), { changed: false, requested: 'sync', effective: 'async',
      previous: 'async', reason: 'stale revision', revision: 2, pending: 3, notice: null })
  }
  assert.deepEqual(store.get(C), row('async', 2))

  const locked = settings({ [C]: row('sync') }, {}, { locked: true })
  const refused = set(locked, agent, chat('mute', 1))
  assert.deepEqual([refused.changed, refused.effective, refused.reason], [false, 'sync', 'owner lock'])
  assert.deepEqual(locked.get(C), row('sync'))
  assert.equal(set(locked, owner, chat('mute', 1)).changed, true)
})

test('a failed settings write retains the previous mode and permits one clean retry', t => {
  const root = mkdtempSync(join(tmpdir(), 'listener-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const file = join(root, 'setting')
  const first = JSON.stringify(row('async'))
  writeFileSync(file, first)
  // Staging under a regular file fails even when the test process can bypass file permissions.
  const restore = (dir: string) => changeMode(chat('sync', 1), { transact(_, apply) {
    const setting = JSON.parse(readFileSync(file, 'utf8'))
    const { save, result } = apply({ setting, locked: false, pending: 3, held: 3 }, owner)
    if (save) {
      const next = join(dir, 'pending')
      writeFileSync(next, JSON.stringify(save))
      renameSync(next, file)
    }
    return result
  } })
  assert.equal(restore(file), 'unavailable')
  assert.equal(readFileSync(file, 'utf8'), first)
  const retried = restore(root)
  assert.ok(typeof retried === 'object' && retried.changed)
  assert.deepEqual(retried.notice, { revision: 2, held: 3 })
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { ...row('sync', 2, retried.notice), announced: 3 })
})

test('after a lost reply another gateway recovers the watch revision without a duplicate notice', () => {
  const change = event('immediate', 1, 'w1')
  let setting = row('off'), writes = 0
  const gateway = (loseReply: boolean): Authority => ({ transact(scope, apply) {
    const { save, result } = apply({ setting, pending: 2, held: 2, locked: false, limit: 'immediate' }, agent)
    if (save && scope === w1) {
      writes++
      setting = structuredClone(save)
    }
    if (loseReply) throw Error('connection lost after commit')
    return result
  } })
  assert.equal(changeMode(change, gateway(true)), 'unavailable')
  const recovered = changeMode(change, gateway(false))
  assert.ok(typeof recovered === 'object')
  assert.deepEqual([recovered.reason, recovered.revision, recovered.effective, recovered.notice],
    ['stale revision', 2, 'immediate', null])
  assert.deepEqual([writes, setting.notice], [1, { revision: 2, held: 2 }])
})

test('a deferred authority cannot report or apply the change after handoff', async () => {
  let proposed: Setting | undefined
  const outcome = changeMode(event('immediate', 1, 'w1'), { transact(_, apply) {
    const reply = Promise.resolve().then(() => {
      const next = apply({ setting: row('off'), pending: 1, locked: false }, owner)
      proposed = next.save
      return next.result
    })
    return reply as never // An untyped caller supplied an async authority.
  } })
  await Promise.resolve()
  assert.equal(proposed, undefined)
  assert.equal(outcome, 'unavailable')
})

test('a lost listener cannot change a replacement through a delayed settings callback', () => {
  const current = { setting: row('async'), locked: false, pending: 1 }
  let late!: () => Setting | undefined
  const lost: Authority = { transact(_, apply) {
    late = () => apply(current, owner).save
    throw Error('target unavailable')
  } }
  assert.equal(changeMode(chat('sync', 1), lost), 'unavailable')
  current.setting = row('mute')
  assert.equal(late(), undefined)
  let repeated: Setting | undefined
  const restored = changeMode(chat('sync', 1), { transact(_, apply) {
    const first = apply(current, owner)
    repeated = apply(current, owner).save
    if (first.save) current.setting = first.save
    return first.result
  } })
  assert.ok(typeof restored === 'object' && restored.changed)
  assert.deepEqual(current.setting, { ...row('sync', 2, { revision: 2, held: 1 }), announced: 1 })
  assert.equal(repeated, undefined)
})

test('restoring from Async gives one notice with a count and no replay', () => {
  const store = settings({ [C]: row('async') }, { [C]: 4 }, { locked: false, selfMinimum: 'mute' })
  const notice = { revision: 2, held: 4 }
  assert.equal(set(store, agent, chat('sync', 1)).reason, 'cannot increase attention')
  assert.deepEqual(store.get(C), row('async'))
  const restored = set(store, owner, chat('sync', 1))
  assert.deepEqual([restored.notice, store.get(C)], [notice, { ...row('sync', 2, notice), announced: 4 }])
  // The caller holds a copy, so it cannot change what the authority saved.
  restored.notice!.held = 99
  assert.deepEqual(store.get(C)?.notice, notice)
  // A retry, and a move between two automatic modes, add no second notice.
  assert.equal(set(store, owner, chat('sync', 1)).notice, null)
  assert.equal(set(store, owner, chat('sync', 2)).reason, 'unchanged')
  assert.equal(store.get(C)?.revision, 2)
  assert.equal(set(store, owner, chat('steer', 2)).notice, null)
  assert.deepEqual(store.get(C)?.notice, notice)
  // Going quiet again drops the notice that was not sent.
  set(store, agent, chat('mute', 3))
  assert.equal(store.get(C)?.notice, null)
  assert.equal(set(store, owner, chat('async', 4)).notice, null)
})

test('the last safe revision identifies a replacement notice and cannot be reused to cancel it', () => {
  const last = Number.MAX_SAFE_INTEGER
  const store = settings({ [C]: row('async', last - 3) }, { [C]: 1 }, { locked: false, selfMinimum: 'async' })
  const first = set(store, owner, chat('sync', last - 3))
  assert.deepEqual(first.notice, { revision: last - 2, held: 1 })
  assert.equal(set(store, agent, chat('async', last - 2)).revision, last - 1)
  const restored = set(store, owner, chat('sync', last - 1))
  assert.deepEqual(restored.notice, { revision: last, held: 1 })
  const saved = store.get(C)
  assert.notEqual(saved?.notice?.revision, first.notice.revision)

  assert.equal(set(store, owner, chat('sync', last)).reason, 'unchanged')
  assert.equal(set(store, agent, chat('async', last - 1)).reason, 'stale revision')
  assert.equal(store.attempt({ role: 'agent', id: 'B' }, chat('async', last)), 'denied')
  assert.equal(store.attempt(agent, chat('async', last)), 'unavailable')
  assert.equal(store.get(C), saved)
  assert.deepEqual(saved, { ...row('sync', last, { revision: last, held: 1 }), announced: 1 })
})

test('a watch may take the first or last safe successor of its run revision', () => {
  const last = Number.MAX_SAFE_INTEGER
  for (const [from, to] of [[0, 1], [last - 1, last]]) {
    const store = settings({ [R]: row('off', from) }, { [w1]: 2 }, { locked: false, limit: 'queued' })
    const raised = set(store, agent, event('queued', from, 'w1'))
    assert.deepEqual(raised.notice, { revision: to, held: 2 })
    assert.deepEqual(store.get(w1), { ...row('queued', to, raised.notice), announced: 2 })
    assert.deepEqual(store.get(R), row('off', from))
  }
})

test('invalid or exhausted revisions authorize no channel, run or inherited watch write', () => {
  for (const value of [Number.MAX_SAFE_INTEGER, 2 ** 53, -1, 0.5, Infinity, null, '1']) {
    const revision = value as number
    const channel = row('async', revision), run = row('off', revision)
    const store = settings({ [C]: channel, [R]: run }, { [C]: 1, [w1]: 2 }, { locked: false, limit: 'queued' })
    assert.equal(store.attempt(agent, event('queued', revision, 'w1')), 'unavailable')
    assert.equal(store.attempt(owner, chat('sync', revision)), 'unavailable')
    assert.equal(store.attempt(owner, event('queued', revision)), 'unavailable')
    assert.equal(store.get(w1), undefined)
    assert.equal(store.get(C), channel)
    assert.equal(store.get(R), run)
  }
})

test('self changes are off by default. Granting one mode never changes a sibling or event rule', () => {
  const store = settings({ [C]: row('sync'), [D]: row('sync'), [R]: row('queued') })
  assert.equal(set(store, agent, chat('async', 1)).changed, false)
  store.owned.rules = { locked: false, selfMinimum: 'async' }
  assert.equal(set(store, agent, chat('mute', 1)).changed, false)
  assert.equal(set(store, agent, event('off', 1)).changed, false)
  assert.equal(set(store, agent, chat('async', 1)).changed, true)
  assert.deepEqual([store.get(D), store.get(R)], [row('sync'), row('queued')])
  assert.equal(set(store, owner, chat('mute', 2)).changed, true)
})

test('a restart and restoring the same backlog twice cannot announce old messages again', () => {
  const pending = { [C]: 3 }, held = { [C]: 3 }
  const before = settings({ [C]: row('async') }, pending, undefined, held)
  assert.deepEqual(set(before, owner, chat('sync', 1)).notice, { revision: 2, held: 3 })
  const acknowledged = { ...before.get(C)!, notice: null }
  const after = settings({ [C]: structuredClone(acknowledged) }, pending, undefined, held)
  set(after, owner, chat('mute', 2))
  const again = set(after, owner, chat('sync', 3))
  assert.deepEqual([again.notice, again.pending], [null, 3])
  set(after, owner, chat('async', 4))
  // Two messages were read, then two more arrived. The pending count alone did not change.
  held[C] = 5
  assert.deepEqual(set(after, owner, chat('sync', 5)).notice, { revision: 6, held: 2 })
  assert.equal(after.get(C)?.announced, 5)
})

test('only an unclaimed notice returns to the unread count after going quiet', () => {
  for (const status of ['unsent', 'sent', 'uncertain']) {
    for (const [held, pending] of [[3, 3], [5, 5], [5, 4], [5, 1], [5, 0]]) {
      const start = settings({ [C]: row('async') }, { [C]: 3 }, undefined, { [C]: 3 })
      const note = set(start, owner, chat('sync', 1)).notice
      assert.deepEqual(note, { revision: 2, held: 3 })
      assert.equal(set(start, owner, chat('steer', 2)).notice, null)
      const saved = structuredClone(start.get(C)!)
      // Claim and record the intent before sending, even if delivery later proves uncertain.
      if (status !== 'unsent') saved.notice = null
      const resumed = settings({ [C]: saved }, { [C]: pending }, undefined, { [C]: held })
      set(resumed, owner, chat('mute', 3))
      assert.equal(resumed.get(C)?.notice, null)
      const count = status === 'unsent' ? pending : Math.min(pending, held - 3)
      assert.deepEqual(set(resumed, owner, chat('sync', 4)).notice, count ? { revision: 5, held: count } : null)
    }
  }
})

test('cancelling an unclaimed watch notice preserves earlier claims and later reads', () => {
  const prior = { ...row('off'), announced: 2 }
  const held = { [w1]: 5 }, pending = { [w1]: 4 }
  const store = settings({ [w1]: prior, [w2]: prior }, pending, undefined, held)
  assert.equal(set(store, owner, event('queued', 1, 'w1')).notice?.held, 3)
  assert.equal(set(store, owner, event('off', 1, 'w1')).changed, false)
  assert.equal(store.get(w1)?.notice?.revision, 2)
  set(store, owner, event('off', 2, 'w1'))
  assert.equal(store.get(w1)?.announced, 2)
  held[w1] = 6
  pending[w1] = 2
  assert.equal(set(store, owner, event('immediate', 3, 'w1')).notice?.held, 2)
  assert.deepEqual(store.get(w2), prior)
})

test('a pending-only authority can replace a cancelled first notice', () => {
  const store = settings({ [C]: row('async') }, { [C]: 3 })
  assert.equal(set(store, owner, chat('sync', 1)).notice?.held, 3)
  set(store, owner, chat('async', 2))
  assert.deepEqual(set(store, owner, chat('sync', 3)).notice, { revision: 4, held: 3 })
})

test('a pending-only authority cannot infer a second batch from unread messages', () => {
  const store = settings({ [C]: row('async') }, { [C]: 3 })
  assert.equal(set(store, owner, chat('sync', 1)).notice?.held, 3)
  store.get(C)!.notice = null
  set(store, owner, chat('async', 2))
  assert.equal(set(store, owner, chat('sync', 3)).notice, null)
})

test('advancing the notice position leaves the unread queue alone, even when there is nothing to report', () => {
  for (let total = 0; total <= 5; total++) {
    const arrivals = Array.from({ length: total }, (_, index) => index + 1)
    for (let announced = 0; announced <= total; announced++) for (let read = 0; read <= total; read++) {
      const unread = arrivals.slice(read)
      const saved = { ...row('off'), announced }
      const store = settings({ [w1]: saved }, { [w1]: unread.length }, undefined, { [w1]: total })
      const reply = set(store, owner, event('queued', 1, 'w1'))
      const count = unread.filter(id => id > announced).length
      assert.equal(reply.pending, unread.length)
      assert.deepEqual(reply.notice, count > 0 ? { revision: 2, held: count } : null)
      assert.equal(store.get(w1)?.announced, total)
      assert.equal(store.get(R), undefined)
    }
  }
})

test('ambiguous, regressing or invalid hold counters never advance the revision', () => {
  for (const held of [2, 3, -1, NaN, Infinity, 3.5, Number.MAX_SAFE_INTEGER + 1, null]) {
    const saved = { ...row('async'), announced: 3 }
    const store = settings({ [C]: saved }, { [C]: held === 3 ? 4 : 2 }, undefined, { [C]: held as number })
    assert.equal(store.attempt(owner, chat('sync', 1)), 'unavailable')
    assert.deepEqual(store.get(C), saved)
  }
})

test('the owner event grant bounds self changes independently of the chat floor', () => {
  const levels = ['off', 'queued', 'immediate'] as const
  for (const locked of [false, true]) for (const limit of [undefined, ...levels]) {
    for (const requested of levels) for (const mode of levels) {
      const store = settings({ [R]: row(mode) }, {}, { locked, limit, selfMinimum: 'mute' })
      const allowed = !locked && limit !== undefined && levels.indexOf(requested) <= levels.indexOf(limit)
      assert.equal(set(store, agent, event(requested, 1)).changed, allowed && requested !== mode)
      assert.equal(store.get(R)?.mode, allowed ? requested : mode)
    }
  }
})

test('an invalid unclaimed count cannot rewind the announced position', () => {
  for (const held of [0, -1, 1.5, 4, NaN]) {
    const saved = { ...row('sync', 2, { revision: 2, held }), announced: 3 }
    const store = settings({ [C]: saved })
    assert.equal(store.attempt(owner, chat('mute', 2)), 'unavailable')
    assert.equal(store.get(C), saved)
  }
})

test('a temporary high-priority watch returns to its earlier setting alone', () => {
  const store = settings({ [R]: row('queued'), [w2]: row('off', 9) }, {}, { locked: false, limit: 'immediate' })
  const raised = set(store, agent, event('immediate', 1, 'w1'))
  assert.deepEqual([raised.effective, raised.previous, raised.notice], ['immediate', 'queued', null])
  assert.equal(set(store, agent, event('queued', raised.revision, 'w1')).changed, true)
  assert.deepEqual([store.get(w1)?.mode, store.get(R), store.get(w2)], ['queued', row('queued'), row('off', 9)])
})

test('a new watch takes the mode of its run but never its held count or notice', () => {
  const unsent = { revision: 4, held: 7 }, limit = 'immediate' as const
  const quietRun = settings({ [R]: row('off', 5) }, { [R]: 7, [w1]: 2 }, { locked: false, limit })
  const first = set(quietRun, agent, event('queued', 5, 'w1'))
  assert.deepEqual([first.pending, first.notice], [2, { revision: 6, held: 2 }])
  const loudRun = settings({ [R]: row('queued', 5, unsent) }, { [R]: 7 }, { locked: false, limit })
  const second = set(loudRun, agent, event('immediate', 5, 'w1'))
  assert.deepEqual([second.pending, second.notice, loudRun.get(w1)?.notice], [0, null, null])
  assert.deepEqual(loudRun.get(R), row('queued', 5, unsent))
})

test('a later owner lock or lower limit on the run also holds its watches', () => {
  const store = settings({ [R]: row('queued') }, {}, { locked: false, limit: 'immediate' })
  const { revision } = set(store, agent, event('off', 1, 'w1'))
  store.owned.rules = { locked: false, limit: 'queued' }
  assert.equal(set(store, agent, event('immediate', revision, 'w1')).reason, 'above owner limit')
  store.owned.rules = { locked: true, limit: 'immediate' }
  assert.equal(set(store, agent, event('immediate', revision, 'w1')).reason, 'owner lock')
  assert.deepEqual(store.get(w1), row('off', revision))
})

test('an agent stays within the owner limit for events and leaves a lock alone', () => {
  const attempt = (mode: Setting['mode'], requested: 'off' | 'queued' | 'immediate', rules: Rules, actor: Actor = agent) => {
    const { changed, reason, notice } = set(settings({ [R]: row(mode) }, { [R]: 2 }, rules), actor, event(requested, 1))
    return [changed, reason, notice?.held]
  }
  const open = { locked: false }, locked = { locked: true }
  assert.deepEqual(attempt('off', 'queued', { ...open, limit: 'queued' }), [true, 'changed', 2])
  assert.deepEqual(attempt('off', 'immediate', { ...open, limit: 'queued' }), [false, 'above owner limit', undefined])
  assert.deepEqual(attempt('queued', 'immediate', open), [false, 'self adjustment disabled', undefined])
  assert.deepEqual(attempt('immediate', 'immediate', { ...open, limit: 'queued' }), [false, 'unchanged', undefined])
  assert.deepEqual(attempt('queued', 'off', open), [false, 'self adjustment disabled', undefined])
  assert.deepEqual(attempt('queued', 'off', { ...open, limit: 'off' }), [true, 'changed', undefined])
  assert.deepEqual(attempt('queued', 'off', { ...locked, limit: 'immediate' }), [false, 'owner lock', undefined])
  assert.deepEqual(attempt('queued', 'immediate', locked, owner), [true, 'changed', undefined])
})

test('the checked value is the saved value, even when the input changes', () => {
  const store = settings({ [C]: row('sync') }, {}, { locked: true }), reads = new Map<PropertyKey, number>()
  const changing = new Proxy(chat('steer', 1), { get(target, name) {
    reads.set(name, (reads.get(name) ?? 0) + 1)
    return name === 'requested' && reads.get(name)! > 1 ? 'sync' : Reflect.get(target, name)
  } })
  assert.equal(set(store, agent, changing).reason, 'owner lock')
  assert.deepEqual(store.get(C), row('sync'))
  assert.deepEqual([...reads.values()], [1, 1, 1, 1, 1, 1])
})

test('a sibling learns nothing and an unknown setting is never created', () => {
  const store = settings({ [C]: row('sync') })
  assert.equal(store.attempt({ role: 'agent', id: 'B' }, chat('async', 1)), 'denied')
  assert.equal(store.attempt({ role: 'agent', id: 'B' }, chat('async', 1, 'missing')), 'denied')
  assert.equal(store.attempt({ role: 'guest' as 'agent', id: 'A' }, chat('async', 1)), 'denied')
  assert.equal(store.attempt(agent, chat('async', 1, 'missing')), 'unavailable')
  assert.equal(store.attempt(agent, event('off', 1, 'w1')), 'unavailable')
  assert.deepEqual([store.get(C), store.get(key('A', 'channel', 'missing')), store.get(w1)], [row('sync'), undefined, undefined])
})

test('chat modes and event attention never mix', () => {
  const store = settings({ [C]: row('sync'), [R]: row('queued') })
  for (const change of [{ ...chat('async', 1), run: 'r1' }, { ...chat('async', 1), watch: 'w1' },
    { listener: 'A', requested: 'off', expectedRevision: 1 }]) assert.equal(store.attempt(agent, change as Change), 'mixedScope')
  for (const requested of ['off', null, undefined, 'loud']) {
    assert.equal(set(store, owner, { ...chat('async', 1), requested } as unknown as Change).reason, 'unknown mode')
  }
  for (const requested of ['mute', null, undefined]) {
    assert.equal(set(store, owner, { ...event('off', 1), requested } as unknown as Change).reason, 'unknown mode')
  }
  assert.deepEqual([store.get(C), store.get(R)], [row('sync'), row('queued')])
})
