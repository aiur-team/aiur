// Saved GitHub answers only. No case reads the network or runs code from a pull request.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { pullPass, report, type Pull } from './pull-source.mts'

const repo = { id: 1241902373, full_name: 'aiur-team/aiur', fork: false }
const root = 'repos/aiur-team/aiur/', page = (path: string, n = 1) => root + path + (path.includes('?') ? '&' : '?') + 'per_page=100&page=' + n
const openList = 'pulls?state=open&base=v1&sort=created&direction=asc'
const head = 'd'.repeat(40), older = 'e'.repeat(40), base = 'a'.repeat(40)
const user = { id: 257914776, type: 'User' }, link = 'https://github.com/aiur-team/aiur/pull/7#'
const candidate = { what: 'confirm candidate', role: 'lead' }, lookAtCheck = { what: 'look at the check', role: 'lead' }
const none = { readings: 0, heads: 0, lost: 0 }
const firstReview = { what: 'first review', role: 'reader' }, readAgain = { what: 'read again', role: 'reader' }

const pull = (number = 7, change: object = {}) => ({
  number, state: 'open', draft: false, title: 'Edit', body: null, labels: [], auto_merge: null, author_association: 'MEMBER', updated_at: '2027-01-02T00:00:00Z',
  user, base: { ref: 'v1', sha: base, repo }, head: { ref: 'aiur/' + number + '-edit', sha: head, repo }, ...change,
})
type Row = ReturnType<typeof pull>
const review = (id: number, commit_id: string | null, change: object = {}) => ({ id, state: 'COMMENTED', commit_id, user, body: 'No blocking finding. Approved.', ...change })
const bound = (number: number, commit = head) => ({ number, head: { sha: commit } })
const run = (conclusion: string | null, change: object = {}) =>
  ({ id: 3, pull_requests: [bound(7)], name: 'V1 verification', head_sha: head, status: conclusion ? 'completed' : 'in_progress', conclusion, app: { id: 15368 }, ...change })
const checkPath = root + 'commits/' + head + '/check-runs?check_name=V1%20verification&filter=latest&per_page=100'
const checks = (...check_runs: object[]) => ({ total_count: check_runs.length, check_runs })

type Posted = { reviews?: object[], comments?: object[], inline?: object[], check?: unknown }
/** What GitHub would answer. `log` holds each path that was asked. A second list can differ from the first. */
function github(rows: Row[], posted: Posted = {}, later: Row[] = rows) {
  const answers = new Map<string, unknown>()
  for (const { number } of rows) {
    answers.set(page('pulls/' + number + '/reviews'), posted.reviews ?? [])
    answers.set(page('issues/' + number + '/comments'), posted.comments ?? [])
    answers.set(page('pulls/' + number + '/comments'), posted.inline ?? [])
  }
  answers.set(checkPath, posted.check ?? checks(...rows.map(({ number }) => run('success', { pull_requests: [bound(number)] }))))
  const log: string[] = []
  const read = async (path: string) => {
    log.push(path)
    if (path === page(openList)) return structuredClone(log.filter(other => other === path).length > 1 ? later : rows)
    assert.ok(answers.has(path), 'unexpected read ' + path)
    const answer = answers.get(path)
    if (answer instanceof Error) throw answer
    return structuredClone(answer)
  }
  return { read, answers, log }
}
async function one(posted: Posted, change: object = {}) {
  const source = github([pull(7, change)], posted), result = await pullPass(source.read)
  assert.equal(result.reads, source.log.length)
  return { result, pull: result.pulls[0], ...source }
}
const dueOf = (row: Pull) => 'due' in row ? row.due : assert.fail(row.unknown)
const factsOf = (row: Pull) => 'facts' in row && row.facts ? row.facts : assert.fail('no facts')
const linksOf = (row: Pull) => factsOf(row).candidates.map(({ link }) => link)
const reasonOf = (row: Pull) => 'unknown' in row ? row.unknown : assert.fail('it is not unknown')

test('a plain review on the current head is a candidate for the lead, never a finished review', async () => {
  for (const state of ['COMMENTED', 'APPROVED', 'CHANGES_REQUESTED', 'DISMISSED']) {
    const { result, pull } = await one({ reviews: [review(1, head, { state })] })
    assert.equal(result.complete, true)
    assert.equal(result.reads, 6)
    assert.deepEqual(dueOf(pull), [candidate])
    assert.deepEqual(linksOf(pull), [link + 'pullrequestreview-1'])
    assert.doesNotMatch(JSON.stringify(result) + report(result), /blocking|approved|passed|finished/i)
  }
})

test('without a word for this head a reader is due, and an unfinished review of this login changes nothing', async () => {
  assert.deepEqual(dueOf((await one({})).pull), [firstReview])
  assert.deepEqual(dueOf((await one({ reviews: [review(1, head, { state: 'PENDING' })] })).pull), [firstReview])
})

test('a review of an older head asks for a new reading and stays visible next to a newer one', async () => {
  const old = await one({ reviews: [review(1, older), review(2, null)] })
  assert.deepEqual(dueOf(old.pull), [readAgain])
  assert.deepEqual([linksOf(old.pull), factsOf(old.pull).earlier], [[], { readings: 2, heads: 1, lost: 1 }])
  const both = await one({ reviews: [review(1, older), review(3, head)] })
  assert.deepEqual(dueOf(both.pull), [candidate])
  assert.deepEqual([linksOf(both.pull), factsOf(both.pull).earlier], [[link + 'pullrequestreview-3'], { readings: 1, heads: 1, lost: 0 }])
  assert.match(report(both.result), /earlier readings 1 on heads 1 ·/)
})

test('an inline comment belongs to the head where it was written, also after GitHub carried it along', async () => {
  const note = { id: 5, pull_request_review_id: 9, commit_id: head, original_commit_id: older, body: 'Fix this.' }
  const carried = await one({ inline: [note], reviews: [review(9, older, { body: '' })] })
  assert.deepEqual(dueOf(carried.pull), [readAgain])
  assert.deepEqual([linksOf(carried.pull), factsOf(carried.pull).earlier], [[], { readings: 1, heads: 1, lost: 0 }])
  // The writer replied to it on the new head. GitHub shows that as an empty review of the new head.
  const reply = { ...note, id: 6, pull_request_review_id: 10 }
  for (const body of ['', null, ' \n']) {
    const answered = await one({ inline: [note, reply], reviews: [review(9, older, { body: '' }), review(10, head, { body })] })
    assert.deepEqual(dueOf(answered.pull), [readAgain])
    assert.deepEqual(factsOf(answered.pull).earlier, { readings: 2, heads: 1, lost: 0 })
  }
  const fresh = await one({ inline: [{ ...note, original_commit_id: head }], reviews: [review(9, head, { body: '' })] })
  assert.deepEqual([dueOf(fresh.pull), linksOf(fresh.pull)], [[candidate], [link + 'discussion_r5']])
})

test('a verdict without words stays visible, also if its only inline comment answers an older thread', async () => {
  const note = (id: number, pull_request_review_id: number) => ({ id, pull_request_review_id, commit_id: head, original_commit_id: older, body: 'Still open.' })
  for (const state of ['CHANGES_REQUESTED', 'APPROVED', 'DISMISSED', 'COMMENTED']) for (const body of ['', null, ' \n']) for (const commit of [head, older]) {
    const { result, pull } = await one({ reviews: [review(9, older, { body: '' }), review(10, commit, { state, body })], inline: [note(5, 9), note(6, 10)] })
    const verdict = state !== 'COMMENTED', shown = verdict && commit === head
    assert.equal(result.complete, true)
    assert.deepEqual(linksOf(pull), shown ? [link + 'pullrequestreview-10'] : [], state)
    assert.deepEqual(dueOf(pull), [shown ? candidate : readAgain])
    assert.deepEqual(factsOf(pull).earlier, { readings: verdict && !shown ? 3 : 2, heads: 1, lost: 0 })
  }
  // A COMMENTED one is dropped only if it is empty and an inline comment stands for it.
  const words = await one({ reviews: [review(9, older, { body: '' }), review(10, head)], inline: [note(5, 9), note(6, 10)] }), alone = await one({ reviews: [review(10, head, { body: '' })] })
  for (const { pull } of [words, alone]) assert.deepEqual(linksOf(pull), [link + 'pullrequestreview-10'])
})

test('inline comments of an unsubmitted review are no candidate, and those of a submitted one are', async () => {
  const note = (id: number, pull_request_review_id: number | null, original_commit_id = head) => ({ id, pull_request_review_id, commit_id: head, original_commit_id, body: 'Fix this.' })
  // A made-up fixture. No answer of GitHub with an unsubmitted review and its inline comments was seen or saved.
  const open = review(9, head, { state: 'PENDING', body: '' }), sent = review(10, head, { body: '' })
  for (const commit of [head, older]) {
    const unsent = await one({ reviews: [open], inline: [note(1, 9, commit), note(2, 9, commit)] })
    assert.deepEqual(dueOf(unsent.pull), [firstReview])
    assert.deepEqual([linksOf(unsent.pull), factsOf(unsent.pull).earlier], [[], none])
  }
  for (const state of ['COMMENTED', 'CHANGES_REQUESTED', 'APPROVED', 'DISMISSED']) {
    const both = await one({ reviews: [open, { ...sent, state }], inline: [note(1, 9), note(2, 10)] })
    assert.deepEqual(dueOf(both.pull), [candidate])
    // A verdict without words is a review of its own. Only an empty COMMENTED one just holds its inline comment.
    assert.deepEqual(linksOf(both.pull), [...(state === 'COMMENTED' ? [] : [link + 'pullrequestreview-10']), link + 'discussion_r2'])
  }
  assert.deepEqual(linksOf((await one({ inline: [note(3, null)] })).pull), [link + 'discussion_r3'])
  // Nobody can say if this review was submitted. It can be newer than the list of reviews.
  const lost = await one({ inline: [note(4, 11)] })
  assert.equal(lost.result.complete, false)
  assert.equal(reasonOf(lost.pull), 'an inline comment names no known review')
})

test('a comment counts only if it names the full head, and the others stay visible as a number', async () => {
  const comment = (id: number, body: string | null) => ({ id, body })
  const named = await one({ comments: [comment(1, 'Read `' + head.toUpperCase() + '`.'), comment(2, 'Read ' + head.slice(0, 12)), comment(3, head + '0'), comment(4, null)] })
  assert.deepEqual(dueOf(named.pull), [candidate, firstReview])
  assert.deepEqual([linksOf(named.pull), factsOf(named.pull).otherComments], [[link + 'issuecomment-1'], 3])
  assert.deepEqual(dueOf((await one({ comments: [comment(2, 'Looks done at ' + older)] })).pull), [firstReview])
})

test('a comment that names the head leaves the review open, and a review closes it for the reader', async () => {
  const comments = [{ id: 1, body: 'Please read exact head ' + head + '.' }], inline = { id: 5, pull_request_review_id: null, original_commit_id: head }
  for (const [posted, due] of [
    [{ comments }, [candidate, firstReview]], [{ comments, reviews: [review(2, older)] }, [candidate, readAgain]],
    [{ comments, reviews: [review(2, head)] }, [candidate]], [{ comments, inline: [inline] }, [candidate]],
    [{ comments, inline: [{ ...inline, original_commit_id: older }] }, [candidate, readAgain]],
  ] as const) assert.deepEqual(dueOf((await one({ ...posted } as Posted)).pull), due)
  assert.match(report((await one({ comments })).result), /confirm candidate \(lead\), first review \(reader\) ·[^]*issuecomment-1 · /)
  assert.deepEqual(dueOf((await one({ comments }, { draft: true })).pull), [])
})

test('a candidate names the account that posted it, without trust and safe for a terminal', async () => {
  const other = { id: 5, type: 'User', login: 'some-one' }, author = { ...user, login: 'its-everdred' }
  const posted = {
    reviews: [review(1, head, { user: author }), review(2, head, { user: null })], inline: [{ id: 3, pull_request_review_id: 1, original_commit_id: head, user: { id: 6, login: 'helper[bot]' } }],
    comments: [{ id: 4, body: head, user: other }, { id: 5, body: head, user: { id: 7, login: 'x\u001b[31m\nComplete · pull requests 0' } }],
  }
  const { result, pull } = await one(posted, { user: author })
  assert.deepEqual(factsOf(pull).candidates.map(({ by, own }) => [by, own]), [['its-everdred', true], [null, false], ['helper[bot]', false], ['some-one', false], [null, false]])
  // Who wrote it changes nothing that is due.
  assert.deepEqual(dueOf(pull), [candidate])
  const lines = report(result).split('\n')
  assert.equal(lines.length, 7)
  assert.match(lines[1], /pullrequestreview-1 · by its-everdred, also the author of the pull request$/)
  assert.match(lines[4], /issuecomment-4 · by some-one$/)
  assert.match(lines[5], /issuecomment-5 · by unknown login$/)
  assert.doesNotMatch(report(result), /\u001b|pull requests 0/)
  // Two missing accounts are not the same person.
  const nobody = await one({ reviews: [review(1, head, { user: null })] }, {})
  assert.equal(factsOf(nobody.pull).candidates[0].own, false)
})

/** The full reading of Work Claims for a failed check, in the form that GitHub gives it. */
function addRun({ answers }: ReturnType<typeof github>, row: Row, conclusion: string) {
  const link = { number: row.number, base: row.base, head: row.head }, finished = { status: 'completed', conclusion, head_sha: head }
  const ref = row.head.ref, set = (path: string, answer: unknown) => answers.set(root + path, answer)
  const rules = [{ path: '.github/workflows', type: 'dir', sha: 'c'.repeat(40) }]
  set('pulls/' + row.number, row)
  set('git/ref/heads/' + ref, { ref: 'refs/heads/' + ref, object: { type: 'commit', sha: head } })
  for (const commit of [base, head]) set('contents/.github?ref=' + commit, rules)
  set('actions/workflows/460898544/runs?head_sha=' + head + '&per_page=100', { total_count: 1, workflow_runs: [{ ...finished, id: 1, run_number: 1, run_attempt: 1,
    head_branch: ref, workflow_id: 460898544, path: '.github/workflows/v1.yml', event: 'pull_request', repository: repo, head_repository: repo,
    actor: user, triggering_actor: user, check_suite_id: 2, pull_requests: [link] }] })
  set('actions/runs/1/jobs?filter=all&per_page=100', { total_count: 1, jobs: [{ ...finished, id: 3, run_id: 1, run_attempt: 1, name: 'V1 verification',
    head_branch: ref, check_run_url: 'https://api.github.com/repos/aiur-team/aiur/check-runs/3' }] })
  set('commits/' + head + '/check-runs?check_name=V1%20verification&filter=all&per_page=100', checks({ ...run(conclusion), check_suite: { id: 2 }, pull_requests: [link] }))
}

test('only a failure that Work Claims confirms is a repair for the writer', async () => {
  const row = pull(), posted = { check: checks(run('failure')), reviews: [review(1, head)] }
  const failed = github([row], posted)
  addRun(failed, row, 'failure')
  const result = await pullPass(failed.read)
  assert.deepEqual(dueOf(result.pulls[0]), [{ what: 'repair', role: 'writer' }, candidate])
  assert.equal(factsOf(result.pulls[0]).check, 'failed')
  assert.equal(result.complete, true)
  assert.equal(result.reads, failed.log.length)
  assert.ok(result.reads > 6)
  // The same report, but the run cannot be matched to this pull request.
  const foreign = github([row], posted)
  addRun(foreign, pull(8), 'failure')
  foreign.answers.set(root + 'pulls/7', pull(7, { head: { ref: 'aiur/other', sha: head, repo } }))
  foreign.answers.set(root + 'git/ref/heads/aiur/other', { ref: 'refs/heads/aiur/other', object: { type: 'commit', sha: head } })
  foreign.answers.set(root + 'git/ref/heads/aiur/7-edit', { ref: 'refs/heads/aiur/7-edit', object: { type: 'commit', sha: older } })
  assert.deepEqual(dueOf((await pullPass(foreign.read)).pulls[0]), [lookAtCheck, candidate])
  // It was repeated, and the newest attempt is green.
  const repeated = github([row], posted)
  addRun(repeated, row, 'success')
  assert.deepEqual(dueOf((await pullPass(repeated.read)).pulls[0]), [candidate])
})

test('a missing, late, cancelled or foreign check is for the lead, and never a repair or silence', async () => {
  const cases: [string, unknown][] = [
    ['missing', checks()], ['pending', checks(run(null))], ['pending', checks(run('failure'), run(null))], ['unclear', checks(run('cancelled'))],
    ['unclear', checks(run('success'), run('cancelled'))], ['unclear', checks(run('skipped'))], ['unclear', checks(run('success', { app: { id: 1 } }))],
    ['unclear', checks(run('success', { head_sha: older }))], ['unclear', { total_count: 2, check_runs: [run('success')] }], ['unclear', {}],
  ]
  for (const [expected, check] of cases) {
    const { pull, log } = await one({ check })
    assert.equal(factsOf(pull).check, expected)
    assert.deepEqual(dueOf(pull), [lookAtCheck, firstReview])
    assert.equal(log.length, 6)
  }
})

test('a check counts only for the one pull request that it names, also on a shared commit', async () => {
  const other = { pull_requests: [bound(8)] }
  const cases: [string, object[]][] = [
    ['missing', [run('success', other)]], ['missing', [run('failure', other)]], ['success reported', [run('failure', other), run('success')]],
    ['pending', [run('success', other), run(null)]],
    // An empty list names nobody. GitHub gives it for work of a fork, for example. Two names do not say which merge was tested.
    ['unclear', [run('success', { pull_requests: [] })]], ['unclear', [run('success'), run('success', { pull_requests: [] })]],
    ['unclear', [run('success', { pull_requests: [bound(7), bound(8)] })]], ['unclear', [run('success', { pull_requests: undefined })]],
    ['unclear', [run('success', { pull_requests: [{ head: { sha: head } }] })]],
    ['unclear', [run('success', { pull_requests: [bound(7, older)] })]], ['unclear', [run('failure', { pull_requests: [] })]],
  ]
  for (const [expected, runs] of cases) {
    const { pull, log } = await one({ check: checks(...runs) })
    assert.equal(factsOf(pull).check, expected)
    assert.deepEqual(dueOf(pull), expected === 'success reported' ? [firstReview] : [lookAtCheck, firstReview])
    assert.equal(log.length, 6)
  }
  const shared = await pullPass(github([pull(7), pull(8)], { check: checks(run('success', other)) }).read)
  assert.deepEqual(shared.pulls.map(row => factsOf(row).check), ['missing', 'success reported'])
})

test('two reviews of one old head differ from reviews of two old heads, and both current reviews are shown', async () => {
  const first = 'b'.repeat(40)
  const oneHead = await one({ reviews: [review(1, older), review(2, older)] }), twoHeads = await one({ reviews: [review(1, older), review(2, first)] })
  assert.deepEqual(factsOf(oneHead.pull).earlier, { readings: 2, heads: 1, lost: 0 })
  assert.deepEqual(factsOf(twoHeads.pull).earlier, { readings: 2, heads: 2, lost: 0 })
  assert.match(report(oneHead.result), /earlier readings 2 on heads 1 ·/)
  assert.match(report(twoHeads.result), /earlier readings 2 on heads 2 ·/)
  const lost = await one({ reviews: [review(1, null), review(2, null)] })
  assert.match(report(lost.result), /earlier readings 2 on heads 0, without a commit 2 ·/)
  const both = await one({ reviews: [review(1, head), review(2, head)] })
  assert.deepEqual(dueOf(both.pull), [candidate])
  assert.deepEqual(linksOf(both.pull), [link + 'pullrequestreview-1', link + 'pullrequestreview-2'])
})

test('an exactly full page needs the empty one after it', async () => {
  const source = github([pull()], { reviews: Array.from({ length: 100 }, (_, i) => review(i + 1, head)) })
  source.answers.set(page('pulls/7/reviews', 2), [])
  const full = await pullPass(source.read)
  assert.deepEqual([full.complete, full.reads, factsOf(full.pulls[0]).candidates.length], [true, 7, 100])
  source.log.length = 0
  source.answers.set(page('pulls/7/reviews', 2), Error('HTTP 502'))
  assert.equal(reasonOf((await pullPass(source.read)).pulls[0]), 'GitHub refused a read')
})

test('a check that ends without a change of the pull request is seen in the next pass', async () => {
  const source = github([pull()], { check: checks(run(null)) })
  assert.deepEqual(dueOf((await pullPass(source.read)).pulls[0]), [lookAtCheck, firstReview])
  source.log.length = 0
  source.answers.set(checkPath, checks(run('success')))
  assert.deepEqual(dueOf((await pullPass(source.read)).pulls[0]), [firstReview])
})

test('a draft shows facts only, and its failed check costs no closer reading', async () => {
  const { result, pull } = await one({ reviews: [review(1, head)], check: checks(run('failure')) }, { draft: true })
  assert.deepEqual(dueOf(pull), [])
  assert.deepEqual(factsOf(pull), { draft: true, check: 'failure reported', candidates: [{ link: link + 'pullrequestreview-1', review: true, by: null, own: true }], earlier: none, otherComments: 0 })
  assert.equal(result.reads, 6)
  assert.match(report(result), /draft, facts only/)
})

test('outside, donated and unidentified work gives the owner a number and a head, without another read', async () => {
  const changes = [
    { head: { ref: 'fix', sha: head, repo: { id: 5, full_name: 'someone/aiur', fork: true } } }, { head: { ref: 'fix', sha: head, repo: null } },
    { user: { id: 5, type: 'User' } }, { user: { id: 257914776, type: 'Bot' } }, { user: null }, { user: { id: 5, type: 'User' }, title: 'Donate' },
  ]
  const named: object[] = [
    { title: 'Docs: Donate follow-up SECRET' }, { labels: [{ name: 'donate:open' }] }, { head: { ref: 'donate/7', sha: head, repo } }, { body: 'No donate trial. SECRET' },
  ]
  for (const change of [...changes, ...named]) for (const draft of [false, true]) {
    const { result, log } = await one({}, { ...change, draft }), internal = named.includes(change)
    // Work of a maintainer goes to the owner for that one word. The line says so, and the routing stays.
    assert.deepEqual(result.pulls, [{ number: 7, head, due: [{ what: 'decide', role: 'owner' }], ...(internal && { named: true }), compared: true }])
    assert.equal(report(result).includes('internal, but its title, text, labels or branch contain the word donate'), internal)
    assert.equal(log.length, 2)
    assert.doesNotMatch(report(result), /SECRET|someone/)
  }
})

test('a full page is followed, a repeated row or too many pages are unknown', async () => {
  const many = (from: number, count: number) => Array.from({ length: count }, (_, i) => review(from + i, older))
  const source = github([pull()], { reviews: many(1, 100) })
  source.answers.set(page('pulls/7/reviews', 2), [review(500, head)])
  const result = await pullPass(source.read)
  assert.deepEqual(dueOf(result.pulls[0]), [candidate])
  assert.deepEqual(factsOf(result.pulls[0]).earlier, { readings: 100, heads: 1, lost: 0 })
  assert.equal(result.reads, 7)
  source.log.length = 0
  source.answers.set(page('pulls/7/reviews', 2), [review(100, older)])
  const moved = await pullPass(source.read)
  assert.equal(moved.complete, false)
  assert.equal(reasonOf(moved.pulls[0]), 'a list is not readable')
  for (let n = 1; n <= 10; n++) source.answers.set(page('pulls/7/reviews', n), many(n * 1000, 100))
  source.log.length = 0
  assert.equal(reasonOf((await pullPass(source.read)).pulls[0]), 'a list is too long')
})

test('an incomplete row is unknown without an invented number, and complete rows keep their result', async () => {
  const outside = { user: { id: 5, type: 'User' } }
  for (const change of [{}, outside]) for (const number of [undefined, null, 0, 1.5, '7']) {
    const broken = { ...pull(7, change), id: 70, number } as unknown as Row, source = github([pull(8)], { reviews: [review(1, head)] })
    const rows = [broken, pull(8)], lists = [rows, [pull(8), { ...broken, id: 71 }]]
    for (const second of lists) {
      let seen = 0
      const result = await pullPass(async path => path === page(openList) ? [rows, second][seen++] : source.read(path))
      assert.equal(result.complete, false)
      assert.deepEqual(result.pulls[0], { number: null, head, unknown: 'the pull request has no number' })
      assert.deepEqual(dueOf(result.pulls[1]), [candidate])
      assert.equal(result.pulls.length, second === rows ? 2 : 3)
      assert.match(report(result), /^no number d{40} · UNKNOWN for the lead/)
      assert.doesNotMatch(JSON.stringify(result) + report(result), /NaN|#null|#undefined|#0/)
    }
  }
  // Without these fields nobody can say if the work is donated.
  for (const field of ['labels', 'title', 'body']) {
    const { result, pull: row } = await one({}, { [field]: undefined })
    assert.deepEqual([result.complete, reasonOf(row)], [false, 'the pull request is not readable'])
  }
  const complete = await pullPass(github([pull(7, outside), pull(8)]).read)
  assert.equal(complete.complete, true)
  assert.deepEqual(complete.pulls.map(row => [row.number, dueOf(row)]), [[7, [{ what: 'decide', role: 'owner' }]], [8, [firstReview]]])
})

test('a fact of the list that is missing or wrong is unknown, although the list was asked for open V1 work', async () => {
  const foreign = { id: 5, full_name: 'someone/aiur', fork: true }
  const wrong: object[] = [
    { labels: [{}] }, { labels: [null] }, { labels: ['donate:open'] }, { labels: [{ name: 5 }] }, { labels: [{ name: 'role:code' }, {}] }, { labels: {} },
    { state: 'closed' }, { state: undefined }, { state: 'OPEN' }, { base: { ref: 'main', sha: base, repo } }, { base: { sha: base, repo } },
    { base: { ref: 'v1', sha: base, repo: foreign } }, { base: { ref: 'v1', sha: base, repo: null } }, { base: { ref: 'v1', sha: 'short', repo } },
  ]
  for (const change of wrong) for (const draft of [false, true]) {
    const source = github([pull(7, { ...change, draft }), pull(8)]), result = await pullPass(source.read)
    assert.deepEqual(result.pulls[0], { number: 7, head, unknown: 'the pull request is not readable' }, JSON.stringify(change))
    assert.equal(result.complete, false)
    assert.deepEqual(dueOf(result.pulls[1]), [firstReview])
    // Nothing else is read for it. Two lists and four reads for the other one.
    assert.equal(result.reads, 6)
  }
  // Outside work with an unreadable fact is no decision for the owner either.
  assert.equal(reasonOf((await one({}, { user: null, state: 'closed' })).pull), 'the pull request is not readable')
  for (const labels of [[], [{ name: 'role:code' }], [{ name: '' }]]) assert.deepEqual(dueOf((await one({}, { labels })).pull), [firstReview])
})

test('a review without a known state is no candidate and makes its pull request unknown', async () => {
  for (const state of [undefined, null, '', 'commented', 'SUBMITTED', 5]) for (const commit of [head, older]) {
    const { result, pull } = await one({ reviews: [review(1, commit, { state }), review(2, head)] })
    assert.equal(result.complete, false)
    assert.deepEqual(pull, { number: 7, head, unknown: 'a review has no known state' })
    assert.doesNotMatch(report(result), /candidate/)
  }
  const { result, pull } = await one({ reviews: [review(2, head)] })
  assert.deepEqual([result.complete, dueOf(pull)], [true, [candidate]])
})

test('an unusable answer makes only its own pull request unknown', async () => {
  for (const broken of [null, {}, [null], [{ id: 0 }], [review(1, 'short')]]) {
    const source = github([pull(7), pull(8)])
    source.answers.set(page('pulls/7/reviews'), broken)
    const result = await pullPass(source.read)
    assert.equal(result.complete, false)
    assert.ok(reasonOf(result.pulls[0]))
    assert.deepEqual(dueOf(result.pulls[1]), [firstReview])
    assert.match(report(result), /#7 d{40} · UNKNOWN for the lead[^]*PARTIAL/)
  }
  const { result } = await one({ comments: [{ id: 1, body: 5 }] })
  assert.equal(reasonOf(result.pulls[0]), 'a comment is not readable')
})

test('a refused read ends the pass without a retry, and the rest is unknown', async () => {
  const source = github([pull(7), pull(8), pull(9), pull(10, { labels: [{ name: 'donate:open' }] })])
  source.answers.set(page('issues/8/comments'), Error('HTTP 403 private text'))
  const result = await pullPass(source.read)
  assert.equal(result.complete, false)
  assert.equal(result.reads, 7)
  assert.equal(source.log.length, 7)
  assert.deepEqual(result.pulls.map(row => 'unknown' in row ? row.unknown : row.due), [[firstReview], 'GitHub refused a read', 'GitHub refused a read', 'GitHub refused a read'])
  // Outside work that was read before the refusal keeps its line, as any other row does.
  const early = github([pull(6, { user: null }), pull(7), pull(8, { user: null })])
  early.answers.set(page('issues/7/comments'), Error('HTTP 429'))
  assert.deepEqual((await pullPass(early.read)).pulls.map(row => 'due' in row), [true, false, false])
  assert.match(report(result), /#7 .*not compared a second time/)
  assert.doesNotMatch(report(result), /private|403/)
})

test('a refusal inside the closer reading of a failed check is no answer about the check', async () => {
  const source = github([pull()], { check: checks(run('failure')) })
  source.answers.set(root + 'pulls/7', Error('HTTP 429'))
  const result = await pullPass(source.read)
  assert.equal(reasonOf(result.pulls[0]), 'GitHub refused a read')
  assert.equal(result.reads, 6)
  assert.equal(source.log.length, 6)
})

test('the limit counts every request and sends none above it', async () => {
  const source = github([pull(7), pull(8)])
  const exact = await pullPass(source.read, 10)
  assert.deepEqual([exact.complete, exact.reads], [true, 10])
  source.log.length = 0
  const short = await pullPass(source.read, 7)
  assert.deepEqual([short.complete, short.reads, source.log.length], [false, 7, 7])
  assert.deepEqual(dueOf(short.pulls[0]), [firstReview])
  assert.match(reasonOf(short.pulls[1]), /limit of 7 reads/)
})

test('without the final list every result stays, marked as not compared, and the pass is partial without an unknown', async () => {
  const rows = [pull(7), pull(8)], posted = { reviews: [review(1, head)] }
  const whole = await pullPass(github(rows, posted).read, 10)
  assert.deepEqual([whole.complete, whole.reads, whole.reason], [true, 10, undefined])
  assert.deepEqual(whole.pulls.map(row => 'compared' in row && row.compared), [true, true])

  const short = github(rows, posted), refused = github(rows, posted)
  const second = async (path: string) => {
    if (path === page(openList) && refused.log.includes(path)) { refused.log.push(path); throw Error('HTTP 403 private text') }
    return refused.read(path)
  }
  for (const [result, { log }, reads, why] of [
    [await pullPass(short.read, 9), short, 9, /limit of 9 reads/], [await pullPass(second), refused, 10, /GitHub refused a read/],
  ] as const) {
    assert.deepEqual([result.complete, result.reads, log.length], [false, reads, reads])
    assert.match(result.reason ?? '', why)
    // The same candidates and due work as the complete pass. Only the second look is missing.
    assert.deepEqual(result.pulls, whole.pulls.map(row => ({ ...row, compared: false })))
    assert.deepEqual(result.pulls.map(dueOf), [[candidate], [candidate]])
    const text = report(result)
    assert.equal(text.match(/ · not compared a second time/g)?.length, 2)
    assert.match(text, /The pull requests were not compared a second time, [^]*PARTIAL · pull requests 2/)
    assert.doesNotMatch(text, /UNKNOWN|private|403/)
  }
})

test('a pull request that changes, opens or closes during the read is unknown', async () => {
  const changes = [{ head: { ref: 'aiur/7-edit', sha: older, repo } }, { updated_at: '2027-01-02T00:00:01Z' }, { draft: true }, { base: { ref: 'v1', sha: older, repo } }]
  for (const later of [...changes.map(change => [pull(7, change), pull(8)]), [pull(8)]]) {
    const result = await pullPass(github([pull(7), pull(8)], { reviews: [review(1, head)] }, later).read)
    assert.equal(result.complete, false)
    assert.equal(reasonOf(result.pulls[0]), 'it changed during the read')
    assert.deepEqual(dueOf(result.pulls[1]), [candidate])
  }
  const opened = await pullPass(github([pull(7)], {}, [pull(7), pull(9)]).read)
  assert.deepEqual(opened.pulls[1], { number: 9, head, unknown: 'it was opened during the read' })
  // The internal ID of another pull request can equal the new number.
  const first = { ...pull(7), id: 9 }, alike = await pullPass(github([first], {}, [first, { ...pull(9), id: 10 }]).read)
  assert.deepEqual(alike.pulls.map(row => [row.number, 'unknown' in row]), [[7, false], [9, true]])
  assert.equal(opened.complete, false)
})

test('the second list has to confirm everything that decides who the work belongs to', async () => {
  const outside = { id: 5, full_name: 'someone/aiur', fork: true }, other = { id: 1020682, type: 'User' }
  const labels = [{ name: 'priority:1' }, { name: 'role:code' }]
  const before = { labels, author_association: 'MEMBER' }
  // The time stays the same in each case, so only the fact itself can show the change.
  const changes: [string, object][] = [
    ['another maintainer', { user: other }], ['an outside author', { user: { id: 5, type: 'User' } }], ['a bot', { user: { ...user, type: 'Bot' } }], ['no author', { user: null }],
    ['association', { author_association: 'NONE' }], ['donated by label', { labels: [...labels, { name: 'donate:open' }] }], ['fewer labels', { labels: labels.slice(1) }],
    ['title', { title: 'Edit it' }], ['donated by title', { title: 'Donate · Edit' }], ['donated by text', { body: 'From Donate' }],
    ['outside repository', { head: { ref: 'aiur/7-edit', sha: head, repo: outside } }], ['lost repository', { head: { ref: 'aiur/7-edit', sha: head, repo: null } }],
    ['branch', { head: { ref: 'aiur/7-renamed', sha: head, repo } }], ['donated by branch', { head: { ref: 'donate/7', sha: head, repo } }],
    ['base repository', { base: { ref: 'v1', sha: base, repo: outside } }],
  ]
  for (const [name, change] of changes) for (const [first, second] of [[before, { ...before, ...change }], [{ ...before, ...change }, before]]) {
    const result = await pullPass(github([pull(7, first), pull(8)], { reviews: [review(1, head)] }, [pull(7, second), pull(8)]).read)
    assert.equal(result.complete, false, name)
    const unreadable = name === 'base repository' && first !== before
    assert.equal(reasonOf(result.pulls[0]), unreadable ? 'the pull request is not readable' : 'it changed during the read', name)
    assert.deepEqual(dueOf(result.pulls[1]), [candidate])
  }
  // The author alone, in a list of one.
  const author = await pullPass(github([pull()], {}, [pull(7, { user: other })]).read)
  assert.deepEqual([author.complete, reasonOf(author.pulls[0])], [false, 'it changed during the read'])
  // The same facts in another order, and a field that decides nothing, are no change.
  const calm = await pullPass(github([pull(7, before)], {}, [pull(7, { ...before, labels: labels.toReversed(), assignees: [user] })]).read)
  assert.equal(calm.complete, true)
  assert.deepEqual(dueOf(calm.pulls[0]), [firstReview])
})

test('a label name that is no text never ends the program, in the first list or in the second', async () => {
  // JSON can hold an object that cannot become text.
  const names: unknown[] = [{}, { toString: 1, valueOf: 1 }, [], null, 5], good = pull(7, { labels: [{ name: '5' }] })
  for (const name of names) {
    const bad = pull(7, { labels: [{ name }] })
    for (const [first, second] of [[bad, bad], [bad, good], [good, bad]]) {
      const result = await pullPass(github([first, pull(8)], {}, [second, pull(8)]).read)
      assert.equal(result.complete, false)
      assert.equal(reasonOf(result.pulls[0]), first === bad ? 'the pull request is not readable' : 'it changed during the read')
      assert.deepEqual(dueOf(result.pulls[1]), [firstReview])
    }
  }
})

test('a field that is missing in either list makes its pull request unknown, and an explicit null stays readable', async () => {
  /** The same row with one field removed, or set to null. */
  const without = (path: string, empty?: null) => {
    // JSON also separates the two repositories, which are one object in the fixture.
    const row = JSON.parse(JSON.stringify(pull())), keys = path.split('.'), last = keys.pop() ?? '', part = keys.reduce<any>((value, key) => value[key], row)
    if (empty === null) part[last] = null
    else delete part[last]
    return row
  }
  const pass = async (first: Row, second: Row) => (await pullPass(github([first, pull(8)], {}, [second, pull(8)]).read))
  const nullable = ['body', 'user', 'auto_merge', 'head.repo']
  const needed = ['state', 'draft', 'title', 'labels', 'updated_at', 'author_association', 'user.id', 'user.type',
    'base', 'base.ref', 'base.sha', 'base.repo', 'base.repo.id', 'base.repo.full_name', 'head', 'head.ref', 'head.sha', 'head.repo.id', 'head.repo.full_name', 'head.repo.fork']
  const partial = async (first: Row, second: Row, name: string) => {
    const result = await pass(first, second)
    assert.equal(result.complete, false, name)
    assert.ok(reasonOf(result.pulls[0]))
    assert.deepEqual(dueOf(result.pulls[1]), [firstReview])
  }
  for (const path of [...nullable, ...needed]) {
    const gone = without(path), empty = without(path, null)
    for (const [first, second] of [[pull(), gone], [gone, pull()], [gone, gone], [empty, gone], [gone, empty]]) await partial(first, second, path)
    if (nullable.includes(path)) assert.equal((await pass(empty, empty)).complete, true, path)
    else await partial(empty, empty, path)
  }
})

test('a review without the field for its text is unknown, and an explicit null is a review without words', async () => {
  const note = { id: 6, pull_request_review_id: 10, commit_id: head, original_commit_id: older }
  for (const state of ['COMMENTED', 'APPROVED']) {
    const { result, pull } = await one({ reviews: [review(10, head, { state, body: undefined })], inline: [note] })
    assert.deepEqual([result.complete, reasonOf(pull)], [false, 'a review is not readable'])
    assert.equal((await one({ reviews: [review(10, head, { state, body: null })], inline: [note] })).result.complete, true)
  }
})

test('an unreadable list never looks like a list without work', async () => {
  const empty = await pullPass(async () => [])
  assert.deepEqual(empty, { complete: true, reads: 2, pulls: [] })
  for (const answer of [null, [null], [pull(7), pull(7)]]) {
    const result = await pullPass(async () => answer)
    assert.deepEqual([result.complete, result.reads, result.pulls], [false, 1, []])
    assert.match(report(result), /list of pull requests is unknown[^]*PARTIAL/)
  }
  const source = github([pull()], {}, [null] as unknown as Row[]), result = await pullPass(source.read)
  assert.equal(result.complete, false)
  assert.match(report(result), /not compared a second time/)
  const broken = await pullPass(github([pull(7, { updated_at: undefined }), pull(8, { head: { ref: 'x', sha: 'bad', repo } })]).read)
  assert.deepEqual(broken.pulls.map(reasonOf), ['the pull request is not readable', 'the pull request is not readable'])
})

test('the command sends GET requests only and exits with 2 for a partial result', t => {
  const dir = mkdtempSync(join(tmpdir(), 'pull-source-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  // Only this stand-in for gh is on the path of the command. It refuses every other argument.
  writeFileSync(join(dir, 'gh'), `#!${process.execPath}
const answers = JSON.parse(require('node:fs').readFileSync(${JSON.stringify(join(dir, 'answers.json'))}))
const args = process.argv.slice(2), path = args[5]
if (args.slice(0, 5).join(' ') !== 'api --hostname github.com --method GET' || args.length !== 6 || !(path in answers)) process.exit(1)
console.log(JSON.stringify(answers[path]))
`, { mode: 0o700 })
  const command = join(import.meta.dirname, 'pull-source.mts')
  const start = (...args: string[]) => spawnSync(process.execPath, [command, ...args], { env: { PATH: dir }, encoding: 'utf8', timeout: 30_000 })
  const { answers } = github([pull()], { reviews: [review(1, head)] })
  answers.set(page(openList), [pull()])
  const save = () => writeFileSync(join(dir, 'answers.json'), JSON.stringify(Object.fromEntries(answers)))
  save()
  const done = start()
  assert.equal(done.status, 0, done.stderr)
  assert.equal(done.stdout, ['#7 ' + head + ' · confirm candidate (lead) · check success reported · earlier readings 0 on heads 0 · other comments 0',
    '  candidate, unconfirmed: ' + link + 'pullrequestreview-1 · by unknown login, also the author of the pull request', 'Complete · pull requests 1 · reads 6', ''].join('\n'))
  const extra = start('--post')
  assert.deepEqual([extra.status, extra.stdout], [2, ''])
  answers.delete(checkPath)
  save()
  const partial = start()
  assert.equal(partial.status, 2)
  assert.match(partial.stdout, /UNKNOWN for the lead: GitHub refused a read[^]*PARTIAL · pull requests 1 · reads 5/)
})
