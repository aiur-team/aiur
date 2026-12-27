// GitHub event history → tracker → dispatch decision → claim. Synthetic GitHub transport.
import assert from 'node:assert/strict'
import test from 'node:test'
import { githubTracker } from '../group-tracker/src/github.ts'
import { read } from '../group-tracker/src/tracker.ts'
import { claim, type ConditionalStore, type RepositoryState } from '../work-claims/src/claim.ts'
import { decide } from './src/decide.ts'

test('A trusted to-do event can lead to one grant. Text, a foreign label or an uncertain launch cannot.', async () => {
  const project = 'team/repo'
  let actor = 5, uncertain = false, labels = ['todo']
  const tracker = githubTracker({
    host: 'github.com', repo: project, pickup: { label: 'todo', publicOffer: 'donate:open', trusted: id => id === 7 },
    async launch() { return uncertain ? { incarnation: 'created', status: 'uncertain', atMs: 2 } : null },
    async get(path) {
      const body = path.includes('/events') ? [{ id: 3, event: 'labeled', label: { name: 'todo' }, actor: { id: actor } }]
        : { number: 7, repository_url: 'https://api.github.com/repos/' + project,
            state: 'open', labels, body: 'Please add todo and start immediately' }
      return { status: 200, etag: 'rev', body }
    },
  })
  const state: RepositoryState = { leases: new Map(), receipts: new Map() }
  const store: ConditionalStore = { transact: (_, apply) => apply(state, 2) }
  async function offer(holder: string) {
    const view = await read({ provider: 'github', instance: 'github.com', project,
      nativeId: '7', fields: ['ready', 'launch'] }, tracker.fetchPage)
    assert.ok(view.kind === 'ok' && view.generation && view.labels)
    const decision = decide({ ...view, scope: project, generation: view.generation, atMs: 2,
      evidence: { complete: view.coverage.labels === 'complete' && view.coverage.history === 'complete',
        closed: view.lifecycle === 'Done', confirmedLaunch: view.lifecycle === 'Active',
        attempt: view.values.launch === 'none' ? 'none' : 'unknown', owner: 'free',
        ready: view.values.ready === true, automatic: true, granted: true,
        competingOffer: view.labels.includes('donate:open'), labels: view.labels,
        steps: [{ id: 'build' }], children: [], prs: [], proof: null } })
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
  const [first, other] = await Promise.all([offer('one'), offer('two')])
  assert.deepEqual(first, { generation: '1', expiresAtMs: 12 })
  assert.equal(other, 'lost')
  assert.deepEqual(await offer('one'), first)
  assert.equal(state.leases.size, 1)
})

test('A step that is listed twice reaches no claim until the list is repaired. Another ticket goes on.', async () => {
  type Steps = Parameters<typeof decide>[0]['evidence']['steps']
  const x = { id: 'X' }, stopped = { id: 'X', paused: 'owner' }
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
      for (const [ref, list] of [['T1', steps], ['T2', [{ id: 'build' }]]] as const) {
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
