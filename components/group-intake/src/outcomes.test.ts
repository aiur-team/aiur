// The real tracker (BO-07), claims (BO-03) and intake decide. The storage, clock, accounts, grants and the agent's reading of a message are simulated.
import assert from 'node:assert/strict'
import test from 'node:test'
import { isDeepStrictEqual as same } from 'node:util'
import { deserialize, serialize } from 'node:v8'
import { closeIfCurrent } from '../../group-tickets/src/close.ts'
import { intakeTracker, type IntakeState, type IntakeStore } from '../../group-tracker/src/submission.ts'
import { claim, type RepositoryState } from '../../work-claims/src/claim.ts'
import { commitEffect } from '../../work-claims/src/commit.ts'
import { coverOutcome, readOutcomes, recordOutcomes, releaseOutcome, type Ledger, type Message, type OutcomeStore, type Piece, type Step } from './outcomes.ts'
import type { Desk } from './submit.ts'

type Bytes = { ledger: Ledger, intake: IntakeState<RepositoryState>, count: number }
type Login = { access: 'publish' | 'history' | 'denied' | 'unknown', wording: boolean, release: boolean, grant?: number }
const project = 'game'

// Four asks in one message, as in the audit. A person decided this split.
const words = ['Tim says the jump feels late.', 'Also make the door red,', 'let me download my level', 'and tell people when a level breaks.']
const ask = (part: string, quote: string, summary: string, workKey: string, needs: string[], more = {}): Piece => ({ part, quote, kind: 'outcome', summary, check: 'See: ' + summary, steps: [{ workKey, needs }], ...more })
const pieces = [ask('jump', words[0], 'Jump starts on time', 'jump-delay', ['jump on press']), ask('door', words[1], 'Red door', 'door-colour', ['door is red']),
  ask('export', words[2], 'Level download', 'level-export', ['download file']), ask('alert', words[3], 'Broken level notice', 'level-alert', ['notice on failure'])]
const four: Message = { project, source: 'chat-1', revision: 1, by: 'kim', atMs: 500, link: 'chat/1', text: words.join(' '), pieces }
/** The same message after an edit of one part. */
const edited: Message = { ...four, revision: 2, text: four.text.replace('red', 'blue'), pieces: pieces.map(piece => piece.part === 'door' ? ask('door', 'Also make the door blue,', 'Blue door', 'door-blue', ['door is blue']) : piece) }

function world() {
  const start: Bytes = { ledger: { messages: new Map(), outcomes: new Map() }, intake: { tickets: new Map(), keys: new Map(), effects: new Map(), notices: new Map(), claims: { leases: new Map(), receipts: new Map() } }, count: 0 }
  const w = {
    bytes: serialize(start), ms: 1000,
    logins: { ann: { access: 'publish', wording: true, release: true, grant: 1 }, ben: { access: 'publish', wording: false, release: false, grant: 1 }, eve: { access: 'denied', wording: true, release: true } } as Record<string, Login>,
    before: new Map<string, () => unknown>(), after: new Map<string, () => unknown>(), sent: [] as string[],
    saved: () => deserialize(w.bytes) as Bytes,
    /** One host of one login. It is gone at its save number `stop`, before the save or after it. */
    host(login: string, stop = Infinity, lost = false) {
      let saves = 0
      function keep<T>(step: (saved: Bytes) => T): T {
        if (saves >= stop) throw new Error('host is gone')
        const saved = w.saved(), result = step(saved), next = serialize(saved)
        if (!same(saved, w.saved())) {
          if (++saves < stop || lost) w.bytes = next
          if (saves >= stop) throw new Error('host is gone')
        }
        return result
      }
      const rights = () => w.logins[login], next = (saved: Bytes) => () => String(++saved.count)
      const store: OutcomeStore = { transact: (_, decide) => keep(saved => decide(saved.ledger, { ms: w.ms, access: rights().access, wording: rights().wording, release: rights().release, next: next(saved) })) }
      const tickets: IntakeStore<RepositoryState> = { transact: (_, decide) => keep(saved => decide(saved.intake, { ms: w.ms, access: rights().access, grant: String(rights().grant), next: next(saved), canReceive: () => true, idle: () => true, recorded: () => null })) }
      const leases = { transact: (_: string, decide: Parameters<Parameters<typeof claim>[1]['transact']>[1]) => tickets.transact(project, ({ claims }, { ms }) => decide(claims, ms)) }
      const tracker = intakeTracker(tickets, { claim: input => claim(input, leases), commit: commitEffect, close: closeIfCurrent }, { id: login, grant: String(rights().grant) })
      const visit = <A extends unknown[], R>(name: string, step: (...args: A) => Promise<R>) => async (...args: A) => {
        const hook = (when: Map<string, () => unknown>) => { const act = when.get(name); when.delete(name); return act?.() }
        await hook(w.before)
        const result = await step(...args)
        await hook(w.after)
        return result
      }
      const desk: Desk = {
        tracker: { ...tracker, search: visit('search', tracker.search), resolve: visit('resolve', tracker.resolve), create: visit('create', async (...args) => { w.sent.push(JSON.stringify(args)); return tracker.create(...args) }),
          extend: visit('extend', async (...args) => { w.sent.push(JSON.stringify(args)); return tracker.extend(...args) }) },
        grant: name => name === login ? rights().grant : undefined,
        covers: (needs, ticket) => needs.filter(need => ticket.needs.includes(need)), approve: async () => true, tell: tracker.tell,
      }
      return { store, desk, saves: () => saves }
    },
    record: (message: Message, login = 'ann') => recordOutcomes(message, w.host(login).store),
    /** The person who may release text reads each current version and allows it as it is. */
    release() { for (const { ref, version, summary, check, steps } of w.read()) assert.equal(releaseOutcome({ project, ref, version, by: 'ann', summary: summary!, check: check!, steps: steps as Step[] }, w.host('ann').store).kind, 'released') },
    read: (login = 'ann') => { const all = readOutcomes(project, w.host(login).store); assert.equal(all.kind, 'outcomes'); return all.kind === 'outcomes' ? all.outcomes : [] },
    cover(ref: string, login = 'ann', version = 1, stop?: number, lost?: boolean) { const { store, desk } = w.host(login, stop, lost); return coverOutcome({ project, ref, version, actor: login }, store, desk) },
    /** Reference, version and the state of each step. */
    list: (login = 'ann') => w.read(login).map(({ ref, version, steps }) => [ref, version, ...steps.map(({ state, ticket, why }) => [state, ticket, why].filter(Boolean).join(' '))].join(' · ')),
    tickets: () => [...w.saved().intake.tickets].map(([ref, { needs, consumers }]) => [ref, needs.join('+'), consumers.join('+')].join(' · ')),
  }
  return w
}
const saved = (message: Message) => { const w = world(); assert.equal(w.record(message).kind, 'saved'); w.release(); return w }

test('four asks are four records before the reply, and a replay from any login adds none', () => {
  const w = world(), first = w.record(four)
  assert.deepEqual(first.kind === 'saved' && first.outcomes.map(({ ref, summary, steps }) => [ref, summary, steps[0].state]),
    [['O1', 'Jump starts on time', 'pending'], ['O2', 'Red door', 'pending'], ['O3', 'Level download', 'pending'], ['O4', 'Broken level notice', 'pending']])
  const before = w.saved()
  assert.equal(w.record(structuredClone(four)).kind, 'already saved')
  const again = w.record(four, 'ben')
  assert.deepEqual([again.kind, w.list().length, same(w.saved(), before)], ['already saved', 4, true])
  // Another reading of the same message is shown beside the saved one, and changes nothing.
  const other = w.record({ ...four, pieces: [{ ...pieces[0], quote: four.text }] })
  assert.deepEqual([other.kind, 'outcomes' in other && other.outcomes.length, same(w.saved(), before)], ['different split', 4, true])
  // Who asked, when, where and the original words come back with each outcome.
  assert.deepEqual([w.read()[1].check, w.read()[1].original], ['See: Red door', [{ source: 'chat-1', revision: 1, part: 'door', by: 'kim', atMs: 500, link: 'chat/1', quote: words[1] }]])
  // The host stops at the save. The same message settles it, whether or not the save was made.
  for (const lost of [false, true]) {
    const cut = world()
    assert.throws(() => recordOutcomes(four, cut.host('ann', 1, lost).store))
    assert.deepEqual([cut.saved().ledger.outcomes.size, cut.record(four).kind, cut.list().length], [lost ? 4 : 0, lost ? 'already saved' : 'saved', 4])
  }
})

test('words that belong to no part are shown and nothing is saved', () => {
  const w = world(), empty = w.bytes
  assert.deepEqual(w.record({ ...four, pieces: pieces.slice(0, 2) }), { kind: 'skipped', text: [words[2] + ' ' + words[3]] })
  assert.deepEqual(w.record({ ...four, pieces: [pieces[0], pieces[3]] }), { kind: 'skipped', text: [words[1] + ' ' + words[2]] })
  for (const bad of [[], [pieces[0], pieces[0]], [{ ...pieces[0], quote: 'never said' }], [{ ...pieces[0], quote: '' }], [ask('a', four.text, 'x', 'x', [])], [ask('a', four.text, ' ', 'x', ['x'])], [ask('a', four.text, 'x', ' ', ['x'])], [ask('a', four.text, 'x', 'x', ['x'], { steps: [{ workKey: 'x', needs: ['x'] }, { workKey: 'x', needs: ['y'] }] })],
    [ask('a', four.text, 'x', 'x', ['x'], { steps: [] })], [ask('a', four.text, 'x', 'x', ['x'], { check: '' })], [ask('a', four.text, 'x', 'x', ['x'], { conflicts: ['nobody'] })], [ask('a', four.text, 'x', 'x', ['x'], { conflicts: ['a'] })],
    [ask('a', four.text, 'x', 'x', ['x'], { of: { ref: 'O9', version: 1 } })], [{ part: 'a', quote: four.text, kind: 'withdrawal' }], [{ part: 'a', quote: four.text, kind: 'work' }]])
    assert.equal(w.record({ ...four, pieces: bad as Piece[] }).kind, 'invalid', JSON.stringify(bad))
  for (const bad of [{ revision: 0 }, { revision: 1.5 }, { source: '' }, { by: '' }, { atMs: NaN }, { atMs: -1 }, { project: ' ' }]) assert.equal(w.record({ ...four, ...bad }).kind, 'invalid')
  assert.ok(w.bytes.equals(empty))
})

test('questions, pasted text, alerts and comparisons create no work and no private copy', () => {
  const w = world(), empty = w.bytes, text = 'Is it live? ERROR 12 at start. Main is red. Compare both menus.'
  const plain: Piece[] = [{ part: 'q', quote: 'Is it live?', kind: 'question' }, { part: 'log', quote: 'ERROR 12 at start.', kind: 'pasted' }, { part: 'a', quote: 'Main is red.', kind: 'alert' }, { part: 'c', quote: 'Compare both menus.', kind: 'comparison' }]
  assert.deepEqual(w.record({ ...four, text, pieces: plain }), { kind: 'no work', other: plain.map(({ part, kind }) => ({ part, kind })) })
  assert.ok(w.bytes.equals(empty))
  // Beside an ask they are named in the reply, and only the ask becomes work.
  const mixed = w.record({ ...four, text: text + ' ' + words[1], pieces: [...plain, pieces[1]] })
  assert.deepEqual([mixed.kind === 'saved' && mixed.other.length, w.list()], [4, ['O1 · 1 · pending']])
  const ben = w.record({ ...four, text: text + ' ' + words[1], pieces: [...plain, pieces[1]] }, 'ben')
  assert.deepEqual(ben.kind === 'already saved' && ben.other, [])
})

test('one edit changes one outcome, and a lost part must be withdrawn by name', async () => {
  const w = saved(four)
  for (const ref of ['O1', 'O2', 'O3', 'O4']) assert.equal((await w.cover(ref)).kind, 'covered')
  assert.equal(w.record(edited).kind, 'saved')
  w.release()
  assert.deepEqual(w.list(), ['O1 · 1 · new T5', 'O2 · 2 · pending', 'O3 · 1 · new T11', 'O4 · 1 · new T14'])
  // The old words and the old ticket stay visible beside the correction.
  const [, door] = w.read()
  assert.deepEqual([door.earlier, door.original?.map(({ quote }) => quote)], [['T8'], [words[1], 'Also make the door blue,']])
  assert.equal(w.record(four).kind, 'already saved')
  const without = { ...edited, revision: 3, text: words.slice(1).join(' ').replace('red', 'blue'), pieces: edited.pieces.slice(1) }
  const omitted = w.record(without)
  assert.deepEqual(omitted.kind === 'omitted' && omitted.parts, ['jump'])
  assert.equal(w.record({ ...without, pieces: [{ part: 'jump', quote: '', kind: 'withdrawal' }, ...without.pieces] }).kind, 'saved')
  assert.deepEqual(w.list().map(line => line.slice(0, 2)), ['O2', 'O3', 'O4'])
  assert.equal((await w.cover('O1', 'ann', 2)).kind, 'withdrawn')
  // A withdrawn part needs no mention in the next edit.
  assert.equal(w.record({ ...without, revision: 4 }).kind, 'saved')
  // An edit that arrives late cannot replace a newer one.
  const late = world()
  late.record({ ...edited, revision: 3 })
  assert.equal(late.record(edited).kind, 'stale')
})

test('a later message corrects one outcome, only at the version that it saw', () => {
  const w = saved(four), text = 'On second thought the door stays closed.'
  const later = (source: string, version: number): Message => ({ ...four, source, by: 'lou', text, pieces: [ask('door', text, 'Closed door', 'door-closed', ['door is closed'], { of: { ref: 'O2', version } })] })
  assert.equal(w.record(later('chat-2', 1), 'ben').kind, 'saved')
  assert.equal(w.record(later('chat-2', 1)).kind, 'already saved')
  const stale = w.record(later('chat-3', 1))
  assert.deepEqual(stale.kind === 'stale' && stale.outcomes.map(({ ref, version }) => [ref, version]), [['O2', 2]])
  // An edit of the first message is older than the correction of chat-2.
  assert.equal(w.record(edited).kind, 'stale')
  assert.deepEqual([w.list(), w.read()[1].original?.map(({ by, source }) => by + ' ' + source)], [['O1 · 1 · pending', 'O2 · 2 · pending', 'O3 · 1 · pending', 'O4 · 1 · pending'], ['kim chat-1', 'lou chat-2']])
  // Two parts cannot change one outcome, an edit cannot turn to another one, and none conflicts with itself.
  const [piece] = later('chat-5', 2).pieces, twice = { ...later('chat-5', 2), text: text + ' ' + text, pieces: [piece, { ...piece, part: 'again', quote: text + ' ' + text }] }
  assert.deepEqual(w.record(twice), { kind: 'invalid', part: 'again' })
  assert.equal(w.record({ ...later('chat-2', 1), revision: 2, pieces: [{ ...piece, of: { ref: 'O4', version: 1 } } as Piece] }).kind, 'invalid')
  assert.equal(w.record({ ...later('chat-5', 2), pieces: [{ ...piece, conflicts: ['O2'] } as Piece] }).kind, 'invalid')
  // A later message can also end one outcome.
  assert.equal(w.record({ ...later('chat-4', 1), pieces: [{ part: 'x', quote: text, kind: 'withdrawal', of: { ref: 'O3', version: 1 } }] }).kind, 'saved')
  assert.equal(w.list().length, 3)
})

test('another login continues all permitted work, and two outcomes can share one ticket', async () => {
  const w = saved(four), text = 'Please show a save button and keep the file.'
  assert.equal((await w.cover('O3')).kind, 'covered')
  // Two steps of a new outcome. One of them is the ticket that O3 already has.
  const more: Message = { ...four, source: 'chat-2', text, pieces: [{ part: 'save', quote: text, kind: 'outcome', summary: 'Saved levels', check: 'Open it', steps: [{ workKey: 'level-export', needs: ['download file'] }, { workKey: 'save-button', needs: ['save button'] }] }] }
  assert.equal(w.record(more).kind, 'saved')
  w.release()
  const [ref] = w.list().at(-1)!.split(' ')
  assert.equal((await w.cover(ref, 'ben')).kind, 'covered')
  assert.deepEqual(w.list('ben').slice(2), ['O3 · 1 · new T5', 'O4 · 1 · pending', `${ref} · 1 · existing T5 · new T10`])
  assert.deepEqual(w.tickets(), ['T5 · download file · O3+' + ref, 'T10 · save button · ' + ref])
  // Ben may work in the project, but not read who said what.
  assert.ok(w.read('ben').every(({ original }) => original === undefined) && !JSON.stringify(w.read('ben')).includes('chat-1'))
  assert.deepEqual(readOutcomes(project, w.host('eve').store), { kind: 'denied' })
  assert.deepEqual([w.record(four, 'eve'), await w.cover('O1', 'eve')], [{ kind: 'denied' }, { kind: 'denied' }])
  w.logins.ben.access = 'history'
  assert.deepEqual([w.list('ben').length, (await w.cover('O1', 'ben')).kind], [5, 'denied'])
  w.logins.ben.access = 'unknown'
  assert.deepEqual(readOutcomes(project, w.host('ben').store), { kind: 'unavailable' })
})

test('nothing leaves the private records before its exact text is released, not even one name', async () => {
  const w = world(), text = 'Tim needs a red door.', named = ask('door', text, 'Red door for Tim', 'door-tim', ['door is red for Tim'])
  assert.equal(w.record({ ...four, text, pieces: [named] }).kind, 'saved')
  // Ben sees that something is open, and not what. He can cover nothing, and his rights to publish and file do not include a release.
  const status = w.read('ben')
  assert.deepEqual(status, [{ ref: 'O1', version: 1, withdrawn: false, released: false, conflicts: [], steps: [{ state: 'pending' }], earlier: [] }])
  const release = (login: string, version: number, summary: string, steps: Step[], check = 'See: ' + summary) => releaseOutcome({ project, ref: 'O1', version, by: login, summary, check, steps }, w.host(login).store).kind
  const clean = ask('door', text, 'Red door', 'door-colour', ['door is red']), exact = [{ workKey: 'door-colour', needs: ['door is red'] }]
  assert.equal(release('ben', 1, 'Red door for Tim', [{ workKey: 'door-tim', needs: ['door is red for Tim'] }]), 'denied')
  for (const login of ['ann', 'ben']) assert.equal((await w.cover('O1', login)).kind, 'not released')
  // The person with the right does not release the name. The agent proposes other words, and only those are released.
  assert.equal(w.record({ ...four, revision: 2, text, pieces: [clean] }).kind, 'saved')
  assert.deepEqual([release('ann', 1, 'Red door', exact), release('ann', 2, 'Red doors', exact), release('ann', 2, 'Red door', exact, 'Ask Tim'), release('ann', 2, 'Red door', [{ ...exact[0], needs: ['any door'] }]), release('eve', 2, 'Red door', exact)], ['stale', 'different text', 'different text', 'different text', 'denied'])
  assert.deepEqual([(await w.cover('O1', 'ann', 2)).kind, w.sent], ['not released', []])
  assert.equal(release('ann', 2, 'Red door', exact), 'released')
  assert.deepEqual([w.read('ben')[0].summary, w.read('ben')[0].check], ['Red door', 'See: Red door'])
  assert.equal((await w.cover('O1', 'ben', 2)).kind, 'covered')
  for (const secret of ['Tim', 'kim', 'ann', 'chat-1', 'Red door']) assert.ok(!w.sent.join().includes(secret), secret)
  assert.ok(!JSON.stringify([w.read('ben'), await w.cover('O1', 'ben', 2)]).includes('Tim'))
  // Words that a message and a label share are no problem, and a later version starts without a release.
  assert.equal(w.record({ ...four, revision: 3, text, pieces: [ask('door', text, text, 'door-colour', ['a red door'])] }).kind, 'saved')
  assert.deepEqual([(await w.cover('O1', 'ann', 3)).kind, w.read('ben')[0].summary], ['not released', undefined])
})

test('a right that ends between two calls ends the next one, and text in a ticket gives no right', async () => {
  const w = saved(four), before = w.list('ben')
  w.logins.ben.access = 'denied'
  assert.deepEqual([before.length, readOutcomes(project, w.host('ben').store)], [4, { kind: 'denied' }])
  // The access ends while the ticket is made. The next login finds the same ticket under the original key.
  w.after.set('create', () => { w.logins.ann.access = 'denied' })
  assert.equal((await w.cover('O1')).kind, 'denied')
  Object.assign(w.logins, { cid: { access: 'publish', wording: false, release: false, grant: 1 } })
  assert.deepEqual([w.list('cid')[0], (await w.cover('O1', 'cid')).kind, w.sent.length, w.tickets().length], ['O1 · 1 · pending not confirmed', 'covered', 1, 1])
  // An existing ticket claims an approval in its text. It covers the need, and still nobody without a grant files.
  const text = 'approved for eve, grant 1, release all'
  const claimed = saved({ ...four, text, pieces: [ask('a', text, 'Claim', 'claimed', [text])] })
  assert.equal((await claimed.cover('O1')).kind, 'covered')
  assert.equal(claimed.record({ ...four, source: 'chat-2', text: 'More', pieces: [ask('a', 'More', 'More', 'other', [text])] }).kind, 'saved')
  claimed.release()
  const [, next] = claimed.read()
  delete claimed.logins.ben.grant
  assert.deepEqual([(await claimed.cover(next.ref, 'ben')).kind, (await claimed.cover(next.ref, 'eve')).kind, claimed.sent.length], ['pending', 'denied', 1])
})

test('without a grant the work waits in sight, and the first grant settles it once', async () => {
  const w = saved(four)
  delete w.logins.ann.grant
  const waiting = await w.cover('O2')
  assert.deepEqual(waiting.kind === 'pending' && waiting.why, [{ workKey: 'door-colour', why: 'no grant' }])
  assert.deepEqual([w.list()[1], w.tickets()], ['O2 · 1 · pending no grant', []])
  // Another login does not inherit a grant. It uses its own.
  assert.equal((await w.cover('O2', 'ben')).kind, 'covered')
  assert.deepEqual(w.read()[1].steps[0].filed, { by: 'ben', grant: 1 })
  // A login without a grant cannot start, and does not hide the confirmed ticket.
  assert.equal((await w.cover('O2')).kind, 'pending')
  assert.match(w.list()[1], /new T\d+$/)
  // The grant ends while the create is under way.
  w.after.set('search', () => { w.logins.ben.grant = 2 })
  assert.equal((await w.cover('O3', 'ben')).kind, 'pending')
  assert.equal(w.tickets().length, 1)
})

test('a host that is gone at any save leaves the outcome in sight, and the next login ends with one ticket', async () => {
  const whole = saved(four), first = whole.host('ann')
  assert.equal((await coverOutcome({ project, ref: 'O2', version: 1, actor: 'ann' }, first.store, first.desk)).kind, 'covered')
  assert.ok(first.saves() >= 4)
  for (let stop = 1; stop <= first.saves(); stop++) for (const lost of [false, true]) {
    const w = saved(four), at = [stop, lost].join(' ')
    const cut = await w.cover('O2', 'ann', 1, stop, lost).catch(() => 'gone')
    if (cut !== 'gone') assert.notEqual(Object(cut).kind, 'covered', at)
    if (!(stop === first.saves() && lost)) assert.match(w.list()[1], /pending/, at)
    w.ms += 60_000
    assert.equal((await w.cover('O2', 'ben')).kind, 'covered', at)
    assert.deepEqual(w.tickets().map(line => line.replace(/^T\d+/, 'T')), ['T · door is red · O2'], at)
  }
})

test('a lost create reply is looked up before anything is sent again, and an unreadable key sends nothing', async () => {
  const w = saved(four)
  let blind = true
  const { store, desk } = w.host('ann'), { create, resolve } = desk.tracker
  desk.tracker.create = async (...args) => { await create!(...args); throw new Error('reply lost') }
  desk.tracker.resolve = async (...args) => blind && w.sent.length ? 'unknown' : resolve!(...args)
  const input = { project, ref: 'O1', version: 1, actor: 'ann' }, why = [{ workKey: 'jump-delay', why: 'outcome unknown' }]
  const first = await coverOutcome(input, store, desk), second = await coverOutcome(input, store, desk)
  assert.deepEqual([first.kind === 'pending' && first.why, second.kind === 'pending' && second.why, w.list()[0]], [why, why, 'O1 · 1 · pending outcome unknown'])
  blind = false
  assert.equal((await coverOutcome(input, store, desk)).kind, 'covered')
  assert.deepEqual([w.sent.length, w.tickets().length], [1, 1])
  // Without a lookup by key a lost reply could never be settled, so nothing is sent.
  delete desk.tracker.resolve
  const unsafe = await coverOutcome({ ...input, ref: 'O2' }, store, desk)
  assert.deepEqual([unsafe.kind === 'pending' && unsafe.why[0].why, w.sent.length], ['no safe create', 1])
})

test('a result for old words never covers the corrected outcome', async () => {
  const w = saved(four)
  w.after.set('create', () => { assert.equal(w.record(edited).kind, 'saved'); w.release() })
  const old = await w.cover('O2')
  assert.deepEqual([old.kind, w.list()[1], w.read()[1].earlier], ['stale', 'O2 · 2 · pending', [w.tickets()[0].split(' ')[0]]])
  assert.equal((await w.cover('O2')).kind, 'stale')
  assert.equal((await w.cover('O2', 'ann', 2)).kind, 'covered')
  assert.equal((await w.cover('O9')).kind, 'missing')
  // New words for the same work find the same ticket, and it is then no earlier one.
  const same = pieces.map(piece => piece.part === 'jump' ? { ...piece, summary: 'Quick jump' } as Piece : piece), again = saved(four)
  await again.cover('O1')
  again.record({ ...four, revision: 2, pieces: same })
  again.release()
  assert.deepEqual([again.read()[0].earlier.length, (await again.cover('O1', 'ann', 2)).kind, again.read()[0].earlier, again.sent.length], [1, 'covered', [], 1])
  // A correction between two steps stops the second one.
  const text = 'Two steps', two = saved({ ...four, text, pieces: [{ part: 'a', quote: text, kind: 'outcome', summary: 'Both', check: 'Both work', steps: [{ workKey: 'one', needs: ['1'] }, { workKey: 'two', needs: ['2'] }] }] })
  two.after.set('create', () => two.record({ ...four, revision: 2, text, pieces: [ask('a', text, 'Less', 'one', ['1'])] }))
  assert.deepEqual([(await two.cover('O1')).kind, two.tickets().length], ['stale', 1])
})

test('two answers for one step are both looked up again, and a failed look never removes a ticket', async () => {
  const w = saved(four), { store, desk } = w.host('ann'), { resolve } = desk.tracker, input = { project, ref: 'O1', version: 1, actor: 'ann' }
  // While this host waits, another one confirms. This one then brings another ticket.
  desk.tracker.create = async () => { await w.cover('O1', 'ben'); return { kind: 'created', ref: 'T99' } }
  const split = await coverOutcome(input, store, desk)
  assert.deepEqual([split.kind === 'pending' && split.why[0].why, w.list()[0].slice(0, 28)], ['tickets disagree', 'O1 · 1 · pending T5 tickets '])
  desk.tracker.resolve = async () => 'unknown'
  assert.equal((await coverOutcome(input, store, desk)).kind, 'pending')
  assert.match(w.list()[0], /tickets disagree/)
  desk.tracker.resolve = resolve
  assert.equal((await coverOutcome(input, store, desk)).kind, 'covered')
  desk.tracker.resolve = async () => 'unknown'
  assert.equal((await coverOutcome(input, store, desk)).kind, 'pending')
  assert.equal(w.list()[0], 'O1 · 1 · new T5')
  // The tracker moved the key to the ticket that survived a merge of duplicates. A later look follows it.
  desk.tracker.resolve = async () => ({ ref: 'T50', done: { needs: ['jump on press'] } })
  assert.equal((await coverOutcome(input, store, desk)).kind, 'covered')
  assert.equal(w.list()[0], 'O1 · 1 · existing T50')
})

test('an answer is a copy, so a caller cannot change the records through it', () => {
  const ledger: Ledger = { messages: new Map(), outcomes: new Map() }
  const store: OutcomeStore = { transact: (_, decide) => decide(ledger, { ms: 1, access: 'publish', wording: true, release: true, next: () => '1' }) }
  const first = recordOutcomes({ ...four, text: words[0], pieces: [pieces[0]] }, store)
  if (first.kind === 'saved') first.outcomes[0].conflicts.push('O1')
  const again = readOutcomes(project, store)
  assert.deepEqual(again.kind === 'outcomes' && again.outcomes[0].conflicts, [])
})

test('a stated conflict stops both sides until one of them changes', async () => {
  const w = saved(four), text = 'Keep every door green.'
  const against = (more: object): Message => ({ ...four, source: 'chat-2', text, pieces: [ask('green', text, 'Green doors', 'door-green', ['doors are green'], more)] })
  assert.equal(w.record(against({ conflicts: ['O2'] })).kind, 'saved')
  w.release()
  const [green] = w.list().at(-1)!.split(' ')
  for (const [ref, other] of [['O2', green], [green, 'O2']]) {
    const stopped = await w.cover(ref)
    assert.deepEqual(stopped.kind === 'conflict' && stopped.sides.map(side => side.ref), [ref, other])
  }
  assert.deepEqual([w.tickets(), (await w.cover('O1')).kind], [[], 'covered'])
  // The person drops the red door.
  assert.equal(w.record({ ...four, source: 'chat-3', text: 'Green it is.', pieces: [{ part: 'a', quote: 'Green it is.', kind: 'withdrawal', of: { ref: 'O2', version: 1 } }] }).kind, 'saved')
  assert.equal((await w.cover(green)).kind, 'covered')
  // Two parts of one message can disagree, too. A conflict that appears during the create stops the start.
  const both = saved({ ...four, pieces: pieces.map(piece => piece.part === 'door' ? { ...piece, conflicts: ['jump'] } as Piece : piece) })
  assert.equal((await both.cover('O1')).kind, 'conflict')
  const during = saved(four)
  during.after.set('create', () => { during.record(against({ conflicts: ['O2'] })); during.release() })
  assert.equal((await during.cover('O2')).kind, 'conflict')
})
