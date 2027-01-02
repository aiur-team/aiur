// The real tracker (BO-07), claims (BO-03) and intake decide. The storage, clock, accounts, grants and the agent's reading of a message are simulated.
import assert from 'node:assert/strict'
import test from 'node:test'
import { isDeepStrictEqual as same } from 'node:util'
import { deserialize, serialize } from 'node:v8'
import { closeIfCurrent } from '../../group-tickets/src/close.ts'
import { intakeTracker, type IntakeState, type IntakeStore } from '../../group-tracker/src/submission.ts'
import { claim, type RepositoryState } from '../../work-claims/src/claim.ts'
import { commitEffect } from '../../work-claims/src/commit.ts'
import { coverOutcome, readOutcomes, recordOutcomes, releaseOutcome, type Ledger, type Message, type OutcomeStore, type Piece, type Rival, type Step } from './outcomes.ts'
import type { CreationReadback, Desk } from './submit.ts'

type Bytes = { ledger: Ledger, intake: IntakeState<RepositoryState>, count: number }
type Login = { access: 'publish' | 'history' | 'denied' | 'unknown', wording: boolean, release: boolean, grant?: number }
const project = 'game'

// Four asks in one message, as in the audit. A person decided this split.
const words = ['Tim says the jump feels late.', 'Also make the door red,', 'let me download my level', 'and tell people when a level breaks.']
const ask = (part: string, quote: string, summary: string, workKey: string, needs: string[], { conflicts, ...more }: { conflicts?: Rival[], of?: object, steps?: object[], check?: string } = {}): Piece =>
  ({ part, quote, kind: 'outcome', summary, check: 'See: ' + summary, steps: [{ workKey, needs, ...(conflicts && { conflicts }) }], ...more }) as Piece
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
  for (const bad of [[], [pieces[0], pieces[0]], pieces.map(piece => ({ ...piece, part: 'same' })), [pieces[1], pieces[0], pieces[2], pieces[3]], [{ ...pieces[0], quote: 'never said' }], [{ ...pieces[0], quote: '' }], [ask('a', four.text, 'x', 'x', [])], [ask('a', four.text, ' ', 'x', ['x'])], [ask('a', four.text, 'x', ' ', ['x'])], [ask('a', four.text, 'x', 'x', ['x'], { steps: [{ workKey: 'x', needs: ['x'] }, { workKey: 'x', needs: ['y'] }] })],
    [ask('a', four.text, 'x', 'x', ['x'], { steps: [] })], [ask('a', four.text, 'x', 'x', ['x'], { check: '' })], [ask('a', four.text, 'x', 'x', ['x'], { conflicts: [{ of: 'nobody', workKey: 'x' }] })], [ask('a', four.text, 'x', 'x', ['x'], { conflicts: [{ of: 'a', workKey: 'x' }] })],
    [ask('a', four.text, 'x', 'x', ['x'], { of: { ref: 'O9', version: 1 } })], [{ part: 'a', quote: four.text, kind: 'withdrawal' }], [{ part: 'a', quote: four.text, kind: 'work' }]])
    assert.equal(w.record({ ...four, pieces: bad as Piece[] }).kind, 'invalid', JSON.stringify(bad))
  for (const bad of [{ revision: 0 }, { revision: 1.5 }, { source: '' }, { by: '' }, { atMs: NaN }, { atMs: -1 }, { project: ' ' }]) assert.equal(w.record({ ...four, ...bad }).kind, 'invalid')
  assert.ok(w.bytes.equals(empty))
})

test('questions, pasted text, alerts and comparisons create no work and no private copy', () => {
  const w = world(), text = 'Is it live? ERROR 12 at start. Main is red. Compare both menus.'
  const plain: Piece[] = [{ part: 'q', quote: 'Is it live?', kind: 'question' }, { part: 'log', quote: 'ERROR 12 at start.', kind: 'pasted' }, { part: 'a', quote: 'Main is red.', kind: 'alert' }, { part: 'c', quote: 'Compare both menus.', kind: 'comparison' }]
  assert.deepEqual(w.record({ ...four, text, pieces: plain }), { kind: 'no work', other: plain.map(({ part, kind }) => ({ part, kind })) })
  // Only the revision is remembered.
  assert.deepEqual([w.saved().ledger.messages, w.list()], [new Map([['chat-1', { latest: 1, revisions: [], wrote: new Map() }]]), []])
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
  assert.equal(w.record({ ...later('chat-5', 2), pieces: [ask('door', text, 'x', 'door-closed', ['x'], { of: { ref: 'O2', version: 2 }, conflicts: [{ of: 'O2', workKey: 'door-closed' }] })] }).kind, 'invalid')
  // Nothing was sent for the old door, so nothing is open. An edit of another part leaves the corrected door alone.
  assert.deepEqual(w.read()[1].unsettled, [])
  assert.equal(w.record({ ...four, revision: 2, pieces: [ask('jump', words[0], 'Quick jump', 'jump-delay', ['jump on press']), ...pieces.slice(1)] }).kind, 'saved')
  assert.deepEqual(w.read().map(({ version }) => version), [2, 2, 1, 1])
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
  assert.deepEqual(status, [{ ref: 'O1', version: 1, withdrawn: false, released: false, steps: [{ state: 'pending' }], earlier: [], unsettled: [] }])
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
  assert.deepEqual(waiting.kind === 'pending' && [waiting.outcome.steps[0].why, waiting.ready], ['no grant', []])
  assert.deepEqual([w.list()[1], w.read()[1].unsettled, w.tickets()], ['O2 · 1 · pending no grant', [], []])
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
  const input = { project, ref: 'O1', version: 1, actor: 'ann' }, why = 'outcome unknown'
  const first = await coverOutcome(input, store, desk), second = await coverOutcome(input, store, desk)
  assert.deepEqual([first.kind === 'pending' && first.outcome.steps[0].why, second.kind === 'pending' && second.outcome.steps[0].why, w.list()[0]], [why, why, 'O1 · 1 · pending outcome unknown'])
  blind = false
  assert.equal((await coverOutcome(input, store, desk)).kind, 'covered')
  assert.deepEqual([w.sent.length, w.tickets().length], [1, 1])
  // Without a lookup by key a lost reply could never be settled, so nothing is sent.
  delete desk.tracker.resolve
  const unsafe = await coverOutcome({ ...input, ref: 'O2' }, store, desk)
  assert.deepEqual([unsafe.kind === 'pending' && unsafe.outcome.steps[0].why, w.sent.length], ['no safe create', 1])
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
  assert.deepEqual([split.kind === 'pending' && split.outcome.steps[0].why, w.list()[0].slice(0, 28)], ['tickets disagree', 'O1 · 1 · pending T5 tickets '])
  desk.tracker.resolve = async () => 'unknown'
  assert.equal((await coverOutcome(input, store, desk)).kind, 'pending')
  assert.match(w.list()[0], /tickets disagree/)
  desk.tracker.resolve = resolve
  assert.equal((await coverOutcome(input, store, desk)).kind, 'covered')
  desk.tracker.resolve = async () => 'unknown'
  const failed = await coverOutcome(input, store, desk)
  // The answer agrees with itself, and the list still shows the last confirmation.
  assert.deepEqual([failed.kind === 'pending' && [failed.outcome.steps[0].state, failed.outcome.steps[0].ticket, failed.ready], w.list()[0]], [['pending', 'T5', []], 'O1 · 1 · new T5'])
  // The tracker moved the key to the ticket that survived a merge of duplicates. A later look follows it.
  desk.tracker.resolve = async () => ({ ref: 'T50', done: { needs: ['jump on press'] } })
  assert.equal((await coverOutcome(input, store, desk)).kind, 'covered')
  assert.equal(w.list()[0], 'O1 · 1 · existing T50')
})

test('an answer is a copy, so a caller cannot change the records through it', () => {
  const ledger: Ledger = { messages: new Map(), outcomes: new Map() }
  const store: OutcomeStore = { transact: (_, decide) => decide(ledger, { ms: 1, access: 'publish', wording: true, release: true, next: () => '1' }) }
  const first = recordOutcomes({ ...four, text: words[0], pieces: [pieces[0]] }, store)
  if (first.kind === 'saved') (first.outcomes[0].steps[0].needs as string[]).push('more')
  const again = readOutcomes(project, store)
  assert.deepEqual(again.kind === 'outcomes' && again.outcomes[0].steps[0].needs, ['jump on press'])
})

test('a conflict stops the disputed steps of both sides, and the other steps go on', async () => {
  const text = 'Make the door red and add a bell. Keep every door green.'
  const both = (conflicts: Rival[]): Message => ({ ...four, text, pieces: [
    { part: 'door', quote: 'Make the door red and add a bell.', kind: 'outcome', summary: 'Red door with bell', check: 'Look', steps: [{ workKey: 'door-colour', needs: ['door is red'] }, { workKey: 'bell', needs: ['bell rings'] }] },
    ask('green', 'Keep every door green.', 'Green doors', 'door-green', ['doors are green'], { conflicts })] })
  const w = saved(both([{ of: 'door', workKey: 'door-colour' }]))
  for (const [ref, other, ready] of [['O1', 'O2', ['bell']], ['O2', 'O1', []]] as const) {
    const stopped = await w.cover(ref)
    assert.deepEqual(stopped.kind === 'conflict' && [stopped.sides.map(side => side.ref), stopped.ready, stopped.outcome.steps[0].disputed], [[other], ready, [other]])
  }
  assert.deepEqual([w.tickets().map(line => line.split(' · ')[1]), w.list('ben')[0].replace(/T\d+/, 'T')], [['bell rings'], 'O1 · 1 · pending · new T'])
  // The same work key in another outcome is not part of this conflict.
  w.record({ ...four, source: 'chat-2', text: 'Red gate', pieces: [ask('gate', 'Red gate', 'Red gate', 'door-colour', ['gate is red'])] })
  assert.equal(w.read().at(-1)!.steps[0].disputed, undefined)
  // The person drops the green doors.
  assert.equal(w.record({ ...four, source: 'chat-3', text: 'Red it is.', pieces: [{ part: 'a', quote: 'Red it is.', kind: 'withdrawal', of: { ref: 'O2', version: 1 } }] }).kind, 'saved')
  assert.equal((await w.cover('O1')).kind, 'covered')
  // A conflict must name a step that exists, in this message or in a saved outcome.
  for (const rival of [{ of: 'door', workKey: 'window' }, { of: 'O1', workKey: 'window' }]) assert.equal(world().record(both([rival])).kind, 'invalid')
  const late = { ...four, source: 'chat-4', text: 'No bells', pieces: [ask('n', 'No bells', 'Quiet', 'no-bell', ['no bell'], { conflicts: [{ of: 'O1', workKey: 'bell' }] })] }
  assert.equal(w.record({ ...late, pieces: [ask('n', 'No bells', 'Quiet', 'no-bell', ['no bell'], { conflicts: [{ of: 'O1', workKey: 'window' }] })] }).kind, 'invalid')
  assert.equal(w.record(late).kind, 'saved')
  const known = await w.cover('O1')
  assert.deepEqual(known.kind === 'conflict' && known.ready, ['door-colour'])
})

/** The person changes the red door in one of three ways. */
const turns: [string, (w: ReturnType<typeof world>) => void, string][] = [
  ['correction', w => { w.record(edited); w.release() }, 'stale'],
  ['withdrawal', w => { w.record({ ...four, revision: 2, pieces: pieces.map(piece => piece.part === 'door' ? { part: 'door', quote: words[1], kind: 'withdrawal' } : piece) }) }, 'stale'],
  ['conflict', w => { w.record({ ...four, source: 'chat-2', text: 'No red', pieces: [ask('n', 'No red', 'Green door', 'door-green', ['door is green'], { conflicts: [{ of: 'O2', workKey: 'door-colour' }] })] }) }, 'conflict'],
]

test('a change during a slow lookup stops the request, although the grant is still good', async () => {
  for (const [name, turn, kind] of turns) for (const step of ['resolve', 'search']) {
    const w = saved(four)
    w.after.set(step, () => turn(w))
    assert.equal((await w.cover('O2')).kind, kind, name)
    assert.deepEqual([w.sent, w.logins.ann.grant], [[], 1], name + step)
  }
})

test('a change during the create keeps its ticket in sight without sending it again', async () => {
  for (const [name, turn, kind] of turns) for (const lost of [false, true]) {
    const w = saved(four), { store, desk } = w.host('ann'), { create } = desk.tracker
    desk.tracker.create = async (...args) => { const answer = await create!(...args); turn(w); if (lost) throw new Error('reply lost'); return answer }
    assert.equal((await coverOutcome({ project, ref: 'O2', version: 1, actor: 'ann' }, store, desk)).kind, kind, name)
    const all = readOutcomes(project, store, 'chat-1'), [ticket] = w.tickets()[0].split(' '), door = all.kind === 'outcomes' ? all.outcomes[1] : undefined
    assert.deepEqual([door?.steps[0]?.ticket ?? door?.earlier[0], door?.steps[0]?.why, door?.unsettled, w.sent.length], [ticket, undefined, [], 1], name + lost)
  }
})

test('the ticket of a replaced version is found after the correction, and an unknown one stays open', async () => {
  const w = saved(four), { store, desk } = w.host('ann'), { create } = desk.tracker
  // The ticket is made, and this login loses its access before it can save anything.
  desk.tracker.create = async (...args) => { await create!(...args); w.logins.ann.access = 'denied'; throw new Error('reply lost') }
  assert.equal((await coverOutcome({ project, ref: 'O2', version: 1, actor: 'ann' }, store, desk)).kind, 'denied')
  w.logins.ann.access = 'publish'
  w.record(edited)
  w.release()
  assert.deepEqual([w.read()[1].earlier, w.read()[1].unsettled], [[], ['not confirmed']])
  const next = w.host('ben'), { resolve } = next.desk.tracker, input = { project, ref: 'O2', version: 2, actor: 'ben' }, [ticket] = w.tickets()[0].split(' '), asked: string[] = []
  for (const answer of [async () => 'unknown' as const, async () => { throw new Error('no connection') }]) {
    next.desk.tracker.resolve = async (where, key) => key.includes('door-colour') ? answer() : resolve!(where, key)
    assert.equal((await coverOutcome(input, next.store, next.desk)).kind, 'covered')
    assert.deepEqual([w.read()[1].earlier, w.read()[1].unsettled], [[], ['not confirmed']])
  }
  // A tracker without a lookup says nothing. A withdrawn right is not the reason that is kept for a change of the outcome.
  const { resolve: _, ...without } = next.desk.tracker
  await coverOutcome(input, next.store, { ...next.desk, tracker: without })
  assert.deepEqual(w.read()[1].unsettled, ['not confirmed'])
  const blind = saved(four), slow = blind.host('ann'), look = slow.desk.tracker.resolve!
  slow.desk.tracker.resolve = async (where, key) => blind.sent.length ? 'unknown' : look(where, key)
  blind.after.set('create', () => { blind.record(edited) })
  assert.equal((await coverOutcome({ project, ref: 'O2', version: 1, actor: 'ann' }, slow.store, slow.desk)).kind, 'stale')
  assert.deepEqual(blind.read()[1].unsettled, ['not confirmed'])
  // A request that is not there yet can still arrive.
  next.desk.tracker.resolve = async (where, key) => key.includes('door-colour') ? null : resolve!(where, key)
  await coverOutcome(input, next.store, next.desk)
  assert.deepEqual(w.read()[1].unsettled, ['not confirmed'])
  next.desk.tracker.resolve = async (where, key) => { asked.push(key); return resolve!(where, key) }
  await coverOutcome(input, next.store, next.desk)
  assert.deepEqual([w.read()[1].earlier, w.read()[1].unsettled], [[ticket], []])
  // A slow empty answer cannot undo what another host found in the meantime.
  slow.desk.tracker.resolve = async () => { slow.desk.tracker.resolve = look; await coverOutcome({ project, ref: 'O2', version: 2, actor: 'ann' }, slow.store, slow.desk); return null }
  await coverOutcome({ project, ref: 'O2', version: 2, actor: 'ann' }, slow.store, slow.desk)
  assert.deepEqual([blind.read()[1].unsettled, blind.read()[1].earlier.length], [[], 1])
  // The old request was sent once. Its answer is not looked up again.
  assert.deepEqual([w.sent.filter(line => line.includes('door is red')).length, asked.filter(key => key.includes('door-colour')).length], [1, 1])
  await coverOutcome(input, next.store, next.desk)
  assert.equal(asked.filter(key => key.includes('door-colour')).length, 1)
})

/** One outcome with two steps, and a later message that disputes the first one. */
function twoSteps() {
  const text = 'Two steps', w = saved({ ...four, text, pieces: [ask('a', text, 'Both', '', [], { steps: [{ workKey: 'K', needs: ['k'] }, { workKey: 'L', needs: ['l'] }] })] })
  return { w, input: { project, ref: 'O1', version: 1, actor: 'ann' },
    dispute() { w.record({ ...four, source: 'chat-2', text: 'Not that', pieces: [ask('n', 'Not that', 'Rival', 'no-k', ['not k'], { conflicts: [{ of: 'O1', workKey: 'K' }] })] }) },
    settle() { const ref = w.read().at(-1)!.ref; w.record({ ...four, source: 'chat-3', text: 'Do both', pieces: [{ part: 'x', quote: 'Do both', kind: 'withdrawal', of: { ref, version: 1 } }] }) } }
}

test('a step is ready only if this run confirmed it, not because its dispute ended meanwhile', async () => {
  // The reservation of K has no readable ticket text, so nobody has seen that the ticket is right.
  const { w, input, dispute, settle } = twoSteps(), first = w.host('ann'), make = first.desk.tracker.create!
  first.desk.tracker.readCreation = async () => null
  first.desk.tracker.create = async (where, key, content) => key.includes('L') ? { kind: 'busy' } : make(where, key, content)
  assert.equal((await coverOutcome(input, first.store, first.desk)).kind, 'pending')
  dispute()
  const second = w.host('ann'), { create } = second.desk.tracker, rows: CreationReadback[] = []
  second.desk.tracker.create = async (where, key, content) => {
    const answer = await create!(where, key, content)
    if (answer.kind === 'created') rows.push({ project: where, key, ref: answer.ref, revision: 'b', complete: true, approved: { content: structuredClone(content), body: 'text' }, body: 'text' })
    return answer
  }
  second.desk.tracker.readCreation = async (_, key) => { if (key.includes('L')) settle(); return structuredClone(rows.find(row => row.key === key) ?? null) }
  const answer = await coverOutcome(input, second.store, second.desk)
  assert.deepEqual([answer.kind, 'ready' in answer && answer.ready, 'outcome' in answer && answer.outcome.steps[0].state], ['pending', ['L'], 'pending'])

  // K was confirmed in an earlier run. It is disputed now, and the dispute ends or the grant changes while L is made.
  for (const change of ['dispute', 'grant', 'both'] as const) {
    const { w, input, dispute, settle } = twoSteps(), early = w.host('ann'), { create } = early.desk.tracker
    early.desk.tracker.create = async (where, key, content) => key.includes('L') ? { kind: 'busy' } : create!(where, key, content)
    assert.deepEqual(Object(await coverOutcome(input, early.store, early.desk)).ready, ['K'])
    if (change !== 'grant') dispute()
    w.after.set('create', () => { if (change !== 'grant') settle(); if (change !== 'dispute') w.logins.ann.grant = 2 })
    const late = await w.cover('O1')
    assert.deepEqual(late.kind === 'pending' && [late.outcome.steps[0].state, late.ready], ['pending', change === 'dispute' ? ['L'] : []], change)
    assert.equal((await w.cover('O1')).kind, 'covered', change)
  }
})

test('a ticket of another outcome never becomes an earlier ticket of this one', async () => {
  const again: Message = { ...four, source: 'chat-2', text: 'Red gate', pieces: [ask('gate', 'Red gate', 'Red gate', 'door-colour', ['gate is red'])] }
  for (const sent of [false, true]) {
    const w = saved(four), { store, desk } = w.host('ann'), input = { project, ref: 'O2', version: 1, actor: 'ann' }
    // Either nothing was sent without a grant, or the request was sent and never arrived.
    if (sent) desk.tracker.create = async () => { throw new Error('no connection') }
    else delete w.logins.ann.grant
    assert.equal((await coverOutcome(input, store, desk)).kind, 'pending')
    w.logins.ann.grant = 1
    // The current step shows its own reason. It is not an old request.
    assert.deepEqual(w.read()[1].unsettled, [])
    w.record(edited)
    let looks = 0
    const { resolve } = desk.tracker
    desk.tracker.resolve = async (where, key) => { looks++; return resolve!(where, key) }
    assert.equal((await coverOutcome({ ...input, version: 2 }, store, desk)).kind, 'not released')
    assert.equal(looks > 0, sent)
    w.record(again)
    w.release()
    const other = w.read().at(-1)!.ref
    assert.equal((await w.cover(other)).kind, 'covered')
    assert.equal((await w.cover('O2', 'ann', 2)).kind, 'covered')
    const door = w.read()[1]
    assert.deepEqual([door.earlier, door.unsettled.length], [[], sent ? 1 : 0], String(sent))
  }
})

test('a conflict means the same outcome when it is checked and when it is saved', async () => {
  const { w } = twoSteps(), other = (revision: number, pieces: Piece[]): Message => ({ ...four, source: 'chat-2', revision, text: 'Something else', pieces })
  const named = (part: string, of = 'O1') => ask(part, 'Something else', 'Rival', 'no-k', ['not k'], { conflicts: [{ of, workKey: 'K' }] })
  // A part has the name of the saved outcome O1, becomes O2 and is withdrawn. The next edit leaves it out and means the saved one.
  assert.equal(w.record(other(1, [ask('O1', 'Something else', 'Else', 'K', ['else'])])).kind, 'saved')
  assert.equal(w.record(other(2, [{ part: 'O1', quote: 'Something else', kind: 'withdrawal' }])).kind, 'saved')
  assert.equal(w.record(other(3, [named('new')])).kind, 'saved')
  w.release()
  const rival = w.read().at(-1)!.ref, sides = [await w.cover('O1'), await w.cover(rival)]
  assert.deepEqual(sides.map(side => side.kind === 'conflict' && [side.sides.map(({ ref }) => ref), side.ready]), [[[rival], ['L']], [['O1'], []]])
  // A name for both a part of this message and another saved outcome is refused. The own outcome of the part is no second meaning.
  const both = (of?: object): Message => ({ ...four, source: 'chat-4', text: 'One. Two.', pieces: [ask('O1', 'One.', 'One', 'K', ['one'], { of }), ask('b', 'Two.', 'Two', 'no-k', ['two'], { conflicts: [{ of: 'O1', workKey: 'K' }] })] })
  assert.deepEqual(w.record(both()), { kind: 'invalid', part: 'b' })
  assert.equal(w.record(both({ ref: 'O1', version: 1 })).kind, 'saved')
})

test('a right that ends during the look back stops the next read', async () => {
  for (const change of ['grant', 'access', 'none'] as const) {
    const { w, input } = twoSteps(), { store, desk } = w.host('ann'), { create } = desk.tracker, sent = new Set<string>()
    desk.tracker.create = async (where, key, content) => { sent.add(key); await create!(where, key, content); throw new Error('reply lost') }
    desk.tracker.resolve = async (_, key) => sent.has(key) ? 'unknown' : null
    assert.equal((await coverOutcome(input, store, desk)).kind, 'pending')
    // Both requests of the first version are open.
    const again = w.host('ann'), asked: string[] = [], { resolve } = again.desk.tracker
    w.record({ ...four, revision: 2, text: 'Two steps', pieces: [ask('a', 'Two steps', 'New', 'M', ['m'])] })
    again.desk.tracker.resolve = async (where, key) => {
      asked.push(key)
      if (change === 'grant') delete w.logins.ann.grant
      if (change === 'access') w.logins.ann.access = 'denied'
      return resolve!(where, key)
    }
    await coverOutcome({ ...input, version: 2 }, again.store, again.desk)
    assert.equal(asked.length, change === 'none' ? 2 : 1, change)
    Object.assign(w.logins.ann, { grant: 1, access: 'publish' })
    assert.deepEqual([w.read()[0].earlier.length, w.read()[0].unsettled.length], change === 'none' ? [2, 0] : [0, 2], change)
    // Without a grant nothing is read at all.
    delete w.logins.ann.grant
    asked.length = 0
    await coverOutcome({ ...input, version: 2 }, again.store, again.desk)
    assert.deepEqual(asked, [])
  }
})

test('the look back only reads, and it does not take a finished ticket for granted', async () => {
  // The door outcome joins the ticket of a gate that somebody works on, and the reply is lost. Then the person corrects the door.
  const gate: Message = { ...four, source: 'chat-2', text: 'Red gate', pieces: [ask('gate', 'Red gate', 'Red gate', 'gate', ['door is red'])] }
  for (const finished of [false, true]) {
    const w = saved(four)
    w.record(gate)
    w.release()
    const other = w.read().at(-1)!.ref
    assert.equal((await w.cover(other)).kind, 'covered')
    const [ticket] = w.tickets()[0].split(' '), first = w.host('ann'), { extend } = first.desk.tracker
    first.desk.tracker.extend = async (...args) => { await extend(...args); first.desk.tracker.search = async () => { throw new Error('no connection') }; throw new Error('reply lost') }
    first.desk.tracker.resolve = async () => null
    assert.equal((await coverOutcome({ project, ref: 'O2', version: 1, actor: 'ann' }, first.store, first.desk)).kind, 'pending')
    w.record(edited)
    if (finished) { const now = w.saved(); now.intake.tickets.get(ticket)!.open = false; w.bytes = serialize(now) }
    const late = w.host('ben'), effects: string[] = []
    late.desk.approve = async () => { effects.push('approve'); return true }
    late.desk.tell = async () => { effects.push('tell'); return 'sent' }
    late.desk.tracker.owner = async () => ({ holder: 'kim', generation: 1 }) as never
    w.sent.length = 0
    // Version 2 has no release, so this call can only look back.
    assert.equal((await coverOutcome({ project, ref: 'O2', version: 2, actor: 'ben' }, late.store, late.desk)).kind, 'not released')
    assert.deepEqual([w.sent, effects, w.read()[1].earlier, w.read()[1].unsettled], [[], [], finished ? [] : [ticket], finished ? ['outcome unknown'] : []])
  }
})

test('no request leaves after its outcome was withdrawn or disputed, whenever that happens', async () => {
  for (const change of ['withdrawal', 'dispute']) {
    let created = 0, stopped = 0
    for (let at = 1; at <= 40; at++) {
      const { w, input, dispute } = twoSteps(), { store, desk } = w.host('ann'), { transact } = store, { create } = desk.tracker
      const late: string[] = []
      let entered = 0, changed = false
      // Another host saves its change right before this host opens the records for the time number `at`.
      store.transact = (where, decide) => {
        if (++entered === at) {
          if (change === 'dispute') dispute()
          else w.record({ ...four, source: 'chat-2', text: 'Drop it', pieces: [{ part: 'x', quote: 'Drop it', kind: 'withdrawal', of: { ref: 'O1', version: 1 } }] })
          changed = true
        }
        return transact(where, decide)
      }
      desk.tracker.create = async (where, key, content) => { created++; if (changed && (change !== 'dispute' || key.includes('K'))) late.push(key); return create!(where, key, content) }
      const answer = await coverOutcome(input, store, desk)
      // The intake catches a throw inside a create, so this is checked here.
      assert.deepEqual(late, [], change + at)
      if (changed) { stopped++; assert.notEqual(answer.kind, 'covered') }
      if (change === 'dispute' && changed) assert.ok(answer.kind === 'conflict' && !answer.ready.includes('K'), String(at))
      // Every ticket that was made is still in sight.
      const all = readOutcomes(project, w.host('ann').store, 'chat-1')
      assert.ok(all.kind === 'outcomes')
      const [own] = all.outcomes
      const seen = [...own.earlier, ...own.steps.flatMap(({ ticket }) => ticket ?? [])]
      assert.deepEqual(w.tickets().map(line => line.split(' ')[0]).filter(ref => !seen.includes(ref)), [], change + at)
    }
    assert.ok(created > 10 && stopped > 10)
  }
})

test('a failed repeat says why, and the saved ticket stays', async () => {
  const w = saved(four), { store, desk } = w.host('ann')
  assert.equal((await w.cover('O1')).kind, 'covered')
  desk.tracker.search = async () => { throw new Error('no connection') }
  const answer = await coverOutcome({ project, ref: 'O1', version: 1, actor: 'ann' }, store, desk)
  assert.deepEqual('outcome' in answer && [answer.outcome.steps[0].state, answer.outcome.steps[0].why], ['pending', 'outcome unknown'])
  assert.deepEqual([w.read()[0].steps[0].state, w.read()[0].steps[0].why], ['new', undefined])
})

test('a disputed step asks for no approval, and a found ticket of it is shown', async () => {
  const { w, input, dispute } = twoSteps(), first = w.host('ann'), { create } = first.desk.tracker
  first.desk.tracker.create = async (...args) => { await create!(...args); throw new Error('reply lost') }
  first.desk.tracker.resolve = async () => w.sent.length ? 'unknown' : null
  assert.equal((await coverOutcome(input, first.store, first.desk)).kind, 'pending')
  dispute()
  const { store, desk } = w.host('ann'), asked: string[][] = []
  desk.approve = async ({ needs }) => { asked.push([...needs]); return true }
  assert.equal((await coverOutcome(input, store, desk)).kind, 'conflict')
  assert.deepEqual([asked, w.read()[0].steps.map(({ state }) => state)], [[['l']], ['existing', 'new']])
  // Another dispute before anything was sent: only the other step is asked for.
  const fresh = twoSteps(), host = fresh.w.host('ann')
  fresh.dispute()
  asked.length = 0
  host.desk.approve = desk.approve
  assert.equal((await coverOutcome(fresh.input, host.store, host.desk)).kind, 'conflict')
  assert.deepEqual(asked, [['l']])
})

test('a tracker that names an unusable read of the ticket text files nothing', async () => {
  const w = saved(four), { store, desk } = w.host('ann')
  desk.tracker.readCreation = undefined
  assert.equal((await coverOutcome({ project, ref: 'O1', version: 1, actor: 'ann' }, store, desk)).kind, 'pending')
  assert.deepEqual([w.sent, w.read()[0].steps[0].why], [[], 'no safe create'])
})

test('a grant that ends before any access to the records gives no ready step and no request', async () => {
  let ended = 0
  for (let at = 1; at <= 40; at++) {
    const { w, input } = twoSteps(), { store, desk } = w.host('ann'), { transact } = store, { create } = desk.tracker, late: string[] = []
    let entered = 0
    // The login may still publish. Only its filing grant ends.
    store.transact = (where, decide) => { if (++entered === at) delete w.logins.ann.grant; return transact(where, decide) }
    desk.tracker.create = async (where, key, content) => { if (!w.logins.ann.grant) late.push(key); return create!(where, key, content) }
    const answer = await coverOutcome(input, store, desk)
    if (w.logins.ann.grant) { assert.equal(answer.kind, 'covered'); continue }
    ended++
    assert.deepEqual([answer.kind, 'ready' in answer && answer.ready, late], ['pending', [], []], String(at))
  }
  assert.ok(ended > 10 && ended < 40)
})

test('one step uses one grant from its start to the answer', async () => {
  // The desk's grant is `first`, then 7, then `last`. Each change lands right before an access to the records. The tracker's own grant stays good.
  for (const [first, last] of [[undefined, undefined], [1, undefined], [1, 1], [undefined, 7]] as const) for (const exists of [true, false]) {
    let changed = 0, ready = 0
    for (let from = 1; from <= 14; from++) for (let to = from + 1; to <= 15; to++) {
      const { w, input } = twoSteps(), { store, desk } = w.host('ann'), { transact } = store, { create } = desk.tracker, wrong: string[] = [], name = [first, last, exists, from, to].join()
      if (exists) assert.equal((await w.cover('O1')).kind, 'covered')
      const before = w.sent.length
      let entered = 0, grant: number | undefined = first
      store.transact = (where, decide) => { entered++; if (entered === from) grant = 7; if (entered === to) grant = last; return transact(where, decide) }
      desk.grant = () => grant
      desk.tracker.create = async (where, key, content) => {
        const step = w.saved().ledger.outcomes.get('O1')!.versions[0].steps.find(({ workKey }) => key.includes(workKey))
        if (grant === undefined || step?.filed?.grant !== grant) wrong.push(key)
        return create!(where, key, content)
      }
      const answer = await coverOutcome(input, store, desk)
      assert.deepEqual(wrong, [], name)
      if (entered >= to) changed++
      const started = answer.kind === 'covered' || ('ready' in answer && answer.ready.length > 0)
      if (started) { ready++; assert.notEqual(grant, undefined, name) }
      // Without a grant at the start and at the end, no ticket counts, also not one that exists already.
      if (first === undefined && last === undefined && entered >= to) assert.ok(!started, name)
      // A later call with a stable grant finishes the work, and nothing is sent twice.
      grant = 7
      store.transact = transact
      assert.equal((await coverOutcome(input, store, desk)).kind, 'covered', name)
      assert.deepEqual([w.tickets().length, w.sent.length - before], [2, exists ? 0 : 2], name)
    }
    assert.ok(changed > 20, String(changed))
    if (last !== undefined) assert.ok(ready > 0)
  }
})

test('a grant that is missing, then there, then missing again confirms no existing ticket', async () => {
  const w = saved(four), { store, desk } = w.host('ann'), { search } = desk.tracker, seen: (number | undefined)[] = []
  assert.equal((await w.cover('O1')).kind, 'covered')
  let reads = 0, found = false
  // The first read is the start of the step. The grant ends after the intake has found the ticket.
  desk.grant = () => { const now = reads++ === 0 || found ? undefined : 7; seen.push(now); return now }
  const { transact } = store
  let looked = false
  desk.tracker.search = async where => { looked = true; return search(where) }
  store.transact = (where, decide) => transact(where, (ledger, now) => { const turn = ledger.outcomes.get('O1')!.versions[0].steps[0].turn, result = decide(ledger, now); if (ledger.outcomes.get('O1')!.versions[0].steps[0].turn > turn) found = true; return result })
  const answer = await coverOutcome({ project, ref: 'O1', version: 1, actor: 'ann' }, store, desk)
  assert.deepEqual([answer.kind, 'ready' in answer && answer.ready, looked, seen[0]], ['pending', [], false, undefined])
  assert.deepEqual([w.read()[0].steps[0].state, w.sent.length], ['new', 1])
})

test('a step that was confirmed under an earlier grant is not ready', async () => {
  const { w, input } = twoSteps(), { store, desk } = w.host('ann'), { transact } = store, turn = () => w.saved().ledger.outcomes.get('O1')!.versions[0].steps[0].turn
  assert.equal((await w.cover('O1')).kind, 'covered')
  // The grant is renewed right after K was confirmed again, before L starts.
  const before = turn(), tickets = w.saved().intake
  let grant = 1
  desk.grant = () => grant
  store.transact = (where, decide) => { const result = transact(where, decide); if (turn() > before) grant = 7; return result }
  const mixed = await coverOutcome(input, store, desk)
  assert.deepEqual([mixed.kind, 'ready' in mixed && mixed.ready, 'outcome' in mixed && mixed.outcome.steps[0].why], ['pending', ['L'], 'not confirmed'])
  // The next call confirms both under the new grant. Neither call wrote a ticket.
  assert.equal((await coverOutcome(input, store, desk)).kind, 'covered')
  assert.deepEqual([w.sent.length, same(w.saved().intake, tickets)], [2, true])
})

test('a slow look back never replaces what another host found meanwhile', async () => {
  const w = saved(four), first = w.host('ann'), { create } = first.desk.tracker, input = { project, ref: 'O2', version: 2, actor: 'ann' }
  first.desk.tracker.create = async (...args) => { await create!(...args); throw new Error('reply lost') }
  first.desk.tracker.resolve = async () => w.sent.length ? 'unknown' : null
  assert.equal((await coverOutcome({ ...input, version: 1 }, first.store, first.desk)).kind, 'pending')
  w.record(edited)
  const slow = w.host('ann'), quick = w.host('ann'), old = slow.desk.tracker.search, [ticket] = w.tickets()[0].split(' ')
  // The ticket is merged into T99 while the first host still holds the old list.
  quick.desk.tracker.resolve = async () => ({ ref: 'T99' }) as never
  quick.desk.tracker.search = async where => { const all = await old(where); return { ...all, tickets: all.tickets.map(one => one.ref === ticket ? { ...one, ref: 'T99' } : one) } }
  slow.desk.tracker.search = async where => { const all = await old(where); await coverOutcome(input, quick.store, quick.desk); assert.deepEqual(w.read()[1].earlier, ['T99']); return all }
  await coverOutcome(input, slow.store, slow.desk)
  assert.deepEqual([w.read()[1].earlier, w.read()[1].unsettled], [['T99'], []])
})

test('a withdrawal takes over neither the open request nor the release', async () => {
  for (const [state, unsettled, earlier] of [['unknown', 1, 0], ['known', 0, 1]] as const) {
    const w = saved(four), { store, desk } = w.host('ann'), { create, resolve } = desk.tracker, input = { project, ref: 'O2', actor: 'ann' }
    desk.tracker.create = async (...args) => { await create!(...args); throw new Error('reply lost') }
    desk.tracker.resolve = async () => w.sent.length ? 'unknown' : null
    assert.equal((await coverOutcome({ ...input, version: 1 }, store, desk)).kind, 'pending')
    w.record({ ...four, source: 'chat-2', text: 'No door', pieces: [{ part: 'x', quote: 'No door', kind: 'withdrawal', of: { ref: 'O2', version: 1 } }] })
    let probes = 0
    desk.tracker.resolve = async (where, key) => { probes++; return state === 'known' ? resolve!(where, key) : 'unknown' }
    const answer = await coverOutcome({ ...input, version: 2 }, store, desk)
    assert.ok(answer.kind === 'withdrawn')
    assert.deepEqual([answer.outcome.unsettled.length, answer.outcome.earlier.length, answer.outcome.released, answer.outcome.steps], [unsettled, earlier, false, []], state)
    if (state === 'unknown') assert.equal(probes, 1)
    // A new wish for the same outcome still has one open request, and it needs its own release.
    w.record({ ...four, source: 'chat-3', text: 'Blue door', pieces: [ask('x', 'Blue door', 'Blue door', 'door-blue', ['door is blue'], { of: { ref: 'O2', version: 2 } })] })
    const now = await coverOutcome({ ...input, version: 3 }, store, desk)
    assert.ok(now.kind === 'not released')
    assert.deepEqual([now.outcome.unsettled.length, now.outcome.earlier.length, w.sent.length], [unsettled, earlier, 1], state)
  }
})

test('a host may freeze its desk, and its tracker may have private fields', async () => {
  const w = saved(four), { store, desk } = w.host('ann')
  class Client { #all = desk.tracker; search = (where: string) => this.#all.search(where); owner(where: string, ref: string) { return this.#all.owner(where, ref) } resolve(where: string, key: string) { return this.#all.resolve!(where, key) }
    create(...args: Parameters<NonNullable<Desk['tracker']['create']>>) { return this.#all.create!(...args) } extend(...args: Parameters<Desk['tracker']['extend']>) { return this.#all.extend(...args) } }
  assert.equal((await coverOutcome({ project, ref: 'O2', version: 1, actor: 'ann' }, store, Object.freeze({ ...desk, tracker: Object.freeze(new Client()) }))).kind, 'covered')
})

test('one answer covers all steps or says which ones may start', async () => {
  const text = 'Two steps', steps = [{ workKey: 'one', needs: ['1'] }, { workKey: 'two', needs: ['2'] }]
  const w = saved({ ...four, text, pieces: [ask('a', text, 'Both', '', [], { steps })] }), { store, desk } = w.host('ann'), { create } = desk.tracker, input = { project, ref: 'O1', version: 1, actor: 'ann' }
  desk.tracker.create = async (where, key, content) => { if (key.includes('two')) throw new Error('no connection'); return create!(where, key, content) }
  const part = await coverOutcome(input, store, desk)
  assert.deepEqual(part.kind === 'pending' && [part.ready, part.outcome.steps.map(({ state }) => state)], [['one'], ['new', 'pending']])
  // During the second step another host reports another ticket for the first one. The answer follows the records.
  desk.tracker.create = async (where, key, content) => {
    const other = w.host('ben')
    other.desk.tracker.resolve = async (_, key) => { if (key.includes('two')) return 'unknown'; await w.cover('O1', 'ann'); return { ref: 'T90', done: { needs: ['1'] } } }
    other.desk.tracker.create = async () => ({ kind: 'busy' })
    await coverOutcome({ ...input, actor: 'ben' }, other.store, other.desk)
    return create!(where, key, content)
  }
  const mixed = await coverOutcome(input, store, desk)
  assert.deepEqual([mixed.kind, 'outcome' in mixed && mixed.outcome.steps[0].why], ['pending', 'tickets disagree'])
  // After a correction the open question belongs to the old version, and the next look settles it.
  w.record({ ...four, revision: 2, text, pieces: [ask('a', text, 'Other', 'three', ['3'])] })
  assert.deepEqual(w.read()[0].unsettled, ['tickets disagree'])
  w.release()
  await w.cover('O1', 'ann', 2)
  assert.deepEqual([w.read()[0].unsettled, w.read()[0].earlier], [[], w.tickets().slice(0, 2).map(line => line.split(' ')[0])])
})

test('a tracker that checks the written text confirms one content for each work key', async () => {
  // One approval for each key, which never changes, and the one text that the ticket has now.
  const w = saved(four), approved: Pick<CreationReadback, 'key' | 'ref' | 'approved'>[] = []
  let shown = false, complete = true, current = { revision: '', body: '' }
  /** The installed tracker behind a provider that publishes the text later. */
  const cover = (ref: string, version = 1, login = 'ann') => {
    const { store, desk } = w.host(login), { create } = desk.tracker
    desk.tracker.create = async (where, key, content) => {
      const answer = await create!(where, key, content), body = content.needs.join()
      if (answer.kind === 'created') {
        approved.push({ key, ref: answer.ref, approved: { content: structuredClone(content), body } })
        current = { revision: 'b1', body }
      }
      return answer
    }
    desk.tracker.readCreation = async (where, key, ticket) => {
      const found = approved.find(row => row.key === key && row.ref === ticket)
      return shown && found ? { project: where, ...structuredClone(found), ...current, complete } : null
    }
    return coverOutcome({ project, ref, version, actor: login }, store, desk)
  }
  const why = async (answer: ReturnType<typeof cover>) => { const got = await answer; return got.kind === 'pending' ? got.outcome.steps[0].why : got.kind }
  assert.deepEqual([await why(cover('O2')), w.tickets().length], ['outcome unknown', 1])
  shown = true
  assert.deepEqual([await why(cover('O2', 1, 'ben')), w.sent.length], ['covered', 1])
  // A second outcome with the same key, and other needs under it, stay pending and send nothing.
  const text = 'A red door again', again = (workKey: string, needs: string[], revision = 1): Message => ({ ...four, source: 'chat-2', revision, text, pieces: [ask('a', text, 'Red door', workKey, needs)] })
  w.record(again('door-colour', ['door is red']))
  w.release()
  const { ref } = w.read().at(-1)!
  assert.deepEqual([await why(cover(ref)), w.sent.length], ['outcome unknown', 1])
  // With its own key the comparison finds the ticket and adds this outcome to it.
  w.record(again('door-again', ['door is red'], 2))
  w.release()
  const linked = await cover(ref, 2)
  assert.deepEqual([linked.kind, w.tickets().length, w.tickets()[0].endsWith('O2+' + ref)], ['covered', 1, true])
  // This provider has a readback for a create only. The extension saved the key, so the next cover finds the ticket but cannot confirm it.
  const [shared] = w.tickets()[0].split(' '), key = JSON.stringify([project, 'door-again']), after = w.saved().intake
  assert.equal(w.sent.length, 2)
  for (const login of ['ann', 'ben']) {
    const repeat = await cover(ref, 2, login)
    assert.ok(repeat.kind === 'pending')
    const [{ state, ticket, why }] = repeat.outcome.steps
    assert.deepEqual([state, ticket, why, repeat.ready], ['pending', shared, 'outcome unknown', []])
  }
  // The list keeps the last confirmation, and no ticket, consumer or request was added.
  assert.deepEqual([w.read().find(one => one.ref === ref)?.steps[0].state, w.sent.length, same(w.saved().intake, after)], ['existing', 2, true])
  // Only a complete readback for this key, consumer and the current text confirms it again.
  const joined = (body: string, consumer = ref) => ({ key, ref: shared, approved: { content: { needs: ['door is red'], consumer }, body } })
  const both = async (body: string, extra: typeof approved[number], whole = true) => {
    current = { revision: 'b2', body }
    complete = whole
    approved[1] = extra
    return [await why(cover('O2')), await why(cover(ref, 2))]
  }
  // The extension left the text as it was, so the one current text fits both approvals.
  assert.deepEqual(await both('door is red', joined('door is red')), ['covered', 'covered'])
  // It changed the text. The new outcome is confirmed, and the first one waits, because its approved text is no longer there.
  assert.deepEqual(await both('for both', joined('for both')), ['outcome unknown', 'covered'])
  assert.deepEqual(await both('edited', joined('for both')), ['outcome unknown', 'outcome unknown'])
  assert.deepEqual(await both('door is red', joined('door is red'), false), ['outcome unknown', 'outcome unknown'])
  for (const wrong of [joined('door is red', 'O2'), { ...joined('door is red'), key: 'other' }]) assert.deepEqual(await both('door is red', wrong), ['covered', 'outcome unknown'])
  assert.deepEqual([w.sent.length, same(w.saved().intake, after)], [2, true])
})

test('a host that is gone at any save leaves the open notice of a change in sight, also when nobody has the ticket', async () => {
  const changed = (check: string, revision: number, quote = words[0]): Message => ({ ...four, revision, text: [quote, ...words.slice(1)].join(' '), pieces: [ask('jump', quote, 'Jump starts on time', 'jump-delay', ['jump on press'], { check }), ...pieces.slice(1)] })
  const seen = new Set<string>()
  for (const worker of [true, false]) for (const lost of [false, true]) for (const reworded of [false, true]) for (let stop = 1, done = false; !done; stop++) {
    const w = saved(four), name = [worker, lost, reworded, stop].join(' '), step = () => w.saved().ledger.outcomes.get('O1')!.versions.at(-1)!.steps[0]
    await w.cover('O1')
    const [[ticket]] = [...w.saved().intake.tickets], change = (act: (saved: Bytes) => unknown) => { const all = w.saved(); act(all); w.bytes = serialize(all) }
    if (worker) change(({ intake }) => intake.claims.leases.set(ticket, { holder: 'ada', generation: '1', expiresAtMs: 1e6, scopes: [ticket], children: new Map() }))
    w.record(changed('The jump starts in one frame', 2))
    w.release()
    done = await w.cover('O1', 'ann', 2, stop, lost).then(({ kind }) => kind === 'covered', () => false)
    change(({ intake }) => { intake.claims.leases.delete(ticket); w.ms = 2000 })
    const { applied } = w.saved().intake.tickets.get(ticket)!, { ticket: answered, why, notice } = step()
    // The ticket has the change, and no answer about its notice was saved.
    const unclear = applied.length > 0 && (!answered || !!why || notice === 'not confirmed')
    // The next cover has the same words, or new ones for the same request.
    if (!reworded) for (const login of ['ann', 'ben']) {
      const result = await w.cover('O1', login, 2)
      assert.deepEqual([result.kind, step().notice], ['covered', unclear ? 'not confirmed' : undefined], name)
    }
    // The same request with new words keeps the question, and a new one has none.
    w.record(changed('The jump starts in one frame', 3, 'Tim still says that it feels late.'))
    w.release()
    await w.cover('O1', 'ann', 3)
    assert.equal(step().notice, unclear ? 'not confirmed' : undefined, name)
    w.record(changed('The jump starts at once', 4))
    w.release()
    await w.cover('O1', 'ann', 4)
    assert.equal(step().notice, undefined, name)
    seen.add([worker, unclear].join(' '))
  }
  assert.equal(seen.size, 4)
})

test('stored names stay private, no part takes the outcome of another one, and an older revision stays out', () => {
  const named = pieces.map((piece, i) => i ? piece : { ...piece, part: 'Tim-private' }), w = saved({ ...four, pieces: named }), short = { ...four, revision: 2, text: words[1], pieces: [pieces[1]] }
  const hidden = w.record(short, 'ben'), full = w.record(short)
  assert.ok(hidden.kind === 'omitted' && hidden.parts === undefined && !JSON.stringify(hidden).includes('Tim'))
  assert.deepEqual([hidden.kind === 'omitted' && hidden.outcomes.map(({ ref }) => ref), full.kind === 'omitted' && full.parts], [['O1', 'O3', 'O4'], ['Tim-private', 'export', 'alert']])
  // The first part is unchanged, and a new part names its outcome. In either order this is refused.
  const extra = 'And a bell.', bell = ask('bell', extra, 'Bell', 'bell', ['bell rings'], { of: { ref: 'O1', version: 1 } }), before = w.saved()
  assert.deepEqual(w.record({ ...four, revision: 2, text: four.text + ' ' + extra, pieces: [...named, bell] }), { kind: 'invalid', part: 'bell' })
  assert.equal(w.record({ ...four, revision: 2, text: extra + ' ' + four.text, pieces: [bell, ...named] }).kind, 'invalid')
  assert.ok(same(w.saved(), before))
  // A renamed part names its outcome, and the old name is gone.
  const renamed = { ...four, revision: 2, pieces: [ask('jump', words[0], 'Jump starts on time', 'jump-delay', ['jump on press'], { of: { ref: 'O1', version: 1 } }), ...pieces.slice(1)] }
  assert.deepEqual([w.record(renamed).kind, w.record({ ...renamed, revision: 3 }).kind, w.list().length], ['saved', 'saved', 4])
  // The newest revision only asks a question. Its words are not kept, and the older one with work comes too late.
  const late = world(), question: Message = { ...four, revision: 2, text: 'Is it live?', pieces: [{ part: 'q', quote: 'Is it live?', kind: 'question' }] }
  assert.deepEqual([late.record(question).kind, late.record(question).kind, late.record(four).kind, late.list()], ['no work', 'no work', 'stale', []])
  assert.ok(!JSON.stringify([...late.saved().ledger.messages.values()]).includes('live'))
  assert.equal(late.record({ ...four, revision: 3 }).kind, 'saved')
})

test('each word belongs to one quote', () => {
  const save = (part: string, workKey = part) => ask(part, 'Save', 'Save ' + part, workKey, [part]), w = world()
  assert.deepEqual(w.record({ ...four, text: 'Save Save', pieces: [save('a')] }), { kind: 'skipped', text: ['Save'] })
  assert.deepEqual(w.record({ ...four, text: 'Save', pieces: [save('a'), save('b')] }), { kind: 'invalid', part: 'b' })
  const twice = (second: string) => [ask('a', 'Save one.', 'One', 'a', ['a']), ask('b', second, 'Two', 'b', ['b'])]
  assert.deepEqual(w.record({ ...four, text: 'Save one.', pieces: twice('Save') }), { kind: 'invalid', part: 'b' })
  assert.equal(world().record({ ...four, text: 'Save one. Save', pieces: twice('Save') }).kind, 'saved')
  const both = w.record({ ...four, text: 'Save Save', pieces: [save('a'), save('b')] })
  assert.equal(both.kind === 'saved' && both.outcomes.length, 2)
})
