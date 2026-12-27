import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { deserialize, serialize } from 'node:v8'
import { commitNotice, type Delivery, type Notice, type NoticeState, type Receipt } from './notices.ts'
import { type Monitor, type Recovery } from './recovery.ts'
import { type Signal } from './signal.ts'

const scope = { project: 'garden', resource: 'merge queue', origin: 'watchdog', topic: 'review', streamGeneration: 'g1' }
const pool = { ...scope, code: 'authorOnly' }
const failure = (sequence: number): Signal => ({ ...pool, sequence, kind: 'failure', eventId: 'e' + sequence,
  evidenceRef: 'review-' + sequence, run: 'run-' + sequence, owner: 'maintainer', nextAction: 'find an independent reviewer' })
const recovered = (episode: string, sequence: number): Recovery => ({ ...pool, sequence, episode, kind: 'recovered',
  eventId: 'e' + sequence, evidenceRef: 'approved-' + sequence })
const empty = (): NoticeState => ({ episodes: new Map(), seen: new Map(), deployments: new Map(), notices: new Map() })

// Every transaction uses a fresh connection. The listener and destination are simulated.
function fixture(t: TestContext) {
  const directory = mkdtempSync(join(tmpdir(), 'aiur notices '))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const path = join(directory, 'incidents.sqlite')
  const initial = new DatabaseSync(path)
  initial.exec('CREATE TABLE log(data BLOB NOT NULL)')
  initial.prepare('INSERT INTO log VALUES (?)').run(serialize(empty()))
  initial.close()
  const read = (db: DatabaseSync): NoticeState => deserialize(db.prepare('SELECT data FROM log').get()!.data as Uint8Array)
  const monitor = { ...scope, authorized: true, from: 1, through: 100 }
  const disk = {
    monitor, abort: false, commits: [] as NoticeState[],
    read() {
      const db = new DatabaseSync(path, { readOnly: true })
      try { return read(db) } finally { db.close() }
    },
    transact<T>(decide: (state: NoticeState, current: Monitor) => T): T {
      const db = new DatabaseSync(path)
      try {
        db.exec('BEGIN IMMEDIATE')
        const state = read(db), result = decide(state, disk.monitor)
        db.prepare('UPDATE log SET data = ?').run(serialize(state))
        if (disk.abort) throw Error('interrupted before commit')
        db.exec('COMMIT')
        disk.commits.push(state)
        return result
      } finally {
        if (db.isTransaction) db.exec('ROLLBACK')
        db.close()
      }
    },
  }
  return disk
}

const receipt = ({ noticeKey }: Notice): Receipt => ({ noticeKey, receipt: 'accepted ' + noticeKey })
function provider() {
  const sent: Notice[] = [], lookups: Notice[] = []
  const delivery: Delivery = {
    allowed: () => true,
    async send(notice) { sent.push(notice); return receipt(notice) },
    async lookup(notice) { lookups.push(notice); return null },
  }
  return { delivery, sent, lookups }
}

async function opening(disk: ReturnType<typeof fixture>, sequence = 1) {
  const first = await commitNotice(failure(sequence), disk)
  assert.ok(typeof first === 'object' && first.status === 'saved', String(first))
  return first
}

test('commit the opening and recovery with their own notice, or roll back both', async t => {
  const disk = fixture(t), { delivery, sent } = provider()
  disk.abort = true
  await assert.rejects(commitNotice(failure(1), disk, delivery), /interrupted/)
  assert.deepEqual(disk.read(), empty())
  disk.abort = false
  const first = await opening(disk)
  const before = disk.read()
  assert.deepEqual([...before.notices.keys()], ['["garden","watchdog","review","e1"]'])
  disk.abort = true
  await assert.rejects(commitNotice(recovered(first.episode, 2), disk, delivery), /interrupted/)
  assert.deepEqual(disk.read(), before)
  assert.equal(sent.length, 0)
  disk.abort = false
  const closed = await commitNotice(recovered(first.episode, 2), disk)
  assert.ok(typeof closed === 'object' && closed.status === 'saved')
  assert.notEqual(first.noticeKey, closed.noticeKey)
  assert.deepEqual(disk.commits.map(s => [s.episodes.get(first.incident)![0].active, s.seen.size, s.notices.size]),
    [[true, 1, 1], [false, 2, 2]])
})

test('when the opening arrives out of order, wait for the missing run before saving a recovery', async t => {
  const disk = fixture(t), original = failure(1)
  Object.assign(disk.monitor, { from: 3, through: 3 })
  const first = await commitNotice({ ...original, sequence: 3 }, disk)
  assert.ok(typeof first === 'object' && first.status === 'saved')
  Object.assign(disk.monitor, { from: 1, through: 1 })
  await commitNotice(original, disk)
  const back = recovered(first.episode, 4)
  Object.assign(disk.monitor, { from: 3, through: 4 })
  assert.equal(await commitNotice(back, disk), 'gap')
  assert.equal(disk.read().notices.size, 1)

  disk.monitor.from = 1
  await commitNotice(failure(2), disk)
  await commitNotice(back, disk)
  await commitNotice(back, disk)
  const state = disk.read(), [episode] = state.episodes.get(first.incident)!
  assert.deepEqual([episode.active, [...episode.runs]], [false, ['run-1', 'run-2']])
  assert.deepEqual([...state.notices.values()].map(intent => intent.notice.kind), ['opening', 'recovery'])
})

test('a crash after provider acceptance leaves one pending recovery that only a positive lookup can finish', async t => {
  const disk = fixture(t), first = await opening(disk), { delivery, sent } = provider()
  const observed: NoticeState[] = []
  delivery.send = async notice => {
    observed.push(disk.read())
    sent.push(notice)
    disk.abort = true
    return receipt(notice)
  }
  await assert.rejects(commitNotice(recovered(first.episode, 2), disk, delivery), /interrupted/)
  const [page] = sent, { noticeKey } = page
  assert.equal(page.kind, 'recovery')
  assert.equal(observed[0].notices.get(noticeKey)?.status, 'pending')
  assert.equal(observed[0].episodes.get(first.incident)![0].active, false)
  assert.deepEqual(disk.read(), observed[0])

  disk.abort = false
  const fresh = provider()
  for (const lookup of [undefined, async () => null, async () => { throw Error('disconnected') }]) {
    const answer = await commitNotice({ noticeKey }, disk, { ...fresh.delivery, lookup })
    assert.ok(typeof answer === 'object' && answer.status === 'pending')
    assert.equal(disk.read().notices.get(noticeKey)?.status, 'pending')
  }
  fresh.delivery.lookup = async notice => { fresh.lookups.push(notice); return receipt(page) }
  const confirmed = await commitNotice({ noticeKey }, disk, fresh.delivery)
  assert.ok(typeof confirmed === 'object' && confirmed.status === 'confirmed')
  assert.equal(confirmed.receipt, receipt(page).receipt)
  assert.deepEqual(await commitNotice({ noticeKey }, disk, fresh.delivery), confirmed)
  assert.deepEqual(fresh.lookups, [page])
  assert.deepEqual([sent.length, fresh.sent.length], [1, 0])
})

test('an older recovery receipt for the same resource cannot settle a recurrence', async t => {
  const disk = fixture(t), first = await opening(disk), { delivery, sent } = provider()
  const prior = await commitNotice(recovered(first.episode, 2), disk, delivery)
  assert.ok(typeof prior === 'object' && prior.status === 'confirmed')
  const second = await opening(disk, 3)
  delivery.send = async notice => { sent.push(notice); return receipt(sent[0]) }
  const pending = await commitNotice(recovered(second.episode, 4), disk, delivery)
  assert.ok(typeof pending === 'object' && pending.status === 'pending')
  const { noticeKey } = pending
  assert.notEqual(noticeKey, prior.noticeKey)
  for (const wrong of [receipt(sent[0]), receipt({ ...sent[1], noticeKey: second.noticeKey }),
    { noticeKey, receipt: ' ' }, { noticeKey, receipt: '\ud800' }]) {
    const again = await commitNotice({ noticeKey }, disk, { ...delivery, lookup: async () => wrong })
    assert.deepEqual(again, pending)
  }
  const confirmed = await commitNotice({ noticeKey }, disk, { ...delivery, lookup: async notice => receipt(notice) })
  assert.ok(typeof confirmed === 'object' && confirmed.status === 'confirmed')
  assert.deepEqual(sent.map(page => page.episode), [first.episode, second.episode])
  assert.equal(disk.read().notices.size, 4)
})

test('two senders race on one opening. A negative lookup cannot permit another call', async t => {
  const disk = fixture(t), { noticeKey } = await opening(disk), { delivery, sent, lookups } = provider()
  const reply = Promise.withResolvers<Receipt>()
  delivery.send = async notice => { sent.push(notice); return reply.promise }
  const calling = commitNotice({ noticeKey }, disk, delivery)
  const second = await commitNotice({ noticeKey }, disk, delivery)
  assert.ok(typeof second === 'object' && second.status === 'pending')
  assert.deepEqual([sent.length, lookups.length], [1, 1])
  const accepted = await commitNotice({ noticeKey }, disk, { ...delivery, lookup: async notice => receipt(notice) })
  reply.resolve({ noticeKey, receipt: 'delayed reply' })
  assert.deepEqual(await calling, accepted)
  assert.equal(disk.read().notices.get(noticeKey)?.receipt, receipt(sent[0]).receipt)
  assert.equal(sent.length, 1)
})

test('thirty observations of one protected head and a replay leave one opening across restart', async t => {
  const disk = fixture(t), { delivery, sent, lookups } = provider()
  delivery.send = async notice => { sent.push(notice); throw Error('reply lost') }
  const first = await commitNotice(failure(1), disk, delivery)
  assert.ok(typeof first === 'object' && first.status === 'pending')
  for (let i = 2; i <= 30; i++) {
    const more = await commitNotice(failure(i), disk, delivery)
    assert.ok(typeof more === 'object' && more.status === 'noNotice')
    assert.equal(more.noticeKey, null)
  }
  const replay = await commitNotice(failure(1), disk, delivery)
  assert.ok(typeof replay === 'object' && replay.status === 'noNotice' && replay.duplicate)
  assert.equal(await commitNotice({ ...failure(1), evidenceRef: 'changed' }, disk, delivery), 'conflict')
  const episode = disk.read().episodes.get(first.incident)![0]
  assert.deepEqual([episode.active, episode.runs.size, episode.nextAction], [true, 30, 'find an independent reviewer'])
  const restart = provider()
  restart.delivery.lookup = async notice => receipt(notice)
  const settled = await commitNotice({ noticeKey: first.noticeKey }, disk, restart.delivery)
  assert.ok(typeof settled === 'object' && settled.status === 'confirmed')
  assert.deepEqual([disk.read().notices.size, sent.length, lookups.length, restart.sent.length], [1, 1, 0, 0])
})

test('check observer and sender permissions separately. Revocation after claiming stops the actual page', async t => {
  const disk = fixture(t), { delivery, sent } = provider()
  disk.monitor.authorized = false
  assert.equal(await commitNotice(failure(1), disk, delivery), 'denied')
  disk.monitor.authorized = true
  assert.equal(await commitNotice({ ...failure(1), project: 'other' }, disk, delivery), 'denied')
  assert.deepEqual(disk.read(), empty())
  const { episode, noticeKey } = await opening(disk)
  disk.monitor.authorized = false
  assert.equal(await commitNotice(recovered(episode, 2), disk, delivery), 'denied')
  assert.equal(await commitNotice({ noticeKey }, disk, { ...delivery, allowed: () => false }), 'denied')
  assert.equal(disk.read().notices.get(noticeKey)?.status, 'saved')
  delivery.allowed = () => disk.read().notices.get(noticeKey)?.status === 'saved'
  assert.equal(await commitNotice({ noticeKey }, disk, delivery), 'denied')
  assert.equal(sent.length, 0)
  assert.equal(disk.read().notices.get(noticeKey)?.status, 'saved')
  delivery.allowed = () => true
  const retry = await commitNotice({ noticeKey }, disk, delivery)
  assert.ok(typeof retry === 'object' && retry.status === 'confirmed')
  assert.equal(sent.length, 1)
})

test('a denied lookup cannot release a pending send for another attempt', async t => {
  const disk = fixture(t), { delivery, sent } = provider()
  const { noticeKey } = await opening(disk)
  delivery.send = async notice => { sent.push(notice); return null }
  await commitNotice({ noticeKey }, disk, delivery)
  let allowed = true
  assert.equal(await commitNotice({ noticeKey }, disk, { ...delivery,
    allowed() { const prior = allowed; allowed = false; return prior } }), 'denied')
  assert.equal(disk.read().notices.get(noticeKey)?.status, 'pending')
  await commitNotice({ noticeKey }, disk, delivery)
  assert.equal(sent.length, 1)
})

test('replayed observations, deployments and independent checks never add a notice', async t => {
  const disk = fixture(t), { delivery, sent } = provider()
  const { episode } = await opening(disk), back = recovered(episode, 2)
  const closed = await commitNotice(back, disk, delivery)
  assert.ok(typeof closed === 'object' && closed.status === 'confirmed')
  const deployment: Recovery = { ...pool, episode, kind: 'deployed', revision: 'v2',
    sequence: 3, eventId: 'deployment', evidenceRef: 'loaded' }
  const checked: Recovery = { ...deployment, kind: 'fix-verified', sequence: 4, eventId: 'check', evidenceRef: 'healthy' }
  for (const event of [back, deployment, checked, checked, failure(1)]) {
    const result = await commitNotice(event, disk, delivery)
    assert.ok(typeof result === 'object' && result.status === 'noNotice')
  }
  assert.equal(await commitNotice({ noticeKey: 'unknown' }, disk, delivery), 'unknownNotice')
  assert.equal(await commitNotice({ ...back, noticeKey: closed.noticeKey }, disk, delivery), 'invalidSignal')
  const saved = disk.read()
  assert.deepEqual([saved.notices.size, saved.episodes.get(closed.incident)![0].verification?.revision, sent.length], [2, 'v2', 1])
})

test('bounded: both transitions, four send outcomes and four receipt lookup outcomes', async t => {
  const outcomes = ['accepted', 'lost', 'unavailable', 'other'] as const
  function respond(outcome: typeof outcomes[number], notice: Notice) {
    if (outcome === 'unavailable') throw Error('no reply')
    if (outcome === 'lost') return null
    return outcome === 'accepted' ? receipt(notice) : { noticeKey: 'other', receipt: 'other page' }
  }
  let checked = 0, pending = 0
  for (const recovery of [false, true]) for (const reply of outcomes) for (const found of outcomes) {
    const disk = fixture(t), { delivery, sent, lookups } = provider()
    const event = recovery ? recovered((await opening(disk)).episode, 2) : failure(1)
    delivery.send = async notice => { sent.push(notice); return respond(reply, notice) }
    delivery.lookup = async notice => { lookups.push(notice); return respond(found, notice) }
    const first = await commitNotice(event, disk, delivery)
    assert.ok(typeof first === 'object' && first.noticeKey)
    assert.equal(first.status, reply === 'accepted' ? 'confirmed' : 'pending')
    const again = await commitNotice({ noticeKey: first.noticeKey }, disk, delivery)
    const confirmed = reply === 'accepted' || found === 'accepted'
    assert.ok(typeof again === 'object' && again.status === (confirmed ? 'confirmed' : 'pending'))
    assert.deepEqual([sent.length, lookups.length], [1, reply === 'accepted' ? 0 : 1])
    assert.equal(disk.read().notices.get(first.noticeKey)!.receipt, confirmed ? receipt(sent[0]).receipt : null)
    checked++
    if (!confirmed) pending++
  }
  assert.deepEqual([checked, pending], [32, 18])
})
