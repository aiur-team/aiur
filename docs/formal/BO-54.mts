import assert from 'node:assert/strict'
import test from 'node:test'

// Project Setup. A model of its decisions, not a check of the shipped code.
// Sources: components/BO-54.md, reviews V1-54-A to V1-54-C and the V1-54-C row
// of methods.json.
// Domains: 64 scope choices; 8 selections; every reachable state of one project
// where a package, an extra package and one settings file are set up while the
// user edits twice, removes a package, or the manifest changes.
export const contract = {
  owner: 'BO-54',
  scope: 'Which project and which steps a setup may touch, what an approval covers, and what is left to do after an interruption.',
  assumptions: [
    'The preview names every step, the content it saw, and the manifest it came from.',
    'Installers report whether a package is really there afterwards.',
    'A settings write either replaces the exact content it expected, or writes nothing.',
  ],
  invariants: [
    'Settings that come from another project ask for a choice. An unknown root stops everything.',
    'The plan holds exactly the selected parts that are not done yet. A guide alone installs no package.',
    'A step runs only under an approval for this manifest and for exactly the files as they are now.',
    'A user edit is never lost, whenever it is made.',
    'A package that is there is never installed again, and nothing is installed that was not in the approved plan.',
  ],
  progress: 'From every state, a fresh approval followed by its steps leaves an empty plan, if nothing changes meanwhile.',
  exclusions: [
    'Whether a project needs a part. A person or the guide judges that.',
    'Versions, lockfiles and dependencies. The package manager owns them. Skill files belong to BO-41.',
    'Real files and installers, and a user who edits between the last look and an unsafe write.',
  ],
  tickets: {
    'V1-54-A': 'scope and plan: a foreign default asks for a choice, and only the selected part appears.',
    'V1-54-B': 'select: a guide alone is one local step, and an unknown root stops before edits.',
    'V1-54-C': 'step: approval covers one manifest and one content, and finished steps are not repeated.',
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
export type Project = { manifest: 1 | 2, packages: { package: boolean, extra: boolean }, settings: Settings }
export type Approval = { project: Project, steps: readonly Step[] }
export type World = { project: Project, approval: Approval | null }
export type Event = 'approve' | 'run a step' | 'user edits' | 'user removes the package' | 'manifest changes' | 'stop'

// Version 2 of the manifest needs one more package.
export function plan({ manifest, packages, settings }: Project): Step[] {
  const steps: Step[] = []
  if (!packages.package) steps.push('package')
  if (manifest === 2 && !packages.extra) steps.push('extra')
  if (!settings.setup) steps.push('settings')
  return steps
}

// An approval holds while the project is exactly what it was, apart from the
// steps that this approval already did.
export const rules = {
  mayRun: ({ project, approval }: World) => approval !== null && approval.steps.length > 0 && JSON.stringify(approval.project) === JSON.stringify(project),
  approve: (project: Project): Approval => ({ project, steps: plan(project) }),
}
export type Rules = typeof rules

const done = (project: Project, step: Step, seen: Settings): Project => step === 'settings'
  ? { ...project, settings: { mine: seen.mine, setup: true } } : { ...project, packages: { ...project.packages, [step]: true } }

export function step(world: World, event: Event, { mayRun, approve }: Rules = rules): World {
  const { project, approval } = world
  if (event === 'approve') return { project, approval: approve(project) }
  if (event === 'stop') return { project, approval: null }
  if (event === 'user edits') return project.settings.mine === 2 ? world : { ...world, project: { ...project, settings: { ...project.settings, mine: project.settings.mine + 1 as 1 | 2 } } }
  if (event === 'user removes the package') return { ...world, project: { ...project, packages: { ...project.packages, package: false } } }
  if (event === 'manifest changes') return { ...world, project: { ...project, manifest: 2 } }
  if (!mayRun(world) || !approval) return world
  const [next, ...rest] = approval.steps, after = done(project, next, approval.project.settings)
  return { project: after, approval: { project: done(approval.project, next, approval.project.settings), steps: rest } }
}

const start: World = { project: { manifest: 1, packages: { package: false, extra: false }, settings: { mine: 0, setup: false } }, approval: null }
const events: Event[] = ['approve', 'run a step', 'user edits', 'user removes the package', 'manifest changes', 'stop']
const run = (list: Event[], from = start) => list.reduce((world, event) => step(world, event), from)

test('allowed: one approval runs its two steps, and the next preview is empty', () => {
  const ready = run(['approve', 'run a step', 'run a step'])
  assert.deepEqual(ready.project, { manifest: 1, packages: { package: true, extra: false }, settings: { mine: 0, setup: true } })
  assert.deepEqual(plan(ready.project), [])
  assert.deepEqual(select(['guide']), [{ part: 'guide', does: 'local file' }])
})

test('refused: a changed manifest or a foreign default stops before any write', () => {
  const approved = run(['approve', 'manifest changes'])
  assert.deepEqual(run(['run a step', 'run a step'], approved), approved)
  assert.deepEqual(plan(approved.project), ['package', 'extra', 'settings'])
  const sources = { root: true, chosen: null, local: false, shared: false, foreign: true, conflict: false }
  assert.deepEqual([scope(sources), scope({ ...sources, chosen: 'here' }), scope({ ...sources, root: false })], ['choose', 'here', 'stop'])
})

test('recovery: an edit after the install is kept, and only the settings step remains', () => {
  const partial = run(['approve', 'run a step', 'user edits', 'run a step'])
  assert.deepEqual(partial.project, { manifest: 1, packages: { package: true, extra: false }, settings: { mine: 1, setup: false } })
  assert.deepEqual(plan(partial.project), ['settings'])
  const finished = run(['approve', 'run a step'], partial)
  assert.deepEqual([finished.project.settings, plan(finished.project)], [{ mine: 1, setup: true }, []])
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
    assert.equal(result === 'here', root && (here || !foreign && !conflict))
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
    assert.equal(result.filter(item => item.does === 'package').length, Number(keep[1]) + Number(keep[2]))
    cases++
  }
  return cases
}

function explore(change: Rules) {
  const queue = [start], known = new Set([JSON.stringify(start)])
  for (const world of queue) {
    for (const event of events) {
      const after = step(world, event, change), text = JSON.stringify(after), { project, approval } = world
      assert.ok(after.project.settings.mine === project.settings.mine + Number(event === 'user edits' && project.settings.mine < 2), 'user edit lost')
      if (event === 'run a step' && approval?.steps.length && change.mayRun(world)) {
        const next = approval.steps[0], { manifest, packages, settings } = project
        // Compare with the project itself, not with what the approval remembers.
        assert.ok(next === 'settings' ? !settings.setup : !packages[next], 'done again')
        assert.ok(next !== 'extra' || manifest === 2, 'installed without need')
        assert.deepEqual(approval.project, project, 'ran on other content than approved')
      }
      if (event !== 'run a step' && event !== 'user removes the package') assert.deepEqual(after.project.packages, project.packages)
      if (event !== 'run a step') assert.equal(after.project.settings.setup, project.settings.setup)
      if (!known.has(text)) { known.add(text); queue.push(after) }
    }
    const fresh = ['approve', 'run a step', 'run a step', 'run a step'] as const
    assert.deepEqual(plan(fresh.reduce((state, event) => step(state, event, change), world).project), [], 'stuck')
  }
  return queue.length
}

// Counted by the search. A changed rule changes it, so look at the reason first.
const STATES = 180

test('exhaustive: 64 scope choices and 8 selections', () => {
  assert.equal(checkScopes(scope), 2 ** 6)
  assert.equal(checkSelections(select), 2 ** 3)
})

test('exhaustive: every reachable state of one project, for histories of any length', () => {
  assert.equal(explore(rules), STATES)
})

test('negative control: each check catches a real weaker rule, for the expected reason', () => {
  assert.equal(explore({ mayRun: world => rules.mayRun(structuredClone(world)), approve: project => structuredClone(rules.approve(project)) }), STATES)
  const without = (world: World, change: (project: Project) => Project): World => ({ project: change(world.project), approval: world.approval && { ...world.approval, project: change(world.approval.project) } })
  const weaker: [Partial<Rules>, RegExp][] = [
    // Approving once and never looking again.
    [{ mayRun: world => Boolean(world.approval?.steps.length) }, /user edit lost|other content/],
    // Ignoring only the settings, only the packages, or only the manifest.
    [{ mayRun: world => rules.mayRun(without(world, project => ({ ...project, settings: { mine: 0, setup: false } }))) }, /user edit lost|other content/],
    [{ mayRun: world => rules.mayRun(without(world, project => ({ ...project, packages: { package: false, extra: false } }))) }, /other content/],
    [{ mayRun: world => rules.mayRun(without(world, project => ({ ...project, manifest: 1 }))) }, /other content/],
    // Repeating the whole list after a partial run.
    [{ approve: project => ({ project, steps: [...new Set<Step>(['package', ...plan(project), 'settings'])] }) }, /done again/],
    // Refusing for good after the first interruption.
    [{ mayRun: world => rules.mayRun(world) && !world.project.packages.package }, /stuck/],
  ]
  for (const [change, reason] of weaker) assert.throws(() => explore({ ...rules, ...change }), { name: 'AssertionError', message: reason })
  // Taking a foreign default as this project's choice, and installing a package for a guide.
  assert.throws(() => checkScopes(sources => scope({ ...sources, foreign: false })), assert.AssertionError)
  assert.throws(() => checkSelections(parts => parts.map(part => ({ part, does: 'package' }))), assert.AssertionError)
})
