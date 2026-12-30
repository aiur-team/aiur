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
import type { openHost } from '../examples/outcomes.mts'
import type { findRepeat, Repeat } from '../src/repeat.ts'
import type { submitIntake } from '../src/submit.ts'

type Installed = [typeof acceptance, typeof checkEarned, typeof openHost, typeof findRepeat, typeof submitIntake]
const entries = {
  '../../group-tickets/src/close.ts': '@aiur/group-tickets/close', '../../group-tracker/src/submission.ts': '@aiur/group-tracker/submission',
  '../../work-claims/src/claim.ts': '@aiur/work-claims/claim', '../../work-claims/src/commit.ts': '@aiur/work-claims/commit',
  '../src/outcomes.ts': '@aiur/group-intake/outcomes', '../src/submit.ts': '@aiur/group-intake/submit',
}
const slugs = ['group-intake', 'group-tickets', 'group-tracker', 'work-claims']

/**
 * One process of the host, with simulated Tickets and Build Queue for one step in each project.
 * Every read of a record goes through `locked`, which reads the right first, under the same lock. That includes the helpers and the proofs.
 * Tickets keeps each source of a failure with its key and time. It takes only a proof that is newer than
 * the latest failure and the latest proof it knows.
 * The one repair has the key as its work key and its need, so a report joins it by the key and never by its words.
 */
const caller = `import { readFileSync, writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { deserialize, serialize } from 'node:v8'
import { coverOutcome } from '@aiur/group-intake/outcomes'
import { findRepeat } from '@aiur/group-intake/repeat'
import { submitIntake } from '@aiur/group-intake/submit'
import { acceptance, checkEarned } from '@aiur/group-tickets/acceptance'
import { openHost } from './outcomes.mts'
const [, , login, command, ...rest] = process.argv, settings = () => JSON.parse(readFileSync('settings.json', 'utf8'))
const { file, project } = settings(), database = new DatabaseSync(file, { timeout: 20000 }), workKey = 'door-opens', desktop = { target: 'prod', cohort: 'desktop' }, check = 'door opens'
database.exec('CREATE TABLE IF NOT EXISTS proof (project TEXT, saved TEXT); CREATE TABLE IF NOT EXISTS source (project TEXT, source TEXT, key TEXT, ms INTEGER, PRIMARY KEY (project, source));' +
  ['reopened', 'raised'].map(table => 'CREATE TABLE IF NOT EXISTS ' + table + ' (project TEXT, key TEXT, source TEXT, PRIMARY KEY (project, key))').join(';'))
const one = (sql, ...values) => database.prepare(sql).get(project, ...values), run = (sql, ...values) => database.prepare(sql).run(project, ...values)
function locked(step, asked = project, allowed = ['publish'], refused = () => ({ kind: 'denied' })) {
  database.exec('BEGIN IMMEDIATE')
  try {
    const now = settings(), here = asked === project && now.project === project && now.file === file && Object.hasOwn(now.logins, login), found = here ? now.logins[login] : undefined
    const answer = allowed.includes(found?.access) ? step({ ...now, ...found }) : refused()
    database.exec('COMMIT')
    return answer
  } catch (error) { if (database.isTransaction) database.exec('ROLLBACK'); throw error }
}
const records = () => deserialize(one('SELECT saved FROM project WHERE id = ?').saved)
const newest = () => JSON.parse(one('SELECT saved FROM proof WHERE project = ? ORDER BY rowid DESC')?.saved ?? 'null')
/** A source counts for the first key only, and a later look at it moves its time. A key opens and raises once. */
function save(key, source, ms, raise) {
  run('INSERT INTO source VALUES (?, ?, ?, ?) ON CONFLICT (project, source) DO UPDATE SET ms = max(ms, excluded.ms) WHERE key = excluded.key', source, key, ms)
  if (one('SELECT key FROM source WHERE project = ? AND source = ?', source).key === key) for (const table of raise ? ['reopened', 'raised'] : ['reopened']) run('INSERT OR IGNORE INTO ' + table + ' VALUES (?, ?, ?)', key, source)
}
const store = naive => ({ transact: (asked, decide) => locked(({ access, wording, release, priority, supported }) => {
  const { ledger } = records()
  const answer = decide(ledger, { ms: Date.now(), access, wording: wording === true, release: release === true, next() { throw Error('nothing is made here') },
    proof: newest, supported: ({ cohort }) => supported.includes(cohort), priority: () => priority })
  if (answer.kind === 'repeat') { const { key, report: { ref } } = answer.signal; save(naive ? 'naive ' + ref : key, ref, ledger.outcomes.get(ref).versions.at(-1).atMs, answer.raise) }
  return answer
}, asked, ['publish', 'history'], () => decide({ messages: new Map(), outcomes: new Map() }, { ms: Date.now(), access: 'denied' })) })
const step = (ref, generation) => ({ scope: project, ref, generation, outcome: 'O1', version: 1, workKey })
const promise = step => ({ scope: project, ref: step.ref, generation: step.generation, version: 'v', complete: true, steps: [{ ...step, status: 'active' }], agreements: [{ ...step, end: { kind: 'live', branch: 'main', ...desktop, check }, agreedMs: 1 }] })
const look = (step, at, observedMs, passed) => ({ ...step, observedMs, facts: { kind: 'live', landing: { branch: 'main', landed: true, changes: ['c'] }, serving: { target: 'prod', build: 'b', changes: ['c'], at }, exposure: { ...desktop, enabled: true, at },
  use: { ...desktop, check, passed, independent: true, receipt: 'video of Tim ' + at, build: 'b', at } } })
const [at, observedMs] = rest.map(Number)
const compared = () => locked(() => { const { ref, generation, at, observedMs } = newest(); return { ref, generation, at, observedMs } })
const commands = {
  /** The first ticket is merged and Done. */
  finish: () => locked(() => { const saved = records(), { ticket } = saved.ledger.outcomes.get('O1').versions[0].steps[0]; saved.intake.tickets.get(ticket).open = false; database.prepare('UPDATE project SET saved = ? WHERE id = ?').run(serialize(saved), project); return ticket }),
  prove: () => locked(() => {
    const { ledger, intake } = records(), ref = ledger.outcomes.get('O1').versions[0].steps[0].ticket, mine = step(ref, String(intake.tickets.get(ref).generation))
    const { accepted, steps } = acceptance({ scope: project, ref, generation: mine.generation }, promise(mine), [look(mine, at, observedMs, true)])
    const earned = JSON.stringify(steps[0].earned), last = newest(), failed = one('SELECT max(ms) AS ms FROM source WHERE project = ?').ms ?? -1
    if (last && earned === JSON.stringify(last)) return 'already saved'
    // Another proof from the same moment, one without a time and one from an older revision of the target cannot be put in order.
    if (rest[2] !== 'anyway' && !(observedMs > failed && (!last || (observedMs > last.observedMs && at >= last.at)))) return 'refused'
    run('INSERT INTO proof VALUES (?, ?)', earned)
    return accepted
  }),
  /** Tickets looks at the proven place again, and the check fails. */
  regress: () => locked(({ priority }) => {
    const earned = newest(), mine = step(earned.ref, earned.generation), { state, key } = checkEarned(earned, promise(mine), [look(mine, at, observedMs, false)])
    if (state === 'regressed') save(key, 'check of ' + key, observedMs, priority === 'open')
    return { state, key }
  }),
  /** Bring one source, a report or the check of Tickets, to the one repair of its key. */
  async repair() {
    const key = locked(() => one(rest[0] ? 'SELECT key FROM source WHERE project = ? AND source = ?' : 'SELECT key FROM reopened WHERE project = ? ORDER BY rowid DESC', ...rest)?.key ?? null)
    if (typeof key !== 'string') return key
    const { store, desk, close } = openHost('settings.json', login), first = await submitIntake({ project, actor: login, workKey: key, needs: [key], consumer: 'O1' }, desk)
    const covered = rest[0] && await coverOutcome({ project, ref: rest[0], version: 1, actor: login }, store, { ...desk, covers: (needs, ticket) => ticket.needs.includes(key) ? [...needs] : [] })
    close()
    return { repair: first.ref, ...(covered && { kind: covered.kind, ticket: covered.outcome.steps[0].ticket }) }
  },
  effects: () => locked(() => ['reopened', 'raised'].map(table => database.prepare('SELECT source FROM ' + table + ' WHERE project = ? ORDER BY rowid').all(project).map(({ source }) => source.split(' ')[0]))),
  tickets: () => locked(() => [...records().intake.tickets].map(([ref, { open, needs, consumers }]) => ({ ref, open, needs, consumers }))),
  compared,
}
const find = () => {
  // The settings move to another project or file while this caller is open.
  if (command === 'moved') { const first = readFileSync('settings.json', 'utf8'); writeFileSync('settings.json', JSON.stringify({ ...settings(), ...JSON.parse(rest[2]) })); process.on('exit', () => writeFileSync('settings.json', first)); rest.length = 2 }
  const judged = command === 'remind' ? { kind: 'reminder' } : { kind: 'same fault', report: { project, ref: rest[0], version: 1 }, missed: { target: 'prod', cohort: rest[1] ?? 'phone' }, proof: rest[2] ? JSON.parse(rest[2]) : compared() }
  const answer = findRepeat({ project, original: { project, ref: 'O1', version: 1, workKey }, judged }, store(command === 'naive'))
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
  const race = (...args: string[]) => new Promise<Repeat>((done, fail) => {
    const child = spawn(process.execPath, ['repeat.mjs', ...args], options)
    let out = ''
    child.stdout.on('data', part => { out += part })
    child.on('error', fail).on('close', () => { try { done(JSON.parse(out)) } catch (error) { fail(error) } })
  })
  const all = { access: 'publish', wording: true, release: true, grant: 1 }, plain = { access: 'publish', grant: 7 }
  let now = { file: 'records.sqlite', project: 'game', logins: { ann: all, ben: plain } as Record<string, object>, priority: 'open', supported: ['desktop', 'phone'] }
  const allow = (change: Partial<typeof now>) => { now = { ...now, ...change }; put('settings.json', now) }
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

  // In this project the new report comes first, and the check of Tickets second.
  allow({})
  const ticket = start()
  assert.equal(tell('chat-2', 30, 'Mia is stuck there on a phone.', 'door-phone'), 'saved')
  assert.equal(tell('chat-3', 31, 'My touch screen does nothing at the gate.', 'gate-touch'), 'saved')
  const [, second, third] = refs()

  // The first caller dies after the save. Its hold keeps the rank. A proof from 25 is saved too late: the failure of 30 is known.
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
  const [, report] = refs(), answer = repeat('ben', 'find', report)
  assert.deepEqual([answer.signal.key, other.state, other.key === key], [other.key, 'regressed', false])
  release(report, 'black-page')
  assert.deepEqual(repeat('ben', 'repair', report), { repair: fix, kind: 'covered', ticket: fix })
  assert.deepEqual(open(), [{ ref: fix, open: true, needs: [other.key, 'need of black-page'], consumers: ['O1', report] }])
  assert.deepEqual(repeat('ben', 'effects'), [['check'], ['check']])

  // A real repair in the first project is proven at 50. Old reports are answered, and a later one can open and raise again.
  allow({ project: 'game' })
  assert.deepEqual([repeat('ben', 'effects'), open()], [effects, [shared]])
  const compared = JSON.stringify(repeat('ben', 'compared'))
  assert.equal(repeat('ben', 'prove', '9', '50'), true)
  assert.deepEqual(repeat('ben', 'find', third, 'phone', compared), { kind: 'held', why: 'proof changed' })
  assert.deepEqual(repeat('ben', 'find', third), { kind: 'held', why: 'report before proof' })
  assert.deepEqual(repeat('ben', 'effects'), effects)
  assert.equal(tell('chat-4', 60, 'Stuck again on a phone.', 'door-again'), 'saved')
  const fourth = refs()[3]
  assert.equal(repeat('ben', 'find', fourth).raise, true)
  release(fourth, 'door-again')
  const again = repeat('ben', 'repair', fourth)
  assert.deepEqual([again.ticket === again.repair, again.repair === repair, repeat('ben', 'effects')], [true, false, [[second, fourth], [...effects[1], fourth]]])

  // A login without a right touches no record. These are broken, so any read of them fails.
  copyFileSync(join(project, 'records.sqlite'), join(project, 'broken.sqlite'))
  const broken = new DatabaseSync(join(project, 'broken.sqlite'))
  broken.exec("UPDATE project SET saved = x'00'; UPDATE proof SET saved = 'video of Tim'")
  broken.close()
  allow({ file: 'broken.sqlite', logins: { ann: { access: 'denied' }, ben: plain } })
  for (const args of [['find', second], ['remind'], ['regress', '9', '70'], ['prove', '10', '80'], ['repair', second], ['effects'], ['tickets'], ['compared'], ['finish']]) assert.deepEqual(repeat('ann', ...args), { kind: 'denied' }, args[0])
  assert.deepEqual(repeat('ben', 'moved', second, 'phone', JSON.stringify({ project: 'other' })), { kind: 'denied' })
  for (const command of ['remind', 'compared', 'tickets']) assert.notEqual(spawnSync(process.execPath, ['repeat.mjs', 'ben', command], options).status, 0, command)

  // A later look at the same failure moves its time. A proof from before that look is refused, and the look still counts once.
  allow({ file: 'later look.sqlite', logins: { ann: all, ben: plain } })
  start()
  const looks = [repeat('ben', 'regress', '8', '30'), repeat('ben', 'regress', '8', '50'), repeat('ben', 'regress', '8', '35')]
  assert.equal(repeat('ben', 'prove', '8', '40'), 'refused')
  assert.deepEqual([...looks, repeat('ben', 'regress', '8', '50')].map(({ key }) => key), Array(4).fill(looks[0].key))
  assert.deepEqual(repeat('ben', 'effects'), [['check'], ['check']])
  assert.equal(repeat('ben', 'prove', '9', '60'), true)

  // Without any failure, an older proof never replaces a newer one. Else a report that the newer one answered would count again.
  allow({ file: 'older proof.sqlite' })
  start()
  assert.equal(repeat('ben', 'prove', '9', '50'), true)
  for (const [at, observedMs] of [['8', '25'], ['10', '50'], ['8', '55'], ['10', 'unknown']]) assert.equal(repeat('ben', 'prove', at, observedMs), 'refused', at + ' ' + observedMs)
  assert.equal(repeat('ben', 'prove', '9', '50'), 'already saved')
  assert.equal(tell('chat-2', 30, 'Mia is stuck there on a phone.', 'door-phone'), 'saved')
  assert.deepEqual([repeat('ben', 'find', refs()[1]), repeat('ben', 'compared').observedMs, repeat('ben', 'effects')], [{ kind: 'held', why: 'report before proof' }, 50, [[], []]])

  // Negative controls: a host that saves each report by itself, and one that takes the late proof, raise one fault twice.
  for (const weaker of ['each report', 'late proof']) {
    allow({ file: weaker + '.sqlite', logins: { ann: all, ben: plain } })
    start()
    tell('chat-2', 30, 'Mia is stuck there on a phone.', 'door-phone')
    tell('chat-3', 31, 'My touch screen does nothing at the gate.', 'gate-touch')
    repeat('ben', weaker === 'each report' ? 'naive' : 'find', second)
    if (weaker === 'late proof') repeat('ben', 'prove', '8', '25', 'anyway')
    repeat('ben', weaker === 'each report' ? 'naive' : 'find', third)
    assert.deepEqual(repeat('ben', 'effects').map((rows: string[]) => rows.length), [2, 2], weaker)
  }
})
