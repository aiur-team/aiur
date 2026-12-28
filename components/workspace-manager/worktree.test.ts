// Git, folders, links and processes are real. The host lock and its records are a small file store for this test.
import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import * as fs from 'node:fs'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, rmdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { promisify } from 'node:util'
import { restoreSeed } from '../workspace-prewarming/src/restore.ts'
import { cleanup } from './cleanup.ts'
import { createManaged, type CreateRequest, type ManagedHost, type ManagedRecord } from './worktree.ts'

const hash = (text: string) => createHash('sha256').update(text).digest('hex')

// Every instance that opens the same folder shares one lock and one list.
function openHost(state: string): ManagedHost & { records(): ManagedRecord[], notes(): string } {
  const file = join(state, 'records.json'), lock = join(state, 'lock'), log = join(state, 'log')
  const records = (): ManagedRecord[] => existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : []
  return {
    records, notes: () => existsSync(log) ? readFileSync(log, 'utf8') : '',
    log: (ref, note) => appendFileSync(log, ref + ' ' + note + '\n'),
    exclusive(visit) {
      for (const end = Date.now() + 10_000; ;) {
        try { mkdirSync(lock); break } catch (error) { if (Date.now() > end) throw error }
      }
      try {
        return visit({ all: records, save(record) {
          writeFileSync(file + '.new', JSON.stringify([...records().filter(item => item.ownershipRef !== record.ownershipRef), record]))
          renameSync(file + '.new', file)
        } })
      } finally { rmdirSync(lock) }
    },
  }
}

function fixture(t: TestContext) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'managed fixture ')))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const repo = join(home, 'repo A'), jobs = join(home, 'jobs'), state = join(home, 'state')
  for (const path of [repo, jobs, state]) mkdirSync(path)
  const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid', ...args], {
    cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { PATH: process.env.PATH, HOME: home, GIT_CONFIG_NOSYSTEM: '1' } }).trim()
  git(repo, 'init', '-q', '-b', 'main', '--template=')
  const commit = (text: string) => {
    writeFileSync(join(repo, 'subject'), text)
    writeFileSync(join(repo, '.gitignore'), 'deps/\n')
    git(repo, 'add', '.')
    git(repo, 'commit', '-qm', text)
    return git(repo, 'rev-parse', 'HEAD')
  }
  const a = commit('first'), b = commit('second'), host = openHost(state)
  const ask = (name: string, attempt = name, more: Partial<CreateRequest> = {}): CreateRequest =>
    ({ mode: 'managed', repo, path: join(jobs, name), revision: a, attempt, ...more })
  const make = async (name: string, attempt?: string, more?: Partial<CreateRequest>, at: ManagedHost = host) => {
    const result = await createManaged(ask(name, attempt, more), at)
    assert.ok(typeof result === 'object', String(result))
    return result
  }
  const subject = (path: string) => readFileSync(join(path, 'subject'), 'utf8')
  return { home, repo, jobs, state, git, a, b, host, ask, make, subject }
}

test('two attempts at one commit have independent edits, and a repeat returns the same folder with its work', async t => {
  const { repo, jobs, git, a, b, host, ask, make, subject } = fixture(t)
  const [one, two] = await Promise.all([make('job 1'), make('job 2')])
  assert.deepEqual([one.path, one.head, two.path, two.head], [join(jobs, 'job 1'), a, join(jobs, 'job 2'), a])
  assert.notEqual(one.ownershipRef, two.ownershipRef)
  writeFileSync(join(one.path, 'subject'), 'mine')
  assert.deepEqual([subject(one.path), subject(two.path), subject(repo)], ['mine', 'first', 'second'])
  // The direct path gives the same files, but no record of whose they are.
  git(repo, 'worktree', 'add', '-q', '--detach', join(jobs, 'direct'), a)
  assert.equal(git(join(jobs, 'direct'), 'rev-parse', 'HEAD^{tree}'), git(two.path, 'rev-parse', 'HEAD^{tree}'))
  assert.equal(await createManaged(ask('direct'), host), 'occupied')

  assert.deepEqual(await make('job 1'), one)
  assert.equal(subject(one.path), 'mine')
  git(one.path, 'commit', '-qam', 'work')
  const head = git(one.path, 'rev-parse', 'HEAD')
  assert.deepEqual(await make('job 1'), { ...one, head })
  assert.equal(await createManaged(ask('job 1', 'job 1', { revision: b }), host), 'mismatch')
  assert.equal(await createManaged(ask('job 1', 'other'), host), 'occupied')
  assert.equal(host.records().length, 2)
})

test('a named writer starts at the pinned commit and keeps its branch, commits and dirty edits on retry', async t => {
  const { repo, git, a, b, host, ask, make, subject } = fixture(t)
  const branch = 'aiur/assigned', ref = 'refs/remotes/origin/base'
  git(repo, 'update-ref', ref, a)
  const writer = await make('writer', 'attempt', { branch, ref })
  assert.equal(git(writer.path, 'branch', '--show-current'), branch)
  assert.deepEqual([writer.branch, writer.head, subject(writer.path)], [branch, a, 'first'])
  assert.equal(host.records()[0].branch, branch)
  writeFileSync(join(writer.path, 'subject'), 'committed')
  git(writer.path, 'commit', '-qam', 'work')
  const head = git(writer.path, 'rev-parse', 'HEAD')
  writeFileSync(join(writer.path, 'subject'), 'draft')
  const retry = (more: Partial<CreateRequest>) => createManaged(ask('writer', 'attempt', more), host)
  assert.deepEqual(await retry({ branch, ref }), { ...writer, head })
  for (const more of [{ ref }, { branch }, { branch: 'aiur/other', ref }, { branch, ref, revision: b }]) {
    assert.equal(await retry(more), 'mismatch')
  }
  git(repo, 'update-ref', ref, b)
  assert.equal(await retry({ branch, ref }), 'mismatch')
  assert.deepEqual([subject(writer.path), git(repo, 'rev-parse', 'refs/heads/' + branch), git(repo, 'rev-parse', 'HEAD')], ['draft', head, b])
  const reader = await make('reader')
  assert.equal(git(reader.path, 'branch', '--show-current'), '')
  assert.deepEqual(reader, { path: reader.path, head: a, ownershipRef: reader.ownershipRef })
  assert.equal(await createManaged(ask('reader', 'reader', { branch: 'aiur/later' }), host), 'mismatch')
})

test('only a fresh explicit local name is accepted, even if an existing branch has the same tip', async t => {
  const { repo, jobs, git, a, b, host, ask } = fixture(t)
  const run = (branch: string) => createManaged(ask('writer', 'writer', { branch }), host)
  git(repo, 'branch', 'aiur/existing', a)
  git(repo, 'symbolic-ref', 'refs/heads/alias', 'refs/heads/unborn')
  const list = () => git(repo, 'for-each-ref', '--format=%(refname) %(objectname)')
  const before = list()
  for (const name of ['', '--detach', '-B', 'HEAD', '@', '@{-1}', 'refs/heads/name', 'a..b', 'a b', 'bad\nname']) {
    assert.equal(await run(name), 'mismatch', name)
  }
  for (const name of ['main', 'aiur/existing', 'aiur', 'aiur/existing/nested', 'alias']) {
    assert.equal(await run(name), 'occupied', name)
  }
  assert.equal(git(repo, 'symbolic-ref', 'refs/heads/alias'), 'refs/heads/unborn')
  assert.deepEqual([list(), git(repo, 'rev-parse', 'HEAD'), host.records(), existsSync(join(jobs, 'writer'))], [before, b, [], false])
})

test('a branch reservation survives a stop before Git starts, including through another checkout of the repository', async t => {
  const { home, repo, git, a, host, ask, make } = fixture(t)
  const branch = 'aiur/claimed', request = ask('job', 'job', { branch }), linked = join(home, 'linked')
  git(repo, 'worktree', 'add', '-q', '--detach', linked, a)
  await assert.rejects(createManaged(request, { ...host, exclusive: visit => host.exclusive(records => visit({
    ...records, save(record) { records.save(record); throw Error('stopped') },
  })) }), /stopped/)
  assert.equal(await createManaged(request, host), 'interrupted')
  assert.equal(await createManaged({ ...request, branch: 'new' }, host), 'mismatch')
  assert.equal(await createManaged(ask('other', 'other', { repo: linked, branch }), host), 'occupied')
  assert.deepEqual([git(repo, 'branch', '--list', branch), host.records().length], ['', 1])
  const separate = join(home, 'independent')
  git(repo, 'clone', '-q', '--local', repo, separate)
  assert.equal((await make('independent', 'other', { repo: separate, branch })).branch, branch)
})

test('replay refuses a different branch, an unrelated history and more than one owner without switching back', async t => {
  const { repo, git, a, host, ask, make, subject } = fixture(t)
  const branch = 'aiur/work', job = await make('writer', 'writer', { branch })
  const retry = () => createManaged(ask('writer', 'writer', { branch }), host)
  const verify = async (name: string, head = a) => {
    assert.equal(await retry(), 'mismatch')
    assert.deepEqual([git(job.path, 'branch', '--show-current'), git(job.path, 'rev-parse', 'HEAD'), subject(job.path)], [name, head, 'mine'])
  }
  writeFileSync(join(job.path, 'subject'), 'mine')
  git(job.path, 'branch', '-m', 'renamed')
  await verify('renamed')
  git(job.path, 'branch', '-m', branch)
  git(job.path, 'switch', '-q', '-c', 'other')
  await verify('other')
  git(job.path, 'switch', '-q', '--detach')
  await verify('')
  git(job.path, 'switch', '-q', branch)
  const unrelated = git(repo, 'commit-tree', a + '^{tree}', '-m', 'another root')
  git(repo, 'update-ref', 'refs/heads/' + branch, unrelated, a)
  await verify(branch, unrelated)
  git(repo, 'update-ref', 'refs/heads/' + branch, a, unrelated)
  assert.deepEqual(await retry(), job)
  git(repo, 'symbolic-ref', 'refs/heads/' + branch, 'refs/heads/other')
  assert.equal(await retry(), 'mismatch')
  git(repo, 'update-ref', '--no-deref', 'refs/heads/' + branch, a)
  assert.deepEqual(await retry(), job)
  host.exclusive(records => records.save({ ...records.all()[0], branch: 'other', ownershipRef: 'also mine' }))
  await verify(branch)
})

test('setup starts only for an exact local commit that the named ref still has', async t => {
  const { repo, jobs, git, a, b, host, ask } = fixture(t)
  let setups = 0
  const run = async (more: Partial<CreateRequest>) => {
    const result = await createManaged(ask('job', 'job', more), host)
    if (typeof result === 'object') setups++
    return result
  }
  const ref = 'refs/remotes/origin/ticket'
  git(repo, 'update-ref', ref, b)
  git(repo, 'tag', '-am', 'annotated', 'v1', a)
  for (const [more, expected] of [
    [{ revision: 'f'.repeat(40) }, 'missingCommit'], [{ revision: git(repo, 'rev-parse', 'HEAD^{tree}') }, 'missingCommit'],
    [{ revision: a.slice(0, 12) }, 'mismatch'], [{ revision: 'main' }, 'mismatch'],
    [{ ref }, 'mismatch'], [{ ref: 'refs/remotes/origin/gone' }, 'mismatch'], [{ ref: 'main', revision: b }, 'mismatch'], [{ ref: '' }, 'mismatch'],
    [{ attempt: ' ' }, 'mismatch'], [{ path: 'job' }, 'mismatch'], [{ path: jobs + '/x/../job' }, 'mismatch'],
    [{ repo: jobs }, 'mismatch'], [{ repo: join(repo, '.git') }, 'mismatch'], [{ repo: join(jobs, 'none') }, 'mismatch'],
    [{ mode: 'borrowed' as 'managed' }, 'mismatch'],
  ] as const) assert.equal(await run(more), expected, JSON.stringify(more))
  assert.deepEqual([setups, host.records(), existsSync(join(jobs, 'job'))], [0, [], false])
  assert.equal(git(repo, 'worktree', 'list').split('\n').length, 1)
  assert.equal(typeof await run({ ref, revision: b }), 'object')
  assert.equal(setups, 1)
})

test('two instances cannot reserve one folder inside the other, also through an alias. Siblings work in parallel', async t => {
  const { home, repo, jobs, state, git, a, host, ask, subject } = fixture(t)
  symlinkSync(jobs, join(home, 'alias'))
  const run = promisify(execFile)
  // Each instance is its own Node process with its own copy of the host. It must never import this test file.
  const code = `const { join } = await import('node:path')
    const { ${Object.keys(fs).filter(name => /^[a-z]\w*Sync$/.test(name)).join()} } = await import('node:fs')
    const { createManaged } = await import(${JSON.stringify(import.meta.resolve('./worktree.ts'))})
    ${openHost}
    const [state, round, me, request] = process.argv.slice(1)
    writeFileSync(state + '/ready ' + round + me, '')
    for (const end = Date.now() + 10_000; !existsSync(state + '/go ' + round) && Date.now() < end;) await new Promise(done => setTimeout(done, 1))
    console.log(JSON.stringify(await createManaged(JSON.parse(request), openHost(state))))`
  async function race(round: string, paths: string[], branch?: string) {
    const ready = paths.map((_, i) => join(state, 'ready ' + round + i))
    const both = Promise.all(paths.map((path, i) => run(process.execPath, ['--input-type=module', '-e', code, state, round, String(i),
      JSON.stringify(ask('x', round + i, { path, branch }))], { env: { PATH: process.env.PATH, HOME: home }, timeout: 30_000 })))
    while (!ready.every(existsSync)) await Promise.race([both, new Promise(done => setTimeout(done, 5))])
    writeFileSync(join(state, 'go ' + round), '')
    return (await both).map(({ stdout }) => JSON.parse(stdout.trim().split('\n').at(-1)!))
  }
  for (const [round, paths] of [['nested', [join(jobs, 'root'), join(home, 'alias/root/deep/job')]],
    ['same', [join(jobs, 'same'), join(home, 'alias/same')]]] as const) {
    const results = await race(round, [...paths]), won = results.filter(result => typeof result === 'object')
    assert.deepEqual([won.length, results.filter(result => result === 'occupied').length], [1, 1], JSON.stringify(results))
    assert.equal(subject(won[0].path), 'first')
    assert.equal(git(won[0].path, 'status', '--porcelain', '--ignored'), '')
  }
  const siblings = await race('siblings', [join(jobs, 'pair'), join(home, 'alias/pair 2')])
  assert.deepEqual(siblings.map(({ path, head }) => [path, head]), [[join(jobs, 'pair'), a], [join(jobs, 'pair 2'), a]])

  // The loser in either order, a folder of a person, and the repository itself.
  mkdirSync(join(jobs, 'person'))
  writeFileSync(join(jobs, 'person/file'), 'keep')
  for (const [path, attempt] of [[join(jobs, 'pair/deep'), 'late'], [join(home, 'alias/pair'), 'late'], [jobs, 'late'],
    [join(jobs, 'pair/deep'), 'siblings0'], [join(jobs, 'person'), 'late'], [repo, 'late'], [join(repo, 'inner'), 'late']])
    assert.equal(await createManaged(ask('x', attempt, { path }), host), 'occupied', path)
  host.exclusive(({ save }) => save({ path: join(jobs, 'later/deep'), repo: '/another', revision: a, attempt: 'far', ownershipRef: 'far' }))
  assert.equal(await createManaged(ask('later'), host), 'occupied')
  assert.equal(readFileSync(join(jobs, 'person/file'), 'utf8'), 'keep')
  assert.equal(host.records().length, 5)

  // Disjoint folders still share the repository's branch namespace.
  const branch = 'aiur/race', paths = [join(jobs, 'writer one'), join(jobs, 'writer two')]
  const writers = await race('writers', paths, branch)
  assert.deepEqual(writers.map(r => typeof r === 'string' ? r : r.branch).sort(), [branch, 'occupied'])
  assert.equal(paths.filter(existsSync).length, 1)
  assert.equal(host.records().filter(r => r.branch === branch).length, 1)
  assert.equal(git(paths.find(existsSync)!, 'symbolic-ref', 'HEAD'), 'refs/heads/' + branch)
})

test('a broken seed falls back to a cold checkout at the same commit. A good one is restored', async t => {
  const { home, jobs, a, host, ask, make, git, subject } = fixture(t)
  const root = join(home, 'cache'), key = hash('build'), files = join(root, key, 'files/deps')
  mkdirSync(files, { recursive: true })
  writeFileSync(join(files, 'lib'), 'ready')
  const manifest = JSON.stringify({ key, entries: [{ path: 'deps/lib', kind: 'file', digest: hash('ready') }] })
  writeFileSync(join(root, key, 'manifest.json'), manifest)
  writeFileSync(join(root, key, 'manifest.sha256'), hash(manifest))
  // The real restore checks the manifest and each file. The approval and the clock are simulated.
  const seeded: ManagedHost = { ...host, restore: async (checkout, manifestDigest) =>
    'skipped' in restoreSeed({ root, checkout, key, manifestDigest, deadlineMs: 100 }, { approved: () => true, nowMs: () => 1 }) }
  const seedDigest = hash(manifest), lib = (path: string) => existsSync(join(path, 'deps/lib'))
  const good = await make('good', 'good', { seedDigest }, seeded)
  assert.equal(readFileSync(join(good.path, 'deps/lib'), 'utf8'), 'ready')
  const writer = await make('writer', 'writer', { seedDigest, branch: 'aiur/seed' }, seeded)
  assert.equal(readFileSync(join(writer.path, 'deps/lib'), 'utf8'), 'ready')
  assert.equal(git(writer.path, 'symbolic-ref', 'HEAD'), 'refs/heads/aiur/seed')
  assert.equal(await createManaged(ask('writer', 'writer', { branch: 'aiur/seed', seedDigest: hash('else') }), seeded), 'mismatch')
  writeFileSync(join(writer.path, 'deps/lib'), 'local')
  assert.deepEqual(await make('writer', 'writer', { seedDigest, branch: 'aiur/seed' }, seeded), writer)
  assert.equal(readFileSync(join(writer.path, 'deps/lib'), 'utf8'), 'local')
  writeFileSync(join(good.path, 'deps/lib'), 'changed')
  assert.equal(readFileSync(join(files, 'lib'), 'utf8'), 'ready')

  const other = await make('other manifest', 'other', { seedDigest: hash('else') }, seeded)
  writeFileSync(join(files, 'lib'), 'damaged')
  const broken = await make('broken', 'broken', { seedDigest }, seeded), none = await make('no seeds', 'none', { seedDigest })
  for (const { path, head } of [other, broken, none]) {
    assert.deepEqual([head, subject(path), lib(path), git(path, 'status', '--porcelain', '--ignored')], [a, 'first', false, ''])
  }
  const notes = host.notes()
  assert.ok(notes.includes(good.ownershipRef + ' seed restored'))
  for (const { ownershipRef } of [other, broken, none]) {
    assert.ok(notes.includes(ownershipRef + ' created') && notes.includes(ownershipRef + ' seed not used, cold setup'))
  }

  // A seed that leaves files, edits the code or stops halfway gives no usable checkout.
  const bad: [string, (path: string) => boolean][] = [['leftover', path => { mkdirSync(join(path, 'deps')); writeFileSync(join(path, 'deps/half'), ''); return false }],
    ['edit', path => { writeFileSync(join(path, 'subject'), 'seed'); return true }], ['new file', path => { writeFileSync(join(path, 'extra'), ''); return true }],
    ['stopped', () => { throw Error('rollback failed') }]]
  for (const [name, act] of bad) {
    const request = ask(name, name, { seedDigest }), at: ManagedHost = { ...host, restore: async path => act(path) }
    assert.equal(await createManaged(request, at), 'interrupted', name)
    // Nothing is removed, and asking again does not turn it into a finished checkout.
    assert.equal(await createManaged(request, host), 'interrupted', name)
    assert.ok(existsSync(join(jobs, name, 'subject')))
  }
  assert.match(host.notes(), /interrupted\nError: rollback failed/)
})

test('setup requires the original branch and reservation after seed restore', async t => {
  const { host, git, ask } = fixture(t)
  for (const fault of ['branch', 'reservation']) {
    const request = ask(fault, fault, { branch: 'aiur/' + fault, seedDigest: hash('seed') })
    const result = await createManaged(request, { ...host, async restore(path) {
      if (fault === 'branch') git(path, 'switch', '-q', '-c', 'switched')
      else host.exclusive(records => records.save({ ...records.all().at(-1)!, branch: 'another' }))
      return true
    } })
    assert.equal(result, 'interrupted')
    assert.equal(host.records().at(-1)!.made, undefined)
    assert.equal(git(request.path, 'branch', '--show-current'), fault === 'branch' ? 'switched' : request.branch)
  }
})

test('a checkout that changed its identity before the handoff is kept, not handed over', async t => {
  const { repo, jobs, git, b, host, ask } = fixture(t)
  let branches = 0
  const registration = (path: string) => git(path, 'rev-parse', '--absolute-git-dir')
  const changes: Record<string, (path: string) => void> = {
    'registration gone': path => rmSync(registration(path), { recursive: true }),
    'branch at the same commit': path => { git(path, 'checkout', '-q', '-b', 'taken' + ++branches) },
    'other commit': path => { git(path, 'checkout', '-q', '--detach', b) },
    'made again': path => { git(repo, 'worktree', 'remove', path); git(repo, 'worktree', 'add', '-q', '--detach', path, git(repo, 'rev-parse', 'HEAD~1')) },
    'other owner': path => writeFileSync(join(registration(path), 'aiur-owner'), 'somebody'),
    'hidden edit': path => { git(path, 'update-index', '--assume-unchanged', 'subject'); writeFileSync(join(path, 'subject'), 'hidden') },
    'other registration': path => {
      git(repo, 'worktree', 'add', '-q', '--detach', path + ' peer', git(repo, 'rev-parse', 'HEAD~1'))
      writeFileSync(join(path, '.git'), readFileSync(join(path + ' peer', '.git')))
    },
    'parent moved': path => { const parent = join(path, '..'); renameSync(parent, parent + ' old'); symlinkSync(parent + ' old', parent) },
    'moved away': path => { renameSync(path, path + ' old'); symlinkSync(path + ' old', path) },
    'copied': path => { renameSync(path, path + ' old'); mkdirSync(path); for (const name of ['.git', 'subject', '.gitignore']) writeFileSync(join(path, name), readFileSync(join(path + ' old', name))) },
  }
  for (const [key, change] of Object.entries(changes)) {
    const name = key + '/job'
    // The seed step is the last thing that runs before the handoff.
    const at: ManagedHost = { ...host, restore: async path => { change(path); return true } }
    assert.equal(await createManaged(ask(name, name, { seedDigest: 'x' }), at), 'interrupted', name)
    assert.ok(existsSync(join(jobs, name, 'subject')), name)
    assert.match(host.notes(), new RegExp(host.records().at(-1)!.ownershipRef + ' created'))
    git(repo, 'worktree', 'prune')
  }
  // The same changes after the handoff. A new commit or an edit is the attempt's own work.
  for (const [name, change] of Object.entries(changes)) {
    const request = ask('later ' + name + '/job'), made = await createManaged(request, host)
    assert.ok(typeof made === 'object')
    change(made.path)
    const again = await createManaged(request, host)
    if (name === 'other commit') assert.deepEqual(again, { ...made, head: b })
    else if (name === 'hidden edit') assert.deepEqual(again, made)
    // The alias leads to another folder, so this name is in use.
    else assert.equal(again, name.includes('moved') ? 'occupied' : 'mismatch', name)
  }
})

test('a named ref stays part of the checkout until the handoff and on each repeat', async t => {
  const { repo, jobs, git, a, b, host, ask, make, subject } = fixture(t), ref = 'refs/remotes/origin/ticket'
  const point = (to: string) => git(repo, 'update-ref', ref, to)
  for (const change of [() => point(b), () => git(repo, 'update-ref', '-d', ref)]) {
    point(a)
    const name = 'moved ' + host.records().length
    const at: ManagedHost = { ...host, restore: async () => { change(); return true } }
    assert.equal(await createManaged(ask(name, name, { ref, seedDigest: 'x' }), at), 'interrupted')
    point(a)
    assert.equal(await createManaged(ask(name, name, { ref }), host), 'interrupted')
    assert.equal(subject(join(jobs, name)), 'first')
  }
  const made = await make('job', 'job', { ref })
  writeFileSync(join(made.path, 'subject'), 'mine')
  const repeat = (more: Partial<CreateRequest>) => createManaged(ask('job', 'job', more), host)
  assert.deepEqual(await repeat({ ref }), made)
  git(repo, 'update-ref', 'refs/heads/same', a)
  for (const more of [{}, { ref: 'refs/heads/same' }]) assert.equal(await repeat(more), 'mismatch', JSON.stringify(more))
  point(b)
  assert.equal(await repeat({ ref }), 'mismatch')
  // The work stays, and the same request is good again when the ref is back.
  assert.equal(subject(made.path), 'mine')
  point(a)
  assert.deepEqual(await repeat({ ref }), made)
  // A checkout without a ref cannot gain one later.
  await make('free')
  assert.equal(await createManaged(ask('free', 'free', { ref }), host), 'mismatch')
})

test('a stop at any point leaves a record, and only an unreserved request can start again', async t => {
  const { repo, jobs, git, host, ask, make } = fixture(t)
  const failing = (at: number, when: 'before' | 'after'): ManagedHost => {
    let saves = 0
    return { ...host, exclusive: visit => host.exclusive(records => visit({ ...records, save(record) {
      if (++saves !== at) return records.save(record)
      if (when === 'after') records.save(record)
      throw Error('stopped')
    } })) }
  }
  await assert.rejects(createManaged(ask('one'), failing(1, 'before')), /stopped/)
  assert.deepEqual([host.records().length, existsSync(join(jobs, 'one'))], [0, false])
  await make('one')
  await assert.rejects(createManaged(ask('two'), failing(1, 'after')), /stopped/)
  assert.equal(await createManaged(ask('two'), host), 'interrupted')
  assert.equal(await createManaged(ask('two', 'other'), host), 'occupied')
  assert.equal(await createManaged(ask('three'), failing(2, 'before')), 'interrupted')
  assert.equal(await createManaged(ask('three'), host), 'interrupted')
  // The record was complete, only its reply was lost.
  assert.equal(await createManaged(ask('four'), failing(2, 'after')), 'interrupted')
  assert.equal((await make('four')).path, join(jobs, 'four'))
  // Git itself fails after the reservation, and a full log cannot turn that into success.
  rmSync(jobs, { recursive: true })
  git(repo, 'worktree', 'prune')
  writeFileSync(jobs, 'a file')
  assert.equal(await createManaged(ask('five'), { ...host, log() { throw Error('disk full') } }), 'mismatch')
  const lost: ManagedHost = { ...host, log() { throw Error('disk full') } }
  assert.equal(await createManaged({ ...ask('five'), path: jobs + ' 2' }, lost), 'interrupted')
})

test('no repository hook runs, and the finished record is what cleanup needs', async t => {
  const { home, repo, jobs, git, a, host, make } = fixture(t)
  mkdirSync(join(repo, '.git/hooks'), { recursive: true })
  writeFileSync(join(repo, '.git/hooks/post-checkout'), '#!/bin/sh\ntouch "' + home + '/hook ran"\n', { mode: 0o755 })
  git(repo, 'config', 'worktree.useRelativePaths', 'true')
  git(repo, 'worktree', 'add', '-q', '--detach', join(home, 'control'), a)
  assert.ok(existsSync(join(home, 'hook ran')), 'the hook works without the managed path')
  rmSync(join(home, 'hook ran'))
  const { path, head, ownershipRef } = await make('job')
  assert.equal(existsSync(join(home, 'hook ran')), false)
  git(repo, 'config', '--unset', 'worktree.useRelativePaths')
  const { made } = host.records()[0], day = 86_400_000, trashRoot = join(home, 'trash')
  mkdirSync(trashRoot)
  const receipt = { ownershipRef, attempt: 'job', outputReceipt: 'saved' }
  // The end of the attempt, the saved output and the clock are simulated.
  const result = cleanup({ ...receipt, revision: 'policy', mode: 'apply' }, { exclusive: visit => visit({ begin: () => true, finish() {},
    observe: () => ({ repo, workRoot: jobs, trashRoot, now: 30 * day, revision: 'policy', mode: 'apply', records: [{ ...receipt, ...made!, mode: 'managed', path, head,
      bytes: 1, endedAt: day, lastActive: day, stagedAt: null, ticket: 'closed', treeExited: true, holdsClear: true, safeLocation: true,
      outputsVerified: true, recovered: {}, durableHead: a }] }) }) })
  assert.equal(result.kind, 'staged')
  assert.equal(existsSync(path), false)
})
