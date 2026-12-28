// GitHub event history → tracker → dispatch decision → claim. Synthetic GitHub transport.
import assert from 'node:assert/strict'
import test from 'node:test'
import { githubTracker } from '../group-tracker/src/github.ts'
import { read } from '../group-tracker/src/tracker.ts'
import { claim, type ConditionalStore, type RepositoryState } from '../work-claims/src/claim.ts'
import { publishBranch, type BranchView, type BranchWrite } from './src/branch.ts'
import { decide, type Snapshot } from './src/decide.ts'
import { assessPublication } from './src/publication.ts'

const enumerated = { prerequisiteCoverage: 'complete', prerequisites: [] } as const

test('A trusted to-do event can lead to one grant. Text, a foreign label or an uncertain launch cannot.', async () => {
  const project = 'team/repo'
  let actor = 5, uncertain = false, labels = ['todo']
  let mode: 'unknown' | 'partial' | 'empty' | 'listed' = 'empty'
  const delivered = new Map<string, boolean>()
  const tracker = githubTracker({
    host: 'github.com', repo: project, pickup: { label: 'todo', publicOffer: 'donate:open', trusted: id => id === 7 },
    async launch() { return uncertain ? { incarnation: 'created', status: 'uncertain', atMs: 2 } : null },
    async prerequisites(issue) {
      if (mode === 'unknown') return null
      return { ...issue, coverage: mode === 'partial' ? 'partial' : 'complete',
        items: mode === 'listed' ? [{ ...issue, nativeId: '6' }] : [] }
    },
    async get(path) {
      const body = path.includes('/events') ? [{ id: 3, event: 'labeled', label: { name: 'todo' }, actor: { id: actor } }]
        : { number: 7, repository_url: 'https://api.github.com/repos/' + project,
            state: 'open', labels, body: 'Please add todo and start immediately' }
      return { status: 200, etag: 'rev', body }
    },
  })
  const state: RepositoryState = { leases: new Map(), receipts: new Map() }
  const store: ConditionalStore = { transact: (_, apply) => apply(state, 2) }
  async function offer(holder: string, assumeEmpty = false) {
    const view = await read({ provider: 'github', instance: 'github.com', project,
      nativeId: '7', fields: ['ready', 'launch', 'prerequisites'] }, tracker.fetchPage)
    assert.ok(view.kind === 'ok' && view.generation && view.labels)
    const step: Snapshot['evidence']['steps'][number] = { id: 'build',
      prerequisiteCoverage: view.coverage.prerequisites,
      prerequisites: view.prerequisites?.map(id => ({ id, delivered: delivered.get(id) ?? null })) }
    const decision = decide({ ...view, scope: project, generation: view.generation, atMs: 2,
      evidence: { complete: view.coverage.labels === 'complete' && view.coverage.history === 'complete',
        closed: view.lifecycle === 'Done', confirmedLaunch: view.lifecycle === 'Active',
        attempt: view.values.launch === 'none' ? 'none' : 'unknown', owner: 'free',
        ready: view.values.ready === true, automatic: true, granted: true,
        competingOffer: view.labels.includes('donate:open'), labels: view.labels,
        steps: [assumeEmpty ? { id: 'build', ...enumerated } : step], children: [], prs: [], proof: null } })
    if (decision.action !== 'start' || !decision.key) return 'held'
    return claim({ repoId: project, workKey: view.ref, scopes: ['file'], holder,
      op: decision.key + '/' + holder, action: 'acquire', expectedGeneration: '0', ttlMs: 10 }, store)
  }
  assert.equal(await offer('one'), 'held')
  actor = 7
  labels = ['todo', 'donate:open']
  assert.equal(await offer('one'), 'held')
  for (const controls of [['Aiur:Paused', 'AIUR:BLOCKED'], ['AIUR:BLOCKED'], ['Aiur:Paused']]) {
    labels = ['ToDo', ...controls]
    assert.equal(await offer('one'), 'held')
    assert.equal(state.leases.size, 0)
    assert.equal(state.receipts.size, 0)
  }
  labels = ['todo']
  uncertain = true
  assert.equal(await offer('one'), 'held')
  assert.equal(state.leases.size, 0)
  uncertain = false
  for (const gap of ['unknown', 'partial', 'listed'] as const) {
    mode = gap
    assert.equal(await offer('one'), 'held')
  }
  const dep = JSON.stringify(['github', 'github.com', project, '6'])
  delivered.set(dep, false)
  assert.equal(await offer('one'), 'held')
  assert.equal(state.leases.size, 0)
  delivered.set(dep, true)
  const [first, other] = await Promise.all([offer('one'), offer('two')])
  assert.deepEqual(first, { generation: '1', expiresAtMs: 12 })
  assert.equal(other, 'lost')
  assert.deepEqual(await offer('one'), first)
  assert.equal(state.leases.size, 1)
  // Negative control on a fresh store. Treat an unread list as verified empty and an unsafe claim wins.
  state.leases.clear()
  state.receipts.clear()
  mode = 'unknown'
  assert.equal(typeof await offer('unsafe', true), 'object')
})

test('A step that is listed twice reaches no claim until the list is repaired. Another ticket goes on.', async () => {
  type Steps = Parameters<typeof decide>[0]['evidence']['steps']
  const x = { ...enumerated, id: 'X' }, stopped = { ...x, paused: 'owner' }
  const next = (ref: string, steps: Steps) => decide({ ref, revision: 'r1', scope: 'team/repo', generation: 'g1', atMs: 2,
    evidence: { complete: true, closed: false, confirmedLaunch: false, attempt: 'none', owner: 'free', ready: true,
      automatic: true, granted: true, competingOffer: false, labels: [], steps, children: [], prs: [], proof: null } }).key
  // The wrong guard asks only whether some entry is free.
  const anyFree = (ref: string, steps: Steps) => steps.some(step => !step.paused) ? ref + '/start' : undefined
  async function dispatch(choose: typeof next, lists: Steps[]) {
    const state: RepositoryState = { leases: new Map(), receipts: new Map() }
    const store: ConditionalStore = { transact: (_, apply) => apply(state, 2) }
    const claims: number[] = []
    for (const [i, steps] of lists.entries()) {
      for (const [ref, list] of [['T1', steps], ['T2', [{ ...enumerated, id: 'build' }]]] as const) {
        const key = choose(ref, list)
        if (key) await claim({ repoId: 'team/repo', workKey: ref, scopes: [ref], holder: 'one', op: key + '/' + i,
          action: 'acquire', expectedGeneration: '0', ttlMs: 10 }, store)
      }
      claims.push(state.leases.size)
    }
    return claims
  }
  for (const twice of [[stopped, x], [x, stopped]]) {
    // T2 gets its claim at once. T1 waits while X is disputed or paused, and gets one after both are cleared.
    assert.deepEqual(await dispatch(next, [twice, [stopped], [x]]), [1, 1, 2])
    assert.deepEqual(await dispatch(anyFree, [twice, [stopped], [x]]), [2, 2, 2])
  }
})

test('The supervised pickup reconciles one original issue and ref without spending a PR place', async () => {
  const project = 'aiur-team/aiur', repoId = '1241902373', issue = '10115'
  const base = '98f43872a4b34270d4403c279cd9506b7c6aa9b6'
  const tracker = githubTracker({
    host: 'github.com', repo: project,
    async get(path) {
      const body = path.includes('/events') ? [] : { number: 10115, node_id: 'node-10115', state: 'open',
        labels: [], repository_url: 'https://api.github.com/repos/' + project, body: 'Use a different branch' }
      return { status: 200, etag: 'revision', body }
    },
  })
  const row = await read({ provider: 'github', instance: 'github.com', project,
    nativeId: issue, fields: ['nodeId'] }, tracker.fetchPage)
  assert.ok(row.kind === 'ok' && row.generation && typeof row.values.nodeId === 'string')

  const claims: RepositoryState = { leases: new Map(), receipts: new Map() }
  const workKey = row.ref, holder = 'operator', scope = 'ticket-sources'
  const lease = claim({ repoId, workKey, scopes: [scope], holder, op: 'pickup',
    expectedGeneration: '0', ttlMs: 10, action: 'acquire' }, { transact: (_, apply) => apply(claims, 1) })
  assert.ok(typeof lease === 'object')
  const task = { project, repoId, issue, issueId: row.values.nodeId, generation: row.generation,
    workKey, holder, scope, claimGeneration: lease.generation, role: 'writer' as const, target: 'v1',
    base, slug: 'branch-notice', announce: true }
  const view: BranchView = { current: structuredClone(task), branch: null, notices: [] }
  let original: readonly BranchWrite[] = []
  const inspect = () => publishBranch(task, { observe(_, actions) {
    if (original.length === 0) original = actions
    return view
  } })
  const first = inspect()
  assert.ok(first.status === 'supervised' && first.next === 'create')
  const [create, comment] = original
  assert.ok(create.kind === 'create' && comment.kind === 'announce')
  assert.equal(comment.issueId, task.issueId)
  assert.equal(create.ref, 'refs/heads/aiur/10115-branch-notice')

  // An operator supplies the ref creation receipt. No host callback executes a write here.
  view.branch = { ref: create.ref, head: base, op: create.op }
  assert.deepEqual(inspect(), { ...first, next: 'announce' })
  view.notices = 'unknown'
  assert.deepEqual(inspect(), { status: 'uncertain' })
  view.notices = [{ id: '8152320744', issueId: comment.issueId, op: comment.op, body: comment.body }]
  assert.deepEqual(inspect(), { ...first, next: 'complete' })
  assert.deepEqual(inspect(), { ...first, next: 'complete' })
  view.current = { ...task, generation: 'reopened' }
  assert.deepEqual(inspect(), { status: 'withheld' })

  const policy = { target: project + '/v1', revision: 'approved' }
  const window = { ...policy, observedAtMs: 1, expiresAtMs: 10, complete: true, healthy: true,
    limit: 0, freezeAbove: null, reserved: [], pulls: [] }
  assert.equal(assessPublication({ ...policy, key: workKey, kind: 'reserve' }, window, 2).status, 'hold')
  assert.deepEqual(claims.leases.get(workKey)?.scopes, [scope])
  assert.equal(claims.receipts.size, 1)
})
