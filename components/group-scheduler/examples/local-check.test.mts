// node --test components/group-scheduler/examples/local-check.test.mts
// Real: Node, the recorder, Git and CI's graph on this checkout. The small projects and their list of declared inputs are made up.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import test, { type TestContext } from 'node:test'
import { ciInputs, commandOf, loadChecks, notYet, recordCheck, registered, saveChecks, type Check, type Checks, type Work } from './local-check.mts'

const workDigest = (work: Work) => createHash('sha256').update(JSON.stringify(work)).digest('hex')
const start = "import test from 'node:test'\nimport assert from 'node:assert/strict'\nimport fs from 'node:fs'\nimport { value } from './work.ts'\n"
const passing = "test('value', () => assert.equal(value, 1))\n"
const ordinary = { 'package.json': '{"type":"module"}', 'work.ts': 'export const value = 1\n', 'data.json': '[1]', 'other.txt': 'x', 'case.test.ts': start + passing }
const check: Check = { name: 'small', files: ['case.test.ts'] }

/** A small committed project. `null` leaves an ordinary file out. */
function project(t: TestContext, change: Record<string, string | null> = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'project-')))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.org', ...args], { cwd: root, encoding: 'utf8', stdio: 'pipe' }).trim()
  const write = (name: string, text: string) => { mkdirSync(dirname(join(root, name)), { recursive: true }); writeFileSync(join(root, name), text) }
  for (const [name, text] of Object.entries({ ...ordinary, ...change })) if (text !== null) write(name, text)
  git('init', '-q')
  git('add', '.')
  git('commit', '-qm', 'base')
  const base = git('rev-parse', 'HEAD')
  /** `other.txt` is the only file that nobody declared. */
  const record = (more: Partial<Parameters<typeof recordCheck>[1]> = {}, which = check) =>
    recordCheck(which, { root, base, files: ['work.ts'], workDigest, declared: () => input => input !== 'other.txt', ...more }) as Promise<Extract<Checks, { ran: true }>>
  return { root, base, git, write, record }
}
const body = (code: string) => ({ 'case.test.ts': start + code + passing })

test('the ordinary telemetry check reads exactly the files of an independent list, with the manifests', async () => {
  const root = resolve(import.meta.dirname, '../../..'), base = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
  const work = 'components/group-telemetry/examples/invocations.mts'
  const found = await recordCheck(registered[0], { root, base, files: [work], workDigest, declared: ciInputs })
  assert.ok(found.ran)
  // Taken from strace on Linux, not from this recorder.
  const manifests = ['components/group-intake/package.json', 'components/group-telemetry/package.json']
  const expected = [...manifests, 'components/group-intake/src/intake-policy.ts', work, 'components/group-telemetry/examples/invocations.test.mts', 'components/group-telemetry/src/observe.ts'].sort()
  assert.deepEqual(found.reads, expected)
  // Control: module loads alone miss both manifests.
  assert.notDeepEqual(found.reads.filter(path => !manifests.includes(path)), expected)
  // Somebody may be editing other files of this checkout. That alone is a gap here, and a rightful one.
  assert.deepEqual(found.gaps.filter(gap => !gap.startsWith('another changed file ')), [])
  assert.equal(found.work, workDigest({ [work]: readFileSync(join(root, work), 'utf8') }))
})

test('a complete record names the checkout, the revision, the selection, the command and the assigned text', async t => {
  const { root, base, git, write, record } = project(t, body("fs.readFileSync('data.json')\n"))
  const clean = await record()
  assert.deepEqual(clean, { ran: true, checkout: root, command: commandOf(check), work: workDigest({ 'work.ts': ordinary['work.ts'] }), gaps: [], state: 'complete',
    reads: ['case.test.ts', 'data.json', 'package.json', 'work.ts'], revision: { base, head: base, tree: git('rev-parse', 'HEAD^{tree}'), clean: true }, selection: ['case.test.ts'] })
  // Unusual names are ordinary files, for an import and for a require.
  const names = { '100%.json': '[1]', 'a%20b.json': '[2]', 'a%2fb.json': '[3]', 'a%ff.json': '[4]', 'c d.mjs': 'export const ok = true' }
  const odd = await project(t, { ...names, ...body("import { createRequire } from 'node:module'\nconst load = createRequire(import.meta.url)\nassert.deepEqual([...['100%', 'a%20b', 'a%2fb', 'a%ff'].map(name => load('./' + name + '.json')[0]), (await import('./c%20d.mjs?again')).ok], [1, 2, 3, 4, true])\n") }).record()
  assert.deepEqual([odd.gaps, odd.reads], [[], [...Object.keys(names), 'case.test.ts', 'package.json', 'work.ts'].sort()])
  // A manifest that the check looks up is a read too.
  const sub = { 'sub/package.json': '{}', 'sub/a.mjs': '' }
  const looked = await project(t, { ...sub, ...body("import { findPackageJSON } from 'node:module'\nassert.ok(findPackageJSON('./sub/a.mjs', import.meta.url))\n") }).record()
  assert.deepEqual([looked.gaps, looked.reads], [[], ['case.test.ts', 'package.json', 'sub/a.mjs', 'sub/package.json', 'work.ts']])
  // The endings .mjs and .mts say how a file is read, so these two need no manifest. Their own missing input still counts.
  for (const ending of ['mjs', 'mts']) {
    const bare = (more = '') => project(t, { 'package.json': null, 'case.test.ts': null, 'work.ts': null, ['work.' + ending]: 'export const value = 1\n',
      ['case.test.' + ending]: start.replace('./work.ts', './work.' + ending) + more + passing }).record({ files: ['work.' + ending] }, { name: 'small', files: ['case.test.' + ending] })
    const found = await bare()
    assert.deepEqual([found.state, found.gaps, found.reads], ['complete', [], ['case.test.' + ending, 'work.' + ending]])
    assert.deepEqual((await bare("await import('./later.mjs').catch(() => {})\n")).gaps, ['absent later.mjs'])
  }
  // A branch name is resolved once, and only the full commit is saved.
  git('branch', 'start')
  assert.deepEqual((await record({ base: 'start' })).revision, clean.revision)
  await assert.rejects(record({ base: 'missing' }))
  // An assigned file may change, and then the record is about the new text.
  write('work.ts', 'export const value = 1 // better\n')
  const edited = await record()
  assert.deepEqual([edited.state, edited.revision.clean, edited.work === clean.work], ['complete', false, false])
  // Another checkout, selection or name never matches what was confirmed.
  const copy = await project(t, body("fs.readFileSync('data.json')\n")).record()
  assert.notEqual(copy.checkout, clean.checkout)
  for (const other of [{ ...check, name: 'other' }, { ...check, files: ['case.test.ts', 'more.test.ts'] }]) assert.notEqual(commandOf(other), clean.command)
})

test('everything that the record cannot account for is a gap, although every test passed', async t => {
  const cases: [Record<string, string | null>, RegExp][] = [
    [body("fs.readFileSync('other.txt')\n"), /^undeclared other\.txt$/],
    [body("await fs.promises.readFile('other.txt')\n"), /^undeclared other\.txt$/],
    [body("fs.realpathSync.native('other.txt')\n"), /^undeclared other\.txt$/],
    [{ 'package.json': null }, /^no package\.json for case\.test\.ts$/],
    [{ 'package.json': null, 'near.js': 'export {}', ...body("await import('./near.js')\n") }, /^no package\.json for near\.js$/],
    [body("fs.readdirSync('.')\n"), /^folder \.$/],
    [body("fs.existsSync('later.json')\n"), /^absent later\.json$/],
    [body("fs.readFileSync(process.execPath)\n"), /^outside the checkout: /],
    [body("import { spawnSync } from 'node:child_process'\ntry { spawnSync(process.execPath, ['-e', '']) } catch {}\n"), /^program node$/],
    [body("import { Worker } from 'node:worker_threads'\ntry { await new Worker('', { eval: true }).terminate() } catch {}\n"), /^worker thread$/],
    [body("await fetch('http://127.0.0.1:59999').catch(() => {})\n"), /^network$/],
    [body("import { DatabaseSync } from 'node:sqlite'\nnew DatabaseSync(':memory:').exec(\"ATTACH ':memory:' AS more\")\n"), /^attached database$/],
    [body("import { DatabaseSync } from 'node:sqlite'\ntry { new DatabaseSync('other.txt').exec('SELECT 1') } catch {}\n"), /^undeclared other\.txt$/],
    [body("import { execFile } from 'node:child_process'\nimport { promisify } from 'node:util'\ntry { await promisify(execFile)(process.execPath, ['-e', '']) } catch {}\n"), /^program node$/],
    [body("import { promisify } from 'node:util'\nassert.equal(await promisify(fs.exists)('other.txt'), true)\n"), /^undeclared other\.txt$/],
    [body("import { ChildProcess } from 'node:child_process'\ntry { new ChildProcess().spawn({ file: process.execPath, args: ['node', '-e', ''] }) } catch {}\n"), /^program node$/],
    [body("await import('./later.mjs').catch(() => {})\n"), /^absent later\.mjs$/],
    [body("import { createRequire } from 'node:module'\ntry { createRequire(import.meta.url).resolve('./later.cjs') } catch {}\n"), /^absent later\.cjs$/],
    [body("import { createRequire } from 'node:module'\ncreateRequire(import.meta.url)('./data')\n"), /^short module name data$/],
    [body("await import('missing-package').catch(() => {})\n"), /^absent missing-package$/],
    [body("fs.linkSync('other.txt', process.env.TMPDIR + '/copy')\n"), /^undeclared other\.txt$/],
    [body("process.setSourceMapsEnabled(true)\n"), /^source maps$/],
    [body("import module from 'node:module'\nmodule.setSourceMapsSupport(true)\n"), /^source maps$/],
    [body("try { fs.unlinkSync('later.json') } catch {}\n"), /^absent later\.json$/],
    [body("import { findPackageJSON } from 'node:module'\ntry { findPackageJSON('nopkg', import.meta.url) } catch {}\n"), /^absent package\.json for nopkg$/],
    // The way goes through a link in the temporary folder, and its parent is this project again.
    [{ 'sub/keep.txt': '', ...body("fs.symlinkSync(process.cwd() + '/sub', process.env.TMPDIR + '/way')\nfs.readFileSync(process.env.TMPDIR + '/way/../other.txt')\n") }, /^undeclared other\.txt$/],
    [body("import dns from 'node:dns'\nawait dns.promises.lookup('localhost').catch(() => {})\n"), /^network$/],
    [body("try { fs.utimesSync('later.json', 1, 1) } catch {}\n"), /^absent later\.json$/],
    [body("process.chdir('.')\n"), /^folder \.$/],
    // The edit is taken back, but the file was another one while the test read it.
    [body("const text = fs.readFileSync('data.json')\nfs.writeFileSync('data.json', '[2]')\nfs.writeFileSync('data.json', text)\n"), /^changed during the check data\.json$/],
    [body("fs.writeFileSync('work.ts', 'export const value = 2')\n"), /^the checkout changed during the check$/],
    [body("fs.writeFileSync('new.txt', '')\n"), /^the checkout changed during the check$/],
  ]
  for (const [change, gap] of cases) {
    const found = await project(t, change).record()
    assert.equal(found.state, 'incomplete', String(gap))
    assert.ok(found.gaps.some(one => gap.test(one)), gap + ' in ' + found.gaps.join(', '))
    // A gap never hides the path. The Scheduler still has to see whether V1 changed it.
    if (String(gap).includes('undeclared')) assert.ok(found.reads.includes('other.txt'))
  }
  const { write, record } = project(t)
  write('other.txt', 'an edit that nobody assigned')
  write('notes.txt', 'a new file')
  assert.deepEqual((await record()).gaps, ['another changed file notes.txt', 'another changed file other.txt'])

  // A new assigned file is unknown to Git, and its own edit must show all the same.
  const fresh = project(t, body("const text = fs.readFileSync('new.json')\nfs.writeFileSync('new.json', '[2]')\nfs.writeFileSync('new.json', text)\n"))
  fresh.write('new.json', '[1]')
  assert.deepEqual((await fresh.record({ files: ['work.ts', 'new.json'] })).gaps, ['changed during the check new.json'])
  // A loader gets a thread of its own, where nothing is watched. Node refuses it, so it reads nothing and writes nothing.
  const loader = { 'loader.mjs': "import fs from 'node:fs'\nfs.writeFileSync('ran.txt', fs.readFileSync('other.txt'))\n" }
  const threaded = await project(t, { ...loader, ...body("import { register } from 'node:module'\ntry { register('./loader.mjs', import.meta.url) } catch {}\n") }).record()
  assert.deepEqual([threaded.state, threaded.gaps], ['incomplete', ['loader thread']])
  // A start that the recorder does not know by name fails all the same.
  const unknown = await project(t, body("const { WASI } = process.getBuiltinModule('node:wasi')\nnew WASI({ version: 'preview1' })\n")).record()
  assert.equal(unknown.state, 'inconclusive')
  // A link inside the project decides which file is read.
  const linkedData = project(t, body("fs.readFileSync('link.json')\nawait import('./link.mjs')\n"))
  linkedData.write('real.mjs', '')
  for (const [to, from] of [['data.json', 'link.json'], ['real.mjs', 'link.mjs']]) symlinkSync(to, join(linkedData.root, from))
  linkedData.git('add', '.')
  linkedData.git('commit', '-qm', 'links')
  assert.deepEqual((await linkedData.record({ base: 'HEAD' })).gaps, ['link link.json', 'link link.mjs'])
  // The record names the real file behind a link, so the chosen name was never read.
  const linked = project(t, { 'case.test.ts': null, 'real.test.ts': start + passing })
  symlinkSync('real.test.ts', join(linked.root, 'case.test.ts'))
  linked.git('add', '.')
  linked.git('commit', '-qm', 'link')
  assert.deepEqual((await linked.record({ base: linked.git('rev-parse', 'HEAD') })).gaps, ['no read of case.test.ts'])
  // Git can be told to overlook an edit.
  const quiet = project(t)
  quiet.git('update-index', '--assume-unchanged', 'data.json')
  quiet.write('data.json', '[2]')
  assert.deepEqual((await quiet.record()).gaps, ['hidden from Git data.json'])
})

test('a check that failed, stopped early, skipped or tested nothing is never a complete record', async t => {
  const cases: [Record<string, string | null>, RegExp, number?][] = [
    [body("test('wrong', () => assert.equal(value, 2))\n"), /^no pass in this recording of case\.test\.ts$/],
    [body("test('waits', () => new Promise(resolve => setTimeout(resolve, 60_000)))\n"), /^stopped case\.test\.ts$/, 1500],
    [body("process.kill(process.pid, 'SIGKILL')\n"), /^the record of case\.test\.ts has no clean end$/],
    [body("process.exit(0)\n"), /^no full count of passed tests in case\.test\.ts$/],
    [body("test.skip('later', () => {})\n"), /^no full count of passed tests in case\.test\.ts$/],
    [{ 'case.test.ts': start }, /^no full count of passed tests in case\.test\.ts$/],
    [body("import { describe } from 'node:test'\ndescribe('all', { skip: true }, () => { test('one', () => {}) })\n"), /^no full count of passed tests in case\.test\.ts$/],
    [body("test.skip('later', () => {})\ntest('says', t => { t.diagnostic('tests 9'); t.diagnostic('pass 9') })\n"), /^no full count of passed tests in case\.test\.ts$/],
    [{ 'case.test.ts': null }, /^no test case\.test\.ts$/],
  ]
  for (const [change, gap, limitMs] of cases) {
    const found = await project(t, change).record({ ...(limitMs && { limitMs }) })
    assert.equal(found.state, 'inconclusive', String(gap))
    assert.ok(found.gaps.some(one => gap.test(one)), gap + ' in ' + found.gaps.join(', '))
  }
  const none = await project(t).record({}, { name: 'small', files: [] })
  assert.deepEqual([none.state, none.reads, none.gaps], ['inconclusive', [], ['no test selected']])
  const outside = await project(t).record({}, { name: 'small', files: ['../case.test.ts'] })
  assert.deepEqual([outside.state, outside.reads, outside.gaps], ['inconclusive', [], ['no test ../case.test.ts']])
})

test('no check yet is a statement of its own, and a missing or damaged record never becomes one', async t => {
  const { root, record } = project(t), file = join(root, '..', root.split('/').at(-1) + '.checks.json')
  t.after(() => rmSync(file, { force: true }))
  assert.equal(loadChecks(file), undefined)
  for (const rows of [notYet(), notYet(['an earlier session']), await record(), await record({}, { name: 'small', files: [] })]) {
    saveChecks(file, rows)
    assert.deepEqual(loadChecks(file), rows)
  }
  assert.equal(statSync(file).mode & 0o777, 0o600)
  const whole = await record()
  const damaged = ['', '{}', 'null', '[]', '{"ran":false}', JSON.stringify(whole).slice(0, -9), ...[{ reads: [] }, { gaps: ['program git'] }, { state: 'incomplete' }, { reads: undefined }, { checkout: '' }, { revision: undefined }, { revision: { ...whole.revision, head: '' } }, { selection: undefined }]
    .map(change => JSON.stringify({ ...whole, ...change }))]
  for (const text of damaged) {
    writeFileSync(file, text)
    assert.equal(loadChecks(file), undefined, text)
  }
})
