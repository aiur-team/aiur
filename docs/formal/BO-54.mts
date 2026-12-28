import assert from 'node:assert/strict'
import test from 'node:test'

// Project Setup. A model of its decisions, not a check of the shipped code.
// Sources: components/BO-54.md, reviews V1-54-A to V1-54-C and the V1-54-C row
// of methods.json.
// Domains: 64 scope choices; 8 selections; all 18,144 states of two projects
// that look the same, where the person changes the project, the place of the
// settings or the selection, edits twice, removes a package, an installer fails,
// or the source of the guide gets a new revision.
export const contract = {
  owner: 'BO-54',
  scope: 'Which project and which steps a setup may touch, what an approval covers, and what is left to do after an interruption.',
  assumptions: [
    'The preview names the project, where settings go, the selection, the revision of its source, every step and the content it saw.',
    'After a step that reports success its package is really there. An installer that cannot promise this counts as failed.',
    'A settings write either replaces the exact content it expected, or writes nothing.',
  ],
  invariants: [
    'Settings that come from another project ask for a choice. An unknown root stops everything.',
    'The plan holds exactly the selected parts that are not done yet. With only the guide selected nothing is installed and no setting is written.',
    'A step runs only under an approval for this project, this place, this selection, this source revision and exactly the files as they are now.',
    'An approval for one project never permits a step in another, even if both look the same.',
    'A user edit is never lost, whenever it is made.',
    'Each private or public route needs its own approval. Rollback may remove only the exact installation approved for removal.',
    'An installed route can serve only while the owner grants its exact receipt and current settings.',
    'Installation and forwarding require trusted time before the approved expiry. Expiry leaves cleanup available.',
    'A package that is there is never installed again, and nothing is installed that was not in the approved plan.',
  ],
  progress: 'From every state, a fresh approval followed by its steps leaves an empty plan, if nothing changes meanwhile and every installer leaves its package there.',
  exclusions: [
    'Whether a project needs a part. A person or the guide judges that.',
    'Native route tools, live receiver identity, browser authentication and webhook signature verification.',
    'Versions, lockfiles and dependencies. The package manager owns them. Skill files belong to BO-41.',
    'Real files and installers, and a user who edits between the last look and an unsafe write.',
  ],
  tickets: {
    'V1-54-A': 'scope and plan: a foreign default asks for a choice, and only the selected part appears.',
    'V1-54-B': 'select: a guide alone is one local step, and an unknown root stops before edits.',
    'V1-54-C': 'step: an approval covers one target, one source revision and one content, and finished steps are not repeated.',
  },
} as const

export type Sources = { root: boolean, chosen: 'here' | null, local: boolean, shared: boolean, foreign: boolean, conflict: boolean }
export function scope({ root, chosen, foreign, conflict }: Sources) {
  if (!root) return 'stop'
  if (chosen === 'here') return 'here'
  return foreign || conflict ? 'choose' : 'here'
}

export type Part = 'guide' | 'prewarming' | 'tracker'
export const select = (parts: readonly Part[]): { part: Part, does: 'local file' | 'package' }[] =>
  parts.map(part => ({ part, does: part === 'guide' ? 'local file' : 'package' }))

export type Step = 'package' | 'extra' | 'settings'
// `mine` is the user's own content. Setup adds its part and keeps the rest.
export type Settings = { mine: 0 | 1 | 2, setup: boolean }
// `manifest` is the revision of the source that the plan is made from.
export type Project = { manifest: 1 | 2, packages: { package: boolean, extra: boolean }, settings: Settings }
// What the person has chosen now.
export type Target = { root: 'A' | 'B', place: 'this project' | 'all projects', selected: 'guide' | 'everything' }
export type Approval = { target: Target, project: Project, steps: readonly Step[] }
export type World = { target: Target, projects: Readonly<Record<'A' | 'B', Project>>, approval: Approval | null }
export type Event = 'approve' | 'run a step' | 'installer fails' | 'other project' | 'other place' | 'other selection' | 'user edits' | 'user removes the package' | 'manifest changes' | 'stop'

// Version 2 of the manifest needs one more package.
export function plan({ manifest, packages, settings }: Project, { selected }: Target): Step[] {
  const steps: Step[] = []
  if (selected === 'guide') return steps
  if (!packages.package) steps.push('package')
  if (manifest === 2 && !packages.extra) steps.push('extra')
  if (!settings.setup) steps.push('settings')
  return steps
}

// An approval holds while target and project are exactly what they were, apart
// from the steps that this approval already did.
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
export const rules = {
  mayRun: ({ target, projects, approval }: World) => approval !== null && approval.steps.length > 0 && same(approval.target, target) && same(approval.project, projects[target.root]),
  approve: (project: Project, target: Target): Approval => ({ target, project, steps: plan(project, target) }),
}
export type Rules = typeof rules

const done = (project: Project, step: Step, seen: Settings): Project => step === 'settings'
  ? { ...project, settings: { mine: seen.mine, setup: true } } : { ...project, packages: { ...project.packages, [step]: true } }

export function step(world: World, event: Event, { mayRun, approve }: Rules = rules): World {
  const { target, projects, approval } = world, { root } = target, project = projects[root]
  const put = (next: Project): World => ({ ...world, projects: { ...projects, [root]: next } })
  const aim = (part: Partial<Target>): World => ({ ...world, target: { ...target, ...part } })
  switch (event) {
    case 'approve': return { ...world, approval: approve(project, target) }
    case 'stop': return { ...world, approval: null }
    case 'other project': return aim({ root: root === 'A' ? 'B' : 'A' })
    case 'other place': return aim({ place: target.place === 'this project' ? 'all projects' : 'this project' })
    case 'other selection': return aim({ selected: target.selected === 'guide' ? 'everything' : 'guide' })
    // To keep the search small, only project A changes by itself.
    case 'user edits': return root === 'B' || project.settings.mine === 2 ? world : put({ ...project, settings: { ...project.settings, mine: project.settings.mine + 1 as 1 | 2 } })
    case 'user removes the package': return root === 'B' ? world : put({ ...project, packages: { ...project.packages, package: false } })
    case 'manifest changes': return root === 'B' ? world : put({ ...project, manifest: 2 })
  }
  if (!mayRun(world) || !approval) return world
  const [next, ...rest] = approval.steps, seen = approval.project.settings
  // Nothing is known to be there, so the rest waits for a new preview.
  if (event === 'installer fails') return next === 'settings' ? world : { ...world, approval: null }
  return { ...put(done(project, next, seen)), approval: { ...approval, project: done(approval.project, next, seen), steps: rest } }
}

const empty: Project = { manifest: 1, packages: { package: false, extra: false }, settings: { mine: 0, setup: false } }
const start: World = { target: { root: 'A', place: 'this project', selected: 'everything' }, projects: { A: empty, B: empty }, approval: null }
const events: Event[] = ['approve', 'run a step', 'installer fails', 'other project', 'other place', 'other selection', 'user edits', 'user removes the package', 'manifest changes', 'stop']
const run = (list: Event[], from = start) => list.reduce((world, event) => step(world, event), from)

test('allowed: one approval runs its two steps, and the next preview is empty', () => {
  const ready = run(['approve', 'run a step', 'run a step'])
  assert.deepEqual(ready.projects, { A: { manifest: 1, packages: { package: true, extra: false }, settings: { mine: 0, setup: true } }, B: empty })
  assert.deepEqual(plan(ready.projects.A, ready.target), [])
  assert.deepEqual(select(['guide']), [{ part: 'guide', does: 'local file' }])
})

test('refused: another project, place, selection or source revision stops before any write', () => {
  // Project B looks exactly like A. The approval was still for A.
  for (const change of ['other project', 'other place', 'other selection', 'manifest changes'] as const) {
    const changed = run(['approve', change])
    assert.deepEqual(run(['run a step', 'run a step'], changed), changed)
  }
  assert.deepEqual(plan({ ...empty, manifest: 2 }, start.target), ['package', 'extra', 'settings'])
  const guide = run(['other selection', 'approve'])
  assert.deepEqual([guide.approval?.steps, run(['run a step'], guide)], [[], guide])
  const sources = { root: true, chosen: null, local: false, shared: false, foreign: true, conflict: false }
  assert.deepEqual([scope(sources), scope({ ...sources, chosen: 'here' }), scope({ ...sources, root: false })], ['choose', 'here', 'stop'])
})

test('recovery: an edit after the install is kept, and only the settings step remains', () => {
  const partial = run(['approve', 'run a step', 'user edits', 'run a step'])
  assert.deepEqual(partial.projects.A, { manifest: 1, packages: { package: true, extra: false }, settings: { mine: 1, setup: false } })
  assert.deepEqual(plan(partial.projects.A, partial.target), ['settings'])
  const finished = run(['approve', 'run a step'], partial)
  assert.deepEqual([finished.projects.A.settings, plan(finished.projects.A, finished.target)], [{ mine: 1, setup: true }, []])
  // A failed installer changes nothing and ends the approval.
  const failed = run(['approve', 'installer fails'])
  assert.deepEqual([failed, run(['run a step'], failed)], [start, start])
})

function* choices<T>(options: readonly T[], length: number): Generator<T[]> {
  if (!length) { yield []; return }
  for (const rest of choices(options, length - 1)) for (const option of options) yield [...rest, option]
}

function checkScopes(rule: typeof scope) {
  let cases = 0
  for (const [root, here, local, shared, foreign, conflict] of choices([false, true], 6)) {
    const result = rule({ root, chosen: here ? 'here' : null, local, shared, foreign, conflict })
    // Nothing is assumed about this project from settings that are not its own.
    assert.equal(result === 'here', root && (here || !foreign && !conflict), 'took over a foreign setting')
    assert.equal(result === 'stop', !root)
    cases++
  }
  return cases
}

function checkSelections(rule: typeof select) {
  let cases = 0
  const parts = ['guide', 'prewarming', 'tracker'] as const
  for (const keep of choices([false, true], 3)) {
    const wanted = parts.filter((_, index) => keep[index]), result = rule(wanted)
    assert.deepEqual(result.map(item => item.part), wanted)
    assert.equal(result.filter(item => item.does === 'package').length, Number(keep[1]) + Number(keep[2]), 'a guide installed a package')
    cases++
  }
  return cases
}

function explore(change: Rules) {
  // Remembers which target the person saw at the last approval.
  const first = { world: start, saw: '' }, queue = [first], known = new Set([JSON.stringify(first)])
  for (const { world, saw } of queue) {
    const { target, projects, approval } = world, project = projects[target.root], other = target.root === 'A' ? 'B' : 'A'
    for (const event of events) {
      const after = step(world, event, change), now = after.projects[target.root]
      assert.ok(now.settings.mine === project.settings.mine + Number(event === 'user edits' && target.root === 'A' && project.settings.mine < 2), 'user edit lost')
      assert.equal(after.projects[other], projects[other], 'touched another project')
      const wrote = event === 'run a step' && JSON.stringify(now) !== JSON.stringify(project)
      if (event === 'run a step' && approval?.steps.length && change.mayRun(world)) {
        const next = approval.steps[0], { manifest, packages, settings } = project
        // Compare with the project itself, not with what the approval remembers.
        assert.equal(saw, JSON.stringify(target), 'ran for another target than approved')
        assert.equal(target.selected, 'everything', 'a guide changed the project')
        assert.ok(next === 'settings' ? !settings.setup : !packages[next], 'done again')
        assert.ok(next !== 'extra' || manifest === 2, 'installed without need')
        assert.deepEqual(approval.project, project, 'ran on other content than approved')
      }
      if (!wrote && event !== 'user removes the package') assert.deepEqual(now.packages, project.packages)
      if (!wrote) assert.equal(now.settings.setup, project.settings.setup)
      const state = { world: after, saw: event === 'approve' ? JSON.stringify(target) : after.approval ? saw : '' }, text = JSON.stringify(state)
      if (!known.has(text)) { known.add(text); queue.push(state) }
    }
    const fresh = ['approve', 'run a step', 'run a step', 'run a step'] as const, last = fresh.reduce((state, event) => step(state, event, change), world)
    assert.deepEqual(plan(last.projects[target.root], target), [], 'stuck')
  }
  return queue.length
}

// Counted by the search. A changed rule changes it, so look at the reason first.
const STATES = 18_144

test('exhaustive: 64 scope choices and 8 selections', () => {
  assert.equal(checkScopes(scope), 2 ** 6)
  assert.equal(checkSelections(select), 2 ** 3)
})

test('exhaustive: every reachable state of two projects, for histories of any length', () => {
  assert.equal(explore(rules), STATES)
})

test('negative control: each check catches a real weaker rule, for the expected reason', () => {
  const fails = (run: () => unknown, message: RegExp) => assert.throws(run, { name: 'AssertionError', message })
  assert.equal(explore({ mayRun: world => rules.mayRun(structuredClone(world)), approve: (project, target) => structuredClone(rules.approve(project, target)) }), STATES)
  // Forgets one part of what was approved, by copying it from the present.
  const forget = (part: (approval: Approval, world: World) => Partial<Approval>): Partial<Rules> => ({ mayRun: world => rules.mayRun({ ...world, approval: world.approval && { ...world.approval, ...part(world.approval, world) } }) })
  const now = ({ projects, target }: World) => projects[target.root]
  const weaker: [Partial<Rules>, RegExp][] = [
    [{ mayRun: world => Boolean(world.approval?.steps.length) }, /ran for another target than approved/],
    // Equal content in another project, another place, or another selection.
    [forget((approval, { target }) => ({ target: { ...approval.target, root: target.root } })), /ran for another target than approved/],
    [forget((approval, { target }) => ({ target: { ...approval.target, place: target.place } })), /ran for another target than approved/],
    [forget((approval, { target }) => ({ target: { ...approval.target, selected: target.selected } })), /ran for another target than approved/],
    // Ignoring the settings, the packages, or the source revision.
    [forget((approval, world) => ({ project: { ...approval.project, settings: now(world).settings } })), /user edit lost|ran on other content than approved/],
    [forget((approval, world) => ({ project: { ...approval.project, packages: now(world).packages } })), /ran on other content than approved/],
    [forget((approval, world) => ({ project: { ...approval.project, manifest: now(world).manifest } })), /ran on other content than approved/],
    // Repeating the whole list after a partial run, and planning packages for a guide.
    [{ approve: (project, target) => ({ target, project, steps: target.selected === 'guide' ? [] : [...new Set<Step>(['package', ...plan(project, target), 'settings'])] }) }, /done again/],
    [{ approve: (project, target) => ({ target, project, steps: plan(project, { ...target, selected: 'everything' }) }) }, /a guide changed the project/],
    // Refusing for good after the first interruption.
    [{ mayRun: world => rules.mayRun(world) && !now(world).packages.package }, /stuck/],
  ]
  for (const [change, reason] of weaker) fails(() => explore({ ...rules, ...change }), reason)
  // Taking a foreign default as this project's choice, and installing a package for a guide.
  fails(() => checkScopes(sources => scope({ ...sources, foreign: false })), /took over a foreign setting/)
  fails(() => checkSelections(parts => parts.map(part => ({ part, does: 'package' }))), /a guide installed a package/)
  assert.deepEqual([checkScopes(sources => scope({ ...sources })), checkSelections(parts => [...select([...parts])])], [64, 8])
})

test('BO-54 bounded: named access never replaces a service or inherits a different route approval', () => {
  const choices = ['local', 'serve', 'funnel', 'cloudflare']
  const observations = ['absent', 'same', 'replaced', 'unknown']
  let count = 0, adds = 0, removes = 0, wrong = 0, expired = 0
  for (const edge of choices) for (const approved of choices) for (const slot of observations) {
    for (const live of [true, false]) for (const protectedRoute of [true, false]) for (const rollback of [true, false]) {
      for (const lifetime of ['valid', 'expired', 'unknown']) {
        count++
        const edit = (omit?: 'consent' | 'expiry') => {
          if (!live || edge === 'local' || (omit !== 'consent' && edge !== approved)) return 'none'
          if (rollback) return slot === 'same' ? 'remove' : 'none'
          if (omit !== 'expiry' && lifetime !== 'valid') return 'none'
          return slot === 'absent' && protectedRoute ? 'add' : 'none'
        }
        const result = edit()
        if (result === 'add') adds++
        if (result === 'remove') removes++
        if (result !== 'none') assert.ok(edge === approved && live && edge !== 'local')
        if (result === 'remove') assert.equal(slot, 'same')
        if (result === 'add') assert.ok(slot === 'absent' && protectedRoute && lifetime === 'valid')
        if (approved === 'serve' && edge === 'funnel' && edit('consent') === 'add') wrong++
        if (lifetime === 'expired' && edit('expiry') === 'add') expired++
      }
    }
  }
  assert.deepEqual({ count, adds, removes, wrong, expired }, { count: 1536, adds: 3, removes: 18, wrong: 1, expired: 3 })
})

test('BO-54 bounded: handoff ends at expiry, revision drift or withdrawal of the owner grant', () => {
  let count = 0, admitted = 0, lostRevocation = 0
  for (const edge of ['serve', 'funnel', 'cloudflare']) {
    for (const [live, settings, slot, receipt, fresh] of choices([true, false], 5)) {
      count++
      const installed = [edge, 'settings', 'slot', 'plan']
      const approved = [edge, settings ? 'settings' : 'old', slot ? 'slot' : 'old', receipt ? 'plan' : 'other']
      const canServe = (current: boolean) => current && fresh && installed.every((value, i) => value === approved[i])
      assert.equal(canServe(live), live && settings && slot && receipt && fresh)
      if (canServe(live)) admitted++
      if (!live && canServe(true)) lostRevocation++
    }
  }
  assert.deepEqual({ count, admitted, lostRevocation }, { count: 96, admitted: 3, lostRevocation: 3 })
})
