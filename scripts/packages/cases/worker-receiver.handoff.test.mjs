import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { isDeepStrictEqual } from 'node:util'
import { inspectAdmission, reserveAttempt } from '@aiur/group-runner/attempt'
import { codexTurn } from '@aiur/group-runner/codex'
import { previewProfile, runProfiledTurn } from '@aiur/group-runner/profile'
import { recoverAttempt } from '@aiur/group-runner/recovery'
import { openSession } from '@aiur/group-runner/session'
import { sessionStore } from '@aiur/group-runner/store'
import { planSkills } from '@aiur/group-skills/manifest'

// Installed owners and a real reservation database. Simulated: claim ownership, the host's memory of each approved call limit, both receivers, transport and clock.
// The confirming receiver keeps its own record, and shows Runner's rule only. No live client is known to attest these receipts.
const hash = text => createHash('sha256').update(text).digest('hex')
const brief = 'Independent review. Read the assigned revision only.'
const guide = 'Compare the approved behavior with this exact commit.'
const path = '.agents/skills/review/SKILL.md', ticket = 'Review PR 8 at H1'
const payload = { inputHash: hash(ticket), revision: 'H1', deadlineMs: 500, limitRef: 'offline' }
const intent = { key: 'review-8', intentDigest: hash('approved'), coordinated: { work: '42', generation: '5', child: 'review' } }
const clock = () => 100
const wrongCalls = [undefined, null, -1, .5, '1', 2]
/** Runner does not save a call limit, so the host compares the reported tools and limit with what it approved for that same turn. */
const within = (seen, ceiling) => isDeepStrictEqual(seen?.tools, ['read']) &&
  Number.isSafeInteger(seen.callsPerTurn) && seen.callsPerTurn >= 0 && seen.callsPerTurn <= ceiling

function assignment(attempt) {
  const pins = [{ id: 'review', action: 'aiur-review', path, sha256: hash(guide), clients: ['codex'] }]
  const skills = { client: 'codex', files: new Map([[path, Buffer.from(guide)]]), grants: new Set(['review']),
    manifest: structuredClone(pins), maxBytes: 1000 }
  return {
    project: 'game', ticket, skills,
    profile: { project: 'game', revision: 'policy', checkout: 'H1', role: 'review', step: 'check', pins, requiredTools: ['read'],
      blocks: [{ origin: 'role/review', body: brief, digest: hash(brief) }],
      guides: [{ origin: 'role/review', query: '/review', operation: 'guide.review', major: 1, id: 'review' }] },
    directory: { host: 'local', installed: {}, catalog: [{ operation: 'guide.review', major: 1, guide: 'aiur-review',
      hosts: ['local'], effect: 'read', aliases: ['/review'], example: path }] },
    run: { binding: { attempt, generation: '5', route: 'local', account: 'owner', model: 'test', role: 'review' },
      step: 'check', revision: 'H1', hosted: false, progressIntervalMs: 0, optional: [], maxGuideBytes: 1000,
      tools: { required: [], permitted: ['read'] }, limits: { turns: 1, callsPerTurn: 1, deadlineMs: 500, spendCap: 'offline' } },
  }
}

// A restart keeps this record and nothing else.
function record() {
  return { saved: undefined, owner: '5', opens: 0, receipts: [], deliveries: [], turns: [] }
}

function journal(state) {
  return { owns: (_, generation) => generation === state.owner, transact(_, decide) {
    const { result, save } = decide(structuredClone(state.saved))
    if (save) state.saved = structuredClone(save)
    return result
  } }
}

// The receiver writes down what reached it, before its reply is lost. The checkout is its own configured one, reported and not measured.
function inbox(file) {
  const db = new DatabaseSync(file)
  db.exec('CREATE TABLE IF NOT EXISTS dispatched (attempt TEXT PRIMARY KEY, seen TEXT NOT NULL) STRICT')
  return { save: (attempt, seen) => db.prepare('INSERT INTO dispatched VALUES (?, ?)').run(attempt, JSON.stringify(seen)), close: () => db.close() }
}

function receiver(state, { withhold, unsupported, role = 'review', revision = 'H1', delivered = () => {}, log, change = {} } = {}) {
  let effective, asked
  return {
    ...(unsupported && { unsupported }),
    async open() { state.opens++; return 'session' },
    async find() { return null },
    async restrict(session, rules) { effective = { ...rules, ...change }; return { ...effective, session, role, model: 'test', revision } },
    async receipts(session, query) { asked = { session, ...query }; return structuredClone(state.receipts) },
    async deliver(session, step, { digest, body }, scope) {
      assert.equal(hash(body), digest)
      state.deliveries.push(digest)
      if (digest !== withhold) state.receipts.push({ session, step, digest, scope })
      delivered(state.deliveries.length)
      throw Error('Delivery reply lost')
    },
    async turn(session, { prompt, deadlineMs, spendCap }, { binding }) {
      state.turns.push(prompt)
      const guides = state.receipts.filter(row => row.session === session && row.step === asked.step && row.scope === asked.scope).map(row => row.digest)
      log?.save(binding.attempt, { binding, session, turn: state.turns.length, inputHash: hash(prompt), revision, deadlineMs, limitRef: spendCap, ...effective, guides })
      throw Error('Turn reply lost')
    },
  }
}

const start = (input, state, options) => runProfiledTurn(input, receiver(state, options), journal(state), clock)

async function refuseNative(attempt, db) {
  const calls = []
  const state = record()
  const note = name => () => { calls.push(name) }
  const { provider } = codexTurn({ key: intent.key, reservations: db, sessions: journal(state), now: clock,
    access: note('access'), grant: note('grant'), start: note('start'), read: note('read'), observe: note('observe'), cancel: note('cancel') })
  const refused = async (change, unmet) => {
    const input = assignment(attempt)
    change(input)
    assert.deepEqual(previewProfile(input, clock, provider), { kind: 'unsupported', unmet })
    assert.deepEqual(await runProfiledTurn(input, provider, journal(state), clock), { kind: 'unsupported', unmet })
    assert.deepEqual([calls, state.saved], [[], undefined])
  }
  await refused(() => {}, ['receiver guides', 'receiver generation'])
  await refused(input => { delete input.run.binding.generation }, ['receiver guides'])
  await refused(input => { input.profile.blocks = [] }, ['profile'])
  await refused(input => { input.skills.files.delete(path) }, ['missingFile ' + path])
}

async function refuseChanges(attempt) {
  const none = async (change, options, expected, sent, opens = 0) => {
    const input = assignment(attempt), state = record()
    change(input, state)
    const { kind, unmet } = await start(input, state, options?.(input, state))
    assert.deepEqual({ kind, unmet }, { kind: 'unsupported', unmet: expected })
    assert.deepEqual([state.deliveries.length, state.turns, state.opens], [sent, [], opens])
    // A refusal before opening saves no row. One after it keeps the session, retired and without a turn.
    assert.deepEqual(state.saved && [state.saved.session, state.saved.retired, state.saved.turns], opens ? ['session', true, 0] : undefined)
  }
  await none(input => { input.profile.blocks = [] }, undefined, ['profile'], 0)
  await none(input => { input.skills.files.delete(path) }, undefined, ['missingFile ' + path], 0)
  await none((_, state) => { state.owner = '6' }, undefined, ['permissions'], 0)
  await none(() => {}, () => ({ revision: 'H2' }), ['checkout'], 0, 1)
  for (const callsPerTurn of wrongCalls) await none(() => {}, () => ({ change: { callsPerTurn } }), ['call limit'], 0, 1)
  // The claim or the guide grant changes after every body arrived.
  await none(() => {}, (_, state) => ({ delivered: n => { if (n === 2) state.owner = '6' } }), ['permissions'], 2, 1)
  await none(() => {}, ({ skills }) => ({ delivered: n => { if (n === 2) skills.grants.clear() } }), ['permissions'], 2, 1)
}

// Neither silence nor a false claim replaces a check at the point of use. The facts change after an accepted preview.
async function ignoreClaims(attempt) {
  for (const [unsupported, answer] of [[undefined, 'unknown'], [[], 'declared']]) {
    for (const [change, options, expected] of [
      [state => { state.owner = '6' }, {}, ['unsupported', ['permissions']]],
      [() => {}, { revision: 'H2' }, ['unsupported', ['checkout']]],
      [() => {}, { role: 'code' }, ['unsupported', ['role']]],
      [() => {}, { withhold: hash(guide) }, ['pending', undefined]],
      [() => {}, { unsupported: ['guides'] }, ['unsupported', ['receiver guides']]],
    ]) {
      const input = assignment(attempt), state = record()
      const seen = previewProfile(input, clock, receiver(state, { unsupported }))
      assert.deepEqual([seen.kind, seen.receiver, state.saved], ['preview', answer, undefined])
      change(state)
      const { kind, unmet } = await start(input, state, { unsupported, ...options })
      assert.deepEqual([kind, unmet, state.turns], [...expected, []])
    }
  }
}

// An adapter can fail to answer, or answer nonsense. Neither starts anything new, crashes the caller or loses a saved turn.
async function survivePoorLimits(attempt) {
  const limited = (state, get, grant) => {
    const provider = receiver(state)
    if (grant) provider.funding = grant
    return Object.defineProperty(provider, 'unsupported', { get })
  }
  const begin = (input, state, get, grant) => runProfiledTurn(input, limited(state, get, grant), journal(state), clock)
  const poor = [() => { throw Error('Private adapter state') }, () => null, () => 'guides', () => ['guide'], () => ['toString']]
  const unknown = { kind: 'unsupported', unmet: ['receiver unknown'] }
  for (const get of poor) {
    const input = assignment(attempt), state = record()
    assert.deepEqual(previewProfile(input, clock, limited(state, get)), unknown)
    assert.deepEqual(await begin(input, state, get), unknown)
    assert.deepEqual([state.opens, state.deliveries, state.turns, state.saved], [0, [], [], undefined])
    // The same limits on an existing open turn keep it and send nothing.
    assert.equal((await begin(input, state, () => [])).kind, 'uncertain')
    assert.equal((await begin(input, state, get)).kind, 'uncertain')
    assert.deepEqual([state.opens, state.turns, state.saved.turnOpen, state.saved.turns], [1, [ticket], true, 1])
  }
  const input = assignment(attempt), state = record()
  input.run.binding.funding = 'hold'
  let limits = []
  const result = await begin(input, state, () => limits, () => { limits = ['guides']; return true })
  assert.deepEqual([result, state.opens, state.saved], [{ kind: 'unsupported', unmet: ['receiver guides'] }, 0, undefined])
}

async function rejectOldReceipts(attempt) {
  for (const age of [
    input => { input.run.revision = input.profile.checkout = 'H0' },
    (input, state) => { input.run.binding.generation = state.owner = '4' },
  ]) {
    const past = record(), input = assignment(attempt)
    age(input, past)
    assert.equal((await start(input, past, { revision: input.run.revision })).kind, 'uncertain')
    assert.equal(past.receipts.length, 2)
    const state = { ...record(), receipts: past.receipts }
    const result = await start(assignment(attempt), state, { withhold: hash(guide) })
    assert.deepEqual([result.kind, result.missing, state.turns], ['pending', [hash(guide)], []])
  }
}

const note = body => ({ body, digest: hash(body) }), A = note('role'), B = note('guide'), C = note('changed guide'), O = note('optional guide')
const list = (...guides) => guides.map(({ digest }) => digest)

/** One attempt in real files. Every step and every recovery opens them again. Only the receiver's record knows what it was given. */
async function attemptIn(root) {
  const dir = mkdtempSync(join(root, 'guides-')), file = join(dir, 'runner.sqlite'), seenFile = join(dir, 'receiver.sqlite'), approved = { turns: [], latest: undefined }, seen = { opens: 0, turns: [], cancels: 0 }, receipts = []
  using db = new DatabaseSync(file)
  const { attempt } = reserveAttempt(intent, db), grant = { ...intent.coordinated, attempt, owned: true, holdsClear: true, host: true, spend: true }
  assert.deepEqual(reserveAttempt(intent, db, { attempt, payload, grant }), { attempt, admitted: true })
  sessionStore(db, 'create')
  const { run: { binding } } = assignment(attempt)
  async function use(required, { send = true, lose = true, optional = false, ceiling = 1, calls = ceiling } = {}) {
    using again = new DatabaseSync(file)
    let effective
    approved.latest = ceiling
    const session = await openSession({ ...assignment(attempt).run, required, limits: { turns: 2, callsPerTurn: ceiling, deadlineMs: 500, spendCap: 'offline' },
      optional: [{ id: 'o', digest: O.digest, about: 'o', load: async () => O.body }] }, {
      async open() { seen.opens++; return 'session' }, async find() { return null }, async receipts() { return receipts },
      async restrict(id, rules) { effective = { ...rules, callsPerTurn: calls }; return { ...effective, session: id, role: 'review', model: 'test', revision: 'H1' } },
      async deliver(id, step, { digest }, scope) { receipts.push({ session: id, step, digest, scope }) },
      async turn() {
        const turn = seen.turns.push(list(...required, ...(optional ? [O] : []))), log = inbox(seenFile)
        approved.turns.push(ceiling)
        log.save(attempt + '/' + turn, { turn, ...effective })
        log.close()
        if (lose) throw Error('Turn reply lost')
        return { output: 'ok' }
      },
    }, { ...sessionStore(again), owns: () => true }, clock)
    assert.equal(session.kind, 'ready')
    if (optional) assert.equal(await session.loadOptional('o'), true)
    if (send) assert.equal((await session.turn(ticket)).kind, lose ? 'uncertain' : 'done')
  }
  const row = () => { using again = new DatabaseSync(file, { readOnly: true }); return again.prepare('SELECT state FROM sessions').get().state }
  const counted = turn => { using log = new DatabaseSync(seenFile, { readOnly: true }); return JSON.parse(log.prepare('SELECT seen FROM dispatched WHERE attempt=?').get(attempt + '/' + turn).seen) }
  /** What a new reader gets if the owner reports these guides. It changes nothing. A host that does not accept the report passes on no answer. */
  async function recover(guides, facts = {}, accepted = true) {
    using again = new DatabaseSync(file, { readOnly: true })
    const before = structuredClone([seen, row()]), answers = []
    for (const access of ['result', 'status']) answers.push(await recoverAttempt(intent.key, 0, { reservations: again, sessions: sessionStore(again, 'observe'), access: () => access,
      async lookup() { return accepted ? { binding, generation: '5', ...payload, session: 'session', turn: seen.turns.length, disposition: 'Started', events: [], ...facts, ...(guides !== undefined && { guides }) } : undefined },
      async cancel() { seen.cancels++ } }))
    assert.deepEqual([seen, row()], before)
    const [result, status] = answers
    if (result === 'uncertain') return assert.equal(status, result) ?? result
    assert.deepEqual(status, { attempt, disposition: result.disposition, events: [] })
    return result.unconfirmedTurn ? 'turn ' + result.unconfirmedTurn + ' unknown' : result.requiredGuides ?? 'not known'
  }
  return { file, seen, approved, use, counted, recover }
}

/** A lost answer, a later setup, a turn without guides and a row from an older Runner. */
async function compareGuides(root) {
  const stopped = { disposition: 'Terminal', exit: 0 }
  const check = async ({ recover }, rows, facts) => { for (const [expected, ...lists] of rows) for (const guides of lists) assert.equal(await recover(guides, facts), expected, JSON.stringify(guides)) }
  const lost = await attemptIn(root)
  await lost.use([A, B])
  await check(lost, [['reported', list(A, B), list(B, A)], ['uncertain', list(A), list(A, C), [], String(list(A, B)), null], ['not known', undefined]])
  for (const facts of [{ turn: 2 }, { inputHash: hash('other') }]) await check(lost, [['uncertain', list(A, B)]], facts)
  const extra = await attemptIn(root)
  await extra.use([A, B], { optional: true })
  await check(extra, [['reported', extra.seen.turns[0]]])

  const later = await attemptIn(root)
  await later.use([A, B], { lose: false })
  await later.use([A, C], { send: false })
  // The open session has A and C now. Turn 1 never had C.
  await check(later, [['reported', list(A, B)], ['uncertain', list(A, C), []], ['not known', undefined]], stopped)
  await later.use([A, C])
  await check(later, [['reported', list(A, C)], ['uncertain', list(A, B)]])
  await check(later, [['turn 2 unknown', list(A, B), list(A, C)]], { ...stopped, turn: 1 })
  assert.deepEqual(later.seen, { opens: 1, turns: [list(A, B), list(A, C)], cancels: 0 })

  const none = await attemptIn(root)
  await none.use([])
  await check(none, [['not known', undefined, [], list(C)]])
  const older = await attemptIn(root)
  await older.use([A, B])
  { using db = new DatabaseSync(older.file); db.exec("UPDATE sessions SET state=json_remove(state, '$.turnGuides')") }
  await check(older, [['not known', undefined, [], list(A), list(A, B)]])
}

/** The counted turn keeps the limit that it ran with. The same tools with a higher limit later say nothing about it. */
async function compareCalls(root) {
  for (const calls of [0, 1]) {
    const job = await attemptIn(root)
    await job.use([A], { lose: false, calls })
    await job.use([A], { send: false, ceiling: 2 })
    const first = job.counted(1), { turns: [ceiling], latest } = job.approved
    assert.deepEqual([first, ceiling, latest], [{ turn: 1, tools: ['read'], callsPerTurn: calls }, 1, 2])
    const reports = [first, ...[0, 1, ...wrongCalls].map(callsPerTurn => ({ ...first, callsPerTurn })), { ...first, tools: ['read', 'write'] }]
    const answers = async accept => { const all = []; for (const report of reports) all.push(await job.recover(list(A), { disposition: 'Terminal', exit: 0 }, accept(report))); return all }
    const expected = [...Array(3).fill('reported'), ...Array(wrongCalls.length + 1).fill('uncertain')]
    assert.deepEqual(await answers(report => within(report, ceiling)), expected)
    // Controls: a host that trusts the newer setup, and one that ignores the limit.
    const passing = (...good) => reports.map(report => report.tools.length === 1 && (good.includes(report.callsPerTurn) || good.length === 0) ? 'reported' : 'uncertain')
    assert.deepEqual(await answers(report => within(report, latest)), passing(0, 1, 2))
    assert.deepEqual(await answers(report => within({ ...report, callsPerTurn: 0 }, ceiling)), passing())
    assert.deepEqual(job.seen, { opens: 1, turns: [list(A)], cancels: 0 })
  }
}

test('a coordinated role starts only at a receiver that confirms it, and a restart reads the original turn', async t => {
  const root = mkdtempSync(join(tmpdir(), 'receiver-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const file = join(root, 'runner.sqlite')
  let attempt
  {
    using db = new DatabaseSync(file)
    attempt = reserveAttempt(intent, db).attempt
    const grant = { ...intent.coordinated, attempt, owned: true, holdsClear: true, host: true, spend: true }
    assert.deepEqual(reserveAttempt(intent, db, { attempt, payload, grant }), { attempt, admitted: true })
    await refuseNative(attempt, db)
    // The refusal used neither the admission nor the session record.
    assert.equal(inspectAdmission(intent, db, { attempt, payload }), 'admitted')
  }
  await refuseChanges(attempt)
  await ignoreClaims(attempt)
  await survivePoorLimits(attempt)
  await rejectOldReceipts(attempt)
  await compareGuides(root)
  await compareCalls(root)

  const input = assignment(attempt), state = record()
  const { stage } = planSkills({ ...input.skills, selected: ['aiur-review'], requireAll: true })
  const expected = [hash(brief), stage[0].sha256]
  const held = await start(input, state, { withhold: expected[1] })
  assert.deepEqual([held.kind, held.missing, state.turns], ['pending', [expected[1]], []])
  // Restart. The kept receipt is read again and only the missing guide is sent.
  const seenFile = join(root, 'receiver.sqlite')
  {
    const log = inbox(seenFile)
    assert.equal((await start(input, state, { log })).kind, 'uncertain')
    log.close()
  }
  assert.deepEqual(state.deliveries, [...expected, expected[1]])
  assert.deepEqual(state.receipts.map(row => row.digest), expected)
  assert.deepEqual(state.turns, [ticket])
  // The turn reply was lost. Another start sends nothing. A reader finds the original turn by key.
  assert.equal((await start(input, state)).kind, 'uncertain')
  assert.deepEqual([state.deliveries.length, state.turns.length], [3, 1])
  using db = new DatabaseSync(file, { readOnly: true })
  const { binding } = input.run
  // A second process reads the receiver's own record. It holds the ticket, tools, call limit and guides that arrived.
  const read = `const { DatabaseSync } = require('node:sqlite'), [file, attempt] = process.argv.slice(1)
    process.stdout.write(new DatabaseSync(file, { readOnly: true }).prepare('SELECT seen FROM dispatched WHERE attempt=?').get(attempt).seen)`
  const observed = JSON.parse(execFileSync(process.execPath, ['-e', read, seenFile, attempt], { encoding: 'utf8' }))
  assert.deepEqual(observed, { binding, session: 'session', turn: 1, ...payload, tools: ['read'], callsPerTurn: 1, guides: expected })
  // Runner compares the attempt, ticket, checkout, deadline, spend limit, turn and required guides. This host also compares the tools and the call limit that it approved.
  let cancels = 0
  const recover = (change = seen => seen, access = 'status') => recoverAttempt(intent.key, 0, { reservations: db, sessions: journal(state), access: () => access,
    async lookup() {
      const seen = change(observed)
      if (!within(seen, input.run.limits.callsPerTurn)) return
      const { tools: _, callsPerTurn: __, ...facts } = seen
      return { ...facts, generation: seen.binding.generation, disposition: 'Started', events: [] }
    }, async cancel() { cancels++ } })
  assert.deepEqual(await recover(), { attempt, disposition: 'Started', events: [] })
  assert.deepEqual(await recover(undefined, 'result'), { attempt, disposition: 'Started', events: [], requiredGuides: 'reported' })
  const wrong = {
    missing: () => undefined, 'missing guide': seen => ({ ...seen, guides: [expected[0]] }), 'missing tools': seen => ({ ...seen, tools: undefined }),
    'tools as text': seen => ({ ...seen, tools: 'read' }), 'guides as text': seen => ({ ...seen, guides: String(expected) }),
    'other ticket': seen => ({ ...seen, inputHash: hash('Review PR 9') }), 'other guide': seen => ({ ...seen, guides: [expected[0], hash('other')] }),
    ...Object.fromEntries(wrongCalls.map(callsPerTurn => ['call limit ' + JSON.stringify(callsPerTurn), seen => ({ ...seen, callsPerTurn })])),
    'extra tool': seen => ({ ...seen, tools: ['read', 'write'] }), 'other worker': seen => ({ ...seen, binding: { ...seen.binding, account: 'other' } }),
    'other limit': seen => ({ ...seen, limitRef: 'larger' }), 'other session': seen => ({ ...seen, session: 'other' }),
    'stale claim': seen => ({ ...seen, binding: { ...seen.binding, generation: '4' } }), 'stale checkout': seen => ({ ...seen, revision: 'H0' }), 'other turn': seen => ({ ...seen, turn: 2 }),
  }
  for (const [name, change] of Object.entries(wrong)) {
    assert.equal(await recover(change), 'uncertain', name)
    // A failed read would also end as uncertain. The original row must still recover, with nothing sent or canceled.
    assert.deepEqual(await recover(), { attempt, disposition: 'Started', events: [] }, name)
    assert.deepEqual([state.turns, cancels], [[ticket], 0], name)
  }
})
