// A native queue landed 8, 9 and 10 as one commit per pull request: S8, S9 and S10. A check can end without a verdict.
// The provider and the target history are simulated. The saved record is serialized on every use. Nothing is sent to GitHub, and nothing is merged.
import assert from 'node:assert/strict'
import test from 'node:test'
import type { ReviewRequest } from '../src/enqueue.ts'
import type { LandingRead, Mapping, Submission } from '../src/observe-landing.ts'
import { resumeQueue, type QueueRecord } from '../src/resume.ts'

type Read = LandingRead | undefined
type Results = { 8?: string, 9?: string, 10?: string }
const target = { repo: 'o/r', branch: 'main' }, check = { name: 'test', producer: 'ci' }
const undecided = ['cancelled', 'skipped', 'neutral', 'pending', '']
const none = () => undefined

function ask(pr: number, key = String(pr), base = 'M', branch = 'main'): ReviewRequest {
  const revision = { ...target, branch, base, policyRev: 'P', pr, head: 'h' + pr }
  return { key, provider: 'native', generation: 1, authorized: true, paused: false, authorityRef: 'grant', proofRefs: ['approval-' + key],
    mode: 'automatic', method: 'squash', admission: { ...target, branch, base, policyRev: 'P', current: true, protected: true, required: [check],
      writers: ['native'], enforced: true, actor: 'operator', principals: [], allowAuthorMerge: false, members: [{
        pr, head: revision.head, author: 'writer', internal: true, draft: false, carried: [],
        review: { ...revision, approved: true, independentHuman: true }, checks: [{ ...revision, ...check, result: 'success' }] }] } }
}

/** One saved record for several callers. Each `observe` is one caller's pass, and `read` answers for each open request in turn. */
async function queue() {
  let saved = '[]'
  const sent: string[] = [], plans = new Map<string, Submission>()
  const store = { transact<T>(decide: (record: QueueRecord) => T): T {
    const record: QueueRecord = { operations: new Map(JSON.parse(saved)) }, result = decide(record)
    saved = JSON.stringify([...record.operations])
    return result
  } }
  async function observe(read: (key: string) => Read | Promise<Read>, next: ReviewRequest[] = []) {
    const lines = await resumeQueue(store, {
      provider: 'native', atomic: true, async lookup() { return undefined },
      async enqueue(intent, allowed) {
        if (!allowed(next.find(({ key }) => key === intent.key)!)) return { intent, kind: 'refused', complete: true }
        sent.push(intent.key)
        return { intent, kind: 'queued', entry: 'E-' + intent.key, complete: true }
      },
      async landing(plan) { plans.set(plan.key, plan); return read(plan.key) },
    }, next)
    return lines.map(({ key, state, check }) => [key, state, check?.result].filter(Boolean).join(' '))
  }
  await observe(none, [ask(8), ask(9), ask(10)])
  await observe(none)
  sent.length = 0
  return { observe, sent, plan: (key: string) => plans.get(key)!, group: ['8', '9', '10'].map(key => plans.get(key)!) }
}

/** What the host reports about the whole group. Each check is green unless `results` says otherwise. */
function report(group: readonly Submission[], results: Results = {}): LandingRead {
  const members = group.flatMap(plan => plan.members), { base } = group[0], commits = members.map(({ pr }) => 'S' + pr + (base === 'M' ? '' : '-' + base))
  return { admissions: group, history: { ...target, tip: commits.at(-1)!, path: commits.map((commit, i) => ({ parent: commits[i - 1] ?? base, commit, tree: 'tree-' + i })) },
    mappings: group.map((request, i) => {
      const route = { kind: 'group' as const, sha: 'G' + i, entries: group.slice(0, i + 1).map(plan => plan.entry!) }
      return { test: { request, members: members.slice(0, i + 1), tree: 'tree-' + i, route, result: results[members[i].pr as 8] ?? 'success', authorized: true },
        association: { ...target, base, commit: commits[i], members: request.members, route } }
    }) }
}

/** The same for a request whose report lists no group. */
const alone = (plan: Submission, result = 'success'): LandingRead => ({ ...report([plan], { [plan.members[0].pr]: result }), admissions: undefined })

/** The same report, but these pull requests are only named on their commit. Their check is missing. */
const unchecked = (read: LandingRead, ...prs: number[]): LandingRead => ({ ...read,
  mappings: read.mappings.map(row => prs.includes(row.test.request.members[0].pr) ? { association: row.association } as Mapping : row) })

/** The same host evidence for one squash that holds all three. */
function squash(group: readonly Submission[], result = 'success'): LandingRead {
  const members = group.flatMap(plan => plan.members), route = { kind: 'group' as const, sha: 'G', entries: group.map(plan => plan.entry!) }
  return { admissions: group, history: { ...target, tip: 'S8', path: [{ parent: 'M', commit: 'S8', tree: 'tree' }] }, mappings: group.map(request => ({
    test: { request, members, tree: 'tree', route, result, authorized: true }, association: { ...target, base: 'M', commit: 'S8', members, route } })) }
}

const landed = ['8 landed success', '9 landed success', '10 landed success']
const states = (lines: string[]) => lines.map(line => line.split(' ')[1])
/** 9 waits for its own check, and 10 waits for 9. */
const waits = (word: string) => ['8 landed success', '9 queued ' + (word || 'missing'), '10 queued success']

test('a check without a verdict gives no credit, and a later green pass does, also after a restart', async () => {
  for (const word of undecided) for (const stopped of [false, true]) {
    const q = await queue()
    if (stopped) {
      // The first caller stops after it saved its first report.
      const reading = Promise.withResolvers<void>()
      void q.observe(key => key === '8' ? report(q.group, { 9: word }) : (reading.resolve(), new Promise<Read>(() => {})))
      await reading.promise
      assert.deepEqual(await q.observe(none, [ask(9, '9b', 'S10')]), ['8 queued success', waits(word)[1], '10 queued success', '9b blocked'], word)
    } else for (let pass = 0; pass < 2; pass++) assert.deepEqual(await q.observe(() => report(q.group, { 9: word }), [ask(9, '9b', 'S10')]), [...waits(word), '9b blocked'], word)
    assert.deepEqual(q.sent, [], word)
    assert.deepEqual(await q.observe(() => report(q.group), [ask(9, '9b', 'S10')]), [...landed, '9b queued'], word)
  }
})

test('a rerun without a verdict holds a check that was green before, and a finished landing stays', async () => {
  for (const word of undecided) {
    const q = await queue()
    // 9 is green, but 8 before it is not ready. Then 8 turns green, and the rerun of 9 ends without a verdict.
    assert.deepEqual(await q.observe(() => report(q.group, { 8: 'pending' })), ['8 queued pending', '9 queued success', '10 queued success'])
    assert.deepEqual(await q.observe(() => report(q.group, { 9: word }), [ask(9, '9b', 'S10')]), [...waits(word), '9b blocked'], word)
    assert.equal((await q.observe(none, [ask(9, '9b', 'S10')]))[1], '9 queued success', word) // The old green check is only shown.
    assert.deepEqual(q.sent, [], word)
    assert.deepEqual(await q.observe(() => report(q.group)), landed, word)
    assert.deepEqual(await q.observe(() => report(q.group, { 9: word })), landed, word)
  }
})

test('two reads of one pass that disagree give no credit, whichever came first, and the next green pass does', async () => {
  for (const word of undecided) for (const old of ['8', '9', '10']) for (const at of [8, 9] as const) {
    const q = await queue(), label = [word, old, at].join()
    // Only the read for `old` still has the green check.
    const lines = await q.observe(key => report(q.group, key === old ? {} : { [at]: word }), [ask(9, '9b', 'S10')])
    assert.deepEqual(lines, [...at === 9 ? waits(word) : ['8 queued ' + (word || 'missing'), '9 queued success', '10 queued success'], '9b blocked'], label)
    assert.deepEqual(q.sent, [], label)
    assert.deepEqual(await q.observe(() => report(q.group), [ask(9, '9b', 'S10')]), [...landed, '9b queued'], label)
  }
})

test('an undecided check holds its commit also if the report names no pull request there', async () => {
  for (const word of undecided) {
    const q = await queue(), nameless = report(q.group, { 9: word })
    nameless.mappings[1].association.members = []
    assert.deepEqual(states(await q.observe(key => key === '8' ? nameless : report(q.group))), ['landed', 'queued', 'queued'], word)
    assert.deepEqual(await q.observe(() => report(q.group)), landed, word)
  }
})

test('the first member waits too if its own read has no list of the group', async () => {
  for (const word of undecided) {
    const q = await queue()
    const lines = await q.observe(key => key === '8' ? alone(q.group[0]) : key === '9' ? report(q.group, { 8: word }) : undefined)
    assert.deepEqual(lines, ['8 queued ' + (word || 'missing'), '9 queued success', '10 queued success'], word)
    assert.match((await q.observe(key => key === '8' ? alone(q.group[0]) : undefined))[0], /^8 landed/, word)
  }
})

test('of two callers only the one that verified the landing itself gets credit', async () => {
  const q = await queue()
  let second: string[] = []
  const first = await q.observe(async key => {
    if (key === '10') second = await q.observe(none, [ask(9, '9b', 'S10')])
    return report(q.group)
  })
  assert.deepEqual(second, ['8 queued success', '9 queued success', '10 queued success', '9b blocked'])
  assert.deepEqual([first.slice(0, 3), q.sent], [landed, []])
})

test('a caller that never stops reporting an undecided check holds nobody else', async () => {
  for (const word of undecided) {
    const q = await queue()
    let asked = 0
    // The other caller gets the same report before, between and after the reads of this one.
    const other = () => (asked++, q.observe(key => key === '8' ? report(q.group, { 8: word }) : undefined))
    assert.deepEqual(await other(), ['8 queued ' + (word || 'missing'), '9 queued success', '10 queued success'], word)
    const lines = await q.observe(async key => { await other(); return report(q.group) }, [ask(9, '9b', 'S10')])
    assert.deepEqual([lines, asked, q.sent], [[...landed, '9b queued'], 4, ['9b']], word)
  }
})

test('a green check for another head or other required checks settles nothing', async () => {
  for (const change of [{ members: [{ pr: 9, head: 'other' }] }, { policyRev: 'other' }]) for (const word of undecided) {
    const q = await queue(), [a, b, c] = q.group
    await q.observe(() => report(q.group, { 9: word }))
    const lines = await q.observe(() => report([a, { ...b, ...change }, c]), [ask(9, '9b', 'S10')])
    assert.deepEqual([lines[0], lines.at(-1), q.sent], ['8 landed success', '9b blocked', []], word)
    assert.ok(lines.slice(1, 3).every(line => !line.includes('landed')), lines.join())
  }
})

test('a failure, a timeout or an unknown result still disputes a green check, in both orders', async () => {
  for (const word of ['failure', 'timed_out', 'unknown']) for (const order of [[word, undefined], [undefined, word]]) {
    const q = await queue()
    // 8 is not ready at first. So nothing lands before both results are saved.
    await q.observe(() => report(q.group, { 8: 'pending', 9: order[0] }))
    assert.deepEqual((await q.observe(() => report(q.group, { 9: order[1] }))).map(line => line.split(' ').slice(0, 2).join(' ')),
      order[1] ? ['8 landed', '9 queued', '10 queued'] : ['8 landed', '9 contested', '10 contested'], word)
    assert.deepEqual(states(await q.observe(() => report(q.group))), ['landed', 'contested', 'contested'], word)
  }
})

test('a shared squash and a single request wait for an undecided own read, and the next green pass credits them', async () => {
  for (const word of undecided) for (const reader of ['8', '9', '10']) {
    const shared = await queue()
    assert.deepEqual(states(await shared.observe(key => squash(shared.group, key === reader ? word : 'success'))), ['queued', 'queued', 'queued'], word)
    assert.deepEqual(states(await shared.observe(() => squash(shared.group))), ['landed', 'landed', 'landed'], word)
    if (reader === '8') continue
    const single = await queue(), [plan] = single.group
    assert.deepEqual(states(await single.observe(key => key === '8' ? alone(plan) : key === reader ? alone(plan, word) : undefined)), ['queued', 'queued', 'queued'], word)
    assert.deepEqual(states(await single.observe(key => key === '8' ? alone(plan) : undefined)), ['landed', 'queued', 'queued'], word)
  }
})

test('a squash does not credit a pull request that another own read shows undecided on its own commit', async () => {
  for (const word of undecided) for (const at of [8, 9]) for (const reader of ['8', '9']) {
    const q = await queue(), read = (key: string) => key === reader ? report(q.group, { [at]: word }) : squash(q.group)
    assert.deepEqual(states(await q.observe(read)), [at === 9 ? 'landed' : 'queued', 'queued', 'queued'], [word, at, reader].join())
    assert.deepEqual(states(await q.observe(() => squash(q.group))), ['landed', 'landed', 'landed'], word)
  }
})

test('an undecided commit or a saved order holds no other request', async () => {
  for (const word of undecided) {
    const q = await queue()
    await q.observe(none, [ask(7, '7', 'N')])
    // The group is saved with its order. Only 9 and 10 wait, and 7 landed alone on another base.
    const lines = await q.observe(key => key === '7' ? alone(q.plan('7')) : report(q.group, { 9: word }))
    assert.deepEqual(states(lines), ['landed', 'queued', 'queued', 'landed'], word)
    // 9 has landed, and its follow-up 9b landed on a later base. A rerun of the first check does not hold the second commit.
    const later = await queue()
    assert.equal((await later.observe(() => report(later.group, { 10: 'pending' }), [ask(9, '9b', 'N')])).at(-1), '9b queued')
    await later.observe(none)
    const both = await later.observe(key => key === '9b' ? alone(later.plan('9b')) : report(later.group, { 9: word, 10: 'pending' }))
    assert.deepEqual(states(both), ['landed', 'landed', 'queued', 'landed'], word)
    // 8 is also queued for another branch with the same base. Its check there says nothing about this one.
    const release = await queue(), elsewhere = (read: LandingRead): LandingRead => ({ ...read, history: { ...read.history, branch: 'release' },
      mappings: read.mappings.map(row => ({ ...row, association: { ...row.association, branch: 'release' } })) })
    await release.observe(none, [ask(8, '8r', 'M', 'release')])
    await release.observe(none)
    const apart = await release.observe(key => key === '8r' ? elsewhere(alone(release.plan('8r'), word)) : report(release.group))
    assert.deepEqual(states(apart), ['landed', 'landed', 'landed', 'queued'], word)
  }
})

test('a read for a member that names a pull request without its check holds that one and all after it', async () => {
  for (const at of [8, 9]) for (const reader of ['8', '9', '10']) for (const listed of [true, false]) {
    const q = await queue(), label = [at, reader, listed].join()
    const read = unchecked({ ...report(q.group), ...(!listed && { admissions: undefined }) }, at)
    const lines = await q.observe(key => key === reader ? read : report(q.group), [ask(9, '9b', 'S10')])
    assert.deepEqual([states(lines), q.sent], [[at === 9 ? 'landed' : 'queued', 'queued', 'queued', 'blocked'], []], label)
    assert.deepEqual(await q.observe(() => report(q.group), [ask(9, '9b', 'S10')]), [...landed, '9b queued'], label)
  }
})

test('a missing check holds a shared squash, and a first member that the read for a later one names', async () => {
  for (const reader of ['8', '9', '10']) {
    const shared = await queue()
    assert.deepEqual(states(await shared.observe(key => key === reader ? unchecked(squash(shared.group), 8, 9, 10) : squash(shared.group))), ['queued', 'queued', 'queued'])
    assert.deepEqual(states(await shared.observe(() => squash(shared.group))), ['landed', 'landed', 'landed'])
  }
  // Only 8 is on the target. The read for 10 lists the group, but it has no check for 8.
  const early = await queue(), first = { ...unchecked(report(early.group.slice(0, 1)), 8), admissions: early.group }
  assert.equal(states(await early.observe(key => key === '8' ? alone(early.group[0]) : key === '10' ? first : undefined))[0], 'queued')
  // No report lists the group. The read for 9 names 8 and itself on one path, so 8 comes before it.
  const q = await queue(), partial = { ...unchecked(report(q.group.slice(0, 2)), 8), admissions: undefined }
  assert.equal(states(await q.observe(key => key === '8' ? alone(q.group[0]) : key === '9' ? partial : undefined))[0], 'queued')
  assert.equal(states(await q.observe(key => key === '8' ? alone(q.group[0]) : undefined))[0], 'landed')
})

test('a request outside the group that never has the checks of the others, or a commit only in the history, holds nobody', async () => {
  const q = await queue()
  await q.observe(none, [ask(11)])
  for (const results of [{ 8: 'pending' }, {}]) {
    const lines = await q.observe(key => key === '11' ? { ...unchecked(report(q.group), 8, 9, 10), admissions: undefined } : report(q.group, results))
    assert.deepEqual(states(lines), 8 in results ? ['queued', 'queued', 'queued', 'queued'] : ['landed', 'landed', 'landed', 'queued'])
  }
  // The report for 11 lists the group, but not 11 itself.
  const listing = await queue()
  await listing.observe(none, [ask(11)])
  assert.deepEqual(states(await listing.observe(key => key === '11' ? unchecked(report(listing.group), 8, 9, 10) : report(listing.group))), ['landed', 'landed', 'landed', 'queued'])
  // A second row without a check takes nothing away from the checked one.
  const twice = await queue(), { mappings, ...read } = alone(twice.group[0])
  assert.equal(states(await twice.observe(key => key === '8' ? { ...read, mappings: [...mappings, ...unchecked({ ...read, mappings }, 8).mappings] } : undefined))[0], 'landed')
  for (const at of [0, 1, 2]) {
    const silent = await queue(), read = report(silent.group)
    const other = { ...read, mappings: read.mappings.filter((_, i) => i !== at) }
    assert.deepEqual(await silent.observe(key => key === '10' ? other : report(silent.group)), landed, String(at))
  }
})

test('an own failure holds a shared squash and a single request as an undecided check does, and a new green pass credits them', async () => {
  for (const word of ['failure', 'timed_out', 'unknown']) for (const reader of ['8', '9', '10']) {
    const shared = await queue()
    const lines = await shared.observe(key => squash(shared.group, key === reader ? word : 'success'), [ask(9, '9b', 'S8')])
    assert.deepEqual([states(lines), shared.sent], [['queued', 'queued', 'queued', 'blocked'], []], word)
    assert.deepEqual(states(await shared.observe(() => squash(shared.group))), ['landed', 'landed', 'landed'], word)
    if (reader === '8') continue
    const single = await queue(), [plan] = single.group
    assert.equal(states(await single.observe(key => key === '8' ? alone(plan) : key === reader ? alone(plan, word) : undefined))[0], 'queued', word)
    assert.equal(states(await single.observe(key => key === '8' ? alone(plan) : undefined))[0], 'landed', word)
  }
})

test('an own failure in a group still disputes a green check in the same pass, in both orders, also after a new green pass and a restart', async () => {
  for (const word of ['failure', 'timed_out', 'unknown']) for (const reader of ['8', '9', '10']) {
    const q = await queue()
    await q.observe(key => report(q.group, key === reader ? { 9: word } : {}), [ask(9, '9b', 'S10')])
    for (const read of [none, () => report(q.group)]) assert.deepEqual(states(await q.observe(read, [ask(9, '9b', 'S10')])), ['landed', 'contested', 'contested', 'blocked'], word)
    assert.deepEqual(q.sent, [], word)
  }
})

test('an own read still counts in its pass after another caller has finished the request it was read for', async () => {
  for (const word of undecided) {
    const q = await queue()
    const lines = await q.observe(async key => {
      if (key === '8') return report(q.group, { 9: word })
      // The other caller lands 8. Only this one has seen that the check of 9 is not green.
      if (key === '9') await q.observe(other => other === '8' ? report(q.group, { 9: 'pending' }) : undefined)
      return key === '10' ? report(q.group) : undefined
    }, [ask(9, '9b', 'S10')])
    assert.deepEqual([states(lines), q.sent], [['landed', 'queued', 'queued', 'blocked'], []], word)
  }
})

test('an undecided row counts also outside the path', async () => {
  for (const word of undecided) {
    const q = await queue(), short = report(q.group, { 9: word })
    const read = { ...short, history: { ...short.history, tip: 'S8', path: short.history.path.slice(0, 1) } }
    assert.deepEqual(states(await q.observe(key => key === '8' ? read : report(q.group))), ['landed', 'queued', 'queued'], word)
  }
})

test('one undecided pull request holds its whole request, on the same commit and on another one', async () => {
  for (const word of undecided) for (const commit of ['T', 'Z']) {
    const q = await queue(), request = ask(20, '20', 'N'), [member] = request.admission.members
    await q.observe(none, [{ ...request, admission: { ...request.admission, members: [member, ask(21, '20', 'N').admission.members[0]] } }, ask(22, '22', 'N')])
    await q.observe(none)
    const plan = q.plan('20'), route = { kind: 'group' as const, sha: 'G', entries: ['E-20', 'E-21'] }
    const both: LandingRead = { history: { ...target, tip: 'T', path: [{ parent: 'N', commit: 'T', tree: 'tree' }] }, mappings: [{
      test: { request: plan, members: plan.members, tree: 'tree', route, result: 'success', authorized: true }, association: { ...target, base: 'N', commit: 'T', members: plan.members, route } }] }
    const [{ test: row, association }] = both.mappings, members = plan.members.slice(1)
    // 20 and 21 are green at T. The read for 22 shows only 21, and not green.
    const part: LandingRead = { ...both, mappings: [{ test: { ...row, members, result: word }, association: { ...association, commit, members } }] }
    assert.equal(states(await q.observe(key => key === '20' ? both : key === '22' ? part : undefined))[3], 'queued', word + commit)
    assert.equal(states(await q.observe(key => key === '20' ? both : undefined))[3], 'landed', word + commit)
  }
})

test('limit: a later request on the target whose report lacks a check of the group makes it wait, until that report has every check, green', async () => {
  for (const at of [8, 9, 10]) {
    const q = await queue()
    await q.observe(none, [ask(11)])
    await q.observe(none)
    // 11 landed after the group as S11, on its own. The required check `test` is absent for pull request `at` on commit S`at`.
    const full = { ...report([...q.group, q.plan('11')]), admissions: undefined }, last = full.mappings[3]
    last.test = { ...last.test, members: last.test.request.members, route: { kind: 'group', sha: 'H', entries: ['E-11'] } }
    last.association.route = last.test.route
    const lines = (wait: boolean) => [8, 9, 10].map(pr => pr + (wait && pr >= at ? ' queued' : ' landed') + ' success').concat('11 queued')
    // The lines still show the green check from the other reads. They do not say which one is absent, or in whose report.
    for (let pass = 0; pass < 2; pass++) assert.deepEqual(await q.observe(key => key === '11' ? unchecked(full, at) : report(q.group)), lines(true), String(at))
    // The next full observation: the report for 11 has the checks of 8, 9 and 10, all green.
    assert.deepEqual(await q.observe(key => key === '11' ? full : report(q.group)), lines(false), String(at))
  }
})

test('limit: after a failure of a squash or a single request, a real green rerun and the same old green answer both credit it', async () => {
  for (const kind of ['squash', 'single']) {
    const ends = []
    for (const stale of [false, true]) {
      const q = await queue(), read = (result?: string) => kind === 'squash' ? squash(q.group, result) : alone(q.group[0], result)
      const old = structuredClone(read()), ask8b = [ask(8, '8b', 'S8')]
      // One pass sees the failure and the old green check. Nothing is credited or sent.
      assert.deepEqual(states(await q.observe(key => key === '9' ? read('failure') : key === '8' ? old : undefined, ask8b)), ['queued', 'queued', 'queued', 'blocked'], kind)
      // Then the check really ran again and is green. Or nothing ran, and the host repeats the old answer: a wrong credit from stale input.
      const answer = stale ? old : read()
      assert.deepEqual(answer, old)
      ends.push([await q.observe(key => key === '8' ? answer : undefined, ask8b), q.sent])
    }
    assert.deepEqual([states(ends[0][0]), ends[0][1]], [kind === 'squash' ? ['landed', 'landed', 'landed', 'queued'] : ['landed', 'queued', 'queued', 'queued'], ['8b']], kind)
    assert.deepEqual(ends[1], ends[0], kind)
  }
})

test('limit: in a group, a real green rerun after an undecided check and the same old green answer both credit it', async () => {
  for (const word of undecided) {
    const ends = []
    for (const stale of [true, false]) {
      const q = await queue(), old = structuredClone(report(q.group))
      // The read for 8 shows the rerun of 9, and 8 lands. The read for 10 still shows the old green check.
      assert.deepEqual(await q.observe(key => key === '8' ? report(q.group, { 9: word }) : key === '10' ? old : undefined), waits(word), word)
      // Nobody asks for 8 again. Without an answer the saved green check credits nothing.
      assert.deepEqual(states(await q.observe(none, [ask(9, '9b', 'S10')])), ['landed', 'queued', 'queued', 'blocked'], word)
      // The check of 9 really ran again and is green. Or the host repeats the old answer: a wrong credit from stale input.
      const answer = stale ? old : report(q.group)
      assert.deepEqual(answer, old)
      ends.push([await q.observe(key => key === '10' ? answer : undefined, [ask(9, '9b', 'S10')]), q.sent])
    }
    assert.deepEqual(ends[0], [[...landed, '9b queued'], ['9b']], word)
    assert.deepEqual(ends[1], ends[0], word)
  }
})
