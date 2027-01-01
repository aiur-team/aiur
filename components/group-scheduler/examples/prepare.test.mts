import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test, { type TestContext } from 'node:test'
import type { BranchView, BranchWrite } from '../../group-tickets/src/branch.ts'
import { createDesk, openDesk } from '../../work-claims/examples/desk.mts'
import type { ManagedRecord } from '../../workspace-manager/worktree.ts'
import type { Batch } from './maintainers.mts'
import { localWriters, type LocalProject } from './prepare.mts'
import { type Host, type Step, prepareTeam } from './team.mts'

const digest = (text: string) => createHash('sha256').update(text).digest('hex')
const cached = 'vendor/prepared.js'
const catalog = [{ original: 9157, needs: [9156] }]

// Git, setup, checkout registration and the claim journal are real. The role text and issue tracker are fixtures.
function project(t: TestContext, numbers = [11]) {
  const home = mkdtempSync(join(realpathSync(tmpdir()), 'aiur-pickup-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const repo = join(home, 'source'), root = join(home, 'cache'), remote = join(home, 'upstream.git')
  for (const path of [repo, root]) mkdirSync(path, 0o700)
  const env = { PATH: process.env.PATH, HOME: home, GIT_CONFIG_NOSYSTEM: '1' }
  const git = (cwd: string, ...args: string[]) => execFileSync('git', args, {
    cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 10_000,
  }).trim()
  git(home, 'init', '--bare', '--template=', remote)
  git(repo, 'init', '--template=', '--initial-branch=v1')
  writeFileSync(join(repo, '.gitignore'), 'vendor/\n')
  writeFileSync(join(repo, 'deps.lock'), '42')
  git(repo, 'add', '.')
  git(repo, '-c', 'user.name=Example', '-c', 'user.email=test@example.invalid', 'commit', '-m', 'approved base')
  const revision = git(repo, 'rev-parse', 'HEAD')
  git(repo, 'push', remote, 'refs/heads/v1')
  const observedMs = Date.now(), validUntilMs = observedMs + 120_000
  const location = createDesk(join(home, 'claims.sqlite'), 'repo')
  const desk = openDesk(location)
  const registrations = new Map<string, ManagedRecord>()
  const batch: Batch = {
    revision, observedMs, validUntilMs, newWork: numbers.length, checked: [9156, 9157],
    offers: [], issues: [], jobs: [], claimed: [], queue: {
      queue: 'aiur/v1', project: 'aiur', base: revision, revision: 'q1', order: numbers.map(String), holds: [], dependencies: {}, conflicts: [],
      priorities: Object.fromEntries(numbers.map(n => [n, 1])), claims: [],
    },
  }
  const steps = new Map<number, Step>()
  const tickets = new Map<number, {
    path: string, slug: string, deadlineMs: number, generation: string, scope: string, announce: boolean
  }>()
  for (const number of numbers) {
    const worker = 'peer-' + number, key = { number, id: 'ticket-' + number, updated: 'r1' }
    const scope = 'src/' + number + '.ts'
    batch.issues.push({ ...key, open: true, clear: true, pull: null })
    batch.jobs.push({ ...key, original: 9157, operation: 'code', needs: [], workers: [worker], scopes: [scope] })
    batch.offers.push({
      gateway: 'local', optionId: worker, budget: worker, slots: 1, observedMs, validUntilMs,
      sampleId: 'local', capabilities: ['code'],
      binding: { service: 'peer', tenantRef: 'team', projectRef: 'repo', connectionRevision: revision },
    })
    steps.set(number, {
      op: 'pickup-' + number, expectedGeneration: '0', ttlMs: 120_000,
      scope: 'Make one change', check: 'Run focused tests', stop: 'Return on drift',
      languages: ['typescript'], branch: 'aiur/' + number + '-delivery',
    })
    tickets.set(number, {
      path: join(home, 'job-' + number), slug: 'delivery', generation: 'first', scope, announce: true,
      deadlineMs: validUntilMs,
    })
  }
  const events: string[] = []
  const writes = new Map<string, readonly BranchWrite[]>()
  const refs = new Map<string, BranchView['branch']>()
  const comments = new Map<string, NonNullable<Exclude<BranchView['notices'], string>>>()
  let available = true
  const local: LocalProject = {
    repo, target: 'v1', tickets,
    setup: {
      project: 'example/project', recipe: 'read-lock', root, inputs: ['deps.lock'], portable: [cached],
      managed: {
        exclusive: visit => visit({ all: () => [...registrations.values()], save: r => registrations.set(r.ownershipRef, r) }),
        log() {},
      },
      current: request => available && desk.lookup(request.attempt)?.live === true,
      tools: () => ({ native: false, toolchain: process.version, envDigest: 'fixture' }),
      admit: () => ({ current: () => true, drained: () => true, release() {} }),
      async setup(folder) {
        events.push('install')
        mkdirSync(dirname(join(folder, cached)), { recursive: true })
        writeFileSync(join(folder, cached), 'console.log(' + readFileSync(join(folder, 'deps.lock'), 'utf8') + ')')
        return true
      },
      verify(folder) {
        events.push('run ' + git(folder, 'branch', '--show-current'))
        return execFileSync(process.execPath, [cached], { cwd: folder, env, encoding: 'utf8', timeout: 5000 }).trim() === '42'
      },
    },
    tracker: {
      observe(task, actions) {
        writes.set(task.issue, actions)
        return { current: task, branch: refs.get(task.issue) ?? null, notices: comments.get(task.issue) ?? [] }
      },
    },
    async supervise(next, task, plan, assignment) {
      assert.equal(desk.lookup(assignment.op)?.live, true)
      const action = writes.get(task.issue)?.find(row => row.kind === next)
      assert.ok(action)
      events.push(action.kind + ' ' + task.issue)
      if (action.kind === 'create') {
        assert.equal(refs.has(task.issue), false)
        git(repo, 'push', remote, action.base + ':' + action.ref)
        refs.set(task.issue, { op: action.op, ref: action.ref, head: git(remote, 'rev-parse', action.ref) })
      } else {
        assert.equal(comments.has(task.issue), false)
        assert.equal(action.body, plan.message)
        comments.set(task.issue, [{ id: 'one', issueId: task.issueId, op: action.op, body: action.body }])
      }
      return true
    },
  }
  const run = () => {
    const host: Host = {
      desk, repoId: 'repo', now: Date.now, current: () => available, ...localWriters(local),
      queue: async () => batch.queue!, exclusive: decide => decide(),
      instructions(input) {
        const text = JSON.stringify(input)
        return text + '\n\nPacket · sha256 ' + digest(text)
      },
      async verify(job, claim, input, checkout) {
        events.push('verify ' + job.number)
        return !!checkout && existsSync(join(checkout.path, cached)) && input.followUp === job.number &&
          git(checkout.path, 'branch', '--show-current') === checkout.branch && desk.lookup(claim.op)?.live === true
      },
    }
    return prepareTeam(batch, catalog, steps, host)
  }
  return { run, local, tickets, steps, events, refs, comments, revision, location, stop() { available = false } }
}

test('two named checkouts reuse one build, verify both workers and recover one link per issue', async t => {
  const { run, events, refs, comments, revision, location } = project(t, [11, 12])
  const { ready, held } = await run()
  assert.deepEqual(held, [])
  assert.equal(ready.length, 2)
  assert.equal(events.filter(e => e === 'install').length, 1)
  assert.equal(new Set(ready.map(row => row.checkout?.ownershipRef)).size, 2)
  const reopened = openDesk(location)
  for (const row of ready) {
    const id = row.assignment.workKey
    const branch = 'aiur/' + id + '-delivery'
    assert.equal(row.checkout?.branch, branch)
    assert.equal(row.checkout?.source, 'restored')
    assert.equal(row.checkout?.base, revision)
    assert.equal(reopened.lookup(row.assignment.op)?.status, 'reserved')
    assert.ok(events.indexOf('run ' + branch) >= 0)
    assert.ok(events.indexOf('run ' + branch) < events.indexOf('create ' + id))
    assert.ok(events.indexOf('announce ' + id) < events.indexOf('verify ' + id))
    const ref = refs.get(id)
    assert.ok(ref && ref !== 'unknown')
    assert.equal(ref.head, revision)
    assert.ok(comments.get(id)?.[0].body.includes('/tree/' + branch))
  }
  const before = events.slice()
  assert.equal((await run()).ready.length, 0)
  assert.deepEqual(events, before)
})

test('changed scope, missing supervision and a lost create reply cannot hand out a ticket', async t => {
  for (const mode of ['branch', 'scope', 'no supervisor', 'lost', 'withdrawn']) {
    const { run, local, tickets, steps, events, stop } = project(t)
    if (mode === 'branch') steps.get(11)!.branch += '-old'
    if (mode === 'scope') tickets.get(11)!.scope = 'another'
    if (mode === 'no supervisor') delete local.supervise
    const confirm = local.supervise
    if (confirm && (mode === 'lost' || mode === 'withdrawn')) local.supervise = async (...args) => {
      const done = await confirm(...args)
      if (mode === 'lost') throw Error('no confirmation')
      stop()
      return done
    }
    const result = await run()
    assert.equal(result.ready.length, 0, mode)
    assert.equal(result.held.length, 1)
    assert.equal(events.filter(x => x.startsWith('create')).length, mode === 'lost' || mode === 'withdrawn' ? 1 : 0)
    assert.equal(events.some(x => x.startsWith('announce') || x.startsWith('verify')), false)
  }
})
