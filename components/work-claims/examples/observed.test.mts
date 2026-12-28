// node --test components/work-claims/examples/observed.test.mts
// Real temporary Git checkouts and a real desk journal. GitHub is simulated. No network.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { assignmentDigest, createDesk, openDesk } from './desk.mts'
import { observed, type Input } from './observed.mts'

const command = join(import.meta.dirname, 'observed.mts')
const now = 1_000_000, writer = 257914776, owner = 1020682, repo = 1241902373
type Row = Record<string, unknown>

function fixture(t: TestContext) {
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
  const head = save('two\n')
  const location = createDesk(join(home, 'desk.sqlite'), String(repo)), desk = () => openDesk(location, () => 100)
  const assignment = desk().reserve({
    action: 'acquire', repoId: String(repo), workKey: '42', holder: 'peer-1', op: 'first', scopes: ['src/a.ts'],
    expectedGeneration: '0', ttlMs: 1000, base, packetDigest: 'b'.repeat(64),
  })
  assert.ok(typeof assignment === 'object')
  assert.ok(desk().acknowledge(assignment))

  // The shapes follow a real finished V1 run of an open pull request. V1 moved after the assignment.
  const sides = { base: { ref: 'v1', sha: 'a'.repeat(40), repo: { id: repo } }, head: { ref: 'work/42', sha: head, repo: { id: repo } } }, linked = { number: 7, ...sides }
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
