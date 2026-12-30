// Two logins use the packed packages in a clean project. Each command is a new process, so only the file connects them.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
// The example and these entries are used as text. The types make a change of their sources select this test.
import type { acceptance, checkEarned } from '../../group-tickets/src/acceptance.ts'
import type { repair } from '../../group-tickets/src/repair.ts'
import type { openHost } from '../examples/outcomes.mts'
import type { findRepeat, Repeat } from '../src/repeat.ts'
import type { submitIntake } from '../src/submit.ts'

type Installed = [typeof acceptance, typeof checkEarned, typeof repair, typeof openHost, typeof findRepeat, typeof submitIntake]
const entries = {
  '../../group-tickets/src/close.ts': '@aiur/group-tickets/close', '../../group-tracker/src/submission.ts': '@aiur/group-tracker/submission',
  '../../work-claims/src/claim.ts': '@aiur/work-claims/claim', '../../work-claims/src/commit.ts': '@aiur/work-claims/commit',
  '../src/outcomes.ts': '@aiur/group-intake/outcomes', '../src/submit.ts': '@aiur/group-intake/submit',
}
const slugs = ['group-intake', 'group-tickets', 'group-tracker', 'work-claims']

// Each command starts a new process. Tickets and Intake use their installed entries. Grants, probes and priority are simulated.
const caller = `import { readFileSync, writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { deserialize, serialize } from 'node:v8'
import { isDeepStrictEqual as same } from 'node:util'
import { repair } from '@aiur/group-tickets/repair'
import { coverOutcome } from '@aiur/group-intake/outcomes'
import { findRepeat } from '@aiur/group-intake/repeat'
import { submitIntake } from '@aiur/group-intake/submit'
import { acceptance, checkEarned } from '@aiur/group-tickets/acceptance'
import { intakeTracker } from '@aiur/group-tracker/submission'
import { claim } from '@aiur/work-claims/claim'
import { commitEffect } from '@aiur/work-claims/commit'
import { closeIfCurrent } from '@aiur/group-tickets/close'
const [, , login, command, ...rest] = process.argv, settings = () => JSON.parse(readFileSync('settings.json', 'utf8'))
const { file, project } = settings(), database = new DatabaseSync(file, { timeout: 20000 }), workKey = 'door-opens', desktop = { target: 'prod', cohort: 'desktop' }, check = 'door opens'
database.exec('CREATE TABLE IF NOT EXISTS proof (project TEXT PRIMARY KEY, saved TEXT); CREATE TABLE IF NOT EXISTS source (project TEXT, source TEXT, key TEXT, PRIMARY KEY (project, source));' +
  ['reopened', 'raised'].map(table => 'CREATE TABLE IF NOT EXISTS ' + table + ' (project TEXT, key TEXT, source TEXT, PRIMARY KEY (project, key))').join(';'))
const one = (sql, ...values) => database.prepare(sql).get(project, ...values), run = (sql, ...values) => database.prepare(sql).run(project, ...values)
function accessAt(asked) {
  const now = settings()
  if (asked !== project || now.project !== project || now.file !== file || !Object.hasOwn(now.logins, login)) return
  const user = now.logins[login]
  if (user.access === 'publish' && (!Number.isSafeInteger(user.grant) || user.grant < 1)) return
  return { ...user, links: now.links, priority: now.priority, supported: now.supported }
}
function locked(step, asked = project, allowed = ['publish'], refused = () => ({ kind: 'denied' })) {
  const abort = error => { if (database.isTransaction) database.exec('ROLLBACK'); throw error }
  database.exec('BEGIN IMMEDIATE')
  try {
    const now = accessAt(asked)
    if (!allowed.includes(now?.access)) { database.exec('ROLLBACK'); return refused() }
    const finish = result => {
      if (!same(now, accessAt(asked))) { database.exec('ROLLBACK'); return refused() }
      database.exec('COMMIT')
      return result
    }
    const answer = step(now)
    return answer instanceof Promise ? answer.then(finish).catch(abort) : finish(answer)
  } catch (error) { return abort(error) }
}
const records = () => deserialize(one('SELECT saved FROM project WHERE id = ?').saved)
const saveRecords = saved => database.prepare('UPDATE project SET saved = ? WHERE id = ?').run(serialize(saved), project)
const savedProof = () => JSON.parse(one('SELECT saved FROM proof WHERE project = ?')?.saved ?? 'null')
const keepProof = saved => run('INSERT OR REPLACE INTO proof VALUES (?, ?)', JSON.stringify(saved))
const latest = saved => saved?.restored.at(-1)?.earned ?? saved?.original ?? null
const newest = () => latest(savedProof())
const step = (ref, generation) => ({ scope: project, ref, generation, outcome: 'O1', version: 1, workKey })
const promise = (step, now) => ({ scope: project, ref: step.ref, generation: step.generation, version: 'v', complete: now.links !== false, steps: [{ ...step, status: 'active' }], agreements: [{ ...step, end: { kind: 'live', branch: 'main', ...desktop, check }, agreedMs: 1 }] })
const current = earned => step(earned.ref, earned.generation)
const unique = (rows, item) => { if (!rows.some(old => same(old, item))) rows.push(item) }
const runsOf = rows => rows.filter(row => row.ranMs !== null || !rows.some(other => other.ranMs !== null && same({ ...other, ranMs: null }, row)))

function showTicket(key, open) {
  const saved = records(), ref = saved.intake.keys.get(JSON.stringify([project, key])), ticket = saved.intake.tickets.get(ref)
  if (!ticket?.needs.includes(key) || ticket.open === open) return
  ticket.open = open
  ticket.revision = 'r' + ++saved.count
  saveRecords(saved)
}

function assess(now, saved, checks = []) {
  const reserved = database.prepare('SELECT key FROM reopened WHERE project = ?').all(project).map(row => row.key)
  return repair({ ...saved, reserved }, promise(current(latest(saved)), now), {
    evidence: checks.filter(c => c.run.cohort === 'desktop').map(c => c.row),
    elsewhere: checks.filter(c => c.run.cohort !== 'desktop').map(c => c.row), runs: runsOf(saved.runs),
  })
}

/** Tickets decides from the whole history, even when a second login only wakes to check a hold. */
function decideRepair(now, { source, failure, checks = [], extra = [], weaker = false } = {}) {
  const saved = savedProof(), mine = current(latest(saved))
  if (failure) unique(saved.failures, { ...mine, ...failure })
  for (const row of [...extra, ...checks.map(c => c.run)]) unique(saved.runs, row)
  const answer = assess(now, saved, checks)
  saveDecision(now, saved, answer, source, weaker)
  return answer
}

function saveDecision(now, saved, answer, source, weaker = false) {
  if (answer.state === 'open') {
    const key = weaker ? 'naive ' + source : answer.key
    if (answer.start || weaker) {
      const report = one('SELECT source FROM source WHERE project = ? AND key = ? ORDER BY rowid', key)
      run('INSERT OR IGNORE INTO reopened VALUES (?, ?, ?)', key, source ?? report?.source ?? 'check')
    }
    showTicket(key, true)
    if (answer.confirmed && now.priority === 'open') {
      const origin = one('SELECT source FROM reopened WHERE project = ? AND key = ?', key).source
      run('INSERT OR IGNORE INTO raised VALUES (?, ?, ?)', key, origin)
    }
  }
  if (answer.state === 'restored') {
    saved.restored.push({ earned: answer.earned, covers: answer.covers })
    showTicket(answer.key, false)
  }
  if (answer.state !== 'unknown') saved.waiting = answer.waiting ?? []
  saved.state = answer.state
  keepProof(saved)
}

/** This example has one independently recorded observation per exact report version. The login cannot name its own failure time. */
function observe(now, signal, weaker) {
  const { report, missed, key } = signal
  if (missed.cohort !== 'phone' || !now.supported.includes(missed.cohort)) return
  const row = JSON.parse(readFileSync('observations.json', 'utf8'))[report.ref]
  if (!row || row.file !== file || row.project !== project || row.version !== report.version || row.target !== missed.target || row.cohort !== missed.cohort) return
  if (key) run('INSERT OR IGNORE INTO source VALUES (?, ?, ?)', report.ref, key)
  const { receipt, at, failedMs } = row
  decideRepair(now, { source: report.ref, failure: { ...missed, source: 'witness', receipt, at, failedMs }, weaker })
}
const store = (judged, weaker) => ({ transact: (asked, decide) => locked(now => {
  const { access, wording, release, supported, priority } = now
  const answer = decide(records().ledger, { ms: Date.now(), access, wording: wording === true, release: release === true, next() { throw Error('nothing is made here') },
    proof: newest, supported: ({ cohort }) => supported.includes(cohort), priority: () => priority })
  if (answer.kind === 'repeat') observe(now, answer.signal, weaker)
  // An older message can have independent evidence even though Intake cannot attach it to the repair.
  if (answer.kind === 'held' && answer.why === 'report before proof' && judged.kind === 'same fault') observe(now, judged, false)
  return answer
}, asked, ['publish', 'history'], () => decide({ messages: new Map(), outcomes: new Map() }, { ms: Date.now(), access: 'denied' })) })

function probe(mine, { at, observedMs, ranMs = null, cohort = 'desktop', receipt = 'video of Tim ' + cohort + ' ' + at + ' ' + observedMs }, passed = true) {
  const place = { target: 'prod', cohort }
  const row = { ...mine, ...place, observedMs, facts: { kind: 'live', landing: { branch: 'main', landed: true, changes: ['c'] },
    serving: { target: 'prod', build: 'b', changes: ['c'], at }, exposure: { ...place, enabled: true, at },
    use: { ...place, check, passed, independent: true, receipt, build: 'b', at } } }
  return { row, run: { ...place, at, check, receipt, ranMs } }
}
const [at, observedMs] = rest.map(Number)
const compared = () => locked(() => { const { ref, generation, at, observedMs } = newest(); return { ref, generation, at, observedMs } })
function plan(now, saved = savedProof()) {
  if (!latest(saved)) return null
  const answer = assess(now, saved)
  if (answer.state !== 'open') return null
  if (rest[0] && one('SELECT key FROM source WHERE project = ? AND source = ?', rest[0])?.key !== answer.key) return null
  const intent = { project, file, login, key: answer.key, grant: now.grant, report: rest[0] || null }
  return { intent, answer }
}

const intentFor = now => plan(now)?.intent ?? null

/** Bind the installed owners to the same locked SQLite snapshot. No external calls while holding it. */
async function fileRepair(now, intent) {
  if (intent.grant !== now.grant || intent.login !== login || intent.project !== project || intent.file !== file) return { kind: 'denied' }
  const history = savedProof(), currentPlan = plan(now, history)
  if (!same(currentPlan?.intent, intent)) return null
  saveDecision(now, history, currentPlan.answer)
  const saved = records(), { intake, ledger } = saved, next = () => String(++saved.count), { key, report } = intent
  const owns = asked => same(accessAt(asked), now)
  const bind = data => ({ transact(asked, decide) {
    if (!owns(asked)) throw Error('access changed')
    return decide(data, { ms: Date.now(), access: now.access, wording: now.wording === true, release: now.release === true, grant: String(now.grant), next, canReceive: () => null, idle: () => null, recorded: () => null })
  } })
  const leases = { transact: (asked, decide) => bind(intake).transact(asked, ({ claims }, { ms }) => decide(claims, ms)) }
  const tracker = intakeTracker(bind(intake), { claim: request => claim(request, leases), commit: commitEffect, close: closeIfCurrent },
    { id: login, grant: String(now.grant) })
  const desk = { tracker, tell: tracker.tell, grant: (actor, asked) => actor === login && owns(asked) ? now.grant : undefined,
    approve: async () => owns(project), covers: (needs, ticket) => needs.filter(need => ticket.needs.includes(need)) }
  const first = await submitIntake({ project, actor: login, workKey: key, needs: [key], consumer: 'O1' }, desk)
  if (!first.ref) return { kind: first.kind }
  const covered = report && await coverOutcome({ project, ref: report, version: 1, actor: login }, bind(ledger),
    { ...desk, covers: (needs, ticket) => ticket.ref === first.ref && ticket.needs.includes(key) ? [...needs] : [] })
  saveRecords(saved)
  return { repair: first.ref, ...(covered && { kind: covered.kind, ticket: covered.outcome?.steps[0].ticket }) }
}

const commands = {
  /** The first ticket is merged and Done. */
  finish: () => locked(() => { const saved = records(), { ticket } = saved.ledger.outcomes.get('O1').versions[0].steps[0]; saved.intake.tickets.get(ticket).open = false; saveRecords(saved); return ticket }),
  prove: () => locked(now => {
    const { ledger, intake } = records(), ref = ledger.outcomes.get('O1').versions[0].steps[0].ticket, mine = step(ref, String(intake.tickets.get(ref).generation))
    const weaker = rest[2] === 'anyway', { ranMs, phone } = rest[2] && !weaker ? JSON.parse(rest[2]) : {}
    const home = probe(mine, { at, observedMs, ranMs }), saved = savedProof()
    const checks = phone ? [home, probe(mine, { ...phone, cohort: 'phone' })] : [home]
    if (!weaker && saved?.failures.length) return decideRepair(now, { checks }).state === 'restored' ? true : 'refused'
    const history = saved ?? { original: null, failures: [], restored: [], waiting: [], runs: [], state: 'unknown' }
    for (const { run } of checks) unique(history.runs, run)
    keepProof(history)
    const { accepted, steps } = acceptance(mine, promise(mine, now), [home.row])
    const earned = steps[0]?.earned, last = latest(saved)
    if (!accepted || !earned) return 'refused'
    if (same(earned, last)) return 'already saved'
    if (last && !weaker && !(observedMs > last.observedMs && at >= last.at)) return 'refused'
    keepProof({ original: earned, failures: [], restored: [], waiting: [], runs: history.runs, state: 'settled' })
    return true
  }),
  /** The probe witnessed the failure at observedMs in this fixture. */
  regress: () => locked(now => {
    const earned = newest(), mine = current(earned), failed = probe(mine, { at, observedMs, ranMs: rest[2] ? Number(rest[2]) : null }, false)
    const { state, key } = checkEarned(earned, promise(mine, now), [failed.row])
    const failure = { ...desktop, at, failedMs: observedMs, source: 'probe', receipt: failed.run.receipt }
    decideRepair(now, { source: 'check', checks: [failed], failure })
    return { state, key }
  }),
  recheck: () => locked(now => decideRepair(now, { extra: rest.map(row => JSON.parse(row)) }).state),
  inspect: () => locked(() => {
    const { state, waiting, failures, restored, runs } = savedProof()
    return { state, waiting, failures: failures.length, proofs: restored.length, runs: runs.length }
  }),
  shut: () => locked(() => { showTicket(rest[0], false); return true }),
  plan: () => locked(intentFor),
  repair: () => {
    const intent = rest[1] ? JSON.parse(rest[1]) : locked(intentFor)
    return intent?.key ? locked(now => fileRepair(now, intent)) : intent
  },
  effects: () => locked(() => ['reopened', 'raised'].map(table => database.prepare('SELECT source FROM ' + table + ' WHERE project = ? ORDER BY rowid').all(project).map(({ source }) => source.split(' ')[0]))),
  tickets: () => locked(() => [...records().intake.tickets].map(([ref, { open, needs, consumers }]) => ({ ref, open, needs, consumers }))),
  compared,
}
const find = () => {
  // The settings move to another project or file while this caller is open.
  if (command === 'moved') { const first = readFileSync('settings.json', 'utf8'); writeFileSync('settings.json', JSON.stringify({ ...settings(), ...JSON.parse(rest[2]) })); process.on('exit', () => writeFileSync('settings.json', first)); rest.length = 2 }
  const judged = command === 'remind' ? { kind: 'reminder' } : { kind: 'same fault', report: { project, ref: rest[0], version: 1 }, missed: { target: 'prod', cohort: rest[1] ?? 'phone' }, proof: rest[2] ? JSON.parse(rest[2]) : compared() }
  const answer = findRepeat({ project, original: { project, ref: 'O1', version: 1, workKey }, judged }, store(judged, command === 'naive'))
  if (command === 'lose') process.kill(process.pid, 'SIGKILL')
  return answer
}
console.log(JSON.stringify(await (commands[command] ?? find)()))
`

test('installed logins open, raise and repair a repeated fault once through a race, a lost reply, a hold, a late proof, two sources and an ended right', async t => {
  const { pack, npm } = await import('../../../scripts/packages/pack.mts')
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'packed-repeat-'))), tar = join(root, 'tar'), project = join(root, 'project')
  t.after(() => { rmSync(root, { recursive: true, force: true }) })
  mkdirSync(tar)
  mkdirSync(project)
  let example = readFileSync(new URL('../examples/outcomes.mts', import.meta.url), 'utf8')
  for (const [source, entry] of Object.entries(entries)) {
    assert.ok(example.includes(`'${source}'`), source)
    example = example.replace(`'${source}'`, `'${entry}'`)
  }
  assert.doesNotMatch(example, /from '\./)
  const put = (name: string, value: unknown) => { writeFileSync(join(project, name), typeof value === 'string' ? value : JSON.stringify(value)) }
  put('package.json', { private: true, type: 'module' })
  put('outcomes.mts', example)
  put('repeat.mjs', caller)
  npm(root, project, ['install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', ...pack(tar, slugs).map(({ file }) => file)])
  assert.deepEqual(readdirSync(join(project, 'node_modules', '@aiur')).sort(), slugs)

  const options = { cwd: project, env: {} }
  function run(...args: string[]) {
    const child = spawnSync(process.execPath, args, { ...options, encoding: 'utf8', timeout: 30_000, killSignal: 'SIGKILL' })
    assert.equal(child.status, 0, args.join(' ') + child.stdout + child.stderr)
    return JSON.parse(child.stdout)
  }
  const intake = (...args: string[]) => run('outcomes.mts', 'settings.json', ...args), repeat = (...args: string[]) => run('repeat.mjs', ...args)
  const race = <T = Repeat,>(...args: string[]) => new Promise<T>((done, fail) => {
    const child = spawn(process.execPath, ['repeat.mjs', ...args], options)
    let out = ''
    child.stdout.on('data', part => { out += part })
    child.on('error', fail).on('close', () => { try { done(JSON.parse(out)) } catch (error) { fail(error) } })
  })
  const all = { access: 'publish', wording: true, release: true, grant: 1 }, plain = { access: 'publish', grant: 7 }
  let observations: Record<string, object> = {}
  let now = { links: true, file: 'records.sqlite', project: 'game', logins: { ann: all, ben: plain } as Record<string, object>, priority: 'open', supported: ['desktop', 'phone'] }
  const allow = (change: Partial<typeof now>) => { now = { ...now, ...change }; put('settings.json', now) }
  const witness = (ref: string, failedMs: number | null, at: number | null, override = {}) =>
    put('observations.json', Object.assign(observations, { [ref]: { project: now.project, file: now.file, version: 1,
      target: 'prod', cohort: 'phone', receipt: 'observation ' + ref, failedMs, at, ...override } }))
  const pair = (at: number, ranMs: number, observedMs: number) => JSON.stringify({ ranMs, phone: { at, ranMs, observedMs } })
  /** One message with one outcome. Every report has its own words, work key and need. */
  function tell(source: string, atMs: number, text: string, workKey: string) {
    put('message.json', { source, revision: 1, by: 'kim', atMs, text, pieces: [{ part: 'door', quote: text, kind: 'outcome', summary: workKey, check: 'See ' + workKey, steps: [{ workKey, needs: ['need of ' + workKey] }] }] })
    return intake('ann', 'record', 'message.json').kind
  }
  function release(ref: string, workKey: string) {
    put('text.json', { ref, version: 1, summary: workKey, check: 'See ' + workKey, steps: [{ workKey, needs: ['need of ' + workKey] }] })
    assert.equal(intake('ann', 'release', 'text.json').kind, 'released')
  }
  /** The first report is O1. Its ticket is Done, and its check passed on a desktop at 20. */
  function start() {
    observations = {}
    put('observations.json', observations)
    assert.equal(tell('chat-1', 5, 'Tim cannot open the door.', 'door-opens'), 'saved')
    release('O1', 'door-opens')
    const { ticket } = intake('ben', 'cover', 'O1', '1').outcome.steps[0]
    assert.equal(repeat('ben', 'finish'), ticket)
    assert.equal(repeat('ben', 'prove', '7', '20'), true)
    return ticket as string
  }
  const refs = () => intake('ann', 'list').outcomes.map(({ ref }: { ref: string }) => ref) as string[]
  type Row = { ref: string, open: boolean, needs: string[], consumers: string[] }
  const open = () => repeat('ben', 'tickets').filter((ticket: Row) => ticket.open) as Row[]

  // Unknown links can hide neither an observed failure nor a conflicting probe receipt.
  allow({ file: 'witness.sqlite' })
  start()
  allow({ links: false })
  assert.equal(repeat('ben', 'regress', '9', '95', '94').state, 'unknown')
  assert.deepEqual(repeat('ben', 'effects'), [[], []])
  allow({ links: true })
  const replayed = repeat('ann', 'recheck')
  const witnessEffects = repeat('ben', 'effects')
  allow({ file: 'uncertain.sqlite' })
  start()
  allow({ links: false })
  assert.equal(repeat('ann', 'prove', '8', '60', JSON.stringify({ ranMs: 29 })), 'refused')
  allow({ links: true })
  assert.equal(repeat('ann', 'regress', '8', '30', '29').state, 'regressed')
  const disputed = repeat('ben', 'prove', '8', '60', JSON.stringify({ ranMs: 40 }))
  const stillOpen = repeat('ann', 'recheck')

  // Identical ticket numbers and grants in another store cannot make this delivery current.
  allow({ file: 'original.sqlite' })
  start()
  const originalKey = repeat('ben', 'regress', '8', '30', '29').key
  const planned = JSON.stringify(repeat('ben', 'plan', ''))
  copyFileSync(join(project, now.file), join(project, 'twin.sqlite'))
  allow({ file: 'twin.sqlite' })
  const foreign = repeat('ben', 'repair', '', planned)
  const foreignOpen = open().length
  allow({ file: 'original.sqlite' })
  assert.equal(repeat('ann', 'prove', '9', '50', JSON.stringify({ ranMs: 40 })), true)
  allow({ priority: 'held' })
  const nextFault = repeat('ann', 'regress', '10', '80', '75')
  assert.notEqual(nextFault.key, originalKey)
  repeat('ann', 'repair')
  repeat('ann', 'shut', nextFault.key)
  allow({ priority: 'open' })
  assert.equal(repeat('ben', 'repair', '', planned), null)
  const otherEffects = repeat('ann', 'effects')
  assert.deepEqual({ replayed, witnessEffects, disputed, stillOpen, foreign: !!foreign?.repair, foreignOpen, otherOpen: open().length, raised: otherEffects[1].length },
    { replayed: 'open', witnessEffects: [['check'], ['check']], disputed: 'refused', stillOpen: 'open', foreign: false, foreignOpen: 0, otherOpen: 0, raised: 1 })
  assert.ok(repeat('ann', 'repair').repair)
  assert.deepEqual([open().length, repeat('ann', 'effects')[1].length], [1, 2])
  allow({ file: 'uncertain.sqlite' })
  assert.equal(repeat('ann', 'prove', '9', '80', JSON.stringify({ ranMs: 70 })), true)

  // Preserve independent observations even when Intake cannot link the old message.
  allow({ file: 'before.sqlite' })
  start()
  assert.equal(repeat('ben', 'prove', '8', '60', JSON.stringify({ ranMs: 40 })), true)
  tell('early', 55, 'It was stuck on a phone.', 'phone-early')
  const early = refs()[1]
  witness(early, 50, 8)
  assert.deepEqual(repeat('ben', 'find', early), { kind: 'held', why: 'report before proof' })
  const beforeRead = repeat('ann', 'recheck')
  assert.deepEqual(repeat('ben', 'effects'), [[], []])
  assert.equal(repeat('ben', 'repair', early), null)

  // No change of proof without all links, and no change of a ticket under a publishing login whose grant has ended.
  allow({ file: 'no-grant.sqlite' })
  start()
  allow({ links: false })
  const missing = repeat('ben', 'prove', '8', '60', JSON.stringify({ ranMs: 40 }))
  allow({ links: true })
  const stayed = repeat('ben', 'compared').observedMs
  const failure = repeat('ben', 'regress', '9', '70', '68')
  assert.ok(repeat('ann', 'repair').repair)
  repeat('ben', 'shut', failure.key)
  allow({ logins: { ann: { access: 'publish' }, ben: plain } })
  assert.deepEqual(repeat('ann', 'repair'), { kind: 'denied' })
  const changed = open().length

  // The other login restores the result after the first reader reserved the work and before it can file.
  allow({ file: 'late-create.sqlite', logins: { ann: all, ben: plain } })
  start()
  tell('again', 40, 'The phone is stuck.', 'phone-late')
  const late = refs()[1]
  witness(late, 38, 8)
  assert.equal(repeat('ann', 'find', late).raise, true)
  release(late, 'phone-late')
  const scheduled = repeat('ann', 'plan', late)
  assert.equal(typeof scheduled.key, 'string')
  assert.equal(repeat('ben', 'prove', '9', '61', pair(9, 48, 61)), true)
  const stale = repeat('ann', 'repair', late, JSON.stringify(scheduled))
  assert.equal(repeat('ann', 'recheck'), 'settled')
  assert.deepEqual({ beforeRead, missing, stayed, changed, stale: !!stale, open: open().length },
    { beforeRead: 'unresolved', missing: 'refused', stayed: 20, changed: 0, stale: false, open: 0 })

  allow({ file: 'records.sqlite' })
  // In this project the new report comes first, and the check of Tickets second.
  allow({})
  const ticket = start()
  assert.equal(tell('chat-2', 30, 'Mia is stuck there on a phone.', 'door-phone'), 'saved')
  assert.equal(tell('chat-3', 31, 'My touch screen does nothing at the gate.', 'gate-touch'), 'saved')
  const [, second, third] = refs()
  witness(second, 28, 8)
  witness(third, 29, 8)

  // The first caller dies after the save. Its hold keeps the rank. A proof from 25 is saved too late: the failure of 28 is known.
  allow({ priority: 'held' })
  assert.equal(spawnSync(process.execPath, ['repeat.mjs', 'ann', 'lose', second], options).signal, 'SIGKILL')
  assert.deepEqual(repeat('ben', 'effects'), [[second], []])
  assert.equal(repeat('ben', 'prove', '8', '25'), 'refused')
  // Then six callers race over two reports.
  allow({ priority: 'open', logins: { ann: { access: 'denied' }, ben: plain } })
  assert.deepEqual(repeat('ann', 'find', second), { kind: 'denied' })
  const answers = await Promise.all([second, second, third, third, second, third].map(ref => race('ben', 'find', ref)))
  const keys = answers.map(answer => answer.kind === 'repeat' && answer.raise && answer.signal.key)
  assert.deepEqual([new Set(keys).size, typeof keys[0]], [1, 'string'])
  const effects = repeat('ben', 'effects')
  assert.deepEqual([effects[0], effects[1].length], [[second], 1])
  const [found] = answers
  assert.ok(found.kind === 'repeat')
  const { key } = found.signal
  assert.deepEqual([found.signal.original.ticket, found.signal.report.ref, found.signal.passed.at, found.signal.missed.cohort], [ticket, second, 7, 'phone'])
  // The same delivery, a reminder and the check of Tickets add nothing, and no answer has private words.
  allow({ logins: { ann: all, ben: plain } })
  assert.equal(tell('chat-2', 30, 'Mia is stuck there on a phone.', 'door-phone'), 'already saved')
  assert.equal(repeat('ben', 'remind').kind, 'status')
  assert.deepEqual(repeat('ben', 'find', second, 'watch'), { kind: 'held', why: 'place not supported' })
  assert.deepEqual(repeat('ben', 'regress', '8', '35'), { state: 'regressed', key })
  assert.deepEqual(repeat('ben', 'effects'), effects)
  assert.doesNotMatch(JSON.stringify([answers, repeat('ben', 'remind')]), /Tim|Mia|kim|chat|stuck/)
  // Two reports and the check share one repair by the key. No words or needs are alike, and each source stays on it.
  release(second, 'door-phone')
  release(third, 'gate-touch')
  const { repair } = repeat('ben', 'repair', second)
  for (const ref of [second, third, second]) assert.deepEqual(repeat('ben', 'repair', ref), { repair, kind: 'covered', ticket: repair })
  assert.deepEqual(repeat('ben', 'repair'), { repair })
  const shared = { ref: repair, open: true, needs: [key, 'need of door-phone', 'need of gate-touch'], consumers: ['O1', second, third] }
  assert.deepEqual(repeat('ben', 'tickets'), [{ ref: ticket, open: false, needs: ['need of door-opens'], consumers: ['O1'] }, shared])
  for (const change of [{ project: 'other' }, { file: 'other.sqlite' }, { logins: { ben: { access: 'Publish' } } }]) assert.deepEqual(repeat('ben', 'moved', second, 'phone', JSON.stringify(change)), { kind: 'denied' }, JSON.stringify(change))

  // Another project in the same file has the same numbers. There the check of Tickets comes first.
  allow({ project: 'other' })
  assert.deepEqual([start(), repeat('ben', 'effects')], [ticket, [[], []]])
  const other = repeat('ben', 'regress', '8', '28')
  const { repair: fix } = repeat('ben', 'repair')
  assert.equal(tell('chat-9', 30, 'Lee sees a black page on a phone.', 'black-page'), 'saved')
  const [, report] = refs()
  witness(report, 29, 8)
  const answer = repeat('ben', 'find', report)
  assert.deepEqual([answer.signal.key, other.state, other.key === key], [other.key, 'regressed', false])
  release(report, 'black-page')
  assert.deepEqual(repeat('ben', 'repair', report), { repair: fix, kind: 'covered', ticket: fix })
  assert.deepEqual(open(), [{ ref: fix, open: true, needs: [other.key, 'need of black-page'], consumers: ['O1', report] }])
  assert.deepEqual(repeat('ben', 'effects'), [['check'], ['check']])

  // A real repair in the first project is proven at 50. Old reports are answered, and a later one can open and raise again.
  allow({ project: 'game' })
  assert.deepEqual([repeat('ben', 'effects'), open()], [effects, [shared]])
  const compared = JSON.stringify(repeat('ben', 'compared'))
  assert.equal(repeat('ben', 'prove', '9', '50', pair(9, 45, 50)), true)
  assert.deepEqual(repeat('ben', 'find', third, 'phone', compared), { kind: 'held', why: 'proof changed' })
  assert.deepEqual(repeat('ben', 'find', third), { kind: 'held', why: 'report before proof' })
  assert.deepEqual(repeat('ben', 'effects'), effects)
  assert.equal(tell('chat-4', 60, 'Stuck again on a phone.', 'door-again'), 'saved')
  const fourth = refs()[3]
  witness(fourth, 58, 9)
  assert.equal(repeat('ben', 'find', fourth).raise, true)
  release(fourth, 'door-again')
  const again = repeat('ben', 'repair', fourth)
  assert.deepEqual([again.ticket === again.repair, again.repair === repair, repeat('ben', 'effects')], [true, false, [[second, fourth], [...effects[1], fourth]]])

  // A login without a right touches no record. These are broken, so any read of them fails.
  copyFileSync(join(project, 'records.sqlite'), join(project, 'broken.sqlite'))
  const broken = new DatabaseSync(join(project, 'broken.sqlite'))
  broken.exec("UPDATE project SET saved = x'00'; UPDATE proof SET saved = 'video of Tim'")
  broken.close()
  put('observations.json', 'unreadable')
  allow({ file: 'broken.sqlite', logins: { ann: { access: 'denied' }, ben: plain } })
  for (const args of [['find', second], ['remind'], ['regress', '9', '70'], ['prove', '10', '80'], ['repair', second], ['effects'], ['tickets'], ['compared'], ['finish'], ['inspect'], ['recheck'], ['shut', key]]) assert.deepEqual(repeat('ann', ...args), { kind: 'denied' }, args[0])
  assert.deepEqual(repeat('ben', 'moved', second, 'phone', JSON.stringify({ project: 'other' })), { kind: 'denied' })
  for (const command of ['remind', 'compared', 'tickets']) assert.notEqual(spawnSync(process.execPath, ['repeat.mjs', 'ben', command], options).status, 0, command)

  // Distinct probe runs use their own receipts. The latest failure still blocks an older proof.
  allow({ file: 'later look.sqlite', logins: { ann: all, ben: plain } })
  start()
  const looks = [repeat('ben', 'regress', '8', '30'), repeat('ben', 'regress', '8', '50'), repeat('ben', 'regress', '8', '35')]
  assert.equal(repeat('ben', 'prove', '8', '40'), 'refused')
  assert.deepEqual([...looks, repeat('ben', 'regress', '8', '50')].map(({ key }) => key), Array(4).fill(looks[0].key))
  assert.deepEqual(repeat('ben', 'effects'), [['check'], ['check']])
  assert.equal(repeat('ben', 'prove', '9', '60', JSON.stringify({ ranMs: 51 })), true)

  // Without any failure, an older proof never replaces a newer one. Else a report that the newer one answered would count again.
  allow({ file: 'older proof.sqlite' })
  start()
  assert.equal(repeat('ben', 'prove', '9', '50'), true)
  for (const [at, observedMs] of [['8', '25'], ['10', '50'], ['8', '55'], ['10', 'unknown']]) assert.equal(repeat('ben', 'prove', at, observedMs), 'refused', at + ' ' + observedMs)
  assert.equal(repeat('ben', 'prove', '9', '50'), 'already saved')
  assert.equal(tell('chat-2', 30, 'Mia is stuck there on a phone.', 'door-phone'), 'saved')
  assert.deepEqual([repeat('ben', 'find', refs()[1]), repeat('ben', 'compared').observedMs, repeat('ben', 'effects')], [{ kind: 'held', why: 'report before proof' }, 50, [[], []]])

  // The phone failed at 50. A desktop check started at 40, finished at 60 and the message arrived at 90.
  allow({ file: 'delayed.sqlite', project: 'game', logins: { ann: all, ben: plain }, priority: 'open' })
  start()
  assert.equal(repeat('ben', 'prove', '8', '60', JSON.stringify({ ranMs: 40 })), true)
  tell('phone', 90, 'I saw the door stick earlier.', 'phone-delay')
  const delayed = refs()[1]
  const inspect = () => repeat('ben', 'inspect')
  for (const mismatch of [{ version: 2 }, { project: 'other' }, { cohort: 'desktop' }, { target: 'test' }]) {
    witness(delayed, 89, 8, mismatch)
    assert.equal(repeat('ben', 'find', delayed).raise, true)
    assert.equal(inspect().failures, 0)
  }
  witness(delayed, null, 8)
  const signal = repeat('ben', 'find', delayed)
  assert.equal(signal.kind, 'repeat')
  assert.doesNotMatch(JSON.stringify(signal), /video of Tim|observation |failedMs|ranMs|phone-delay|receipt/)
  assert.deepEqual(repeat('ben', 'effects'), [[], []], 'a message time cannot establish a new failure')
  assert.equal(repeat('ann', 'recheck'), 'unresolved')
  assert.deepEqual(inspect().waiting.find((row: { cohort: string }) => row.cohort === 'phone'),
    { target: 'prod', cohort: 'phone', why: 'unknown failure' })
  assert.equal(repeat('ann', 'prove', '8', '92', pair(8, 70, 92)), 'refused')
  witness(delayed, 50, 8)
  assert.equal(repeat('ben', 'find', delayed).raise, true)
  assert.equal(inspect().state, 'unresolved')
  assert.equal(repeat('ann', 'repair', delayed), null)
  assert.deepEqual(repeat('ben', 'effects'), [[], []])

  // An independent failed probe can start a repair while a hold prevents a raise. Only one reader can later raise it.
  allow({ priority: 'held' })
  const failed = repeat('ben', 'regress', '9', '95', '94')
  assert.equal(failed.state, 'regressed')
  assert.deepEqual(repeat('ben', 'effects'), [['check'], []])
  release(delayed, 'phone-delay')
  const opened = repeat('ann', 'repair', delayed)
  assert.deepEqual([opened.kind, opened.ticket], ['covered', opened.repair])
  assert.equal(repeat('ann', 'shut', failed.key), true)
  assert.deepEqual(open(), [])
  assert.deepEqual(repeat('ben', 'repair', delayed), opened)
  assert.deepEqual(open().map(row => row.ref), [opened.ticket])
  allow({ priority: 'ordered' })
  assert.equal(repeat('ben', 'recheck'), 'open')
  allow({ priority: 'open', logins: { ann: plain, ben: { access: 'denied' } } })
  assert.deepEqual(repeat('ben', 'recheck'), { kind: 'denied' })
  assert.deepEqual(repeat('ann', 'effects'), [['check'], []])
  allow({ logins: { ann: all, ben: plain } })
  assert.deepEqual(await Promise.all(['ann', 'ben'].map(actor => race<string>(actor, 'recheck'))), ['open', 'open'])
  assert.deepEqual(repeat('ben', 'effects'), [['check'], ['check']])

  // A desktop pass cannot prove a phone repair, nor can a phone check that began at the failure or has no start.
  const withPhone = (ranMs: number | null, receipt: string) =>
    JSON.stringify({ ranMs: 98, phone: { at: 9, ranMs, observedMs: 120, receipt } })
  assert.equal(repeat('ann', 'prove', '9', '105', JSON.stringify({ ranMs: 98 })), 'refused')
  assert.equal(repeat('ann', 'prove', '9', '105', withPhone(50, 'tie')), 'refused')
  assert.equal(repeat('ann', 'prove', '9', '105', withPhone(null, 'fresh')), 'refused')
  assert.equal(repeat('ben', 'prove', '9', '105', withPhone(100, 'fresh')), true)
  assert.deepEqual([open(), inspect().proofs, repeat('ann', 'recheck')], [[], 1, 'settled'])
  assert.equal(repeat('ann', 'repair', delayed), null)

  // A message after the phone check about a failure during it cannot trigger the next occurrence either.
  tell('later', 130, 'It did not open.', 'still-stuck')
  const during = refs()[2]
  witness(during, 110, 9)
  assert.equal(repeat('ben', 'find', during).raise, true)
  assert.equal(repeat('ann', 'recheck'), 'unresolved')
  assert.deepEqual(repeat('ann', 'effects'), [['check'], ['check']])
  assert.equal(repeat('ben', 'prove', '10', '140', pair(10, 133, 140)), true)
  assert.equal(repeat('ann', 'repair', during), null)
  assert.deepEqual([open(), inspect().proofs], [[], 2])

  // A contradicting run survives an incomplete read and a change of login, even with a missing start.
  const conflict = JSON.stringify({ target: 'prod', cohort: 'phone', check: 'door opens', receipt: 'video of Tim phone 10 140', at: 9, ranMs: null })
  allow({ links: false, logins: { ann: { access: 'denied' }, ben: plain } })
  const before = inspect()
  assert.deepEqual(repeat('ann', 'recheck', conflict), { kind: 'denied' })
  assert.deepEqual(inspect(), before)
  assert.equal(repeat('ben', 'recheck', conflict), 'unknown')
  allow({ links: true, logins: { ann: all, ben: plain } })
  assert.equal(repeat('ann', 'recheck'), 'unresolved')
  assert.equal(inspect().runs, before.runs + 1)
  assert.equal(repeat('ben', 'prove', '11', '150', pair(11, 141, 150)), true)
  assert.deepEqual(repeat('ann', 'effects'), [['check'], ['check']])

  // Two messages can cite one observation. Different times under its receipt do not let either caller pick one.
  allow({ file: 'disputed.sqlite' })
  start()
  allow({ links: false })
  tell('first', 81, 'I saw it stick.', 'floor')
  tell('retry', 83, 'It did stick.', 'stuck')
  const [, firstRef, retryRef] = refs()
  witness(firstRef, 35, 8)
  witness(retryRef, 39, 8, { receipt: 'observation ' + firstRef })
  for (const ref of [firstRef, retryRef, firstRef]) assert.equal(repeat('ann', 'find', ref).kind, 'repeat')
  assert.deepEqual([inspect().state, inspect().failures], ['unknown', 2])
  allow({ links: true })
  assert.equal(repeat('ben', 'recheck'), 'unresolved')
  assert.equal(repeat('ben', 'prove', '9', '90', pair(9, 85, 90)), 'refused')
  assert.deepEqual([open(), repeat('ann', 'effects')], [[], [[], []]])

  // A repair completed during a hold never gets the delayed raise.
  allow({ file: 'settled.sqlite', priority: 'held' })
  start()
  tell('phone', 45, 'I cannot open this door.', 'phone-fault')
  const onHold = refs()[1]
  witness(onHold, 35, 8)
  assert.equal(repeat('ben', 'find', onHold).raise, false)
  assert.equal(repeat('ann', 'prove', '9', '55', pair(9, 50, 55)), true)
  allow({ priority: 'open' })
  assert.equal(repeat('ben', 'recheck'), 'settled')
  assert.deepEqual([repeat('ann', 'effects'), repeat('ben', 'repair', onHold)], [[[onHold], []], null])

  // Negative controls: a host that saves each report by itself, and one that takes the late proof, raise one fault twice.
  for (const weaker of ['each report', 'late proof']) {
    allow({ file: weaker + '.sqlite', logins: { ann: all, ben: plain } })
    start()
    tell('chat-2', 30, 'Mia is stuck there on a phone.', 'door-phone')
    tell('chat-3', 31, 'My touch screen does nothing at the gate.', 'gate-touch')
    witness(second, 28, 8)
    witness(third, 29, 8)
    repeat('ben', weaker === 'each report' ? 'naive' : 'find', second)
    if (weaker === 'late proof') repeat('ben', 'prove', '8', '25', 'anyway')
    repeat('ben', weaker === 'each report' ? 'naive' : 'find', third)
    assert.deepEqual(repeat('ben', 'effects').map((rows: string[]) => rows.length), [2, 2], weaker)
  }
})
