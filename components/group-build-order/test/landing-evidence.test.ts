// What must be known before a landed prerequisite frees the next step. The landing, close, order, queue and cleanup checks are real.
// The provider history, tracker, queue page and process facts are simulated. The checkout is a real one in a temporary repository.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { isDeepStrictEqual } from 'node:util'
import { readQueue } from '../../group-scheduler/examples/queue.mts'
import { closeIfCurrent, type CloseIntent, type CloseRecord, type CloseStore, type TerminalProof } from '../../group-tickets/src/close.ts'
import { decide } from '../../group-tickets/src/decide.ts'
import { confirmLanding, type LandingRead, type Submission } from '../../merge-queue/src/observe-landing.ts'
import { cleanup, type RecordView, type Snapshot } from '../../workspace-manager/cleanup.ts'
import { analyzeOrder } from '../planner/analyzeOrder.ts'
import { compareOrder } from '../planner/compareOrder.ts'

const ticket = { scope: 'team/repo', ref: '11', revision: 'r1', generation: '3' }
const writer = { holder: 'writer', claimGeneration: '8' }
const target = { repo: 'team/repo', branch: 'main' }
const approved: Submission = { ...target, action: 'external', key: 'K', provider: 'host', generation: 3, policyRev: 'P', authorityRef: 'grant',
  proofRefs: ['approval', 'checks'], method: 'squash', base: 'base', members: [{ pr: 8, head: 'reviewed' }] }

/** Simulated provider: one squash with its checks and PR association. */
function history({ branch = 'main', head = 'reviewed', named = true } = {}): LandingRead {
  const members = [{ pr: 8, head }], route = { kind: 'direct' } as const, place = { ...target, branch }
  return { history: { ...place, tip: 'squash', path: [{ parent: 'base', commit: 'squash', tree: 'tree' }] },
    mappings: named ? [{ test: { request: approved, members: approved.members, tree: 'tree', route, result: 'success', authorized: true },
      association: { ...place, base: 'base', commit: 'squash', members, route } }] : [] }
}

const merged = (members: Extract<TerminalProof, { kind: 'merged' }>['members']): TerminalProof =>
  ({ ...ticket, kind: 'merged', id: 'landing', target: 'main', children: [], members })

/** Simulated tracker with one merged PR that names the ticket. The proof comes only from a confirmed landing. */
function tracker(landing: ReturnType<typeof confirmLanding>, head = 'reviewed') {
  const proof = landing.kind !== 'landed' ? null
    : merged(landing.verifiedMembers.map(m => ({ id: String(m.pr), head: m.head, base: 'base', commit: landing.commit })))
  const site = {
    readable: true,
    state: { ...ticket, atMs: 10, target: 'main', conditional: true, held: false, accepted: true, unpublished: false, postLanding: 'unverified',
      grant: { ...ticket, ...writer, expiresAtMs: 20, action: 'close' },
      evidence: { complete: true, closed: false, confirmedLaunch: true, attempt: 'stopped', owner: 'self', granted: true, ready: false,
        automatic: false, competingOffer: false, labels: [], steps: [], children: [], proof,
        prs: [{ id: '8', head, base: 'base', commit: 'squash', state: 'merged' }] } } as CloseRecord,
    read: () => site.readable ? structuredClone(site.state) : null,
    transact(_: unknown, apply: Parameters<CloseStore['transact']>[1]) {
      const next = structuredClone(site.state)
      apply(next, 'r2')
      site.state = next
    },
  }
  return site
}
type Site = ReturnType<typeof tracker>

const preview = ({ evidence, ...rest }: CloseRecord) => decide({ ...rest, holds: {},
  evidence: { ...evidence, children: [], proof: evidence.proof && evidence.proof.kind } })

function close(site: Site) {
  const { proof } = site.state.evidence
  if (proof) return closeIfCurrent({ ...ticket, ...writer, key: 'close 11', proof } satisfies CloseIntent, site)
}

type Case = { provider?: Parameters<typeof history>[0], before?: (site: Site) => void, after?: (site: Site) => void }
const cases: Record<string, Case> = {
  complete: {},
  'a mention only': { provider: { named: false } },
  'another head': { provider: { head: 'newer' } },
  'another target': { provider: { branch: 'release' } },
  'a pending sibling': { before: s => { s.state.evidence.prs = [...s.state.evidence.prs, { id: '9', head: 'h9', base: 'base', state: 'review' }] } },
  'a merged sibling without proof': { before: s => { s.state.evidence.prs = [...s.state.evidence.prs, { id: '9', head: 'h9', base: 'base', commit: 'c9', state: 'merged' }] } },
  'a proof copied from the mention': { provider: { named: false },
    before: s => { s.state.evidence.proof = merged([{ id: '8', head: 'reviewed', base: 'base', commit: 'squash' }]) } },
  'a cancellation': { before: s => {
    s.state.evidence.proof = { ...ticket, kind: 'cancelled', id: 'owner decision' }
    s.state.grant!.action = 'cancel'
  } },
  'no readback': { before: s => {
    const { transact } = s
    s.transact = (...call) => { transact(...call); s.readable = false }
  } },
  'closed by another operation': { before: s => {
    const { proof } = s.state.evidence
    assert(proof)
    Object.assign(s.state, { revision: 'r2', receipt: { intent: { ...ticket, ...writer, key: 'another close', proof }, revision: 'r2' } })
    s.state.evidence.closed = true
  } },
  reopened: { after: s => {
    const { receipt: _, ...state } = s.state
    s.state = { ...state, generation: '4', revision: 'r3', evidence: { ...state.evidence, closed: false, proof: null } }
  } },
  'open again with its old receipt': { after: s => { s.state.evidence.closed = false } },
  'closed in a later generation with the old receipt': { after: s => { Object.assign(s.state, { generation: '4', revision: 'r3' }) } },
  // This needs a tracker that drops the receipt when the ticket opens again. With the old receipt and generation the rule cannot see the second close.
  'closed again by hand, no receipt': { after: s => { delete s.state.receipt } },
  // The missing receipt holds this one, not the running attempt.
  'only closed by hand, no receipt, work outstanding': { before: s => {
    Object.assign(s.state.evidence, { closed: true, attempt: 'running' })
    s.state.unpublished = true
  } },
}

function observe({ provider, before, after }: Case) {
  const landing = confirmLanding(approved, history(provider)), site = tracker(landing, provider?.head)
  before?.(site)
  const closed = close(site)
  after?.(site)
  return { landing, closed, site, now: site.read() }
}
type Seen = ReturnType<typeof observe>

/** The host's rule: a confirmed landing, its delivered close with readback, and a current read that still shows that close. */
const conditions: Record<string, (seen: Seen) => boolean> = {
  landing: ({ landing }) => landing.kind === 'landed',
  delivery: ({ closed }) => closed?.delivered === true,
  closed: ({ now }) => now?.evidence.closed === true,
  generation: ({ now }) => now?.generation === ticket.generation,
  // Only a Done answer has a receipt.
  receipt: ({ closed, now }) => closed?.status === 'Done' && isDeepStrictEqual(now?.receipt, closed.receipt),
}
const all = (rules: typeof conditions) => (seen: Seen) => Object.values(rules).every(rule => rule(seen))
const delivered = all(conditions)

// 12 and 13 need 11. The queue also holds 13. 14 needs 15, which is open.
const needs: Record<string, string[]> = { 11: [], 12: ['11'], 13: ['11'], 14: ['15'], 15: [] }
const ids = Object.keys(needs), pin = { project: 'studio', revision: 'q1', grant: 'g1' }, file = 'src/shared.ts'

/** Put the accepted result in both order checks and in the queue page. A claim lasts until its desk releases it. */
function order(seen: Seen, accept: (seen: Seen) => boolean = delivered, claims = [{ issue: 11, files: [file] }]) {
  const landed = accept(seen) ? ['11'] : []
  const compared = compareOrder({ ...pin, observedMs: 90, evidence: { ...pin, observedMs: 95, landed, live: [] },
    rows: ids.map((id, rank) => ({ id, rank, needs: needs[id], ...(id === '11' && seen.now ? { closed: seen.now.evidence.closed } : {}) })) },
  { ...pin, readable: ids, asOfMs: 100, maxAgeMs: 10 })
  const plan = analyzeOrder({ revision: 'q1', tickets: ids.map(id => ({ id })), gates: [{ key: 'owner' }], edges: [
    ...ids.flatMap(from => needs[from].map(to => ({ kind: 'depends_on' as const, from, to }))), { kind: 'gates', from: '13', to: 'owner' }] },
  { revision: 'q1', checks: landed, gates: [] })
  assert(compared.kind === 'compared' && plan.ok)
  const open = plan.holds.filter(hold => hold.kind === 'check'), base = 'a'.repeat(40)
  assert.deepEqual(compared.holds.map(({ ticket, on }) => [ticket, on]), open.map(({ ticket, on }) => [ticket, on]))
  const queue = readQueue({ queue: 'build', project: 'studio', base, revision: 'q1', order: ids, holds: ['13'], conflicts: [], claims,
    priorities: Object.fromEntries(ids.map(id => [id, 1])),
    dependencies: Object.fromEntries(open.map(({ ticket, on }) => [ticket, [Number(on)]])) }, base)
  assert(queue)
  return { holds: plan.holds.map(({ ticket, on }) => ticket + ' on ' + on), reasons: compared.holds.map(hold => hold.reason), queue }
}

const waiting = ['12 on 11', '13 on 11', '13 on owner', '14 on 15']

test('a suggested close is not a delivery, and only the read back close frees the next step', () => {
  const mention = tracker(confirmLanding(approved, history({ named: false })))
  assert.deepEqual([preview(mention.state).action, preview(mention.state).delivered], ['none', null])
  const landing = confirmLanding(approved, history()), site = tracker(landing)
  const before = { landing, closed: undefined, site, now: site.read() }
  assert.deepEqual([preview(site.state).action, preview(site.state).delivered], ['close', null])
  assert.deepEqual(order(before).holds, waiting)
  const closed = close(site), after = { ...before, closed, now: site.read() }
  assert.deepEqual([closed?.status, closed?.delivered, preview(site.state).delivered], ['Done', true, true])
  assert.deepEqual(order(after).holds, ['13 on owner', '14 on 15'])
})

test('each missing part holds the dependents, and a complete result frees only its own dependency', () => {
  const expected: Record<string, [string, string | undefined]> = {
    complete: ['landed', 'Done'],
    'a mention only': ['uncertain', undefined], 'another head': ['uncertain', undefined], 'another target': ['uncertain', undefined],
    'a pending sibling': ['landed', 'withheld'], 'a merged sibling without proof': ['landed', 'withheld'],
    'a proof copied from the mention': ['uncertain', 'Done'], 'a cancellation': ['landed', 'Done'], 'no readback': ['landed', 'uncertain'],
    'closed by another operation': ['landed', 'uncertain'],
    reopened: ['landed', 'Done'], 'open again with its old receipt': ['landed', 'Done'],
    'closed in a later generation with the old receipt': ['landed', 'Done'], 'closed again by hand, no receipt': ['landed', 'Done'],
    'only closed by hand, no receipt, work outstanding': ['landed', 'uncertain'],
  }
  for (const [name, change] of Object.entries(cases)) {
    const seen = observe(change), { holds, queue } = order(seen, delivered, [])
    assert.deepEqual([seen.landing.kind, seen.closed?.status], expected[name], name)
    assert.deepEqual(holds, name === 'complete' ? ['13 on owner', '14 on 15'] : waiting, name)
    assert.deepEqual([queue.needs(12), queue.needs(13), queue.needs(14)], name === 'complete' ? [[], [], [15]] : [[11], [11], [15]], name)
    assert.equal(queue.stops(13, ['src/other.ts'], 'code'), 'held in the queue', name)
  }
})

test('controls: a weaker rule frees a step too early', () => {
  const early = (accept: (seen: Seen) => boolean) => Object.keys(cases).filter(name =>
    name !== 'complete' && !order(observe(cases[name]), accept).holds.includes('12 on 11'))
  assert.deepEqual(early(delivered), [])
  // The mention alone is wrong in every case.
  assert.deepEqual(early(({ site }) => site.state.evidence.prs.some(pr => pr.state === 'merged')), Object.keys(cases).slice(1))
  // Each condition is the only one that holds its case.
  const alone = Object.keys(conditions).map(name => [name, early(all(Object.fromEntries(Object.entries(conditions).filter(([other]) => other !== name))))])
  assert.deepEqual(Object.fromEntries(alone), {
    landing: ['a proof copied from the mention'], delivery: ['a cancellation'], closed: ['open again with its old receipt'],
    generation: ['closed in a later generation with the old receipt'], receipt: ['closed again by hand, no receipt'],
  })
})

/** A real linked worktree of the writer. Only the process facts around it are simulated. */
function checkout(t: test.TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'landing-evidence-'))), day = 86_400_000
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const [repo, workRoot, trashRoot] = ['repo', 'jobs', 'trash'].map(name => join(root, name)), path = join(workRoot, '11')
  for (const folder of [repo, workRoot, trashRoot]) mkdirSync(folder)
  const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', ...args],
    { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { PATH: process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: '1' } }).trim()
  git(repo, 'init', '-q')
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'base')
  const head = git(repo, 'rev-parse', 'HEAD')
  git(repo, 'worktree', 'add', '-q', '--detach', path, head)
  const registration = git(path, 'rev-parse', '--absolute-git-dir'), { dev, ino } = statSync(path, { bigint: true })
  const receipt = { ownershipRef: 'checkout 11', attempt: 'run 11', outputReceipt: 'saved 11' }
  writeFileSync(join(registration, 'aiur-owner'), receipt.ownershipRef)
  const row: RecordView = { ...receipt, mode: 'managed', path, head, registration, identity: dev + ':' + ino, bytes: 1, endedAt: day, lastActive: day,
    stagedAt: null, ticket: 'closed', treeExited: false, holdsClear: true, safeLocation: true, outputsVerified: true, recovered: {}, durableHead: head }
  const view: Snapshot = { repo, workRoot, trashRoot, now: 30 * day, revision: 'c1', mode: 'report', records: [row] }
  return { row, inspect: () => cleanup({ ...receipt, revision: 'c1', mode: 'report' },
    { exclusive: visit => visit({ observe: () => view, begin: () => false, finish: () => {} }) }) }
}

test('a close by hand frees no step, and a delivery leaves the files with a writer whose process still runs', t => {
  const { row, inspect } = checkout(t), held = { kind: 'preserved', reason: 'protected' }
  const byHand = observe(cases['only closed by hand, no receipt, work outstanding'])
  // The close is read back first. Only then does a read find the old process.
  const late = observe({ after: s => { s.state.evidence.attempt = 'running' } })
  assert.deepEqual([byHand, late].map(({ now }) => [now?.evidence.closed, now?.evidence.attempt]), [[true, 'running'], [true, 'running']])
  // decide gives both the same answer, so a host must never use its delivered alone. Only the receipt of closeIfCurrent tells them apart.
  assert(byHand.now && late.now)
  assert.equal(preview(byHand.now).delivered, true)
  assert.deepEqual(preview(byHand.now), preview(late.now))
  assert.deepEqual([byHand, late].map(({ closed }) => closed?.status), ['uncertain', 'Done'])

  const waits = order(byHand), freed = order(late)
  assert.deepEqual([waits.holds, waits.reasons], [waiting, ['closed without landing evidence', 'closed without landing evidence', 'unverified']])
  assert.deepEqual(freed.holds, ['13 on owner', '14 on 15'])
  // 12 may now start on other files, but not on the files of 11.
  assert.deepEqual(inspect(), held)
  assert.deepEqual([freed.queue.needs(12), freed.queue.stops(12, ['src/other.ts'], 'code')], [[], undefined])
  assert.equal(freed.queue.stops(12, [file], 'code'), 'overlapping work')

  // Set by hand here: the process ends and a desk releases the claim. This frees the checkout and the files. It never frees a step.
  row.treeExited = true
  assert.equal(inspect().kind, 'proposed')
  assert.equal(order(late, delivered, []).queue.stops(12, [file], 'code'), undefined)
  assert.deepEqual(order(byHand, delivered, []).holds, waiting)
})
