// Real private desks. The CLI case also uses a real worker checkout. GitHub and the private channel are simulated.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { activity } from '../../group-delivery/examples/activity.mts'
import { recordOperations } from '../../group-telemetry/examples/invocations.mts'
import { assignmentDigest, createDesk, openDesk } from './desk.mts'
import { reportDigest, type Report } from './handoff.mts'
import { compareReturn } from './lead.mts'
import { observed } from './observed.mts'
import { readReturn } from './return.mts'

const repo = { id: 1241902373, full_name: 'aiur-team/aiur', fork: false }
const author = 257914776, branch = 'work/42', pr = 7, v1 = 'a'.repeat(40)
const file = 'src/one.ts'
const root = 'repos/aiur-team/aiur/'
const { review: inspect } = createRequire(import.meta.url)('../../../scripts/review-pr.mjs')

function fixture(t: TestContext, { now = 100, ttlMs = 1_000, scope = file, target = v1, acknowledged = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'claims-return-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const location = createDesk(join(dir, 'desk.sqlite'), String(repo.id))
  const clock = () => now
  const desk = openDesk(location, clock)
  const task = {
    action: 'acquire', op: 'first', holder: 'peer', workKey: '42', repoId: String(repo.id), base: target,
    expectedGeneration: '0', ttlMs, packetDigest: 'b'.repeat(64), scopes: [scope],
  } as const
  const assignment = desk.reserve(task)
  assert.ok(typeof assignment === 'object')
  if (acknowledged) assert.ok(desk.acknowledge(assignment))

  const revision = (head: string) => {
    const lead = { assignment, holder: 'peer', pr, author, branch, v1: target, head }
    const report: Report = {
      kind: 'worker-handoff-v1', assignment: assignment.digest, base: target, branch, head,
      committed: { paths: [scope], outOfScope: 0 }, uncommitted: { inScope: 0, outOfScope: 0, hidden: 0 },
      upstreamReported: 'same', checksReported: [{ name: 'hosted', result: 'passed' }], helpersReported: 'stopped', open: [],
    }
    const returned = { report, digest: reportDigest(report) }
    const line = JSON.stringify(returned) + '\n'
    const github = metadata(head, scope, target)
    const page = (path: string) => structuredClone(github.get(path))
    const review = inspect([String(pr)], page)
    const requests: string[] = []
    const read = async (path: string) => { requests.push(path); return page(path) }
    const context = { project: 'test', run: 'first', attempt: head, mode: 'fixture' } as const
    const log = recordOperations(context, () => true, clock)
    const source = { location, lead, review, read, log, via: 'library', trigger: 'agent' } as const
    return { lead, returned, line, read, source, github, context, requests }
  }
  return { dir, location, clock, task, assignment, revision, desk, at: (time: number) => { now = time } }
}

function metadata(head: string, scope: string, target: string) {
  const link = { number: pr, base: { ref: 'v1', sha: target, repo }, head: { ref: branch, sha: head, repo } }
  const pull = { ...link, state: 'open', user: { id: author, type: 'User' }, changed_files: 1, title: 'Edit', body: null, labels: [], auto_merge: null }
  const finished = { status: 'completed', conclusion: 'success', head_sha: head }
  const run = { ...finished, id: 1, run_number: 1, run_attempt: 1, head_branch: branch, workflow_id: 460898544,
    path: '.github/workflows/v1.yml', event: 'pull_request', repository: repo, head_repository: repo, actor: pull.user,
    triggering_actor: pull.user, check_suite_id: 2, pull_requests: [link] }
  const job = { ...finished, id: 3, run_id: 1, run_attempt: 1, name: 'V1 verification', head_branch: branch,
    check_run_url: 'https://api.github.com/repos/aiur-team/aiur/check-runs/3' }
  const check = { ...finished, id: 3, check_suite: { id: 2 }, name: job.name, app: { id: 15368 }, pull_requests: [link] }
  const rules = [{ path: '.github/workflows', type: 'dir', sha: 'c'.repeat(40) }]
  return new Map<string, unknown>([
    [root + 'pulls/7', pull],
    [root + 'pulls/7/files?per_page=100&page=1', [{ filename: scope, status: 'modified' }]],
    [root + 'git/ref/heads/v1', { ref: 'refs/heads/v1', object: { type: 'commit', sha: target } }],
    [root + 'git/ref/heads/work/42', { ref: 'refs/heads/work/42', object: { type: 'commit', sha: head } }],
    [root + 'contents/.github?ref=' + target, rules], [root + 'contents/.github?ref=' + head, rules],
    [root + 'actions/workflows/460898544/runs?head_sha=' + head + '&per_page=100', { total_count: 1, workflow_runs: [run] }],
    [root + 'actions/runs/1/jobs?filter=all&per_page=100', { total_count: 1, jobs: [job] }],
    [root + 'commits/' + head + '/check-runs?check_name=V1%20verification&filter=all&per_page=100', { total_count: 1, check_runs: [check] }],
  ])
}

test('the lead can compare the original private line after reopening the same desk', async t => {
  const { location, clock, revision } = fixture(t)
  const { lead, returned, line, read, source } = revision('d'.repeat(40))
  assert.equal((await compareReturn(lead, returned, openDesk(location, clock), read, clock)).kind, 'match')
  const result = await readReturn(source, line, clock)
  assert.equal(result.kind, 'match')
  assert.ok(result.remainingMs > 0)
  assert.deepEqual(result, { kind: 'match', work: '42', head: lead.head, remainingMs: 1000, digestMatch: true, helpersReported: 'stopped' })
})

test('a late line, a duplicate and two fresh heads count only the actual comparisons', async t => {
  const { assignment, location, clock, revision, at } = fixture(t)
  const first = revision('d'.repeat(40)), second = revision('e'.repeat(40))
  assert.equal((await readReturn(first.source, first.line, clock)).kind, 'match')
  const { source, requests, context } = second
  const direct = recordOperations(context, () => true, clock)
  const key = 'work-claims.compareReturn'
  for (const item of [first, second, second]) {
    requests.length = 0
    const control = await direct.call({ key, via: 'library', trigger: 'agent' },
      () => compareReturn(source.lead, item.returned, openDesk(location, clock), source.read, clock))
    const expected = requests.splice(0)
    const result = await readReturn(source, item.line, clock)
    assert.equal(result.kind, control.kind)
    assert.deepEqual(requests, expected)
    assert.equal(result.digestMatch, true)
    if (item === first) {
      assert.equal(result.kind, 'hold')
      assert.deepEqual(requests, [])
      at(120)
    } else {
      assert.equal(result.kind, 'match')
      assert.equal(result.remainingMs, 980)
      assert.equal(requests.length, 17)
    }
    assert.deepEqual(openDesk(location, clock).lookup('first'), { assignment, status: 'acknowledged', live: true })
  }
  // One simulated manual observation on the direct path. The command cannot infer this from a report.
  direct.note('claims.confirm', 'manual', 'human')
  const count = (log: typeof direct) => {
    const batch = log.snapshot()!
    return activity({ context, batches: [batch, batch], coverage: 'partial',
      expected: [key, 'claims.confirm', 'work-claims.compareCheckout'] }, () => true)!
  }
  const baseline = count(direct), command = count(source.log)
  assert.deepEqual([baseline.counts?.called, command.counts?.called], [3, 3])
  assert.deepEqual([baseline.counts?.manual, command.counts?.manual], [1, 0])
  assert.deepEqual(baseline.unseen, ['work-claims.compareCheckout'])
  assert.deepEqual(command.unseen, ['claims.confirm', 'work-claims.compareCheckout'])
  assert.deepEqual(command.steps.map(row => row.outcome), ['held', 'passed', 'passed'])
  assert.equal(command.delivery, undefined)
  assert.doesNotMatch(JSON.stringify(command), /src\/one|peer|private|reportDigest/)
})

test('the authenticated sender, ordinary review and scope must match independently', async t => {
  const { clock, revision } = fixture(t)
  const { source, requests, line, returned, lead } = revision('e'.repeat(40))
  const [row] = source.review
  for (const review of [null, {}, [], [row, row], [{ ...row, number: 8 }], [{ ...row, base: lead.head }],
    [{ ...row, head: v1 }], [{ ...row, scrutiny: 'highest' }], [{ ...row, filesComplete: false }], [{ ...row, target: 'main' }],
    [{ ...row, automaticApproval: true }], [{ ...row, automaticMerge: true }]])
    assert.equal((await readReturn({ ...source, review }, line, clock)).kind, 'hold')
  assert.equal((await readReturn({ ...source, lead: { ...lead, holder: 'stranger' } }, line, clock)).kind, 'hold')
  assert.equal(source.log.snapshot()?.started, 0)
  for (const change of [{ helpersReported: 'running' }, { open: ['unresolved'] },
    { committed: { paths: ['private-path'], outOfScope: 0 } }, { checksReported: [{ name: 'hosted', result: 'unknown' }] }] as const) {
    const report = { ...returned.report, ...change }
    const altered = JSON.stringify({ report, digest: reportDigest(report as Report) })
    const result = await readReturn(source, altered, clock)
    assert.equal(result.kind, 'hold')
    assert.doesNotMatch(JSON.stringify(result), /private-path/)
  }
  const altered = await readReturn(source, JSON.stringify({ ...returned, digest: 'f'.repeat(64) }), clock)
  assert.equal(altered.kind, 'hold')
  assert.equal(altered.digestMatch, false)
  const substituted = { ...lead.assignment, generation: '2' }
  substituted.digest = assignmentDigest(substituted)
  const report = { ...returned.report, assignment: substituted.digest }
  assert.equal((await readReturn({ ...source, lead: { ...lead, assignment: substituted } },
    JSON.stringify({ report, digest: reportDigest(report) }), clock)).kind, 'hold')
  assert.deepEqual(requests, [])
})

test('neither a reserved nor a recorded delivery can be acknowledged, accepted or released by a comparison', async t => {
  const { assignment, revision, desk, clock } = fixture(t, { acknowledged: false })
  const { line, source, returned, requests } = revision('d'.repeat(40))
  assert.equal((await readReturn(source, line, clock)).kind, 'hold')
  assert.deepEqual(desk.lookup('first'), { assignment, status: 'reserved', live: true })
  assert.ok(desk.acknowledge(assignment))
  assert.ok(desk.returnEvidence(assignment, returned.digest))
  assert.equal((await readReturn(source, line, clock)).kind, 'hold')
  assert.deepEqual(desk.lookup('first'), { assignment, status: 'returned', live: true, evidenceDigest: returned.digest })
  assert.deepEqual(requests, [])
})

test('malformed lines, duplicate fields and attempted worker pins stay private', async t => {
  const { revision, clock } = fixture(t)
  const { line, returned, source, requests } = revision('e'.repeat(40))
  for (const value of [
    '', 'private text', line + line, line.replace('{', '{"digest":"private",'),
    JSON.stringify({ ...returned, holder: 'private', review: source.review }),
    JSON.stringify({ ...returned, checkout: 'private', workerStopped: true }),
  ]) {
    const result = await readReturn(source, value, clock)
    assert.equal(result.kind, 'hold')
    assert.doesNotMatch(JSON.stringify(result), /private|src\/|workerStopped|peer/)
  }
  assert.deepEqual(requests, [])
  assert.equal((await readReturn(source, line, clock)).kind, 'match')
})

test('an ordinary pin cannot remove a live hold or supply an incomplete or failed result', async t => {
  const { revision, clock } = fixture(t)
  const { source, line, github, lead, returned } = revision('d'.repeat(40))
  const pull = root + 'pulls/7', files = pull + '/files?per_page=100&page=1'
  const jobs = root + 'actions/runs/1/jobs?filter=all&per_page=100'
  const checks = root + 'commits/' + lead.head + '/check-runs?check_name=V1%20verification&filter=all&per_page=100'
  const jobsPage = github.get(jobs) as { jobs: object[] }
  for (const [path, answer] of [
    [pull, { ...github.get(pull) as object, labels: [{ name: 'donate:open' }] }],
    [files, []], [files, [{ filename: 'private-path', status: 'modified' }]], [files, [{ filename: file, status: 'removed' }]],
    [jobs, { total_count: 2, jobs: jobsPage.jobs }], [checks, null],
    [jobs, { total_count: 1, jobs: [{ ...jobsPage.jobs[0], conclusion: 'failure' }] }],
  ] as const) {
    const read = async (name: string) => name === path ? answer : source.read(name)
    const result = await readReturn({ ...source, read }, line, clock)
    const control = await compareReturn(lead, returned, openDesk(source.location, clock), read, clock)
    assert.equal(result.kind, 'hold')
    assert.equal(control.kind, 'hold')
    assert.equal(result.reason, control.reason)
    assert.doesNotMatch(JSON.stringify(result), /private-path/)
  }
  const sensitive = fixture(t, { scope: 'src/credentials.ts' }).revision(lead.head)
  assert.equal(sensitive.source.review[0].scrutiny, 'highest')
  assert.equal((await readReturn(sensitive.source, sensitive.line, clock)).kind, 'hold')
  assert.deepEqual(sensitive.requests, [])
  assert.equal((await readReturn({ ...sensitive.source, review: source.review }, sensitive.line, clock)).kind, 'hold')
  assert.equal((await readReturn(source, line, clock)).kind, 'match')
})

test('a target change stops the comparison and leaves checkout evidence separate', async t => {
  const { revision, clock, assignment, desk } = fixture(t)
  const { source, line, requests } = revision('d'.repeat(40))
  const observedV1 = 'f'.repeat(40)
  let after = false
  const read = async (path: string) => {
    const result = await source.read(path)
    if (path.includes('/files?')) after = true
    if (after && path.endsWith('/heads/v1')) return { ref: 'refs/heads/v1', object: { type: 'commit', sha: observedV1 } }
    return result
  }
  const result = await readReturn({ ...source, read }, line, clock)
  assert.deepEqual(result, {
    kind: 'hold', reason: 'the v1 ref differs from the pinned revision', assignedBase: v1, pullBase: v1, v1, observedV1,
    work: '42', remainingMs: 1000, digestMatch: true,
  })
  assert.equal(requests.at(-1), root + 'git/ref/heads/v1')
  assert.deepEqual(desk.lookup('first'), { assignment, status: 'acknowledged', live: true })
})

test('the shared clock reaches expiry after the desk lookup and before the first GET', async t => {
  const { source, line, requests } = fixture(t).revision('d'.repeat(40))
  const samples = [100, 1099, 1100] // Start, live desk lookup, then the comparison's own reading.
  const result = await readReturn(source, line, () => samples.shift() ?? 1100)
  assert.equal(result.kind, 'hold')
  assert.equal(result.remainingMs, 0)
  assert.deepEqual(requests, [])
})

test('a direct comparison with an independent clock leaves lease time to the desk', async t => {
  const { location, revision } = fixture(t)
  const { lead, returned, read } = revision('d'.repeat(40))
  const desk = openDesk(location, () => 1099)
  assert.equal((await compareReturn(lead, returned, desk, read, () => 1100)).kind, 'match')
})

test('the last shared clock reading must be reliable and strictly before expiry', async t => {
  for (const [inside, after, expected, remaining] of [
    [1099, 1100, 'hold', 0], [1099, 1098, 'hold', null], [1099, 1099.5, 'hold', null],
    [1099, NaN, 'hold', null], [1098, 1099, 'match', 1],
  ] as const) {
    const { source, line, requests } = fixture(t).revision('d'.repeat(40))
    const final = [inside, after]
    const clock = () => requests.length < 17 ? 100 : final.shift() ?? after
    const result = await readReturn(source, line, clock)
    assert.equal(requests.length, 17)
    assert.deepEqual(final, [])
    assert.deepEqual([result.kind, result.remainingMs], [expected, remaining], String(after))
  }
})

test('stop at the first lost grant or review without another metadata request', async t => {
  for (const reason of ['expire', 'replace', 'holder', 'reclassify', 'deny']) {
    const { revision, clock, task, assignment, desk, at } = fixture(t)
    const { source, line, requests, returned } = revision('d'.repeat(40))
    const read = async (path: string) => {
      const answer = await source.read(path)
      if (reason === 'expire') at(assignment.expiresAtMs)
      if (reason === 'replace') {
        desk.returnEvidence(assignment, returned.digest)
        desk.release(assignment, returned.digest)
        desk.reserve({ ...task, op: 'next', expectedGeneration: '1' })
      }
      if (reason === 'reclassify') source.review[0].scrutiny = 'highest'
      if (reason === 'holder') source.lead.holder = 'different'
      if (reason === 'deny') throw Error('private provider error')
      return answer
    }
    const result = await readReturn({ ...source, read }, line, clock)
    assert.equal(result.kind, 'hold', reason)
    assert.doesNotMatch(JSON.stringify(result), /private provider/)
    assert.deepEqual(requests, [root + 'pulls/7'], reason)
    if (reason === 'replace') {
      assert.equal(desk.lookup('next')?.assignment.generation, '2')
      assert.equal(desk.lookup('first')?.status, 'released')
    } else {
      assert.deepEqual(desk.lookup('first'), { assignment, status: 'acknowledged', live: reason !== 'expire' })
    }
    if (reason === 'expire') assert.equal(result.remainingMs, 0)
    if (reason === 'replace' || reason === 'expire') {
      assert.equal((await readReturn(source, line, clock)).kind, 'hold')
      assert.equal(requests.length, 1)
    }
  }
})

test('one command reads two worker revisions on stdin after a restart and requests only projected GitHub file metadata', async t => {
  const checkout = mkdtempSync(join(tmpdir(), 'return-worker-'))
  t.after(() => rmSync(checkout, { recursive: true, force: true }))
  const env = { PATH: process.env.PATH, HOME: checkout, GIT_CONFIG_NOSYSTEM: '1' }
  const git = (...args: string[]) => execFileSync('git', args, { cwd: checkout, env, encoding: 'utf8', timeout: 5_000 }).trim()
  git('init', '--quiet', '--template=', '--initial-branch=v1')
  mkdirSync(join(checkout, 'src'))
  const commit = (text: string) => {
    writeFileSync(join(checkout, file), text)
    git('add', file)
    git('-c', 'user.name=Worker', '-c', 'user.email=worker@example.invalid', 'commit', '-qm', 'update')
    return git('rev-parse', 'HEAD')
  }
  const target = commit('one')
  git('checkout', '-qb', branch)
  const { dir, location, assignment, revision } = fixture(t, { now: Date.now(), ttlMs: 120_000, target })
  const save = (name: string, value: unknown) => writeFileSync(join(dir, name), JSON.stringify(value))
  save('location.json', location)
  save('assignment.json', assignment)
  // Only this provider stub is on PATH. The child never receives a user environment or a checkout.
  writeFileSync(join(dir, 'gh'), `#!${process.execPath}
const { appendFileSync, readFileSync } = require('node:fs')
const args = process.argv.slice(2)
appendFileSync('requests', JSON.stringify(args) + '\\n')
const row = JSON.parse(readFileSync('github.json'))[args[5]]
if (!row) { console.error('private provider error'); process.exit(1) }
console.log(JSON.stringify(row))
`, { mode: 0o700 })
  const command = join(import.meta.dirname, 'return.mts')
  const invoke = (args: string[], input: string) => spawnSync(process.execPath, [command, ...args], {
    input, cwd: dir, env: { PATH: dir }, encoding: 'utf8', timeout: 30_000,
  })
  let earlier = ''
  for (const change of ['two', 'three']) {
    const head = commit(change)
    const { source, github } = revision(head)
    const worker = await observed({ assignment, branch, pr, helpers: 'stopped' }, checkout, source.read)
    assert.equal(worker.kind, 'report')
    const original = JSON.stringify({ report: worker.report, digest: worker.digest }) + '\n'
    save('github.json', Object.fromEntries(github))
    save('review.json', source.review)
    const args = ['location.json', 'assignment.json', 'review.json', 'peer', '7', String(author), branch, target, head]
    const held = invoke(args, earlier || 'private malformed input')
    assert.equal(held.status, 2)
    assert.doesNotMatch(held.stdout + held.stderr, /private malformed input|src\/one|desk\.sqlite|peer/)
    const refused = JSON.parse(held.stdout)
    assert.equal(refused.kind, 'hold')
    assert.deepEqual(refused.observed, earlier
      ? { comparisons: 1, manual: 0, unknown: [], coverage: 'partial' }
      : { comparisons: null, manual: null, unknown: ['work-claims.compareReturn'], coverage: 'partial' })
    if (!earlier) assert.equal(invoke([...args, 'passed'], original).status, 2)
    earlier = original
    const result = invoke(args, original)
    assert.equal(result.status, 0, result.stderr)
    assert.match(result.stdout, /^\{.*\}\n$/)
    const { remainingMs, ...view } = JSON.parse(result.stdout)
    assert.ok(remainingMs > 0 && remainingMs <= 120_000)
    assert.deepEqual(view, { kind: 'match', work: '42', head, digestMatch: true, helpersReported: 'stopped',
      observed: { comparisons: 1, manual: 0, unknown: [], coverage: 'partial' } })
    assert.deepEqual(openDesk(location).lookup('first'), { assignment, status: 'acknowledged', live: true })
  }
  const requests = readFileSync(join(dir, 'requests'), 'utf8').trim().split('\n').map(line => JSON.parse(line))
  assert.equal(requests.length, 34)
  for (const args of requests) {
    assert.deepEqual(args.slice(0, 5), ['api', '--hostname', 'github.com', '--method', 'GET'])
    assert.match(args[5], /^repos\/aiur-team\/aiur\//)
    assert.deepEqual(args.slice(6), args[5].includes('/files?') ? ['--jq', 'map({filename,previous_filename,status})'] : [])
  }
})
