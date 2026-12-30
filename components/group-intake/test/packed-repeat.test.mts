// Two logins use the packed packages in a clean project. Each command is a new process, so only the file connects them.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
// The example and these entries are used as text. The types make a change of their sources select this test.
import type { acceptance } from '../../group-tickets/src/acceptance.ts'
import type { openHost } from '../examples/outcomes.mts'
import type { findRepeat, Repeat } from '../src/repeat.ts'

type Installed = [typeof acceptance, typeof openHost, typeof findRepeat]
const entries = {
  '../../group-tickets/src/close.ts': '@aiur/group-tickets/close', '../../group-tracker/src/submission.ts': '@aiur/group-tracker/submission',
  '../../work-claims/src/claim.ts': '@aiur/work-claims/claim', '../../work-claims/src/commit.ts': '@aiur/work-claims/commit',
  '../src/outcomes.ts': '@aiur/group-intake/outcomes', '../src/submit.ts': '@aiur/group-intake/submit',
}
const slugs = ['group-intake', 'group-tickets', 'group-tracker', 'work-claims']

/**
 * Tickets and Build Queue save the key in the transaction of the decision, with the key that each report counted for. The naive host saves one row for each report.
 * Like the example host, an open caller checks its project, file and rights again under the lock, and reads only the rows of its project.
 */
const caller = `import { readFileSync, writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { deserialize } from 'node:v8'
import { acceptance } from '@aiur/group-tickets/acceptance'
import { findRepeat } from '@aiur/group-intake/repeat'
const [, , login, command, ...rest] = process.argv, settings = () => JSON.parse(readFileSync('settings.json', 'utf8'))
const { file, project } = settings(), database = new DatabaseSync(file, { timeout: 20000 }), workKey = 'door-opens', desktop = { target: 'prod', cohort: 'desktop' }
database.exec('CREATE TABLE IF NOT EXISTS proof (project TEXT, saved TEXT); CREATE TABLE IF NOT EXISTS used (project TEXT, report TEXT, key TEXT, PRIMARY KEY (project, report)); CREATE TABLE IF NOT EXISTS reopened (key TEXT PRIMARY KEY, signal TEXT); CREATE TABLE IF NOT EXISTS raised (key TEXT PRIMARY KEY, signal TEXT)')
const saved = () => deserialize(database.prepare('SELECT saved FROM project WHERE id = ?').get(project).saved)
const newest = () => JSON.parse(database.prepare('SELECT saved FROM proof WHERE project = ? ORDER BY rowid DESC').get(project)?.saved ?? 'null')
function store(naive) {
  return { transact(asked, decide) {
    database.exec('BEGIN IMMEDIATE')
    try {
      const now = settings(), { priority, supported } = now, here = asked === project && now.project === project && now.file === file && Object.hasOwn(now.logins, login), found = here ? now.logins[login] : undefined
      const answer = decide(saved().ledger, { ms: Date.now(), access: ['publish', 'history'].find(access => access === found?.access) ?? 'denied', wording: found?.wording === true, release: found?.release === true, next() { throw Error('nothing is made here') },
        proof: newest, supported: ({ cohort }) => supported.includes(cohort), priority: () => priority })
      const key = naive ? answer.signal?.report.ref : answer.signal?.key
      if (key) database.prepare('INSERT OR IGNORE INTO used VALUES (?, ?, ?)').run(project, answer.signal.report.ref, key)
      if (key && database.prepare('SELECT key FROM used WHERE project = ? AND report = ?').get(project, answer.signal.report.ref).key === key) for (const table of answer.raise ? ['reopened', 'raised'] : ['reopened'])
        database.prepare('INSERT OR IGNORE INTO ' + table + ' VALUES (?, ?)').run(key, JSON.stringify(answer.signal))
      database.exec('COMMIT')
      return answer
    } catch (error) { if (database.isTransaction) database.exec('ROLLBACK'); throw error }
  } }
}
const compared = () => { const { ref, generation, at, observedMs } = newest(); return { ref, generation, at, observedMs } }
let answer
if (command === 'prove') {
  const [at, observedMs] = rest.map(Number), ref = saved().ledger.outcomes.get('O1').versions[0].steps[0].ticket, { generation } = saved().intake.tickets.get(ref)
  const ticket = { scope: project, ref, generation: String(generation) }, step = { ...ticket, outcome: 'O1', version: 1, workKey }, check = 'door opens'
  const facts = { kind: 'live', landing: { branch: 'main', landed: true, changes: ['c'] }, serving: { target: 'prod', build: 'b', changes: ['c'], at }, exposure: { ...desktop, enabled: true, at },
    use: { ...desktop, check, passed: true, independent: true, receipt: 'video of Tim ' + at, build: 'b', at } }
  const { accepted, steps } = acceptance(ticket, { ...ticket, version: 'v', complete: true, steps: [{ ...step, status: 'active' }], agreements: [{ ...step, end: { kind: 'live', branch: 'main', ...desktop, check }, agreedMs: 1 }] }, [{ ...step, observedMs, facts }])
  database.prepare('INSERT INTO proof VALUES (?, ?)').run(project, JSON.stringify(steps[0].earned))
  answer = accepted
} else if (command === 'effects') answer = ['reopened', 'raised'].map(table => database.prepare('SELECT signal FROM ' + table).all().map(({ signal }) => JSON.parse(signal).report.ref))
else if (command === 'compared') answer = compared()
else {
  // The settings move to another project or file while this caller is open.
  if (command === 'moved') { const first = readFileSync('settings.json', 'utf8'); writeFileSync('settings.json', JSON.stringify({ ...settings(), ...JSON.parse(rest[2]) })); process.on('exit', () => writeFileSync('settings.json', first)); rest.length = 2 }
  const judged = command === 'remind' ? { kind: 'reminder' } : { kind: 'same fault', report: { project, ref: rest[0], version: 1 }, missed: { target: 'prod', cohort: rest[1] ?? 'phone' }, proof: rest[2] ? JSON.parse(rest[2]) : compared() }
  answer = findRepeat({ project, original: { project, ref: 'O1', version: 1, workKey }, judged }, store(command === 'naive'))
  if (command === 'lose') process.kill(process.pid, 'SIGKILL')
}
console.log(JSON.stringify(answer))
`

test('installed logins open and raise a repeated fault once through a race, a lost reply, a hold and an ended right', async t => {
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
  const allow = (ann: object, priority = 'open', ben: object = plain) => put('settings.json', { file: 'records.sqlite', project: 'game', logins: { ann, ben }, priority, supported: ['desktop', 'phone'] })
  function tell(source: string, atMs: number, text: string, workKey: string, need: string) {
    put('message.json', { source, revision: 1, by: 'kim', atMs, text, pieces: [{ part: 'door', quote: text, kind: 'outcome', summary: 'Door opens', check: 'The door opens', steps: [{ workKey, needs: [need] }] }] })
    return intake('ann', 'record', 'message.json').kind
  }
  function cover(ref: string, workKey: string, need: string) {
    put('text.json', { ref, version: 1, summary: 'Door opens', check: 'The door opens', steps: [{ workKey, needs: [need] }] })
    assert.equal(intake('ann', 'release', 'text.json').kind, 'released')
    return intake('ben', 'cover', ref, '1').outcome.steps[0]
  }

  // Another project was first in this file. Its records have the same numbers.
  allow(all)
  const settings = JSON.parse(readFileSync(join(project, 'settings.json'), 'utf8'))
  put('settings.json', { ...settings, project: 'other' })
  assert.equal(tell('chat-0', 400, 'Another game.', 'other-work', 'other need'), 'saved')
  allow(all)
  assert.equal(tell('chat-1', 500, 'Tim cannot open the door.', 'door-opens', 'door opens'), 'saved')
  const { ticket } = cover('O1', 'door-opens', 'door opens')
  assert.equal(repeat('ben', 'prove', '7', '600'), true)
  assert.equal(tell('chat-2', 700, 'Mia is stuck there on a phone.', 'door-phone', 'door opens on a phone'), 'saved')
  assert.equal(tell('chat-3', 710, 'Same for me on my phone.', 'door-phone-2', 'door opens on a phone'), 'saved')
  const refs = intake('ann', 'list').outcomes.map(({ ref }: { ref: string }) => ref)
  assert.equal(refs.length, 3)
  const [, second, third] = refs

  // The first caller dies after the save. Its hold keeps the rank. Then six callers race over two reports.
  allow(all, 'held')
  assert.equal(spawnSync(process.execPath, ['repeat.mjs', 'ann', 'lose', second], options).signal, 'SIGKILL')
  assert.deepEqual(repeat('ben', 'effects'), [[second], []])
  allow({ access: 'denied' })
  assert.deepEqual(repeat('ann', 'find', second), { kind: 'denied' })
  const answers = await Promise.all([second, second, third, third, second, third].map(ref => race('ben', 'find', ref)))
  const keys = answers.map(answer => answer.kind === 'repeat' && answer.raise && answer.signal.key)
  assert.deepEqual([new Set(keys).size, typeof keys[0]], [1, 'string'])
  const effects = repeat('ben', 'effects')
  assert.deepEqual([effects[0], effects[1].length], [[second], 1])
  const [found] = answers
  assert.ok(found.kind === 'repeat')
  assert.deepEqual([found.signal.original.ticket, found.signal.report.ref, found.signal.passed.at, found.signal.missed.cohort], [ticket, second, 7, 'phone'])
  // The same delivery and a reminder add nothing, and no answer has private words.
  allow(all)
  assert.equal(tell('chat-2', 700, 'Mia is stuck there on a phone.', 'door-phone', 'door opens on a phone'), 'already saved')
  assert.equal(repeat('ben', 'remind').kind, 'status')
  assert.deepEqual(repeat('ben', 'find', second, 'watch'), { kind: 'held', why: 'place not supported' })
  assert.deepEqual(repeat('ben', 'effects'), effects)
  assert.doesNotMatch(JSON.stringify([answers, repeat('ben', 'remind')]), /Tim|Mia|kim|chat|stuck/)
  // The missing case gets one linked repair. The second report joins it.
  const repair = cover(second, 'door-phone', 'door opens on a phone')
  assert.deepEqual([repair.state, repair.ticket === ticket], ['new', false])
  assert.equal(cover(third, 'door-phone-2', 'door opens on a phone').ticket, repair.ticket)
  for (const change of [{ project: 'other' }, { file: 'other.sqlite' }, { logins: { ben: { access: 'Publish' } } }]) assert.deepEqual(repeat('ben', 'moved', second, 'phone', JSON.stringify(change)), { kind: 'denied' }, JSON.stringify(change))
  // A proof from before the reports is saved late. Neither the old decision nor a new one counts a report again.
  const compared = JSON.stringify(repeat('ben', 'compared'))
  repeat('ben', 'prove', '8', '650')
  assert.deepEqual(repeat('ben', 'find', second, 'phone', compared), { kind: 'held', why: 'proof changed' })
  assert.deepEqual([second, third].map(ref => repeat('ben', 'find', ref).kind), ['repeat', 'repeat'])
  assert.deepEqual(repeat('ben', 'effects'), effects)
  // A later proof answers the old reports.
  repeat('ben', 'prove', '9', '800')
  assert.deepEqual(repeat('ben', 'find', third), { kind: 'held', why: 'report before proof' })
  assert.deepEqual(repeat('ben', 'effects'), effects)

  // Negative control: a host that saves each report by itself raises the same fault again.
  put('settings.json', JSON.stringify({ ...JSON.parse(readFileSync(join(project, 'settings.json'), 'utf8')), file: 'naive.sqlite' }))
  tell('chat-1', 500, 'Tim cannot open the door.', 'door-opens', 'door opens')
  cover('O1', 'door-opens', 'door opens')
  repeat('ben', 'prove', '7', '600')
  tell('chat-2', 700, 'Mia is stuck there on a phone.', 'door-phone', 'door opens on a phone')
  tell('chat-3', 710, 'Same for me on my phone.', 'door-phone-2', 'door opens on a phone')
  for (const { ref } of intake('ann', 'list').outcomes.slice(1)) repeat('ben', 'naive', ref)
  assert.deepEqual(repeat('ben', 'effects').map((rows: string[]) => rows.length), [2, 2])
})
