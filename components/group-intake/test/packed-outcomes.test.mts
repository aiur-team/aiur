// The example host runs on the packed packages in a clean project. Each command is a new process, so only the file connects two logins.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
// The example is copied as text. This type makes a change of it, or of an entry behind it, select this test.
import type { openHost } from '../examples/outcomes.mts'
import type { Outcome } from '../src/outcomes.ts'

const entries = {
  '../../group-tickets/src/close.ts': '@aiur/group-tickets/close', '../../group-tracker/src/submission.ts': '@aiur/group-tracker/submission',
  '../../work-claims/src/claim.ts': '@aiur/work-claims/claim', '../../work-claims/src/commit.ts': '@aiur/work-claims/commit',
  '../src/outcomes.ts': '@aiur/group-intake/outcomes', '../src/submit.ts': '@aiur/group-intake/submit',
}
const slugs = ['group-intake', 'group-tickets', 'group-tracker', 'work-claims']
type Answer = { kind: string, outcomes: Outcome[], outcome: Outcome }
type Host = ReturnType<typeof openHost>

/** A second caller uses the installed host and is killed right after the ticket is made, before any reply. */
const lostCaller = `import { openHost } from './outcomes.mts'
import { coverOutcome } from '@aiur/group-intake/outcomes'
const { project, login, store, desk } = openHost('settings.json', 'ann'), { create } = desk.tracker
desk.tracker.create = async (...args) => { await create(...args); process.kill(process.pid, 'SIGKILL') }
await coverOutcome({ project, ref: process.argv[2], version: 1, actor: login }, store, desk)
`

/** The settings change to another project and then to another file while one host is open. */
const boundCaller = `import { readFileSync, writeFileSync } from 'node:fs'
import { openHost } from './outcomes.mts'
import { readOutcomes } from '@aiur/group-intake/outcomes'
const first = readFileSync('settings.json', 'utf8'), { project, store, desk } = openHost('settings.json', 'ann'), seen = []
const look = asked => seen.push([readOutcomes(asked, store).kind, desk.grant('ann', asked) ?? 'none'])
look(project)
look('other')
for (const change of [{ project: 'other' }, { file: 'other.sqlite' }]) {
  writeFileSync('settings.json', JSON.stringify({ ...JSON.parse(first), ...change }))
  look(project)
  look('other')
  seen.push(await desk.tracker.search(project).then(() => 'open', () => 'closed'))
}
writeFileSync('settings.json', first)
look(project)
console.log(JSON.stringify(seen))
`

/** A caller goes straight to the tracker of a host whose login may publish but has no valid grant. */
const ungrantedCaller = `import { openHost } from './outcomes.mts'
import { readOutcomes } from '@aiur/group-intake/outcomes'
const { project, store, desk } = openHost('settings.json', 'ben'), { tracker } = desk, content = { needs: ['straight'], consumer: 'O9' }
const answer = await tracker.create(project, 'straight', content).then(({ kind }) => kind, () => 'refused')
const { tickets } = await tracker.search(project)
console.log(JSON.stringify([answer, tickets.length, desk.grant('ben', project) ?? 'none', await desk.approve({}, {}), readOutcomes(project, store).kind]))
`

/** The settings change right after save number `at` of one create: 1 is the look before the claim, 2 the claim, 3 the ticket. */
const claimCaller = `import { writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { deserialize } from 'node:v8'
import { openHost } from './outcomes.mts'
const { exec } = DatabaseSync.prototype, seen = []
let left = 0, change = () => {}
DatabaseSync.prototype.exec = function (sql) { const result = exec.call(this, sql); if (sql === 'COMMIT' && --left === 0) change(); return result }
for (const at of [1, 3]) for (const [i, ann] of [{ access: 'history', grant: 1 }, { access: 'publish' }, { access: 'publish', grant: 2 }, { access: 'publish', grant: 1 }].entries()) {
  const file = 'claim-' + at + i + '.sqlite', save = ann => writeFileSync('claim.json', JSON.stringify({ file, project: 'game', logins: { ann } }))
  save({ access: 'publish', grant: 1 })
  const { desk, close } = openHost('claim.json', 'ann')
  left = at
  change = () => save(ann)
  const answer = await desk.tracker.create('game', 'key', { needs: ['n'], consumer: 'O1' }).then(({ kind }) => kind, () => 'refused')
  left = 0
  close()
  const { intake } = deserialize(new DatabaseSync(file).prepare('SELECT saved FROM project').get().saved)
  seen.push([answer, intake.tickets.size, [...intake.claims.leases.values()].map(lease => lease.expiresAtMs > Date.now() ? 'held' : 'released').join()])
}
console.log(JSON.stringify(seen))
`

test('an installed caller keeps four asks through a killed host, an ended right and another login', async t => {
  const { pack, npm } = await import('../../../scripts/packages/pack.mts')
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'packed-outcomes-'))), tar = join(root, 'tar'), project = join(root, 'project')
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
  put('lost.mts', lostCaller)
  put('bound.mts', boundCaller)
  put('ungranted.mts', ungrantedCaller)
  put('claim.mts', claimCaller)
  npm(root, project, ['install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', ...pack(tar, slugs).map(({ file }) => file)])
  assert.deepEqual(readdirSync(join(project, 'node_modules', '@aiur')).sort(), slugs)

  const node = (...args: string[]) => spawnSync(process.execPath, args, { cwd: project, env: {}, encoding: 'utf8', timeout: 30_000, killSignal: 'SIGKILL' })
  function run(status: number, ...args: string[]): Answer {
    const child = node('outcomes.mts', 'settings.json', ...args)
    assert.equal(child.status, status, args.join(' ') + child.stdout + child.stderr)
    return JSON.parse(child.stdout)
  }
  const allow = (ann: object, ben: object = { access: 'publish', grant: 7 }) => put('settings.json', { file: 'records.sqlite', project: 'game', logins: { ann, ben } } satisfies { file: string, project: Host['project'], logins: object })
  const all = { access: 'publish', wording: true, release: true, grant: 1 }
  allow(all)

  const quotes = ['Tim says the jump feels late.', 'Make the door red,', 'let me download my level', 'and tell people when a level breaks.'], needs = ['jump on press', 'door is red', 'download file', 'notice on failure']
  const pieces = quotes.map((quote, i) => ({ part: 'p' + i, quote, kind: 'outcome', summary: 'Outcome ' + i, check: 'Check ' + i, steps: [{ workKey: 'work-' + i, needs: [needs[i]] }] }))
  const message = { source: 'chat-1', revision: 1, by: 'kim', atMs: 500, link: 'chat/1', text: quotes.join(' '), pieces }
  put('short.json', { ...message, pieces: pieces.slice(0, 2) })
  assert.equal(run(3, 'ann', 'record', 'short.json').kind, 'skipped')
  put('message.json', message)
  const { outcomes } = run(0, 'ann', 'record', 'message.json')
  assert.equal(outcomes.length, 4)
  assert.equal(run(0, 'ben', 'record', 'message.json').kind, 'already saved')
  assert.equal(run(3, 'ann', 'cover', 'O1', '1').kind, 'not released')
  // The settings are only JSON. Text, numbers and unknown words give no right, and no login gets one from its name.
  const [{ ref, version, summary, check, steps }] = outcomes, odd = ['false', 'true', 1, null, {}], got: unknown[] = []
  put('text.json', { ref, version, summary, check, steps })
  for (const value of odd) {
    allow(all, { access: 'publish', release: value })
    got.push(run(3, 'ben', 'release', 'text.json').kind)
    allow(all, { access: 'publish', wording: value })
    got.push(JSON.stringify(run(0, 'ben', 'list')).includes('Tim'))
  }
  assert.deepEqual(got, odd.flatMap(() => ['denied', false]))
  for (const access of ['Publish', 'admin', 'unknown', ['publish'], true, null, undefined]) {
    allow(all, { access, wording: true, release: true, grant: 7 })
    for (const command of [['list'], ['cover', ref, '1'], ['release', 'text.json']]) assert.equal(run(3, 'ben', ...command).kind, 'denied', JSON.stringify(access))
  }
  for (const entry of [null, 'publish', ['publish'], 7]) {
    allow(all, entry as never)
    assert.equal(run(3, 'ben', 'list').kind, 'denied', JSON.stringify(entry))
  }
  for (const name of ['constructor', '__proto__', 'nobody']) assert.equal(run(3, name, 'list').kind, 'denied', name)
  allow(all)
  for (const { ref, version, summary, check, steps } of outcomes) {
    put('text.json', { ref, version, summary, check, steps })
    assert.equal(run(3, 'ben', 'release', 'text.json').kind, 'denied')
    assert.equal(run(0, 'ann', 'release', 'text.json').kind, 'released')
  }

  // Rights for another project or file never open these records.
  const bound = node('bound.mts'), none = ['denied', 'none']
  assert.deepEqual(JSON.parse(bound.stdout || bound.stderr), [['outcomes', 1], none, none, none, 'closed', none, none, 'closed', ['outcomes', 1]])

  // A right that ends right before the claim leaves no lease. One that ends after the ticket still releases its own lease.
  const claimed = node('claim.mts'), stopped = ['busy', 0, ''], done = ['created', 1, 'released']
  assert.deepEqual(JSON.parse(claimed.stdout || JSON.stringify(claimed.stderr)), [stopped, stopped, stopped, done, done, done, done, done])

  // The first host is killed after its create and before the reply. Then its login loses all rights.
  const lost = node('lost.mts', 'O1')
  assert.equal(lost.signal, 'SIGKILL', lost.stderr)
  allow({ access: 'denied' })
  assert.equal(run(3, 'ann', 'list').kind, 'denied')
  const [waiting] = run(0, 'ben', 'list').outcomes
  assert.deepEqual([waiting.steps[0].state, waiting.steps[0].why], ['pending', 'not confirmed'])
  const found = run(0, 'ben', 'cover', 'O1', '1').outcome.steps[0]
  assert.equal(found.state, 'existing')
  // Without a grant the second one waits in sight. The words of the message stay out of every answer.
  // The settings are only JSON, so any other value than a number is no grant either. Reading still works.
  for (const grant of [undefined, null, '7', 'undefined', true, {}, 1.5, 0, -7]) {
    allow({ access: 'denied' }, { access: 'publish', grant })
    assert.deepEqual(run(3, 'ben', 'cover', 'O2', '1').outcome.steps.map(({ why }) => why), ['no grant'], JSON.stringify(grant))
    const child = node('ungranted.mts')
    assert.deepEqual(JSON.parse(child.stdout || JSON.stringify(child.stderr)), ['refused', 1, 'none', false, 'outcomes'], JSON.stringify(grant))
  }
  // A login without any rights in the file, or with none that can be read, sees nothing.
  allow({ access: 'denied' }, null as never)
  assert.equal(run(3, 'ben', 'list').kind, 'denied')
  allow({ access: 'denied' })
  for (const ref of ['O2', 'O3', 'O4']) assert.equal(run(0, 'ben', 'cover', ref, '1').outcome.steps[0].state, 'new')
  const final = run(0, 'ben', 'list')
  assert.equal(new Set(final.outcomes.flatMap(({ steps }) => steps.map(({ ticket }) => ticket))).size, 4)
  for (const secret of ['Tim', 'kim', 'chat']) assert.ok(!JSON.stringify(final).includes(secret), secret)
})
