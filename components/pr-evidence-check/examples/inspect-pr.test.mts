// Pull request, checks and uploads are simulated. The content store is a real folder, or memory.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { admitLanding } from '../../merge-queue/src/admit.ts'
import type { CheckPage, CheckRun } from '../src/checks.ts'
import type { Receipt } from '../src/verify.ts'
import { inspectEvidence, type EvidenceReader, type Inspected, type Proof, type Revision } from './inspect-pr.mts'

const shot = 'pixels of B', digest = 'sha256:' + createHash('sha256').update(shot).digest('hex')
const pull = { workflow: 'ci.yml', event: 'pull_request', ref: 'refs/pull/7/merge' }, group = { workflow: 'ci.yml', event: 'merge_group', ref: 'refs/heads/queue/main/pr-7' }
const tests: Proof = { kind: 'check', context: 'tests', producer: 'ci', scope: 'commit' }
const design: Proof = { kind: 'artifact', context: 'design', producer: 'ci', scope: 'pr', digest }
const run = (change: Partial<CheckRun> = {}): CheckRun => ({ repo: 'o/r', sha: 'B', context: 'tests', producer: 'ci', attempt: 'one', order: 1, result: 'success', ...change })
const upload = (change: Partial<Receipt> = {}): Receipt => ({ ...run(), kind: 'artifact', context: 'design', pr: 7, scopeHash: 's', policyRev: 'p', digest, ...change })
const target = { repo: 'o/r', pr: 7 }

/** A reader over fixtures. Revisions come in turn, and the last one repeats. A missing value cannot be read. */
function office(change: { required?: Proof[], revisions?: (Partial<Revision> | null)[], runs?: CheckRun[], pages?: (CheckPage | null)[], uploads?: Receipt[], complete?: boolean, stored?: string | null } = {}) {
  const calls: string[] = [], { required = [tests, design], revisions = [{}], runs = [run()], uploads = [upload()], complete = true, stored = shot } = change
  const reader: EvidenceReader = {
    async revision() {
      calls.push('revision')
      const next = revisions.length > 1 ? revisions.shift() : revisions[0]
      return next ? { head: 'B', scopeHash: 's', policyRev: 'p', required, ...next } : null
    },
    async checks(_, head) { calls.push('checks ' + head); return change.pages ?? [{ runs }] },
    async uploads(_, __, head) { calls.push('uploads ' + head); return { receipts: uploads, complete } },
    storage: { maxBytes: 100, async open({ repo }) {
      calls.push('bytes')
      if (repo !== 'o/r') return null
      return stored === null ? null : { size: stored.length, chunks: (async function* () { yield new TextEncoder().encode(stored) })() }
    } },
  }
  return { reader, calls, look: () => inspectEvidence(target, reader) }
}
const brief = (found: Inspected) => {
  assert.ok(found.kind === 'report', found.kind)
  return found.proofs.map(({ verdict, reason }) => verdict + (reason ? ': ' + reason : ''))
}
const look = async (change: Parameters<typeof office>[0]) => brief(await office(change).look())

test('a process in an empty directory explains B after the worker tree is gone', async t => {
  const root = await mkdtemp(join(tmpdir(), 'inspect-pr-')), empty = join(root, 'empty'), store = join(root, 'store'), tree = join(root, 'worker')
  t.after(() => rm(root, { recursive: true, force: true }))
  await Promise.all([empty, store, tree].map(path => mkdir(path)))
  await Promise.all([writeFile(join(tree, 'shot.png'), shot), writeFile(join(store, digest.slice(7)), shot)])
  await rm(tree, { recursive: true })
  const source = `import { createReadStream, statSync } from 'node:fs'; import { join } from 'node:path'
    import { inspectEvidence } from ${JSON.stringify(new URL('inspect-pr.mts', import.meta.url).href)}
    const { store, revision, runs, uploads } = JSON.parse(process.argv[1])
    console.log(JSON.stringify(await inspectEvidence({ repo: 'o/r', pr: 7 }, { revision: async () => revision, checks: async () => [{ runs }], uploads: async () => ({ receipts: uploads, complete: true }),
      storage: { maxBytes: 100, async open({ digest }) { const path = join(store, digest.slice(7)); return { size: statSync(path).size, chunks: createReadStream(path) } } } })))`
  const input = { store, revision: { head: 'B', scopeHash: 's', policyRev: 'p', required: [tests, design] }, runs: [run()], uploads: [upload()] }
  const found: Inspected = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '--eval', source, JSON.stringify(input)], { cwd: empty, encoding: 'utf8' }))
  assert.deepEqual(found, { kind: 'report', ...target, head: 'B', policyRev: 'p', proofs: [{ proof: tests, verdict: 'satisfied', history: [run()] }, { proof: design, verdict: 'satisfied' }] })
  assert.deepEqual(await readdir(empty), [])
})

test('a push, a rule change or an unreadable pull request during the collection returns no evidence', async () => {
  const moved = office({ revisions: [{}, { head: 'C' }] })
  assert.deepEqual(await moved.look(), { kind: 'headChanged', from: 'B', to: 'C' })
  assert.deepEqual(moved.calls, ['revision', 'checks B', 'uploads B', 'bytes', 'revision'], 'the last read comes after all evidence')
  // The next look at C finds only old proof.
  assert.deepEqual(brief(await moved.look()), ['stale', 'stale'])
  for (const change of [{ policyRev: 'q' }, { scopeHash: 't' }, { required: [tests] }]) assert.deepEqual(await office({ revisions: [{}, change] }).look(), { kind: 'requirementsChanged' })
  assert.deepEqual(await office({ revisions: [{}, null] }).look(), { kind: 'revisionUnknown' })
  const closed = office({ revisions: [null] })
  assert.deepEqual([await closed.look(), closed.calls], [{ kind: 'revisionUnknown' }, ['revision']])
})

test('the same job for two events needs both, and one never answers for the other', async () => {
  const required = [{ ...tests, trigger: pull }, { ...tests, trigger: group }]
  const pulled = run({ attempt: 'pull', trigger: pull }), grouped = run({ attempt: 'group', trigger: group })
  assert.deepEqual(await look({ required, runs: [pulled, grouped] }), ['satisfied', 'satisfied'])
  assert.deepEqual(await look({ required, runs: [grouped, { ...pulled, result: 'failure' }] }), ['failed', 'satisfied'])
  assert.deepEqual(await look({ required, runs: [grouped] }), ['missing', 'satisfied'])
  assert.deepEqual(await look({ required, runs: [pulled] }), ['satisfied', 'missing'])
  assert.deepEqual(await look({ required: [...required].reverse(), runs: [pulled] }), ['missing', 'satisfied'])
  // The event alone makes two proofs, also on one ref.
  const manual = { ...pull, event: 'workflow_dispatch' }
  assert.deepEqual(await look({ required: [{ ...tests, trigger: pull }, { ...tests, trigger: manual }], runs: [pulled] }), ['satisfied', 'missing'])
  // The commit scope and the scope of this pull request are two proofs as well.
  const scoped = [tests, { ...tests, scope: 'pr' }] as Proof[]
  assert.deepEqual(await look({ required: scoped, runs: [run({ pr: 8 })] }), ['satisfied', 'missing'])
  assert.deepEqual(await look({ required: scoped, runs: [run({ pr: 7, scopeHash: 's', policyRev: 'p' })] }), ['satisfied', 'satisfied'])
  // Merge Queue names a check by context and producer only. It cannot hold these two apart, so it has to stay blocked.
  const names = required.map(({ context, producer }) => ({ name: context, producer })), at = { repo: 'o/r', branch: 'main', base: 'M', policyRev: 'p' }
  const admitted = admitLanding({ ...at, current: true, protected: true, required: names, writers: ['native'], enforced: true, actor: 'operator', principals: [], allowAuthorMerge: false,
    members: [{ pr: 7, head: 'B', author: 'writer', internal: true, draft: false, carried: [], review: { ...at, pr: 7, head: 'B', approved: true, independentHuman: true },
      checks: names.map(name => ({ ...at, ...name, pr: 7, head: 'B', result: 'success' })) }] })
  assert.deepEqual(admitted, { kind: 'blocked', reason: 'Target lists the same required check twice' })
})

test('a check keeps its reason and its history, and a lost page is never a missing check', async () => {
  const again = run({ attempt: 'two', order: 2, result: 'cancelled' }), required = [tests]
  const found = await office({ required, runs: [run(), again] }).look()
  assert.deepEqual(found.kind === 'report' && JSON.parse(JSON.stringify(found.proofs)), [{ proof: tests, verdict: 'unknown', reason: 'cancelled', history: [run(), again] }])
  assert.deepEqual(await look({ required, pages: [{ runs: [run()], next: '2' }, null] }), ['unknown: incomplete listing'])
  assert.deepEqual(await look({ required, runs: [run(), { ...again, order: undefined }] }), ['unknown: attempt order'])
  assert.deepEqual(await look({ required, runs: [] }), ['missing'])
  const { reader } = office()
  for (const fault of [async () => null, async () => { throw new Error('offline') }]) {
    assert.deepEqual(brief(await inspectEvidence(target, { ...reader, checks: fault, uploads: fault })), ['unknown: incomplete listing', 'unknown: incomplete listing'])
    assert.deepEqual(await inspectEvidence(target, { ...reader, revision: fault }), { kind: 'revisionUnknown' })
  }
})

test('an artifact needs a matching receipt and matching stored bytes', async () => {
  const required = [design]
  assert.deepEqual(await look({ required, stored: 'pixels of X' }), ['invalid: changed'])
  assert.deepEqual(await look({ required, stored: null }), ['unknown: missing'])
  assert.deepEqual(await look({ required, uploads: [] }), ['missing'])
  assert.deepEqual(await look({ required, complete: false }), ['unknown: incomplete listing'])
  assert.deepEqual(await look({ required, uploads: [upload({ sha: 'A' })] }), ['stale'])
  assert.deepEqual(await look({ required, uploads: [upload({ producer: 'worker' })] }), ['missing'])
  // A newer upload with other content wins over the older match, and its bytes are not needed for that.
  const newer = upload({ attempt: 'two', order: 2, digest: 'sha256:' + '0'.repeat(64) }), replaced = office({ required, uploads: [upload(), newer] })
  assert.deepEqual([brief(await replaced.look()), replaced.calls.includes('bytes')], [['invalid'], false])
  assert.deepEqual(await look({ required, uploads: [newer, upload({ attempt: 'three', order: 3 })] }), ['satisfied'])
  // The same content in another repository is not where these bytes are read.
  assert.deepEqual(await look({ required, uploads: [upload({ repo: 'o/fork' }), upload()] }), ['satisfied'])
  // A check with the same name is not the artifact, and the artifact is not the check.
  assert.deepEqual(await look({ required: [{ ...tests, context: 'design' }, design], runs: [run({ context: 'design', result: 'failure' })] }), ['failed', 'satisfied'])
})

test('only what is required is read, and unclear requirements are refused', async () => {
  for (const [required, wanted] of [[[tests], ['checks B']], [[design], ['uploads B', 'bytes']]] as const) {
    const { calls, look } = office({ required: [...required] })
    await look()
    assert.deepEqual(calls, ['revision', ...wanted, 'revision'])
  }
  const { workflow, event, ref } = pull
  for (const required of [[], [tests, tests], [design, design], [design, { ...design, digest: 'sha256:' + '0'.repeat(64) }],
    [{ ...tests, trigger: pull }, { ...tests, trigger: { ref, event, workflow } }], [{ ...tests, context: '' }], [{ ...design, trigger: pull }]])
    assert.deepEqual(await office({ required }).look(), { kind: 'invalidEvidence' })
  assert.deepEqual(await look({ required: [{ ...design, producer: '' }] }), ['invalid'])
})
