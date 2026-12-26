// docs/spec/aiur.md · implementation/integration/ASSEMBLY.md · #9422 (design only)
import assert from 'node:assert/strict'
import test from 'node:test'

export const contract = {
  owner: 'Aiur',
  scope: 'Propose the dependency closure on one host. Return missing bindings, blocked roots and at most one candidate for Project Setup to revalidate.',
  assumptions: [
    'The release catalog maps each operation to one compatible binding on this host. Project Setup verifies each installed or native binding.',
    'A trusted revision binds project, lock, profile, dependency graph, owner declarations, effective settings and policy. A change invalidates the grant.',
    'BO-54 owns exact plan revalidation, approval retirement and verified receipts. Setup serializes effects and reconciles uncertainty before repeating the affected install.',
  ],
  invariants: [
    'Only the transitive requirements of explicitly selected, satisfiable roots enter the plan. Unselected add-ons cost no installs.',
    'A candidate requires current approval for missing bindings on this host and revision. Dependencies precede consumers. Retired plans and missing confirmed bindings require a fresh preview.',
    'An ambiguous install or broken dependency holds affected roots. Unrelated roots remain usable. No launch or grant follows from discovery.',
  ],
  progress: 'With stable inputs, explicit approval and one confirmed installation per request, each call removes one missing binding until no changes remain.',
  exclusions: [
    'Three illustrative operations stand for catalog entries. Real package provenance, default resolution, side effects, lockfile replay and parity across installers require separate consumer evidence.',
  ],
  tickets: { '#9422': 'Preview only the selected closure, apply approved missing bindings and reconcile interruption without starting workers.' },
} as const

const ops = ['checks', 'review', 'deck'] as const
type Op = typeof ops[number]
type Binding = 'present' | 'native' | 'installable' | 'broken' | 'denied' | 'uncertain' | 'incompatible'
type Facts = {
  host: 'local' | 'remote'
  revision: 0 | 1
  selected: readonly Op[]
  requires: Record<Op, readonly Op[]>
  binding: Record<Op, Binding>
}
type Approval = Pick<Facts, 'host' | 'revision' | 'selected'> & {
  additions: readonly Op[], state: 'current' | 'retired', confirmed: readonly Op[]
}
type Plan = { blocked: Op[], additions: Op[], next?: Op }

// An illustrative set of connections for one host.
const initial: Facts = {
  host: 'local', revision: 0, selected: ['review'],
  requires: { checks: [], review: ['checks'], deck: [] },
  binding: { checks: 'installable', review: 'installable', deck: 'installable' },
}
const grant: Approval = {
  host: 'local', revision: 0, selected: ['review'], additions: ['checks', 'review'], state: 'current', confirmed: [],
}
const observe = (f: Facts, delta: Partial<Facts['binding']>): Facts =>
  ({ ...f, binding: { ...f.binding, ...delta } })

export function decide(f: Facts, approved?: Approval): Plan {
  const plan: Plan = { blocked: [], additions: [] }
  // Stable catalog order breaks ties between independent operations.
  for (const root of ops.filter(k => f.selected.includes(k))) {
    const staged = new Set<Op>()
    function include(op: Op, path: Op[]): boolean {
      if (path.includes(op)) return false
      const b = f.binding[op]
      if (b !== 'installable' && b !== 'native' && b !== 'present') return false
      if (!ops.filter(k => f.requires[op].includes(k)).every(dep => include(dep, [...path, op]))) return false
      if (b === 'installable') staged.add(op)
      return true
    }
    if (include(root, [])) {
      for (const op of staged) if (!plan.additions.includes(op)) plan.additions.push(op)
    } else plan.blocked.push(root)
  }
  // Only a confirmed binding now known missing invalidates the approved diff.
  // Uncertain or broken bindings already block every root that uses them.
  if (approved?.state === 'current' && f.host === approved.host && f.revision === approved.revision &&
      !approved.confirmed.some(k => f.binding[k] === 'installable') &&
      ops.every(k => f.selected.includes(k) === approved.selected.includes(k)) &&
      plan.additions.length && plan.additions.every(k => approved.additions.includes(k))) {
    plan.next = plan.additions[0]
  }
  return plan
}

test('Aiur · preview, interrupted check install, reconciliation and empty replay', () => {
  assert.deepEqual(decide(initial), { blocked: [], additions: ['checks', 'review'] })
  assert.equal(decide(initial, grant).next, 'checks')
  const interrupted = observe(initial, { checks: 'uncertain' })
  assert.deepEqual(decide(interrupted, grant), { blocked: ['review'], additions: [] })
  const verified = observe(interrupted, { checks: 'present' })
  assert.deepEqual(decide(verified, grant), { blocked: [], additions: ['review'], next: 'review' })
  assert.deepEqual(decide(observe(verified, { review: 'present' }), grant), { blocked: [], additions: [] })
})

test('Aiur · no setup after a changed default, different host, changed selection or loss of a prior binding', () => {
  const native = observe(initial, { checks: 'native' })
  const onlyReview: Approval = { ...grant, additions: ['review'] }
  assert.equal(decide(native, onlyReview).next, 'review')
  for (const changed of [
    { ...native, revision: 1 as const },
    { ...native, host: 'remote' as const },
    { ...native, selected: ['review', 'deck'] as const },
    initial,
  ]) assert.equal(decide(changed, onlyReview).next, undefined)
})

test('Aiur · a broken optional device cannot block review or fetch a guessed replacement', () => {
  for (const deck of ['denied', 'broken', 'incompatible', 'uncertain'] as const) {
    const f = observe({ ...initial, selected: ['deck', 'review'] }, { deck })
    assert.deepEqual(decide(f), { blocked: ['deck'], additions: ['checks', 'review'] })
  }
})

test('Aiur · exhaustive closure, cycles and minimality across 32,768 catalog states', () => {
  let cases = 0
  // Independent relation: compute nonempty path reachability by matrix closure.
  const subset = (mask: number) => ops.filter((_, i) => mask & (1 << i))
  const links = (graph: number, a: number, b: number) => Boolean(graph & (1 << (3 * a + b)))
  for (let graph = 0; graph < 512; graph++) {
    const requires = { checks: subset(graph), review: subset(graph >> 3), deck: subset(graph >> 6) }
    const reach = ops.map((_, i) => ops.map((_, j) => links(graph, i, j)))
    for (let k = 0; k < 3; k++) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      reach[i][j] ||= reach[i][k] && reach[k][j]
    }
    for (let picks = 0; picks < 8; picks++) {
      const selected = subset(picks)
      const roots = ops.map((op, i) => selected.includes(op) && !ops.some((_, j) =>
        reach[i][j] && reach[j][j]))
      const blocked = selected.filter(op => !roots[ops.indexOf(op)])
      const required = ops.filter((_, j) => roots.some((ok, i) => ok && (i === j || reach[i][j])))
      for (let have = 0; have < 8; have++) {
        const installed = subset(have)
        const f: Facts = { ...initial, requires, selected, binding: { ...initial.binding } }
        for (const k of installed) f.binding[k] = 'present'
        const expected = required.filter(op => !installed.includes(op))
        const auth: Approval = { ...grant, selected, additions: expected }
        const { additions, next, blocked: held } = decide(f, auth)
        assert.deepEqual(held, blocked)
        assert.deepEqual(additions.toSorted(), expected.toSorted())
        assert.equal(next, additions[0])
        for (const a of additions) for (const b of additions) {
          if (reach[ops.indexOf(a)][ops.indexOf(b)]) assert.ok(additions.indexOf(b) < additions.indexOf(a))
        }
        cases++
      }
    }
  }
  assert.equal(cases, 512 * 8 * 8)
})

test('Aiur · negative control: selecting every catalog entry silently adds an unrequested device', () => {
  const check = (plan: typeof decide) =>
    assert.deepEqual(plan(initial).additions, ['checks', 'review'], 'Install only the requested closure')
  check(decide)
  const eager: typeof decide = f => decide({ ...f, selected: ops })
  assert.throws(() => check(eager), { code: 'ERR_ASSERTION', message: /requested closure/ })
})

test('Aiur · staged work from a blocked root cannot leak into the next plan', () => {
  const f: Facts = {
    ...initial, requires: { ...initial.requires, review: ['checks', 'deck'] },
    binding: { ...initial.binding, deck: 'denied' },
  }
  assert.deepEqual(decide(f, grant), { blocked: ['review'], additions: [] })
  const permitted = { ...f, selected: ['review', 'checks', 'checks'] as const }
  assert.deepEqual(decide(permitted), { blocked: ['review'], additions: ['checks'] })
})

test('Aiur · reordering independent selections cannot change a proposal or revive completed work', () => {
  const f = { ...initial, selected: ['deck', 'checks'] as const }
  const auth: Approval = { ...grant, selected: f.selected, additions: ['checks', 'deck'] }
  const reversed = { ...f, selected: ['checks', 'deck'] as const }
  assert.deepEqual(decide(f, auth), decide(reversed, auth))
  assert.equal(decide(f, auth).next, 'checks')
  assert.equal(decide(f, { ...auth, state: 'retired' }).next, undefined)
  assert.equal(decide(f, { ...auth, confirmed: ['checks'] }).next, undefined)
})

test('Aiur · uncertain evidence holds only the affected closure. Confirmed bindings let dependents proceed.', () => {
  const selected = ['review', 'deck'] as const
  const both: Approval = { ...grant, selected, additions: ops, confirmed: ['checks'] }
  const hold = observe({ ...initial, selected }, { checks: 'uncertain' })
  const check = (plan: typeof decide) => {
    assert.deepEqual(plan(hold, both), { blocked: ['review'], additions: ['deck'], next: 'deck' },
      'Unrelated approved device stays installable')
    assert.equal(plan(hold, { ...both, additions: ['checks', 'review'] }).next, undefined)
    for (const checks of ['present', 'native'] as const) {
      assert.deepEqual(plan(observe(hold, { checks }), both),
        { blocked: [], additions: ['review', 'deck'], next: 'review' })
    }
    const dependent = { ...hold, requires: { ...hold.requires, deck: ['checks'] as const } }
    assert.deepEqual(plan(dependent, both), { blocked: ['review', 'deck'], additions: [] })
  }
  check(decide)
  const globalHold: typeof decide = (f, auth) => {
    const plan = decide(f, auth)
    if (Object.values(f.binding).includes('uncertain')) delete plan.next
    return plan
  }
  assert.throws(() => check(globalHold), { code: 'ERR_ASSERTION', message: /Unrelated approved device/ })
})
