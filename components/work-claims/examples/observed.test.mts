// node --test components/work-claims/examples/observed.test.mts
// Real temporary Git checkouts and a real desk journal. GitHub is simulated. No network.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { assignmentDigest, createDesk, openDesk } from './desk.mts'
import { reportDigest } from './handoff.mts'
import { compareCheckout, compareReturn, type CheckoutReader } from './lead.mts'
import { observed, type Input } from './observed.mts'

const command = join(import.meta.dirname, 'observed.mts')
const now = 1_000_000, writer = 257914776, owner = 1020682, repo = 1241902373
type Row = Record<string, unknown>

function fixture(t: TestContext, extra: string[] = [], eventBase = 'a'.repeat(40)) {
  const home = mkdtempSync(join(realpathSync(tmpdir()), 'claims-observed-')), checkout = join(home, 'private-checkout')
  t.after(() => rmSync(home, { recursive: true, force: true }))
  mkdirSync(join(checkout, 'src'), { recursive: true })
  const env = { PATH: process.env.PATH, HOME: home, GIT_CONFIG_NOSYSTEM: '1' }
  const git = (...args: string[]) => execFileSync('git', args, { cwd: checkout, env, encoding: 'utf8', timeout: 5000 }).trim()
  const save = (text: string) => {
    writeFileSync(join(checkout, 'src/a.ts'), text)
    git('add', '-A')
    git('-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'step')
    return git('rev-parse', 'HEAD')
  }
  git('init', '--quiet', '--template=', '--initial-branch=v1')
  const base = save('one\n')
  git('checkout', '-qb', 'work/42')
  for (const path of extra) writeFileSync(join(checkout, path), 'added\n')
  const head = save('two\n')
  const location = createDesk(join(home, 'desk.sqlite'), String(repo)), desk = (time = 100) => openDesk(location, () => time)
  const assignment = desk().reserve({
    action: 'acquire', repoId: String(repo), workKey: '42', holder: 'peer-1', op: 'first', scopes: ['src/a.ts', ...extra],
    expectedGeneration: '0', ttlMs: 1000, base, packetDigest: 'b'.repeat(64),
  })
  assert.ok(typeof assignment === 'object')
  assert.ok(desk().acknowledge(assignment))

  // The shapes follow a real finished V1 run of an open pull request. V1 moved after the assignment.
  const sides = { base: { ref: 'v1', sha: eventBase, repo: { id: repo } }, head: { ref: 'work/42', sha: head, repo: { id: repo } } }, linked = { number: 7, ...sides }
  const run = { id: 500, check_suite_id: 800, workflow_id: 460898544, path: '.github/workflows/v1.yml', event: 'pull_request', head_branch: 'work/42', head_sha: head,
    run_number: 9, run_attempt: 1, status: 'completed', conclusion: 'success', repository: { id: repo }, head_repository: { id: repo },
    actor: { id: writer }, triggering_actor: { id: writer }, pull_requests: [linked] }
  const link = (id: number) => 'https://api.github.com/repos/aiur-team/aiur/check-runs/' + id
  const job = { id: 700, check_run_url: link(700), head_branch: 'work/42', run_id: 500, run_attempt: 1, name: 'V1 verification', head_sha: head, status: 'completed', conclusion: 'success' }
  const check = { id: 700, check_suite: { id: 800 }, name: 'V1 verification', head_sha: head, status: 'completed', conclusion: 'success', app: { id: 15368 }, pull_requests: [linked] }
  const pull = { number: 7, state: 'open', user: { id: writer, type: 'User' }, ...sides }
  // A copied job gets the link of its own ID.
  const list = (name: string, ...rows: Row[]) => ({ total_count: rows.length, [name]: name === 'jobs' ? rows.map(row => ({ ...row, ...(row.check_run_url === link(700) && { check_run_url: link(Number(row.id)) }) })) : rows })
  const folder = [{ path: '.github/CODEOWNERS', type: 'file', sha: 'c'.repeat(40) }, { path: '.github/workflows', type: 'dir', sha: 'e'.repeat(40) }]
  const api = 'repos/aiur-team/aiur/', at = {
    pull: api + 'pulls/7', ref: api + 'git/ref/heads/work/42', runs: api + 'actions/workflows/460898544/runs?head_sha=' + head + '&per_page=100',
    jobs: api + 'actions/runs/500/jobs?filter=all&per_page=100', checks: api + 'commits/' + head + '/check-runs?check_name=V1%20verification&filter=all&per_page=100',
    before: api + 'contents/.github?ref=' + base, target: api + 'contents/.github?ref=' + sides.base.sha, after: api + 'contents/.github?ref=' + head,
  }
  const host: Record<string, unknown> = {
    [at.pull]: pull, [at.ref]: { ref: 'refs/heads/work/42', object: { type: 'commit', sha: head } }, [at.runs]: list('workflow_runs', run),
    [at.jobs]: list('jobs', job), [at.checks]: list('check_runs', check), [at.before]: folder, [at.target]: folder, [at.after]: folder,
  }
  const input: Input = { assignment, branch: 'work/42', pr: 7, helpers: 'stopped' }
  /** Look with some answers replaced. `later` replaces them from the second reading of the pull request on. */
  const look = (change: Record<string, unknown> = {}, later: Record<string, unknown> = {}, asked: object = input) => {
    let reads = 0
    return observed({ ...input, ...asked }, checkout, async path => {
      if (path === at.pull) reads++
      const answers = { ...host, ...change, ...(reads > 1 && later) }
      if (!(path in answers) || answers[path] === null) throw new Error('private provider output')
      return structuredClone(answers[path])
    }, () => now)
  }
  const open = async (...args: Parameters<typeof look>) => {
    const result = await look(...args)
    assert.ok(result.kind === 'report', JSON.stringify(result))
    return result.report.open
  }
  const held = async (...args: Parameters<typeof look>) => {
    const result = await look(...args)
    assert.ok(result.kind === 'hold', JSON.stringify(result))
    return result.reason
  }
  return { home, checkout, git, save, base, head, desk, assignment, linked, run, job, check, pull, list, folder, at, host, input, look, open, held }
}

async function peer(t: TestContext, extra: string[] = [], eventBase?: string, target?: string) {
  const f = fixture(t, extra, eventBase), result = await f.look()
  assert.ok(result.kind === 'report')
  const { report, digest } = result
  // The lead never has a copy of the worker's checkout.
  rmSync(f.checkout, { recursive: true })
  const lead = { assignment: f.assignment, holder: 'peer-1', pr: 7, author: writer, branch: 'work/42', v1: target ?? f.pull.base.sha, head: f.head }
  const at = { ...f.at, files: f.at.pull + '/files?per_page=100&page=1', v1: 'repos/aiur-team/aiur/git/ref/heads/v1' }
  const repository = { id: repo, full_name: 'aiur-team/aiur', fork: false }
  const files = [{ filename: 'src/a.ts', status: 'modified' }, ...extra.map(filename => ({ filename, status: 'added' }))]
  const pull = { ...f.pull, base: { ...f.pull.base, repo: repository }, head: { ...f.pull.head, repo: repository },
    title: 'Update a file', body: null, labels: [], auto_merge: null, changed_files: files.length }
  const host: Record<string, unknown> = { ...f.host, [at.pull]: pull, [at.files]: files,
    [at.v1]: { ref: 'refs/heads/v1', object: { type: 'commit', sha: lead.v1 } } }
  const calls: string[] = []
  const read = async (path: string) => {
    calls.push(path)
    if (!(path in host)) throw Error('private provider response')
    return structuredClone(host[path])
  }
  const returned = { report, digest }
  const compare = () => compareReturn(lead, returned, f.desk(), read, () => now)
  return { ...f, host, at, pull, lead, returned, read, calls, compare, files }
}

test('lead compares a real worker return with the current PR, without changing the desk', async t => {
  const { compare, assignment, desk, calls, returned, at, head, pull, check, job, run, files } = await peer(t)
  // Direct review of the worker report and independently supplied GitHub metadata.
  assert.deepEqual([pull.head.sha, run.head_sha, job.head_sha, check.head_sha], [head, head, head, head])
  assert.deepEqual([run.conclusion, job.conclusion, check.conclusion], ['success', 'success', 'success'])
  assert.equal(files.length, pull.changed_files)
  assert.deepEqual(files.map(file => file.filename), returned.report.committed.paths)
  assert.deepEqual(returned.report.committed.paths, assignment.scopes)
  assert.deepEqual(await compare(), {
    kind: 'match', assignment: assignment.digest, reportDigest: returned.digest, pr: 7, author: writer,
    branch: 'work/42', v1: pull.base.sha, head, paths: 1, hosted: 'passed', checkoutReported: 'clean', helpersReported: 'stopped',
  })
  assert.deepEqual(calls.filter(path => [at.pull, at.files, at.checks].includes(path)), [at.pull, at.checks, at.files, at.pull, at.checks])
  assert.deepEqual(desk().lookup('first'), { assignment, status: 'acknowledged', live: true })
})

test('lead names the assigned, PR and pinned v1 revisions without reading past a base discrepancy', async t => {
  const { lead, compare, calls, base, pull, at, assignment, desk } = await peer(t)
  lead.v1 = '6'.repeat(40)
  assert.deepEqual(await compare(), {
    kind: 'hold', reason: 'the pull request base differs from the pinned v1 revision',
    assignedBase: base, pullBase: pull.base.sha, v1: lead.v1,
  })
  assert.deepEqual(calls, [at.pull])
  assert.deepEqual(desk().lookup('first'), { assignment, status: 'acknowledged', live: true })
})

test('lead distinguishes a moving v1 ref from a different PR base', async t => {
  const { host, at, lead, compare, calls, base, pull } = await peer(t)
  const observedV1 = 'd'.repeat(40)
  host[at.v1] = { ref: 'refs/heads/v1', object: { type: 'commit', sha: observedV1 } }
  assert.deepEqual(await compare(), {
    kind: 'hold', reason: 'the v1 ref differs from the pinned revision',
    assignedBase: base, pullBase: pull.base.sha, v1: lead.v1, observedV1,
  })
  assert.deepEqual(calls, [at.pull, at.v1])
})

// The desk, checkout and worker report are real. The host supplies the proposal and independent job binding.
function proposal({ lead, returned, desk, pull, run, job, files }: Awaited<ReturnType<typeof peer>>, candidate = 'b'.repeat(40)) {
  const { pr, head, v1: target, assignment } = lead
  const repo = 'aiur-team/aiur', targetRef = 'refs/heads/v1', tree = 'c'.repeat(40)
  const context = 'V1 verification', producer = 'github-actions', workflow = '460898544'
  const trigger = { workflow, event: 'pull_request', ref: 'refs/pull/' + pr + '/merge' }
  const attempt = [run.id, job.run_attempt, job.id].join('.')
  const scopeHash = 'one reviewed file', policyRev = 'policy', checkRef = 'checker'
  const revision = { repo, pr, head, targetRef, target, candidate, tree, scopeHash, policyRev }
  const pins = { ...revision, assignedBase: assignment.base, context, producer, workflow, checkRef, attempt }
  const check = { repo, pr, sha: head, context, producer, trigger, attempt, order: 1, result: 'success', scopeHash, policyRev, checkRef }
  const current = { ...revision, parents: [target, head], pages: [{ runs: [check] }],
    author: pull.user.id, branch: pull.head.ref, paths: files.map(file => file.filename).sort() }
  const tested = { repo, pr, head, targetRef, candidate, tree, context, producer, trigger, attempt, eventBase: pull.base.sha, parents: [target, head] }
  const reads: string[] = []
  const reader: CheckoutReader = {
    current: async () => { reads.push('current'); return structuredClone(current) },
    tested: async id => { reads.push(id); return [structuredClone(tested)] },
  }
  const inspect = () => compareCheckout(lead, returned, desk(), pins, reader, () => now)
  return { inspect, reader, reads, pins, tested, current, check }
}

// Synthetic IDs retain the historical PR, target and merge prefixes. Git creates the assigned base and submitted head.
for (const [incident, event, target, candidate] of [
  ['#10176', 'cc85b3c6', '6c7b7788', '834fa0b9'],
  ['#10163', '6d41ed83', '7c52e661', 'bf09dde7'],
]) {
  test(incident + ' a stale event can accompany a current checkout without clearing the peer hold', async t => {
    const f = await peer(t, [], event.repeat(5), target.repeat(5))
    const { inspect, pins, reads } = proposal(f, candidate.repeat(5))
    const original = await f.compare()
    assert.equal(original.kind, 'hold')
    assert.deepEqual(reads, [])
    assert.deepEqual(await inspect(), {
      kind: 'tested', ...pins, eventBase: event.repeat(5), assignment: f.assignment.digest, reportDigest: f.returned.digest,
    })
    assert.deepEqual(reads, ['current', '500.1.700', 'current'])
    assert.deepEqual(f.calls, [f.at.pull])
    assert.deepEqual(await f.compare(), original)
    assert.deepEqual(f.desk().lookup('first'), { assignment: f.assignment, status: 'acknowledged', live: true })
  })
}

test('a current event and an ordinary match cannot establish an obsolete checkout', async t => {
  const f = await peer(t)
  const { inspect, tested } = proposal(f)
  tested.parents[0] = f.base
  assert.equal((await f.compare()).kind, 'match')
  assert.deepEqual(await inspect(), { kind: 'hold', reason: 'different checkout' })
})

test('the lead binds checkout evidence to the original delivery, PR, head, target and workflow before reading', async t => {
  const f = await peer(t)
  const { lead, assignment, returned, desk } = f
  const { pins, reader, reads } = proposal(f)
  const other = 'd'.repeat(40)
  for (const change of [
    { assignedBase: other }, { repo: 'another/project' }, { pr: 8 }, { head: other }, { targetRef: 'refs/heads/main' }, { target: other },
    { context: 'different' }, { producer: 'other' }, { workflow: '460898545' },
  ]) assert.equal((await compareCheckout(lead, returned, desk(), { ...pins, ...change }, reader)).kind, 'hold')
  const forged = { ...assignment, generation: '2' }
  forged.digest = assignmentDigest(forged)
  for (const { claimed, committed } of [
    { claimed: forged, committed: returned.report.committed }, { claimed: assignment, committed: { paths: ['outside'], outOfScope: 0 } },
  ]) {
    const report = { ...returned.report, assignment: claimed.digest, committed }
    const answer = await compareCheckout({ ...lead, assignment: claimed }, { report, digest: reportDigest(report) }, desk(), pins, reader)
    assert.equal(answer.kind, 'hold')
  }
  for (const change of [{ holder: 'other' }, { author: 1 }])
    assert.equal((await compareCheckout({ ...lead, ...change }, returned, desk(), pins, reader)).kind, 'hold')
  assert.deepEqual(reads, [])
})

test('the independent host must confirm the same author, branch and exact reported paths', async t => {
  const f = await peer(t)
  for (const change of [{ author: owner }, { branch: 'work/43' }, { paths: ['outside'] }, { paths: ['src/a.ts', 'outside'] }]) {
    const { current, inspect, reads } = proposal(f)
    Object.assign(current, change)
    assert.equal((await inspect()).kind, 'hold')
    assert.deepEqual(reads, ['current'])
  }
})

test('the independent comparison stops after an expired lease, even if the checkout would match', async t => {
  const f = await peer(t)
  const { inspect, reads, reader, tested } = proposal(f)
  const expired = f.desk(f.assignment.expiresAtMs)
  reader.tested = async id => {
    reads.push(id)
    expired.lookup('first')
    return [tested]
  }
  assert.equal((await inspect()).kind, 'hold')
  assert.deepEqual(reads, ['current', '500.1.700'])
  assert.deepEqual(expired.lookup('first'), { assignment: f.assignment, status: 'acknowledged', live: false })
  reads.length = 0
  assert.equal((await inspect()).kind, 'hold')
  assert.deepEqual(reads, [])
})

test('independent checkout evidence requires the exact attempt, object, scope and a stable final read', async t => {
  const f = await peer(t)
  const { pins, reader, current, tested, check } = proposal(f)
  const compare = (source: CheckoutReader) => compareCheckout(f.lead, f.returned, f.desk(), pins, source)
  for (const change of [{ attempt: 'other' }, { candidate: f.base }, { tree: f.base }, { parents: [...tested.parents].reverse() }])
    assert.equal((await compare({ ...reader, tested: async () => [{ ...tested, ...change }] })).kind, 'hold')
  for (const change of [{ head: f.base }, { target: f.base }, { scopeHash: 'other' }, { pages: [null] },
    { pages: [{ runs: [check, { ...check, attempt: 'new', order: 2 }] }] }]) {
    let after = false
    const answer = await compare({
      current: async () => after ? { ...current, ...change } : current,
      tested: async () => { after = true; return [tested] },
    })
    assert.ok(after)
    assert.equal(answer.kind, 'hold')
  }
})

test('a missing or denied checkout stays unknown without a retry or any change to the assignment', async t => {
  const f = await peer(t)
  for (const denied of [false, true]) {
    const { inspect, reader, reads } = proposal(f)
    reader.tested = async id => {
      reads.push(id)
      if (denied) throw Error('private provider message')
      return null
    }
    const answer = await inspect()
    assert.equal(answer.kind, 'hold')
    assert.doesNotMatch(JSON.stringify(answer), /private/)
    assert.deepEqual(reads, ['current', '500.1.700'])
    assert.deepEqual(f.desk().lookup('first'), { assignment: f.assignment, status: 'acknowledged', live: true })
  }
})

test('lead refuses an earlier return for the same work and rejects inconsistent reports before reading GitHub', async t => {
  const { lead, returned, compare, calls, read, desk, assignment } = await peer(t)
  const check = (value: unknown) => compareReturn(lead, value, desk(), read)
  for (const change of [
    { head: 'd'.repeat(40) }, { base: lead.v1 }, { branch: 'work/other' }, { assignment: '1'.repeat(64) },
    { helpersReported: 'running' }, { helpersReported: 'unknown' }, { upstreamReported: 'unknown' }, { open: ['check hosted failed'] },
    { checksReported: [{ name: 'unit', result: 'passed' }] }, { checksReported: [{ name: 'hosted', result: 'unknown' }] },
    { committed: { paths: ['src/a.ts'], outOfScope: 1 } }, { committed: { paths: ['src/a.ts', 'src/a.ts'], outOfScope: 0 } },
    { committed: { paths: ['private-file'], outOfScope: 0 } }, { uncommitted: { inScope: 0, outOfScope: 1, hidden: 0 } },
    { uncommitted: { inScope: 1, outOfScope: 0, hidden: 0 } }, { uncommitted: { inScope: 0, outOfScope: 0, hidden: 1 } },
    { clean: true },
  ] as const) {
    const report = { ...returned.report, ...change }
    const digest = reportDigest(report as typeof returned.report)
    assert.equal((await check({ report, digest })).kind, 'hold')
  }
  for (const value of [null, {}, { ...returned, digest: 'a'.repeat(64) }, { ...returned, extra: true }])
    assert.equal((await check(value)).kind, 'hold')
  const swapped = { ...assignment, generation: '2' }
  swapped.digest = assignmentDigest(swapped)
  const report = { ...returned.report, assignment: swapped.digest }
  assert.equal((await compareReturn({ ...lead, assignment: swapped }, { report, digest: reportDigest(report) }, desk(), read)).kind, 'hold')
  assert.equal((await compareReturn({ ...lead, holder: 'another' }, returned, desk(), read)).kind, 'hold')
  assert.deepEqual(calls, [])
  assert.equal((await compare()).kind, 'match')
})

test('lead compares all file pages, including their count, path identity and change kind', async t => {
  const { compare, files, host, at, pull } = await peer(t, Array.from({ length: 100 }, (_, i) => 'src/extra-' + i))
  const second = at.files.replace('&page=1', '&page=2')
  host[at.files] = files.slice(0, 100).reverse()
  host[second] = [{ ...files[100], previous_filename: null }]
  assert.equal((await compare()).kind, 'match')
  for (const rows of [null, [], [files[0]], files.slice(0, 100), [files[100], files[0]], [{ filename: 'private-path', status: 'modified' }],
    [{ ...files[100], previous_filename: 'old' }], [{ ...files[100], status: 'renamed' }], [{ ...files[100], status: 'removed' }],
    [{ ...files[100], status: 'unknown' }], [{ filename: files[100].filename }]]) {
    host[second] = rows
    const answer = await compare()
    assert.equal(answer.kind, 'hold')
    assert.doesNotMatch(JSON.stringify(answer), /private|extra-|src\//)
  }
  host[second] = files.slice(100)
  for (const count of [100, 102, '101', undefined]) {
    host[at.pull] = { ...pull, changed_files: count }
    assert.equal((await compare()).kind, 'hold')
  }
})

test('lead never takes a worker green in place of the current job or a complete reading', async t => {
  const { lead, returned, desk, at, read, run, job, check, list, files } = await peer(t)
  const answers = (conclusion: string) => ({
    [at.runs]: list('workflow_runs', { ...run, conclusion }), [at.jobs]: list('jobs', { ...job, conclusion }),
    [at.checks]: list('check_runs', { ...check, conclusion }),
  })
  for (const overrides of [answers('failure'), answers('cancelled'), { [at.jobs]: null }, { [at.runs]: list('workflow_runs') },
    { [at.checks]: list('check_runs', { ...check, app: { id: 1 } }) }, { [at.checks]: { total_count: 2, check_runs: [check] } }]) {
    const result = await compareReturn(lead, returned, desk(), path => Object.hasOwn(overrides, path) ? Promise.resolve(overrides[path]) : read(path))
    assert.equal(result.kind, 'hold')
  }
  const metadata = await compareReturn(lead, returned, desk(), async path =>
    path === at.files ? [{ ...files[0], get patch() { throw Error('never inspect this') } }] : read(path))
  assert.equal(metadata.kind, 'match')
})

test('lead checks the exact maintainer, target, work branch and ordinary triage before proceeding', async t => {
  const { lead, returned, desk, at, read, calls, pull, host } = await peer(t)
  const check = () => compareReturn(lead, returned, desk(), read)
  for (const change of [{ author: owner }, { v1: '6'.repeat(40) }, { pr: 8 }])
    assert.equal((await compareReturn({ ...lead, ...change }, returned, desk(), read)).kind, 'hold')
  for (const row of [{ ...pull, head: { ...pull.head, repo: { ...pull.head.repo, fork: true } } },
    { ...pull, labels: [{ name: 'donate:open' }] }, { ...pull, auto_merge: {} }, { ...pull, user: { id: 7, type: 'User' } }]) {
    calls.length = 0
    host[at.pull] = row
    assert.equal((await check()).kind, 'hold')
    assert.deepEqual(calls, [at.pull])
  }
})

test('lead keeps sensitive changes on hold even when the assignment names them', async t => {
  const { compare } = await peer(t, ['src/credentials.ts'])
  assert.equal((await compare()).kind, 'hold')
})

test('lead detects movement across the file read, even a different green job or check suite', async t => {
  const { lead, returned, desk, at, read, pull, run, job, check, list } = await peer(t)
  const later: Record<string, unknown>[] = [
    { [at.pull]: { ...pull, changed_files: 2 } }, { [at.pull]: { ...pull, title: 'Donate' } },
    { [at.pull]: { ...pull, head: { ...pull.head, sha: '7'.repeat(40) } } },
    { [at.v1]: { ref: 'refs/heads/v1', object: { type: 'commit', sha: '7'.repeat(40) } } },
    { [at.jobs]: list('jobs', { ...job, id: 701 }), [at.checks]: list('check_runs', { ...check, id: 701 }) },
    { [at.runs]: list('workflow_runs', { ...run, check_suite_id: 801 }), [at.checks]: list('check_runs', { ...check, check_suite: { id: 801 } }) },
  ]
  for (const change of later) {
    let after = false
    const result = await compareReturn(lead, returned, desk(), async path => {
      if (path === at.files) after = true
      return after && path in change ? change[path] : read(path)
    })
    assert.ok(after)
    assert.equal(result.kind, 'hold')
  }
})

test('lead pins the PR before asking a reader that refreshes its own cached object', async t => {
  const { lead, returned, desk, read, at, pull, linked, run, check, list } = await peer(t)
  const older = { ...linked.base, sha: '6'.repeat(40) }
  const cached = { ...pull }
  const links = { pull_requests: [{ ...linked, base: older }] }
  const result = await compareReturn(lead, returned, desk(), async path => {
    if (path === at.pull) {
      cached.base = pull.base
      return cached
    }
    if (path === at.v1) cached.base = { ...pull.base, sha: older.sha }
    if (path === at.runs) return list('workflow_runs', { ...run, ...links })
    if (path === at.checks) return list('check_runs', { ...check, ...links })
    return read(path)
  })
  assert.equal(result.kind, 'hold')
})

test('lead stops reading on lease loss before the second observation', async t => {
  const { lead, returned, desk, at, read, calls, assignment, compare } = await peer(t)
  const expired = desk(assignment.expiresAtMs)
  const late = await compareReturn(lead, returned, desk(), async path => {
    if (path === at.files) assert.equal(expired.lookup('first')?.live, false)
    return read(path)
  })
  assert.equal(late.kind, 'hold')
  assert.equal(calls.at(-1), at.files)
  calls.length = 0
  assert.equal((await compare()).kind, 'hold')
  assert.deepEqual(calls, [])
})

test('lead stops before the next request after losing desk access, even if it could recover', async t => {
  const { read, at, calls, lead, returned, desk } = await peer(t)
  const active = desk()
  let missed = false
  const sometimes = { lookup(op: string) {
    if (!missed && calls.at(-1) === at.runs) {
      missed = true
      throw Error('private journal path')
    }
    return active.lookup(op)
  } }
  const result = await compareReturn(lead, returned, sometimes, read)
  assert.equal(result.kind, 'hold')
  assert.doesNotMatch(JSON.stringify(result), /private/)
  assert.equal(calls.at(-1), at.runs)
})

test('lead refuses an old reading, a changed caller or a return the desk has already recorded', async t => {
  const { lead, returned, desk, at, calls, read } = await peer(t)
  const active = desk()
  for (const elapsed of [599_999, 600_000, -1]) {
    let time = now
    const answer = await compareReturn(lead, returned, active, path => {
      if (path === at.files) time = now + elapsed
      return read(path)
    }, () => time)
    assert.equal(answer.kind, elapsed === 599_999 ? 'match' : 'hold')
  }
  const refreshed = structuredClone(lead)
  const result = await compareReturn(refreshed, returned, active, path => {
    if (path === at.files) refreshed.v1 = 'b'.repeat(40)
    return read(path)
  })
  assert.equal(result.kind, 'hold')
  assert.ok(active.returnEvidence(lead.assignment, returned.digest))
  calls.length = 0
  assert.equal((await compareReturn(lead, returned, active, read)).kind, 'hold')
  assert.deepEqual(calls, [])
})

test('lead refuses a replacement even at the last observation', async t => {
  const { lead, returned, desk, at, read, assignment } = await peer(t)
  let answers = 0
  const result = await compareReturn(lead, returned, desk(), async path => {
    if (path === at.checks && ++answers === 2) {
      const active = desk()
      assert.ok(active.reconcile(assignment, { workerStopped: true, checkoutChecked: true, digest: '7'.repeat(64) }))
      const next = active.reserve({ ...assignment, action: 'acquire', op: 'next', expectedGeneration: '1', ttlMs: 1000 })
      assert.ok(typeof next === 'object' && active.acknowledge(next))
    }
    return read(path)
  })
  assert.equal(desk().lookup('next')?.live, true)
  assert.equal(result.kind, 'hold')
})

test('the hosted check of this head completes a report that the desk records', async t => {
  const { look, head, assignment, desk } = fixture(t), result = await look()
  assert.ok(result.kind === 'report', JSON.stringify(result))
  const { report, digest } = result
  assert.deepEqual([report.head, report.upstreamReported, report.checksReported, report.helpersReported, report.open],
    [head, 'same', [{ name: 'hosted', result: 'passed' }], 'stopped', []])
  const again = await look()
  assert.ok(again.kind === 'report' && again.digest === digest, 'The lead gets the same reference')
  assert.equal(desk().returnEvidence(assignment, digest), true)
  assert.equal(desk().lookup('first')?.status, 'returned', 'A report is not an acceptance')
  assert.equal(desk().release(assignment, 'c'.repeat(64)), false, 'A wrong receipt releases nothing')
})

test('a copied name from another producer, workflow or commit never passes', async t => {
  const { open, held, run, job, check, list, folder, at, base } = fixture(t), unknown = ['check hosted unknown']
  // Another app or workflow published the same job name next to the real check, or instead of it.
  for (const other of [{ ...check, id: 701 }, { ...check, id: 701, app: { id: 99 } }]) {
    assert.deepEqual(await open({ [at.checks]: list('check_runs', check, other) }), unknown)
    assert.deepEqual(await open({ [at.checks]: list('check_runs', other) }), unknown)
  }
  assert.deepEqual(await open({ [at.checks]: list('check_runs', { ...check, app: { id: 99 } }) }), unknown)
  for (const change of [{ workflow_id: 1 }, { path: '.github/workflows/copy.yml' }, { head_sha: base }, { repository: { id: 1 } }, { head_repository: { id: 1 } },
    { event: 'push' }, { event: 'workflow_dispatch' }, { head_branch: 'work/43' }, { actor: { id: 5 } }, { actor: { id: owner } }, { triggering_actor: { id: 5 } }])
    assert.notDeepEqual(await open({ [at.runs]: list('workflow_runs', { ...run, ...change }) }), [], JSON.stringify(change))
  for (const change of [{ name: 'Other' }, { run_id: 501 }, { head_sha: base }, { head_branch: 'work/43' }, { head_branch: undefined }, { check_run_url: undefined },
    { check_run_url: 'https://api.github.com/repos/aiur-team/aiur/check-runs/701' }, { check_run_url: 'https://api.github.com/repos/other/aiur/check-runs/700' }])
    assert.deepEqual(await open({ [at.jobs]: list('jobs', { ...job, ...change }) }), unknown, JSON.stringify(change))
  for (const suite of [{ id: 801 }, null]) assert.deepEqual(await open({ [at.checks]: list('check_runs', { ...check, check_suite: suite }) }), unknown)
  assert.deepEqual(await open({ [at.runs]: list('workflow_runs', { ...run, check_suite_id: undefined }), [at.checks]: list('check_runs', { ...check, check_suite: null }) }), unknown)
  // The branch, or V1 after the assignment, changed the workflow that produces the result.
  const [owners, flows] = folder
  for (const path of [at.before, at.target, at.after]) for (const answer of [[owners, { ...flows, sha: 'f'.repeat(40) }], null, {}, []])
    assert.match(await held({ [path]: answer }), /^GitHub does not confirm/, path)
  // Two equal listings prove nothing when they do not show the workflows.
  for (const rows of [[owners], [owners, { ...flows, path: '.github/workflows-old' }], [owners, { ...flows, type: 'file' }], [owners, { ...flows, sha: 'e' }], [{ ...owners, sha: undefined }, flows]])
    assert.match(await held({ [at.before]: rows, [at.target]: rows, [at.after]: rows }), /^GitHub does not confirm/, JSON.stringify(rows))
  // The owner can rerun the check of a maintainer.
  assert.deepEqual(await open({ [at.runs]: list('workflow_runs', { ...run, triggering_actor: { id: owner } }) }), [])
})

test('a result counts only for this exact pull request and its base', async t => {
  const { open, linked, run, check, list, at, pull, base, host } = fixture(t), unknown = ['check hosted unknown']
  const other = 'd'.repeat(40), { head: from, base: into } = linked
  for (const pulls of [[], undefined, null, [linked, linked], [linked, { ...linked, number: 8 }], [{ ...linked, number: 8 }], [{ ...linked, number: '7' }],
    [{ ...linked, head: { ...from, sha: other } }], [{ ...linked, head: { ...from, ref: 'work/43' } }], [{ ...linked, head: { ...from, repo: { id: 1 } } }],
    [{ ...linked, base: { ...into, sha: other } }], [{ ...linked, base: { ...into, sha: base } }], [{ ...linked, base: { ...into, ref: 'main' } }], [{ ...linked, base: { ...into, repo: { id: 1 } } }]]) {
    assert.deepEqual(await open({ [at.runs]: list('workflow_runs', { ...run, pull_requests: pulls }) }), unknown, 'run ' + JSON.stringify(pulls))
    assert.deepEqual(await open({ [at.checks]: list('check_runs', { ...check, pull_requests: pulls }) }), unknown, 'check ' + JSON.stringify(pulls))
  }
  // V1 moves on GitHub before the run, the check and the pull request agree on it again.
  const next = { ...pull, base: { ...into, sha: other } }, again = [{ ...linked, base: next.base }]
  const rules = { [at.target.replace(into.sha, other)]: host[at.target] }
  assert.deepEqual(await open({ ...rules, [at.pull]: next }), unknown)
  assert.deepEqual(await open({ ...rules, [at.pull]: next, [at.runs]: list('workflow_runs', { ...run, pull_requests: again }), [at.checks]: list('check_runs', { ...check, pull_requests: again }) }), [])
})

test('only the newest finished attempt counts', async t => {
  const { open, run, job, check, list, at } = fixture(t), unknown = ['check hosted unknown']
  const finished = (status: string, conclusion: string | null) => ({
    [at.runs]: list('workflow_runs', { ...run, status, conclusion }), [at.jobs]: list('jobs', { ...job, status, conclusion }), [at.checks]: list('check_runs', { ...check, status, conclusion }),
  })
  assert.deepEqual(await open(finished('completed', 'failure')), ['check hosted failed'])
  for (const [status, conclusion] of [['queued', null], ['in_progress', null], ['in_progress', 'success'], ['completed', 'cancelled'], ['completed', 'skipped'], ['completed', 'neutral'], ['completed', 'done'], ['completed', null], ['success', null], ['success', 'success'], ['failure', null], ['queued', 'success']] as const)
    assert.deepEqual(await open(finished(status, conclusion)), unknown, status + ' ' + conclusion)

  // A rerun replaces the earlier result, also before its job exists.
  const second = (conclusion: string) => ({
    [at.runs]: list('workflow_runs', { ...run, run_attempt: 2, conclusion }), [at.jobs]: list('jobs', job, { ...job, id: 701, run_attempt: 2, conclusion }),
    [at.checks]: list('check_runs', check, { ...check, id: 701, conclusion }),
  })
  assert.deepEqual(await open(second('success')), [])
  assert.deepEqual(await open(second('failure')), ['check hosted failed'])
  assert.deepEqual(await open({ [at.runs]: list('workflow_runs', { ...run, run_attempt: 2, status: 'queued', conclusion: null }) }), unknown)
  // Each attempt has exactly one job. Another ID can repeat one attempt while a different one is lost.
  const third = { ...job, id: 702, run_attempt: 3 }, three = (...middle: Row[]) => ({ [at.runs]: list('workflow_runs', { ...run, run_attempt: 3 }), [at.jobs]: list('jobs', job, ...middle, third), [at.checks]: list('check_runs', check, { ...check, id: 702 }) })
  assert.deepEqual(await open(three({ ...job, id: 701, run_attempt: 2 })), [])
  assert.deepEqual(await open(three()), unknown)
  for (const attempt of [1, 3]) assert.deepEqual(await open(three({ ...job, id: 701, run_attempt: attempt })), unknown)
  // An earlier attempt that still runs leaves the order open.
  const late = second('success')
  assert.deepEqual(await open({ ...late, [at.jobs]: list('jobs', { ...job, status: 'in_progress', conclusion: null }, { ...job, id: 701, run_attempt: 2 }) }), unknown)
  assert.deepEqual(await open({ ...late, [at.jobs]: list('jobs', { ...job, conclusion: 'done' }, { ...job, id: 701, run_attempt: 2 }), [at.checks]: list('check_runs', { ...check, id: 701 }) }), unknown)
  // Another run for the same commit also replaces it, in either order of the listing.
  const next = { ...run, id: 501, run_number: 10, conclusion: 'failure' }, jobs = at.jobs.replace('500', '501')
  for (const rows of [[run, next], [next, run]]) assert.deepEqual(await open({
    [at.runs]: list('workflow_runs', ...rows), [jobs]: list('jobs', { ...job, id: 701, run_id: 501, conclusion: 'failure' }),
    [at.checks]: list('check_runs', check, { ...check, id: 701, conclusion: 'failure' }),
  }), ['check hosted failed'])
  // An older run that was started again can be the later one. Its number does not tell, so nobody knows.
  const green = { ...next, conclusion: 'success' }, answers = (attempts: number, ...more: Row[]) => ({
    [at.runs]: list('workflow_runs', { ...run, run_attempt: attempts }, green), [jobs]: list('jobs', { ...job, id: 701, run_id: 501 }),
    [at.jobs]: list('jobs', job, ...more), [at.checks]: list('check_runs', check, { ...check, id: 701 }, ...more.map(({ id }) => ({ ...check, id }))),
  })
  assert.deepEqual(await open(answers(1)), [])
  assert.deepEqual(await open(answers(2, { ...job, id: 702, run_attempt: 2 })), unknown)
  // A rerun of the newest run stays clear.
  assert.deepEqual(await open({ ...answers(1), [at.runs]: list('workflow_runs', run, { ...green, run_attempt: 2 }), [jobs]: list('jobs', { ...job, id: 703, run_id: 501 }, { ...job, id: 701, run_id: 501, run_attempt: 2 }) }), [])
})

test('lost, partial or contradictory answers stay unknown and a later look can pass', async t => {
  const { open, run, job, check, list, at, host, base } = fixture(t), unknown = ['check hosted unknown']
  for (const path of [at.runs, at.jobs, at.checks])
    for (const answer of [null, {}, [], 'success']) assert.deepEqual(await open({ [path]: answer }), unknown, path)
  for (const path of [at.runs, at.jobs, at.checks]) assert.deepEqual(await open({ [path]: { ...host[path] as Row, total_count: 2 } }), unknown, 'A page is missing')
  assert.deepEqual(await open({ [at.checks]: list('check_runs', { ...check, conclusion: 'failure' }) }), unknown)
  assert.deepEqual(await open({ [at.runs]: list('workflow_runs', { ...run, conclusion: 'failure' }) }), unknown)
  assert.deepEqual(await open({ [at.jobs]: list('jobs', job, { ...job, id: 701 }), [at.checks]: list('check_runs', check, { ...check, id: 701 }) }), unknown, 'One attempt has two jobs')
  // One ID cannot name two jobs, two attempts or two checks.
  const twice = { [at.runs]: list('workflow_runs', { ...run, run_attempt: 2 }), [at.jobs]: list('jobs', job, { ...job, run_attempt: 2 }) }
  assert.deepEqual(await open(twice), unknown)
  assert.deepEqual(await open({ [at.runs]: list('workflow_runs', run, run) }), unknown)
  assert.deepEqual(await open({ [at.checks]: list('check_runs', check, check) }), unknown)
  const { status: _, conclusion: __, ...blank } = check
  for (const rows of [[], [{ ...check, head_sha: base }], [check, { ...blank, id: 701 }]]) assert.deepEqual(await open({ [at.checks]: list('check_runs', ...rows) }), unknown)
  assert.deepEqual(await open(), [])
})

test('another pull request, author or branch gives a hold', async t => {
  const { held, pull, at, head, base, input, git, host } = fixture(t)
  for (const change of [{ number: 8 }, { state: 'closed' }, { user: { id: 5, type: 'User' } }, { user: { id: writer, type: 'Bot' } }, { base: { ...pull.base, ref: 'main' } },
    { base: { ...pull.base, repo: { id: 1 } } }, { base: { ...pull.base, sha: 'v1' } }, { head: { ...pull.head, repo: { id: 1, fork: true } } }, { head: { ...pull.head, repo: null } }, { head: { ...pull.head, ref: 'work/43' } }, { head: { ...pull.head, sha: base } }])
    assert.match(await held({ [at.pull]: { ...pull, ...change }, 'repos/aiur-team/aiur/contents/.github?ref=v1': host[at.target] }), /^GitHub does not confirm/, JSON.stringify(change))
  for (const answer of [null, { ref: 'refs/heads/work/42-old', object: { type: 'commit', sha: head } }, { ref: 'refs/heads/work/42', object: { type: 'commit', sha: base } }])
    assert.match(await held({ [at.ref]: answer }), /^GitHub does not confirm/)
  assert.match(await held({ [at.pull]: null }), /^GitHub does not confirm/)
  for (const pr of [0, -1, 1.5, NaN]) assert.match(await held({}, {}, { pr }), /pull request number/)
  assert.match(await held({}, {}, { assignment: { ...input.assignment, holder: 'peer-2' } }), /digest/)
  const { digest: _, ...fields } = { ...input.assignment, repoId: 'R' }, foreign = { ...fields, digest: assignmentDigest(fields) }
  assert.match(await held({}, {}, { assignment: foreign }), /another repository/)
  // Every GitHub answer fits these branches, and the checkout is really on them.
  for (const branch of ['donate/42', 'work/a%2Fb', 'work/a&b']) {
    git('branch', '-m', branch)
    const answers = { [at.pull]: { ...pull, head: { ...pull.head, ref: branch } }, ['repos/aiur-team/aiur/git/ref/heads/' + branch]: { ref: 'refs/heads/' + branch, object: { type: 'commit', sha: head } },
      [at.runs]: { total_count: 1, workflow_runs: [{ ...(host[at.runs] as { workflow_runs: Row[] }).workflow_runs[0], head_branch: branch }] } }
    assert.match(await held(answers, {}, { branch }), /branch name is not supported/)
  }
})

test('movement on GitHub or in the checkout during the reading gives no report', async t => {
  const { held, look, folder, save, head, linked, run, job, check, pull, list, at, host, input, checkout } = fixture(t)
  assert.match(await held({}, { [at.pull]: { ...pull, state: 'closed' } }), /^GitHub does not confirm/)
  assert.match(await held({}, { [at.runs]: list('workflow_runs', { ...run, run_attempt: 2, status: 'queued', conclusion: null }) }), /changed/)
  assert.match(await held({}, { [at.checks]: null }), /changed/)
  assert.match(await held({}, { [at.jobs]: list('jobs', { ...job, id: 701 }), [at.checks]: list('check_runs', { ...check, id: 701 }) }), /changed/, 'Another job took the place of the first')
  // Each reading agrees with itself, but the second one shows another suite, another maintainer or other workflows.
  const flows = folder.map(row => row.type === 'dir' ? { ...row, sha: 'f'.repeat(40) } : row)
  for (const later of [{ [at.runs]: list('workflow_runs', { ...run, check_suite_id: 801 }), [at.checks]: list('check_runs', { ...check, check_suite: { id: 801 } }) },
    { [at.runs]: list('workflow_runs', { ...run, triggering_actor: { id: owner } }) }, { [at.before]: flows, [at.target]: flows, [at.after]: flows }]) {
    assert.match(await held({}, later), /changed/, JSON.stringify(later))
    assert.equal((await look(later)).kind, 'report', 'The same answers pass when both readings show them')
  }
  const newer = { [at.target.replace('a'.repeat(40), 'd'.repeat(40))]: host[at.target] }
  const base = { ...linked.base, sha: 'd'.repeat(40) }, links = { pull_requests: [{ ...linked, base }] }
  assert.match(await held({}, { ...newer, [at.pull]: { ...pull, base }, [at.runs]: list('workflow_runs', { ...run, ...links }), [at.checks]: list('check_runs', { ...check, ...links }) }), /changed/, 'The base moved everywhere')
  const moved = 'd'.repeat(40), paths = Object.fromEntries([at.runs, at.checks, at.after].map(path => [path.replace(head, moved), host[path]]))
  assert.match(await held({}, { ...paths, [at.pull]: { ...pull, head: { ...pull.head, sha: moved } }, [at.ref]: { ref: 'refs/heads/work/42', object: { type: 'commit', sha: moved } } }), /changed/)

  // The worker commits while GitHub answers. The old check never covers the new head.
  let next = ''
  const during = await observed(input, checkout, async path => { next ||= save('three\n'); return host[path] }, () => now)
  assert.deepEqual(during, { kind: 'hold', reason: 'the checkout or the assignment changed during the report' })
  assert.match(await held(), /branch on GitHub/, 'The new commit is not pushed')
})

test('a slow reading, a changed clock or a replaced assignment gives no report', async t => {
  const { input, checkout, host, folder, at, pull } = fixture(t), reasons: unknown[] = []
  for (const passed of [599_999, 600_000, -1]) {
    let asked = false
    const result = await observed(input, checkout, async path => { asked = true; return host[path] }, () => now + (asked ? passed : 0))
    reasons.push(result.kind === 'hold' ? result.reason : result.report.open)
  }
  assert.deepEqual(reasons, [[], ...Array(2).fill('the branch on GitHub is not at this head, or the reading took too long')])
  // The caller refreshes the same object with another valid assignment while GitHub answers.
  const assignment = { ...input.assignment }, { digest: _, ...fields } = { ...assignment, op: 'second', generation: '2' }
  const swapped = await observed({ ...input, assignment }, checkout, async path => { Object.assign(assignment, fields, { digest: assignmentDigest(fields) }); return host[path] }, () => now)
  assert.deepEqual(swapped, { kind: 'hold', reason: 'the checkout or the assignment changed during the report' })
  // Another base during each reading, restored before its end, must not hide that the assigned rules differ.
  const brief = { ...input.assignment }, answers = { ...host, [at.before]: folder.map(row => ({ ...row, sha: 'f'.repeat(40) })) }
  const hidden = await observed({ ...input, assignment: brief }, checkout, async path => {
    if (path === at.pull) brief.base = pull.base.sha
    if (path === at.checks) brief.base = input.assignment.base
    return answers[path]
  }, () => now)
  assert.ok(hidden.kind === 'hold', JSON.stringify(hidden))
  assert.match(hidden.reason, /^GitHub does not confirm/)
})

test('the command asks gh for reads only and never prints a provider answer', t => {
  const { home, checkout, assignment, host } = fixture(t)
  const bin = join(home, 'bin'), log = join(home, 'calls'), file = join(home, 'assignment.json'), answers = join(home, 'answers.json')
  mkdirSync(bin)
  writeFileSync(file, JSON.stringify(assignment))
  writeFileSync(answers, JSON.stringify(host))
  writeFileSync(join(bin, 'gh'), `#!${process.execPath}
const { appendFileSync, readFileSync } = require('node:fs'), args = process.argv.slice(2)
appendFileSync(${JSON.stringify(log)}, JSON.stringify(args) + '\\n')
const answer = JSON.parse(readFileSync(${JSON.stringify(answers)}, 'utf8'))[args.at(-1)]
if (!answer) { console.error('private provider output'); process.exit(1) }
console.log(JSON.stringify(answer))`)
  chmodSync(join(bin, 'gh'), 0o700)
  const start = (...args: string[]) => spawnSync(process.execPath, [command, ...args], { env: { PATH: bin + ':' + process.env.PATH }, encoding: 'utf8', timeout: 30_000 })
  const good = start(file, 'work/42', '7', checkout, 'stopped')
  assert.equal(good.status, 0, good.stderr)
  assert.deepEqual(JSON.parse(good.stdout).report.open, [])
  assert.match(good.stderr, /^Report ready, open points: 0\. The lead still checks/)
  const calls = readFileSync(log, 'utf8').trim().split('\n').map(line => JSON.parse(line))
  assert.equal(calls.length, 16)
  for (const args of calls) assert.deepEqual(args.slice(0, -1), ['api', '--hostname', 'github.com', '--method', 'GET'])

  // A result is never an argument, and a helper state is required.
  for (const args of [[], [file, 'work/42', '7', checkout], [file, 'work/42', '7', checkout, 'stopped', 'passed'], [file, 'work/42', '7', checkout, 'passed'], [file, 'work/42', '7x', checkout, 'stopped']])
    assert.deepEqual([start(...args).status, start(...args).stdout], [2, ''], args.join(' '))

  writeFileSync(answers, '{}')
  const lost = start(file, 'work/42', '7', checkout, 'stopped')
  assert.deepEqual([lost.status, lost.stdout], [2, ''])
  assert.match(lost.stderr, /^Hold\. GitHub does not confirm[^\n]*No report was made\.\n$/)
})
