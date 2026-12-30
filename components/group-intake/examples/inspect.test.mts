import assert from 'node:assert/strict'
import test from 'node:test'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { proposalDigest, type Proposal } from '../src/intake-policy.ts'
import { limits, type Reader } from './github.mts'
import { describe, inspect } from './inspect.mts'

const now = 1_800_000_000_000, ticket = 'o/r#7', etag = 'W/"private-etag"'
const issue = {
  number: 7, node_id: 'I_hidden', repository_url: 'https://api.github.com/repos/o/r',
  state: 'open', state_reason: null, user: { login: 'private-login' }, assignees: [{ login: 'private-assignee' }],
  title: 'Recovery autosave', body: 'Contact private-login about src/private.ts and #9',
  labels: [{ name: 'owner:private-assignee' }, { name: 'ready' }],
}

function fixture() {
  const calls: { url: string, init: RequestInit }[] = []
  const f = {
    calls, time: now, permit: { repo: 'o/r', generation: 'private-grant' } as { repo: string, generation: string } | null,
    reply: (n: number) => n === 1 ? Response.json(issue, { headers: { etag } }) : new Response(null, { status: 304, headers: { etag } }),
    run: (evidence?: unknown, target = ticket) => inspect({
      mode: 'fixture', ticket: target, now: () => f.time, permit: () => f.permit, evidence,
      async send(url, init) { calls.push({ url, init }); return f.reply(calls.length) },
    }),
  }
  return f
}

test('one issue read and its ETag recheck give bounded hints, never dispatch or independent search coverage', async () => {
  const f = fixture(), { report, local } = await f.run()
  assert.equal(report.kind, 'preview')
  assert.equal(local?.revision, etag)
  assert.equal(report.evidence?.tracker.lifecycle, 'Open')
  assert.equal(report.evidence?.claim, 'unknown')
  assert.equal(report.evidence?.ownerHint, 'unknown')
  assert.equal(report.evidence?.tracker.coverage.history, 'unknown')
  assert.equal(report.evidence?.tracker.coverage.prerequisites, 'unknown')
  assert.equal(report.evidence?.related.coverage, 'unknown')
  assert.deepEqual(local?.hits, [{ ticket: 'o/r#9', signals: ['direct'] }])
  assert.equal(report.dispatch, 'never')
  assert.deepEqual(f.calls.map(({ url, init }) => [url, init.method, init.redirect, init.credentials]), [
    ['https://api.github.com/repos/o/r/issues/7', 'GET', 'error', 'omit'],
    ['https://api.github.com/repos/o/r/issues/7', 'GET', 'error', 'omit'],
  ])
  assert.equal(new Headers(f.calls[1].init.headers).get('if-none-match'), etag)
  assert.doesNotMatch(JSON.stringify(report), /private|autosave|I_hidden|o\/r|#9/i)
})
test('invalid targets, unknown grants and permissions for another repository send nothing', async () => {
  const f = fixture()
  for (const target of ['o/..#7', 'o/r#07', 'o/r#7?x', 'o/r#1;id', 'https://github.com/o/r/issues/7']) {
    assert.equal((await f.run(undefined, target)).report.kind, 'unavailable')
  }
  assert.equal((await f.run(undefined, 'another/r#7')).report.kind, 'denied')
  f.permit = null
  const { report, local } = await f.run()
  assert.equal(report.kind, 'denied')
  assert.equal(local, undefined)
  assert.deepEqual(report.trace?.steps.map(s => [s.key, s.outcome]), [['github-access.classifyRead', 'held']])
  assert.equal(f.calls.length, 0)
})

test('losing or replacing the grant hides the result even when the original call succeeds', async () => {
  for (const changeAt of [1, 2]) {
    const f = fixture(), reply = f.reply
    f.reply = n => {
      if (n === changeAt) f.permit = n === 1 ? null : { repo: 'o/r', generation: 'another' }
      return reply(n)
    }
    const outcome = await f.run()
    assert.equal(outcome.report.kind, 'denied')
    assert.equal(outcome.report.evidence, undefined)
    assert.equal(outcome.local, undefined)
    assert.equal(f.calls.length, changeAt)
  }
})

test('a delayed send keeps the original ticket, mode, trigger and nested evidence', async () => {
  const f = fixture(), evidence = reviewed('extend')
  const started = Promise.withResolvers<void>(), reply = Promise.withResolvers<Response>()
  const reader: Reader = {
    ticket, mode: 'fixture', trigger: 'human', evidence,
    now: () => f.time, permit: () => f.permit,
    async send(url, init) {
      f.calls.push({ url, init })
      if (f.calls.length > 1) return f.reply(2)
      started.resolve()
      return reply.promise
    },
  }
  const result = inspect(reader)
  await started.promise
  reader.ticket = 'o/r#8'
  reader.mode = 'live'
  reader.trigger = 'agent'
  evidence.cache.rows[0].claim.generation = '99'
  evidence.snapshot.ownerHints.push('another')
  reply.resolve(f.reply(1))
  const { report, local } = await result
  assert.equal(local?.ticket, ticket)
  assert.equal(local?.revision, etag)
  assert.equal(report.mode, 'fixture')
  assert.equal(report.trace?.mode, 'fixture')
  assert.ok(report.trace?.steps.every(step => step.trigger === 'human' && step.via === 'library'))
  assert.equal(report.evidence?.ownerHint, 'caller')
  assert.deepEqual(report.evidence?.intake, { basis: 'caller', action: 'extend', verdict: 'current' })
  assert.deepEqual(f.calls.map(call => call.url), Array(2).fill('https://api.github.com/repos/o/r/issues/7'))
})

test('a grant lost at the final deadline check records no unissued GET', async () => {
  const f = fixture()
  let clocks = 0
  const { report } = await inspect({
    ticket, mode: 'fixture', permit: () => f.permit,
    now() {
      if (++clocks === 2) f.permit = null
      return now
    },
    async send(url, init) { f.calls.push({ url, init }); return f.reply(1) },
  })
  assert.equal(report.kind, 'denied')
  assert.equal(f.calls.length, 0)
  assert.deepEqual(report.trace?.steps.map(step => step.key), ['github-access.classifyRead'])
  assert.ok(report.trace?.unseen.includes('github.getIssue'))
})

test('a pull request, another repository, invalid ETag, redirect and inaccessible issue all fail closed', async () => {
  for (const reply of [
    () => Response.json({ ...issue, pull_request: {} }, { headers: { etag } }),
    () => Response.json({ ...issue, number: 8 }, { headers: { etag } }),
    () => Response.json({ ...issue, repository_url: 'https://api.github.com/repos/another/r' }, { headers: { etag } }),
    () => Response.json({ ...issue, repository_url: 'https://unrelated.test/repos/o/r' }, { headers: { etag } }),
    () => Response.json(issue), () => Response.json(issue, { headers: { etag: 'guessed' } }),
    () => Response.redirect('https://unrelated.test/'),
    () => Response.json({ message: 'private failure' }, { status: 403 }),
    () => Response.json({ message: 'private failure' }, { status: 404 }),
    () => new Response('private malformed'), () => { throw Error('private transport failure') },
  ]) {
    const f = fixture()
    f.reply = reply
    const result = await f.run()
    assert.equal(result.report.kind, 'unavailable')
    assert.equal(result.local, undefined)
    assert.equal(f.calls.length, 1)
    assert.doesNotMatch(JSON.stringify(result), /private|unrelated|o\/r/)
  }
})

test('stop on the streamed byte limit or deadline and do not retry a failed recheck', async () => {
  const f = fixture()
  f.reply = () => Response.json({ ...issue, body: 'x'.repeat(limits.bytesPerPage) }, { headers: { etag, 'content-length': '1' } })
  assert.equal((await f.run()).report.kind, 'unavailable')
  assert.equal(f.calls.length, 1)
  const slow = fixture(), reply = slow.reply
  slow.reply = n => { slow.time += limits.timeoutMs; return reply(n) }
  assert.equal((await slow.run()).report.reason, 'deadline')
  assert.equal(slow.calls.length, 1)
  assert.ok(slow.calls[0].init.signal instanceof AbortSignal)
  const lost = fixture()
  lost.reply = n => { if (n === 2) throw Error('private failure'); return reply(n) }
  const { report, local } = await lost.run()
  assert.equal(report.kind, 'unavailable')
  assert.equal(report.trace?.counts?.failed, 1)
  assert.equal(local, undefined)
  assert.equal(lost.calls.length, 2)
})

test('a 304 can switch ETag strength without changing the original revision or the conditional header', async () => {
  const strong = '"' + 'a'.repeat(64) + '"', weak = 'W/' + strong
  for (const [first, second] of [[weak, strong], [strong, weak]]) {
    const f = fixture()
    f.reply = n => n === 1 ? Response.json(issue, { headers: { etag: first } })
      : new Response(null, { status: 304, headers: { etag: second } })
    const { report, local } = await f.run()
    assert.equal(report.kind, 'preview')
    assert.equal(local?.revision, first)
    assert.equal(new Headers(f.calls[1].init.headers).get('if-none-match'), first)
    assert.equal(report.evidence?.tracker.coverage.prerequisites, 'unknown')
    assert.equal(report.evidence?.order, 'unknown')
  }
})

test('a 304 with a missing or malformed validator cannot confirm the revision', async () => {
  for (const tag of [undefined, 'private-etag', 'w/"private-etag"', 'W/W/"private-etag"', '"other", "private-etag"']) {
    const f = fixture(), reply = f.reply
    f.reply = n => n === 1 ? reply(n) : new Response(null, { status: 304, headers: tag ? { etag: tag } : undefined })
    const result = await f.run()
    assert.equal(result.report.kind, 'unavailable')
    assert.equal(result.local, undefined)
  }
})

test('a changed ETag or conflicting representation is stale alongside the earlier leads', async () => {
  for (const change of [
    () => Response.json(issue, { headers: { etag: '"r2"' } }),
    () => Response.json(issue, { headers: { etag: '"private-etag"' } }),
    () => new Response(null, { status: 304, headers: { etag: '"PRIVATE-ETAG"' } }),
    () => new Response(null, { status: 304, headers: { etag: '"r2"' } }),
    () => Response.json({ ...issue, state: 'closed' }, { headers: { etag } }),
  ]) {
    const f = fixture(), reply = f.reply
    f.reply = n => n === 2 ? change() : reply(n)
    const { report, local } = await f.run()
    assert.equal(report.kind, 'stale')
    assert.equal(report.evidence?.tracker.revision, 'changed')
    assert.equal(local?.hits[0].ticket, 'o/r#9')
    assert.equal(local?.revision, etag)
  }
  const stable = fixture()
  stable.reply = () => Response.json(issue, { headers: { etag } })
  assert.equal((await stable.run()).report.kind, 'preview')
})

test('a second 200 from another issue or a PR withholds the earlier local detail', async () => {
  for (const changed of [{ number: 8 }, { pull_request: {} }, { repository_url: 'https://api.github.com/repos/o/other' }]) {
    const f = fixture(), reply = f.reply
    f.reply = n => n === 1 ? reply(1) : Response.json({ ...issue, ...changed }, { headers: { etag: '"r2"' } })
    const result = await f.run()
    assert.equal(f.calls.length, 2)
    assert.equal(result.report.kind, 'unavailable')
    assert.equal(result.report.evidence, undefined)
    assert.equal(result.local, undefined)
  }
})

function saved() {
  return {
    ticket, revision: etag, observedAtMs: now, ownerHints: ['private-owner'],
    claim: { holder: 'private-holder', generation: '2' },
    history: { complete: true, items: [{ event: 'mentioned', id: 4 }] },
    prerequisites: { generation: 'created', items: ['o/r#8'], coverage: 'complete' },
  }
}

test('a label or two project hints never choose the claim holder', async () => {
  const f = fixture()
  const snapshot = { ...saved(), ownerHints: ['a', 'b'], claim: null }
  const { report } = await f.run({ snapshot })
  assert.equal(report.evidence?.ownerHint, 'ambiguous')
  assert.equal(report.evidence?.claim, 'unknown')
  assert.equal(report.evidence?.tracker.lifecycle, 'Open')
  assert.equal(report.evidence?.tracker.historySource, 'caller')
  assert.equal(report.evidence?.tracker.prerequisitesSource, 'caller')
  assert.deepEqual(report.evidence?.order, { outstanding: 1 })
  assert.equal(f.calls.length, 2)
})

test('unknown history, another issue incarnation and stale or partial prerequisite observations stay visible', async () => {
  const snapshot = saved()
  const incomplete = await fixture().run({ snapshot: { ...snapshot, history: { ...snapshot.history, complete: false } } })
  assert.equal(incomplete.report.evidence?.tracker.coverage.history, 'unknown')
  assert.equal(incomplete.report.evidence?.tracker.coverage.prerequisites, 'unknown')
  assert.equal(incomplete.report.evidence?.order, 'unknown')
  for (const changed of [
    { ...snapshot, prerequisites: undefined },
    { ...snapshot, prerequisites: { ...snapshot.prerequisites, items: ['other/r#8'] } },
    { ...snapshot, history: { complete: true, items: [{ event: 'reopened', id: 5 }] } },
    { ...snapshot, observedAtMs: now - 400_000 }, { ...snapshot, ticket: 'o/r#8' }, { ...snapshot, revision: 'wrong' },
  ]) {
    const { report } = await fixture().run({ snapshot: changed })
    assert.equal(report.evidence?.tracker.coverage.prerequisites, 'unknown')
    assert.ok(report.trace?.unseen.includes('build-order.analyzeOrder'))
  }
  const partial = await fixture().run({ snapshot: { ...snapshot, prerequisites: { ...snapshot.prerequisites, coverage: 'partial' } } })
  assert.equal(partial.report.evidence?.tracker.coverage.prerequisites, 'partial')
  assert.deepEqual(partial.report.evidence?.order, { outstanding: 1 })
})

test('ordering prose with absent or empty native dependencies needs a manual check, never an inferred edge', async () => {
  for (const supplied of [false, true]) {
    const f = fixture(), reply = f.reply, snapshot = saved()
    snapshot.prerequisites.items = []
    f.reply = n => n === 1 ? Response.json({ ...issue, body: 'Comes after #9 and #10. Sensitive text.' }, { headers: { etag } }) : reply(n)
    const { report } = await f.run(supplied ? { snapshot } : undefined)
    assert.equal(report.evidence?.tracker.orderingHint, true)
    assert.deepEqual(report.evidence?.order, supplied ? { outstanding: 0 } : 'unknown')
    assert.match(report.next, /ordering/)
    assert.doesNotMatch(JSON.stringify(report), /Sensitive|#9|#10/)
    assert.equal(f.calls.length, 2)
  }
})
function reviewed(action: 'create' | 'extend') {
  const project = 'o/r', actor = 'private-reviewer', snapshot = saved()
  const candidate = { ticket: 'o/r#9', kind: 'open', title: 'A private title', revision: 'rev4',
    claim: { holder: 'private-builder', generation: '3' } }
  const proposal: Proposal = { project, action, needs: ['autosave', 'restore'], target: action === 'extend' ? candidate.ticket : undefined }
  const lookup = { scope: [project], complete: true, candidates: [
    { project, ref: ticket, revision: etag, claim: snapshot.claim, overlap: [] },
    { project, ref: candidate.ticket, revision: 'rev4', claim: { ...candidate.claim }, overlap: ['autosave'] },
  ] }
  return {
    snapshot, cache: { observedAtMs: now, complete: true, rows: [candidate] },
    comparison: { actor, proposal, review: { actor, proposalDigest: proposalDigest(proposal), lookup } },
  }
}

test('the human comparison distinguishes duplicate creation and extension without writes', async () => {
  for (const action of ['create', 'extend'] as const) {
    const f = fixture(), input = reviewed(action), { report } = await f.run(input)
    assert.deepEqual(report.evidence?.intake, { basis: 'caller', action, verdict: action === 'create' ? 'reasonRequired' : 'current' })
    assert.equal(report.evidence?.related.callerComplete, true)
    assert.equal(report.evidence?.related.coverage, 'partial')
    assert.equal(report.evidence?.related.signals.direct, 1)
    assert.equal(report.evidence?.claim, 'caller')
    assert.equal(report.dispatch, 'never')
    assert.equal(f.calls.some(call => call.init.method !== 'GET'), false)
    assert.doesNotMatch(JSON.stringify(report), /private|restore|autosave|rev4|o\/r/i)
  }
  const unrelated = reviewed('extend')
  unrelated.comparison.review.lookup.candidates[1].overlap = []
  const { report } = await fixture().run(unrelated)
  assert.deepEqual(report.evidence?.intake, { basis: 'caller', action: 'extend', verdict: 'invalid' })
})

test('a returning holder needs another review, and partial data cannot clear the proposal', async () => {
  const changed = reviewed('extend')
  changed.cache.rows[0].claim.generation = '4'
  const { report } = await fixture().run(changed)
  assert.deepEqual(report.evidence?.intake, { basis: 'caller', action: 'extend', verdict: 'stale' })
  assert.equal(report.evidence?.related.matches, 1)
  assert.match(report.next, /Refresh/)
  const partial = reviewed('extend')
  partial.snapshot.prerequisites.coverage = 'partial'
  const incomplete = reviewed('extend')
  incomplete.cache.complete = false
  const old = reviewed('extend')
  old.cache.observedAtMs -= 500_000
  const unknown = reviewed('extend')
  unknown.cache.rows[0].claim.holder = ''
  for (const data of [partial, incomplete, old, unknown]) {
    const { report } = await fixture().run(data)
    assert.deepEqual(report.evidence?.intake, { basis: 'caller', action: 'extend', verdict: 'incomplete' })
    assert.equal(report.evidence?.related.matches, 1)
  }
  for (const invalid of [{ parent: 'o/r#7' }, { blockers: ['other/r#15'] }]) {
    const data = reviewed('extend')
    const { report } = await fixture().run({ ...data, snapshot: { ...data.snapshot, ...invalid } })
    assert.deepEqual(report.evidence?.intake, { basis: 'caller', action: 'extend', verdict: 'incomplete' })
  }
})

test('a hidden matching PR path in the inspected issue cannot yield a current comparison', async () => {
  const data = reviewed('extend'), shared = 'src/private-reader.ts'
  const pr = { ticket: 'o/r#10', kind: 'pr', title: 'Export', paths: [shared] }
  const cache = { ...data.cache, rows: [...data.cache.rows, pr] }
  const compare = (paths: unknown) => fixture().run({ ...data, cache, snapshot: { ...data.snapshot, paths } })
  const within = await compare([...Array(99).fill('unrelated.ts'), shared])
  assert.equal(within.report.evidence?.related.signals.path, 1)
  assert.deepEqual(within.report.evidence?.intake, { basis: 'caller', action: 'extend', verdict: 'current' })
  for (const paths of [[...Array(100).fill('unrelated.ts'), shared], [null], 'malformed']) {
    const { report } = await compare(paths)
    assert.equal(report.evidence?.related.signals.path, 0)
    assert.equal(report.evidence?.related.partialPaths, 1)
    assert.deepEqual(report.evidence?.intake, { basis: 'caller', action: 'extend', verdict: 'incomplete' })
    assert.doesNotMatch(JSON.stringify(report), /private-reader/)
  }
})

test('the activity projection records operations actually called, and never resolves instructions from the ticket', async () => {
  const f = fixture(), { report } = await f.run()
  assert.deepEqual(report.trace?.steps.map(step => step.key), [
    'github-access.classifyRead', 'github.getIssue', 'tracker.read', 'github-access.classifyRead', 'github.getIssue', 'intake.related',
  ])
  assert.equal(report.trace?.mode, 'fixture')
  assert.equal(report.trace?.coverage, 'partial')
  assert.equal(report.trace?.delivery, undefined)
  assert.equal(report.evidence?.skill, 'missing')
  assert.equal(report.evidence?.intake, 'manual')
  assert.deepEqual(report.trace?.unseen, ['skills.planSkills', 'build-order.analyzeOrder', 'intake.validateProposal'])
  const result = await fixture().run({ skill: { text: 'private contents', sha256: 'private digest' } })
  assert.equal(result.report.evidence?.skill, 'digestMismatch')
  assert.equal(result.report.trace?.steps.at(-1)?.outcome, 'held')
  assert.doesNotMatch(JSON.stringify(result.report), /private/)
})

function cli(args: string[], input?: string) {
  const entry = fileURLToPath(new URL('./inspect.mts', import.meta.url))
  const child = spawnSync(process.execPath, [entry, ...args], { input, encoding: 'utf8', timeout: 20_000 })
  assert.ifError(child.error)
  return child
}

test('a fresh Node process runs the documented saved example and separates the local detail from the dispatcher record', () => {
  const shared = cli(['--agent', '--json'])
  assert.equal(shared.status, 0, shared.stderr)
  const report = JSON.parse(shared.stdout)
  assert.equal(report.mode, 'fixture')
  assert.equal(report.kind, 'preview')
  assert.equal(report.evidence.skill, 'caller bytes matched')
  assert.deepEqual(report.evidence.intake, { basis: 'caller', action: 'extend', verdict: 'current' })
  assert.equal(report.trace.counts.called, 9)
  assert.equal(report.trace.steps[0].trigger, 'agent')
  assert.doesNotMatch(shared.stdout, /example\/editor|autosave|draft\.ts|planner|builder|holder/i)
  const privateResult = cli(['--local'])
  assert.equal(privateResult.status, 0, privateResult.stderr)
  assert.match(privateResult.stdout, /example\/editor#9 · direct/)
  assert.match(privateResult.stdout, /example\/editor#12 · path/)
  assert.match(privateResult.stdout, /no dispatch/)
})

test('the CLI accepts bounded JSON as data and never echoes malformed input', () => {
  const valid = cli(['--json', '--evidence'], JSON.stringify({ cache: {
    observedAtMs: now, rows: [{ ticket: 'example/editor#9', title: 'private title', kind: 'open' }],
  } }))
  assert.equal(valid.status, 0, valid.stderr)
  assert.equal(JSON.parse(valid.stdout).evidence.related.examined, 1)
  assert.doesNotMatch(valid.stdout, /private/)
  const sparse = cli(['--evidence'], '{}')
  assert.equal(sparse.status, 0, sparse.stderr)
  assert.match(sparse.stdout, /prerequisites unknown/)
  const invalid = cli(['--evidence'], 'private text')
  assert.equal(invalid.status, 1)
  assert.doesNotMatch(invalid.stderr, /private/)
})
test('an expiring snapshot cannot establish ownership after the second read', async () => {
  const f = fixture(), reply = f.reply
  f.reply = n => {
    if (n === 2) f.time += 2
    return reply(n)
  }
  const result = await f.run({ snapshot: { ...saved(), observedAtMs: now - 299_999 } })
  assert.equal(result.report.kind, 'unavailable')
  assert.equal(result.report.evidence, undefined)
  assert.equal(result.local, undefined)
})

function withBody(body: string) {
  const f = fixture(), reply = f.reply
  f.reply = n => n === 1 ? Response.json({ ...issue, body }, { headers: { etag } }) : reply(n)
  return f
}

test('one native blocker or prerequisite answers only its own ordering hint. A parent never gates work', async () => {
  const snapshot = { ...saved(), parent: 'o/r#12', blockers: ['o/r#10'] }
  const f = withBody('After #8 and #10. Blocked by #12. After #12.')
  const { local, report } = await f.run({ snapshot })
  assert.equal(report.evidence?.tracker.orderingHint, true)
  assert.deepEqual(local?.ordering, ['o/r#12'])
  assert.deepEqual(local?.native, { parent: 'o/r#12', blockers: ['o/r#10'] })
  assert.deepEqual(report.evidence?.tracker.native, { parent: 'caller', blockers: 1 })
  assert.deepEqual(report.evidence?.order, { outstanding: 1 })
  assert.match(report.next, /ordering/)
  assert.doesNotMatch(JSON.stringify(report), /private|o\/r|#(?:8|10|12)/)
  assert.equal(f.calls.length, 2)
  const matched = await withBody('Depends on #8 and https://github.com/o/r/issues/10.').run({ snapshot })
  assert.equal(matched.report.evidence?.tracker.orderingHint, false)
  const only = await withBody('After #10').run({ snapshot: { ...snapshot, prerequisites: undefined } })
  assert.equal(only.report.evidence?.tracker.orderingHint, false)
  assert.equal(only.report.evidence?.order, 'unknown')
  assert.ok(only.report.trace?.unseen.includes('build-order.analyzeOrder'))
})

test('ambiguous ordering prose stays a private manual question. No cross-repository or inferred edge', async () => {
  for (const body of ['After other/r#8', 'After OGM-19', 'After https://github.com/other/r/issues/8']) {
    const { report, local } = await withBody(body).run({ snapshot: saved() })
    assert.equal(report.evidence?.tracker.orderingHint, true, body)
    assert.deepEqual(report.evidence?.order, { outstanding: 1 })
    assert.deepEqual(local?.ordering, [])
    assert.doesNotMatch(JSON.stringify({ report, local }), /other\/r|OGM-19/)
  }
  const plain = await withBody('After lunch. Compare #15.').run()
  assert.equal(plain.report.evidence?.tracker.orderingHint, false)
  assert.equal(plain.report.evidence?.order, 'unknown')
})

test('explain a discarded caller snapshot without losing the issue or disclosing its contents', async () => {
  const file = 'src/private-page.ts'
  const snapshot = { ...saved(), paths: [file] }
  const cache = { observedAtMs: now, rows: [{ ticket: 'o/r#21', title: 'Page', kind: 'pr', paths: [file] }] }
  const changes = [
    [{ ticket: 'another/project#4' }, 'ticket differs'],
    [{ revision: '"signed-in"' }, 'revision differs'],
    [{ revision: '"private-etag"' }, 'revision differs'],
    [{ observedAtMs: now - 300_001 }, 'observation expired'],
    [{ observedAtMs: now + 1 }, 'invalid observation time'],
  ] as const
  for (const [change, reason] of changes) {
    const f = fixture()
    const { report, local } = await f.run({ snapshot: { ...snapshot, ...change }, cache })
    assert.equal(report.evidence?.snapshotReason, reason)
    assert.equal(report.evidence?.snapshot, 'stale or mismatched')
    assert.equal(report.kind, 'preview')
    assert.equal(report.evidence?.tracker.revision, 'rechecked')
    assert.equal(report.evidence?.related.signals.path, 0)
    assert.equal(report.dispatch, 'never')
    assert.equal(f.calls.length, 2)
    assert.doesNotMatch(JSON.stringify(report), /signed-in|private|o\/r|another|#21/)
    assert.doesNotMatch(JSON.stringify(local), /private-page|signed-in|another|#21/)
  }
  const revoked = fixture(), respond = revoked.reply
  revoked.reply = n => {
    if (n === 2) revoked.permit = null
    return respond(n)
  }
  const denied = await revoked.run({ snapshot: { ...snapshot, revision: '"signed-in"' }, cache })
  assert.equal(denied.report.kind, 'denied')
  assert.equal(denied.report.evidence, undefined)
  assert.equal(denied.local, undefined)

  const f = fixture(), reply = f.reply
  f.reply = n => n === 1 ? reply(n) : new Response(null, { status: 304, headers: { etag: '"private-etag"' } })
  const { report } = await f.run({ snapshot, cache })
  assert.equal(report.evidence?.snapshotReason, undefined)
  assert.equal(report.evidence?.related.signals.path, 1)
  assert.equal(f.calls.length, 2)
})

test('zero hits after skipping paths cannot look like a clean comparison', async () => {
  const file = 'src/bridge.ts'
  const row = { ticket: 'o/r#14', kind: 'pr', title: 'Page', paths: [file] }
  const cache = { observedAtMs: now, rows: [row] }
  const check = (revision: string, path: string) => withBody('Add navigation').run({
    snapshot: { ticket, revision, observedAtMs: now, paths: [path] }, cache,
  })
  const missing = await check('"other"', file)
  assert.equal(missing.report.evidence?.related.matches, 0)
  const text = describe(missing, false)
  assert.match(text, /Overlap check incomplete/)
  assert.doesNotMatch(text, /No match|bridge|Page|#14/)
  assert.match(describe(await check(etag, file), false), /Possible overlaps \(1 path\)/)
  assert.match(describe(await check(etag, 'src/other.ts'), false), /No match in selected evidence/)
})

test('both CLI views explain an ETag mismatch without printing either tag', () => {
  const input = JSON.stringify({
    snapshot: { ticket: 'example/editor#7', revision: '"r7"', observedAtMs: now, paths: ['src/private-page.ts'] },
    cache: { observedAtMs: now, rows: [{ ticket: 'example/editor#55', kind: 'pr', title: 'Page', paths: ['src/private-page.ts'] }] },
  })
  for (const format of [[], ['--agent', '--json']]) {
    const run = cli(['--evidence', ...format], input)
    assert.equal(run.status, 0, run.stderr)
    assert.doesNotMatch(run.stdout, /example\/editor|private-page|r7|#55/)
    if (!format.length) assert.match(run.stdout, /snapshot skipped · revision differs/i)
    else assert.equal(JSON.parse(run.stdout).evidence.snapshotReason, 'revision differs')
    assert.match(run.stdout, /exact ETag/)
  }
})

test('only the exact issue snapshot supplies native links and likely files. A stale PR cache is a lead only', async () => {
  const file = 'src/private-bridge.ts'
  const fresh = { ...saved(), paths: [file], parent: 'o/r#5', blockers: ['o/r#15'] }
  const cache = { observedAtMs: now - 300_001, rows: [
    { ticket: 'o/r#19', title: 'Gizmo', kind: 'pr', paths: [file] },
    { ticket: 'other/r#19', title: 'Gizmo', kind: 'pr', paths: [file] },
  ] }
  const { report, local } = await fixture().run({ snapshot: fresh, cache })
  assert.equal(report.evidence?.related.coverage, 'stale')
  assert.deepEqual(local?.hits.find(hit => hit.ticket === 'o/r#19')?.path,
    { file, from: 'snapshot', against: 'cache paths' })
  assert.doesNotMatch(JSON.stringify(report), /private|o\/r|#19|Gizmo/)
  assert.doesNotMatch(JSON.stringify(local), /other\/r/)
  for (const change of [{ ticket: 'o/r#6' }, { ticket: 'other/r#7' }, { revision: '"wrong"' },
    { observedAtMs: now - 300_001 }, { observedAtMs: now + 1 }]) {
    const f = fixture(), result = await f.run({ snapshot: { ...fresh, ...change }, cache })
    assert.equal(f.calls.length, 2)
    assert.equal(result.report.evidence?.related.signals.path, 0)
    assert.deepEqual(result.report.evidence?.tracker.native, { parent: 'unknown', blockers: 'unknown' })
    assert.doesNotMatch(JSON.stringify(result.local), /#5|#15|private-bridge/)
  }
  const f = fixture(), reply = f.reply
  f.reply = n => n === 1 ? reply(n) : new Response(null, { status: 304, headers: { etag: '"other"' } })
  const stale = await f.run({ snapshot: fresh, cache })
  assert.equal(stale.report.kind, 'stale')
  assert.equal(stale.report.evidence?.snapshotReason, 'issue changed during recheck')
  assert.equal(stale.report.evidence?.related.signals.path, 0)
  assert.equal(stale.report.evidence?.order, 'unknown')
  assert.doesNotMatch(JSON.stringify(stale.local), /#5|#15|private-bridge/)
})

test('a wrong, missing or oversized native list stays unknown. Native links never assign or schedule', async () => {
  for (const blockers of [undefined, 'o/r#8', ['o/r#7'], ['o/r#15', 'other/r#4'], Array(101).fill('o/r#15')]) {
    const snapshot = { ticket, revision: etag, observedAtMs: now, parent: 'other/r#5', blockers }
    const { report, local } = await withBody('After #15').run({ snapshot })
    assert.deepEqual(report.evidence?.tracker.native, { parent: 'unknown', blockers: 'unknown' })
    assert.equal(report.evidence?.tracker.orderingHint, true)
    assert.equal(report.evidence?.order, 'unknown')
    assert.equal(report.dispatch, 'never')
    assert.doesNotMatch(JSON.stringify(local), /other\/r/)
  }
})

test('the CLI keeps file origin and native links private and lists weak detail only in private JSON', () => {
  const input = JSON.stringify({
    snapshot: { ticket: 'example/editor#7', revision: 'W/"r7"', observedAtMs: now,
      paths: ['src/private.ts'], parent: 'example/editor#2', blockers: ['example/editor#14'] },
    cache: { observedAtMs: now, rows: [
      { ticket: 'example/editor#12', title: 'Alternative keyboard', kind: 'pr', paths: ['src/private.ts'] },
      { ticket: 'example/editor#13', title: 'Restore panel', kind: 'open' },
    ] },
  })
  for (const args of [[], ['--json', '--agent']]) {
    const shared = cli(['--evidence', ...args], input)
    assert.equal(shared.status, 0, shared.stderr)
    assert.doesNotMatch(shared.stdout, /example\/editor|private\.ts|#1[234]|keyboard/i)
  }
  const plain = cli(['--evidence', '--local'], input)
  assert.match(plain.stdout, /example\/editor#12 · path.*src\/private\.ts.*snapshot/)
  assert.match(plain.stdout, /parent.*example\/editor#2/i)
  assert.match(plain.stdout, /blocker.*example\/editor#14/i)
  assert.match(plain.stdout, /1 weak/)
  assert.doesNotMatch(plain.stdout, /#13/)
  const detail = JSON.parse(cli(['--evidence', '--local', '--json'], input).stdout)
  assert.deepEqual(detail.local.weak, ['example/editor#13'])
  assert.equal(detail.report.evidence.related.weakOnly, 1)
})

test('the ordering window never truncates an issue number or hides a later phrase', async () => {
  const snapshot = { ...saved(), blockers: ['o/r#12'] }
  for (const body of ['After ' + 'x'.repeat(91) + ' #1234', 'After #12 ' + 'x'.repeat(80) + ' and after #1234']) {
    const { report, local } = await withBody(body).run({ snapshot })
    assert.equal(report.evidence?.tracker.orderingHint, true)
    assert.deepEqual(local?.ordering, ['o/r#1234'])
  }
})

test('an earlier incarnation cannot answer a current ordering question. Matching identifiers stay private', async () => {
  const snapshot = { ...saved(), history: { complete: true, items: [{ event: 'reopened', id: 5 }] } }
  const cache = { observedAtMs: now, rows: [{ ticket: 'o/r#16', title: 'PrivateHandle', kind: 'open' }] }
  const { report, local } = await withBody('After #8. Ask PrivateHandle.').run({ snapshot, cache })
  assert.equal(report.evidence?.related.signals.identifier, 1)
  assert.equal(report.evidence?.order, 'unknown')
  assert.deepEqual(local?.ordering, ['o/r#8'])
  assert.doesNotMatch(JSON.stringify(report), /PrivateHandle|o\/r|#(?:8|16)/)
})

for (const name of ['Node.js', 'github.com']) {
  test('a dozen mentions of ' + name + ' cannot hide a shared PR file', async () => {
    const file = 'src/grid.ts'
    const f = withBody('Use ' + name + '. Edit ' + file + '.')
    const rows = Array.from({ length: 12 }, (_, i) => ({ ticket: 'o/r#' + (20 + i), kind: 'open', title: 'Support ' + name }))
    const pr = { ticket: 'o/r#40', kind: 'pr', title: 'Keyboard navigation', paths: [file] }
    const { report, local } = await f.run({ cache: { observedAtMs: now, rows: [...rows, pr] } })
    assert.equal(local?.hits[0].ticket, pr.ticket)
    assert.deepEqual(local?.hits[0].path, { file, from: 'issue', against: 'cache paths' })
    assert.equal(report.evidence?.related.signals.path, 1)
    assert.equal(report.evidence?.related.omitted, 0)
    assert.doesNotMatch(JSON.stringify(report), /Node\.js|github\.com|grid\.ts|o\/r/i)
    assert.equal(f.calls.length, 2)
  })
}

const mixer = 'src/editor/AudioMixer.tsx'
const pull = (id: number, ...paths: string[]) => ({ ticket: 'o/r#' + id, kind: 'pr', title: 'Unrelated', paths })

function named(title: string, body = '') {
  const f = fixture(), reply = f.reply
  f.reply = n => n === 1 ? Response.json({ ...issue, title, body }, { headers: { etag } }) : reply(n)
  return f
}

test('suggest a shared file by name without adding matches or reads, even without a snapshot', async () => {
  const f = named('Reorder the audio mixer'), rows = [pull(12, mixer), pull(13, './' + mixer)]
  const result = await f.run({ cache: { observedAtMs: now, rows } })
  const { report, local } = result
  assert.deepEqual(local?.suggestions, [{ file: mixer, reason: 'name in title', pulls: ['o/r#12', 'o/r#13'] }])
  assert.equal(report.evidence?.suggestedFiles, 1)
  assert.equal(report.evidence?.related.signals.path, 0)
  assert.equal(report.evidence?.related.matches, 0)
  assert.deepEqual(local?.hits, [])
  assert.equal(report.dispatch, 'never')
  assert.equal(f.calls.length, 2)
  assert.doesNotMatch(describe(result, false), /no match/i)
  assert.match(describe(result, false), /1 file to check/i)
  assert.match(describe(result, true), /AudioMixer\.tsx.*name in title.*o\/r#12.*o\/r#13/)
  assert.doesNotMatch(JSON.stringify(report) + describe(result, false), /audio|mixer|o\/r|#1[23]/i)
})

test('suggestions leave the reviewed decision and shortlist intact. A supplied path stays exact', async () => {
  const input = reviewed('extend')
  const cache = { ...input.cache, rows: [...input.cache.rows, pull(12, mixer)] }
  const compare = (paths?: string[]) => named('Reorder controls', 'See `AudioMixer`.').run({
    ...input, cache, snapshot: { ...input.snapshot, paths },
  })
  const guess = await compare()
  assert.equal(guess.local?.suggestions[0]?.reason, 'identifier in issue')
  assert.deepEqual(guess.report.evidence?.intake, { basis: 'caller', action: 'extend', verdict: 'current' })
  const exact = await compare([mixer])
  assert.deepEqual(exact.local?.suggestions, [])
  assert.equal(exact.report.evidence?.related.signals.path, 1)
  assert.deepEqual(exact.report.evidence?.intake, guess.report.evidence?.intake)
  assert.equal(exact.local?.hits[0]?.path?.file, mixer)
})

test('suggestions ignore weak, ambiguous, unsafe and incomplete clues', async () => {
  const pr = pull(12, mixer), title = 'Focus AudioMixer'
  const cases: [string, unknown[]][] = [
    ['Focus mixer', [pr]], ['See AudioMixer.tsx', [pr]], ['Open other/AudioMixer.tsx', [pr]],
    ['Look at https://example.org/AudioMixer', [pr]], ['Focus WebKit', [pull(12, 'src/WebKit.ts')]],
    ['Edit settings', [pull(12, 'src/Settings.tsx')]], ['Check user settings', [pull(12, 'src/UserSettings.tsx')]],
    [title, [pr, pull(13, 'lib/audio-mixer.ts')]], [title, [pr, pull(13, 'lib/audiomixer.ts')]],
    [title, [pr, { ...pr, paths: ['src/unrelated.ts'] }]], ['See MixerMixer', [pull(12, 'src/MixerMixer.ts')]],
    [title, [{ ...pr, ticket: 'else/r#1' }]], [title, [{ ...pr, kind: 'open' }]],
    [title, [pull(12, '../' + mixer)]], [title, [pull(12, mixer, 'bad\nname')]],
    [title, [{ ...pr, title: 'See ' + mixer, paths: [] }]], [title, [pull(12, mixer, ...Array(100).fill('x'))]],
    [title, [pr, ...Array.from({ length: 200 }, (_, i) => pull(40 + i, 'x'))]],
  ]
  for (const [name, rows] of cases) {
    const { local } = await named(name).run({ cache: { observedAtMs: now, rows } })
    assert.deepEqual(local?.suggestions, [], name)
  }
})

test('suggestions require current evidence and a live grant', async () => {
  const cache = { observedAtMs: now, rows: [pull(12, mixer)] }
  const f = () => named('Focus the audio mixer')
  for (const observedAtMs of [now + 1, now - 300_001, undefined]) {
    const result = await f().run({ cache: { ...cache, observedAtMs } })
    assert.deepEqual(result.local?.suggestions, [])
  }
  const wrong = await f().run({ cache, snapshot: { ...saved(), revision: '"other"' } })
  assert.deepEqual(wrong.local?.suggestions, [])
  const changed = f(), first = changed.reply
  changed.reply = n => n === 1 ? first(n) : new Response(null, { status: 304, headers: { etag: '"other"' } })
  assert.deepEqual((await changed.run({ cache })).local?.suggestions, [])
  const lost = f(), send = lost.reply
  lost.reply = n => {
    if (n === 2) lost.permit = null
    return send(n)
  }
  const result = await lost.run({ cache })
  assert.equal(result.report.kind, 'denied')
  assert.equal(result.report.evidence, undefined)
  assert.equal(result.local, undefined)
})

test('suggest a shared file from two different recent merges under the observed parent', async () => {
  const file = 'src/routes.ts', parent = 'o/r#2', snapshot = { ...saved(), parent }
  const past = { ticket: 'o/r#15', parent, mergedAtMs: now - 1000, paths: [file, file] }
  const another = { ...past, ticket: 'o/r#16' }
  const read = (merged: unknown[]) => named('Open preferences').run({
    snapshot, cache: { observedAtMs: now, rows: [pull(12, file)], merged },
  })
  const result = await read([past, another])
  assert.deepEqual(result.local?.suggestions, [
    { file, reason: 'same parent', pulls: ['o/r#12'], merges: ['o/r#15', 'o/r#16'] },
  ])
  assert.equal(result.report.evidence?.related.examined, 1)
  assert.equal(result.report.evidence?.related.matches, 0)
  assert.match(describe(result, true), /routes\.ts.*same parent.*#12.*#15.*#16/)
  assert.doesNotMatch(describe(result, false) + JSON.stringify(result.report), /routes|o\/r|#1[256]/)
  const conflict = await read([past, { ...past, paths: ['other/routes.ts'] }, another])
  assert.deepEqual(conflict.local?.suggestions, [])
  for (const change of [{ ticket: 'o/r#12' }, { ticket }, { ticket: parent }, { ticket: past.ticket },
    { ticket: 'other/r#16' }, { parent: 'other/r#2' }, { parent: 'o/r#3' }, { mergedAtMs: now + 1 },
    { mergedAtMs: now - 31 * 86_400_000 }, { paths: ['other/routes.ts'] }, { paths: [file, '\t'] }]) {
    assert.deepEqual((await read([past, { ...another, ...change }])).local?.suggestions, [])
  }
})

test('suggestions exclude a PR that also appears as merged, with or without a shared parent', async () => {
  const pr = pull(12, mixer), other = pull(13, mixer)
  const merged = [{ ...pr, parent: 'o/r#2', mergedAtMs: now - 1 }]
  const cache = { observedAtMs: now, rows: [pr, other], merged }
  for (const parent of ['o/r#2', 'o/r#3', undefined]) {
    const snapshot = { ...saved(), parent }
    const possible = await named('Audio mixer').run({ cache, snapshot })
    assert.deepEqual(possible.local?.suggestions.map(s => s.pulls), [['o/r#13']])
    const alone = await named('Audio mixer').run({ cache: { ...cache, rows: [pr] }, snapshot })
    assert.deepEqual(alone.local?.suggestions, [])
    const direct = await named('Audio mixer', mixer).run({ cache, snapshot })
    assert.equal(direct.report.evidence?.related.signals.path, 2)
    assert.deepEqual(direct.local?.suggestions, [])
  }
})

test('measure the suggestion history window at preview time, rejecting merges newer than the cache', async () => {
  const paths = ['src/routes.ts'], parent = 'o/r#2', snapshot = { ...saved(), parent }
  const observedAtMs = now - 240_000, boundary = now - 30 * 86_400_000
  const read = (at: number) => named('Open preferences').run({ snapshot, cache: {
    observedAtMs, rows: [pull(12, ...paths)], merged: [
      { ticket: 'o/r#15', parent, paths, mergedAtMs: observedAtMs },
      { ticket: 'o/r#16', parent, paths, mergedAtMs: at },
    ],
  } })
  assert.equal((await read(boundary)).local?.suggestions.length, 1)
  assert.equal((await read(boundary - 1)).local?.suggestions.length, 0)
  assert.equal((await read(observedAtMs + 1)).local?.suggestions.length, 0)
})
