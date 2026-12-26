import assert from 'node:assert/strict'
import test from 'node:test'

// Sources: docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-04.md, integration/methods.json (V1-04-B), integration/reviews/01-13.md,
// integration/INTERFACES.md, components/shared-contracts/src/declaration.ts, src/coverage.ts and fixtures/versions.json.
// Domain of the host: four packages with nine releases, installed, removed, restarted, chosen and called in every order.
// Domain of one declaration: lists of up to two from seven examples, five majors, three names, four sets of earlier choices, four command entries.
// Domain of the wire: nine majors, two of them other spellings of one, eight results, five errors. Domain of coverage: two operations, lists of up to three from seventeen example records.
export const contract = {
  owner: 'BO-04',
  scope: 'Declarations of operations as data, the host catalog made from them, one wire message, and one report of tested outcomes.',
  assumptions: [
    'Each declaration is decoded data. The installer, not the declaration, supplies the trusted code behind an entry.',
    'The host saves its accepted bindings, and changes them for one package at a time.',
    'Each reader receives the same raw bytes. A number token keeps its digits until the reader converts it.',
    'The caller says truthfully which examples ran.',
    'A major is written as plain digits. 1.0 and 1e0 have the same value, but not every reader takes them, so all readers refuse them.',
  ],
  invariants: [
    'One operation ID and major, and one command path, belong to one package. A newcomer never replaces the first.',
    'A package that is refused or upgraded changes no other package.',
    'Discovery, help and checks import no handler. Only a call that still matches its accepted binding does.',
    'A library-only operation is never a command.',
    'A choice made before its package was installed again, upgraded or removed is stale, also when the same release came back.',
    'A wrong example, name or major is refused, never accepted in part. Each example has exactly one declared outcome.',
    'A revision is text and keeps every byte. The major is checked before the result, and a message has exactly one outcome.',
    'Each declared outcome needs its own example that ran. The report shows retired and untested outcomes together.',
  ],
  progress: 'A valid package whose names are free is accepted by one install, also beside refused packages. After an owner frees a command, a refused newcomer needs a new install.',
  exclusions: [
    'Whether the real Rust and Node decoders agree. Both must run the same fixture bytes (V1-04-B, V1-04-D).',
    'Who should get a command that its first owner freed. This file changes nothing until a person installs again.',
    'Who may call an operation. The calling host checks permission and time before it uses this answer (BO-44, BO-45, BO-53).',
    'The JSON Schema language itself, a missing schema or error list, reserved flags, help text, transport and the meaning of an operation.',
  ],
  tickets: {
    'V1-04-A': 'declare: a valid v1 declaration gives its ID, major and command. A repeat is a duplicate and a wrong example is named by its position.',
    'V1-04-B': 'decode: revisions stay text, an extra field is ignored, majors 2 and 99 are refused first. Agreement of two real languages needs both decoders on the same bytes.',
    'V1-04-C': 'coverage: a retired operation and an untested error appear in one report. A skipped example covers nothing.',
    'V1-04-D': 'step: help and forms come from data, and an upgrade to major 99 removes only its own binding. The clean offline install and the Rust reader need a real run.',
  },
} as const

type Example = 'success' | 'denied' | 'undeclared error' | 'both' | 'neither' | 'wrong input' | 'wrong result'
// Only path may be absent. Then the operation is library-only.
export type Declaration = { owner?: string, operation?: string, major?: unknown, effect?: string, examples?: readonly Example[], path?: readonly string[] }
export type Binding = { id: string, major: number, path: readonly string[] | null }
export type WeakerRule = 'newcomer replaces the first' | 'names only' | 'commands only' | 'any major' | 'examples unchecked' |
  'a library needs a command'
const same = (a: readonly string[] | null, b: readonly string[]) => a !== null && a.length === b.length && a.every((part, i) => part === b[i])

// One declaration against the bindings that already exist. It reads data only.
/** Checks one declaration against the operations and commands that are taken. */
export function declare(d: Declaration, taken: readonly Binding[], weaker?: WeakerRule): Binding | 'duplicate' | 'unsupportedMajor' | { invalid: string } {
  if (!d.owner?.trim()) return { invalid: 'owner' }
  if (!d.operation || !/^[a-z][A-Za-z0-9-]*(\.[a-z][A-Za-z0-9-]*)+$/.test(d.operation)) return { invalid: 'operation' }
  if (typeof d.major !== 'number' || !Number.isSafeInteger(d.major) || d.major < 1) return { invalid: 'major' }
  if (d.major !== 1 && weaker !== 'any major') return 'unsupportedMajor'
  if (taken.some(old => old.id === d.operation && old.major === d.major) && weaker !== 'newcomer replaces the first' && weaker !== 'commands only') return 'duplicate'
  if (!['read', 'preview', 'change', 'execute', 'delegate'].includes(d.effect ?? '')) return { invalid: 'effect' }
  const wrong = d.examples?.findIndex(example => example !== 'success' && example !== 'denied') ?? -1
  if (weaker !== 'examples unchecked') {
    if (!d.examples?.length) return { invalid: 'examples' }
    if (wrong >= 0) return { invalid: 'examples[' + wrong + ']' }
  }
  if (!d.path && weaker === 'a library needs a command') return { invalid: 'cli' }
  if (!d.path) return { id: d.operation, major: d.major, path: null }
  if (!d.path.length || d.path.some(part => !/^[a-z][a-z0-9-]*$/.test(part))) return { invalid: 'cli' }
  if (taken.some(old => same(old.path, d.path!)) && weaker !== 'newcomer replaces the first' && weaker !== 'names only') return 'duplicate'
  return { id: d.operation, major: d.major, path: d.path }
}

// Independent packages. The rival wants the command of quota, the twin wants its operation.
const ok = ['success', 'denied'] as const
const releases = {
  'quota 1': { from: 'quota', operation: 'quota.windows', major: 1, examples: ok, path: ['accounts'] },
  'quota 2': { from: 'quota', operation: 'quota.windows', major: 1, examples: ok, path: ['quota', 'show'] },
  'quota 99': { from: 'quota', operation: 'quota.windows', major: 99, examples: ok, path: ['accounts'] },
  'sample 1': { from: 'sample', operation: 'sample.read', major: 1, examples: ok },
  'sample bad': { from: 'sample', operation: 'sample.read', major: 1, examples: ['success', 'both'] },
  'rival 1': { from: 'rival', operation: 'rival.list', major: 1, examples: ok, path: ['accounts'] },
  'rival 2': { from: 'rival', operation: 'rival.list', major: 1, examples: ok, path: ['quota', 'show'] },
  'twin 1': { from: 'twin', operation: 'quota.windows', major: 1, examples: ok },
  'twin 99': { from: 'twin', operation: 'quota.windows', major: 99, examples: ok },
} as const satisfies Record<string, Declaration & { from: string }>
export type Release = keyof typeof releases
export type Package = typeof releases[Release]['from']
const packages = ['quota', 'sample', 'rival', 'twin'] as const
export type State = { installed: Record<Package, Release | null>, bound: Record<Package, Binding | null>
  // What one caller chose from the catalog, before the code runs.
  // release is null after its package changed.
  chosen: { from: Package, release: Release | null } | null }
export type Action = { do: 'install', release: Release } | { do: 'remove', from: Package } | { do: 'restart' | 'help' | 'run' }
  | { do: 'choose', id: string, major: number } | { do: 'command', path: readonly string[] }
// imported names the handler that was loaded, if any.
export type Answer = { is: string, imported?: Package, commands?: readonly string[] }
export type Weaker = WeakerRule | 'restart chooses again' | 'keep the old binding' | 'one bad package stops the host' | 'help loads handlers' | 'every operation is a command' |
  'run the old choice' | 'a returned release revives the choice' | 'help forgets a command' | 'refuse after a refusal' |
  'a choice ignores the major' | 'a choice ignores the ID' | 'the start of a command is enough'
const none = { quota: null, sample: null, rival: null, twin: null }
export const start: State = { installed: none, bound: none, chosen: null }

/** Makes one step of the host. Every install is checked again from its declaration. */
export function step(s: State, a: Action, weaker?: Weaker): { state: State, answer: Answer } | undefined {
  const to = (change: Partial<State>, is: string, more: Omit<Answer, 'is'> = {}) => ({ state: { ...s, ...change }, answer: { is, ...more } })
  const rule = weaker as WeakerRule
  // Any change of a package ends an earlier choice of it.
  const touch = (from: Package) => s.chosen?.from === from && weaker !== 'a returned release revives the choice' && weaker !== 'run the old choice' ? { from, release: null } : s.chosen
  switch (a.do) {
    case 'install': {
      const { from, ...rest } = releases[a.release], declaration: Declaration = { ...rest, owner: from, effect: 'read' }, others = packages.filter(name => name !== from)
      const found = declare(declaration, others.flatMap(name => s.bound[name] ?? []), rule)
      const installed = { ...s.installed, [from]: a.release }, chosen = touch(from)
      if (typeof found === 'string' || 'invalid' in found) {
        const is = typeof found === 'string' ? found : 'invalid ' + found.invalid
        if (weaker === 'one bad package stops the host') return to({ installed, chosen, bound: none }, is)
        return to({ installed, chosen, bound: weaker === 'keep the old binding' ? s.bound : { ...s.bound, [from]: null } }, is)
      }
      const bound = { ...s.bound, [from]: found }
      if (weaker === 'newcomer replaces the first') for (const name of others)
        if (bound[name] && (bound[name].id === found.id || (found.path && same(bound[name].path, found.path)))) bound[name] = null
      return weaker === 'refuse after a refusal' && s.installed[from] && !s.bound[from] ? to({ installed, chosen }, 'duplicate') : to({ installed, chosen, bound }, 'bound')
    }
    case 'remove': return s.installed[a.from] ? to({ chosen: touch(a.from), installed: { ...s.installed, [a.from]: null }, bound: { ...s.bound, [a.from]: null } }, 'removed') : undefined
    case 'restart': {
      if (weaker !== 'restart chooses again') return to({}, 'ready')
      const bound: State['bound'] = { ...none }
      for (const name of [...packages].reverse()) {
        const found = s.installed[name] && declare({ ...releases[s.installed[name]], owner: name, effect: 'read' }, packages.flatMap(other => bound[other] ?? []))
        if (found && typeof found === 'object' && !('invalid' in found)) bound[name] = found
      }
      return to({ bound }, 'ready')
    }
    case 'help': {
      const commands = packages.flatMap(name => s.bound[name]?.path?.join(' ') ?? (weaker === 'every operation is a command' && s.bound[name] ? s.bound[name].id : []))
      return to({}, 'help', { commands: weaker === 'help forgets a command' ? commands.slice(0, 1) : commands, ...(weaker === 'help loads handlers' && commands.length &&
        { imported: packages.find(name => s.bound[name]?.path)! }) })
    }
    case 'choose':
    case 'command': {
      const target = packages.find(name => a.do === 'choose'
        ? s.bound[name] && (s.bound[name].id === a.id || weaker === 'a choice ignores the ID') && (s.bound[name].major === a.major || weaker === 'a choice ignores the major')
        : same(s.bound[name]?.path?.slice(0, weaker === 'the start of a command is enough' ? a.path.length : undefined) ?? null, a.path))
      return target ? to({ chosen: { from: target, release: s.installed[target]! } }, 'chosen') : to({ chosen: null }, 'unknown')
    }
    case 'run': {
      if (!s.chosen) return
      const { from, release } = s.chosen
      if (weaker !== 'run the old choice' && (!s.bound[from] || s.installed[from] !== release)) return to({ chosen: null }, 'stale')
      return s.installed[from] ? to({ chosen: null }, 'ran', { imported: from }) : to({ chosen: null }, 'stale')
    }
  }
}

const actions: Action[] = [...(Object.keys(releases) as Release[]).map(release => ({ do: 'install' as const, release })), ...packages.map(from => ({ do: 'remove' as const, from })),
  { do: 'restart' }, { do: 'help' }, { do: 'run' }, { do: 'choose', id: 'quota.windows', major: 1 }, { do: 'choose', id: 'quota.windows', major: 99 }, { do: 'choose', id: 'rival.list',
    major: 1 }, { do: 'choose', id: 'sample.read',
    major: 1 },
  { do: 'command', path: ['accounts'] }, { do: 'command', path: ['quota', 'show'] }, { do: 'command', path: ['quota'] }]

// Written from the promises, on what each installed package really contains. It never calls step or declare.
const usable: readonly Release[] = ['quota 1', 'quota 2', 'sample 1', 'rival 1', 'rival 2', 'twin 1']
const facts = (release: Release): { from: Package, operation: string, major: number, path?: readonly string[] } => releases[release]
function broken(before: State, a: Action, after: State, answer: Answer) {
  const live = packages.filter(name => after.bound[name]), names = live.map(name => after.bound[name]!.id), paths = live.flatMap(name => after.bound[name]!.path?.join(' ') ?? [])
  const touched = a.do === 'install' ? facts(a.release).from : a.do === 'remove' ? a.from : undefined
  if (packages.some(name => name !== touched && JSON.stringify(before.bound[name]) !== JSON.stringify(after.bound[name]))) return 'another package changed'
  if (new Set(names).size < names.length || new Set(paths).size < paths.length) return 'two owners'
  for (const name of live) {
    const release = after.installed[name]
    const { id, major, path } = after.bound[name]!
    if (!release || !usable.includes(release) || facts(release).operation !== id || facts(release).major !== major ||
      facts(release).path?.join(' ') !== path?.join(' ')) return 'binding without a valid package'
  }
  if (answer.imported && a.do !== 'run') return 'handler imported early'
  if (answer.imported && (before.chosen?.from !== answer.imported || before.installed[answer.imported] !== before.chosen.release)) return 'other code than chosen'
  if (answer.is === 'chosen') {
    const { from, release } = after.chosen!, truth = release && facts(release)
    if (!truth || release !== before.installed[from] || (a.do === 'choose' ? truth.operation !== a.id || truth.major !== a.major : a.do === 'command' &&
      truth.path?.join(' ') !== a.path.join(' '))) return 'wrong choice'
  }
  if (touched && before.chosen?.from === touched && after.chosen?.release) return 'old choice kept'
  if (answer.commands) {
    const real = live.flatMap(name => facts(after.installed[name]!).path?.join(' ') ?? [])
    if (answer.commands.some(command => !real.includes(command))) return 'library shown as a command'
    if (answer.commands.length !== real.length || new Set(answer.commands).size < real.length) return 'command hidden'
  }
  if (answer.is === 'unknown' && live.some(name => a.do === 'choose' ? facts(after.installed[name]!).operation === a.id && a.major === 1 : a.do === 'command' &&
    facts(after.installed[name]!).path?.join(' ') === a.path.join(' '))) return 'known operation refused'
  if (answer.is === 'stale' && before.chosen?.release) return 'good choice refused'
  if (a.do === 'install' && usable.includes(a.release) && !after.bound[touched!]) {
    const { operation, path } = facts(a.release)
    if (!live.some(name => facts(after.installed[name]!).operation === operation || (path && facts(after.installed[name]!).path?.join(' ') === path.join(' ')))) return 'valid operation lost'
  }
}

function explore(weaker?: Weaker, stopAt?: string) {
  const seen = new Set([JSON.stringify(start)]), queue = [start], answers = new Set<string>(), found = new Set<string>()
  let steps = 0
  for (const before of queue) for (const action of actions) {
    if (stopAt && found.has(stopAt)) break
    const next = step(before, action, weaker)
    if (!next) continue
    steps++
    answers.add(action.do + ' ' + next.answer.is)
    const fault = broken(before, action, next.state, next.answer), key = JSON.stringify(next.state)
    if (fault) found.add(fault)
    else if (!seen.has(key)) { seen.add(key); queue.push(next.state) }
  }
  return { states: seen.size, steps, answers, found: [...found].sort() }
}

function run(path: Action[], weaker?: Weaker) {
  let state = start
  const answers = path.map(action => {
    const next = step(state, action, weaker)
    assert.ok(next, action.do)
    state = next.state
    return next.answer
  })
  return { state, answers: answers.map(answer => answer.is), last: answers.at(-1)! }
}
const install = (release: Release): Action => ({ do: 'install', release })
const accounts: Action = { do: 'command', path: ['accounts'] }, go: Action = { do: 'run' }, both: Action[] = [install('quota 1'), install('sample 1')]

test('BO-04 allowed: a command and a library-only operation from two packages, with help from data', () => {
  const by = { owner: 'someone', effect: 'read' }
  assert.deepEqual(declare({ ...releases['quota 1'], ...by }, []), { id: 'quota.windows', major: 1, path: ['accounts'] })
  assert.deepEqual(run([...both, { do: 'help' }]).last, { is: 'help', commands: ['accounts'] })
  assert.deepEqual(run([...both, { do: 'choose', id: 'sample.read', major: 1 }, go]).last, { is: 'ran', imported: 'sample' })
  assert.deepEqual(run([...both, accounts, go]).last, { is: 'ran', imported: 'quota' })
})

test('BO-04 refused: a second owner of a command or an operation, and an example with two outcomes', () => {
  const { answers, last } = run([...both, install('rival 1'), install('twin 1'), accounts, go])
  assert.deepEqual([answers.slice(2, 4), last.imported], [['duplicate', 'duplicate'], 'quota'])
  const full = { ...releases['sample 1'], owner: 'sample', effect: 'read' }
  assert.deepEqual(declare({ ...full, examples: releases['sample bad'].examples }, []), { invalid: 'examples[1]' })
  assert.deepEqual(declare({ ...full, operation: 'quota' }, []), { invalid: 'operation' })
  // Every part except the command is required.
  for (const part of ['owner', 'operation', 'major', 'effect', 'examples'] as const) assert.deepEqual(declare({ ...full, [part]: undefined }, []), { invalid: part })
  for (const major of [1.5, NaN, Infinity]) assert.deepEqual(declare({ ...full, major }, []), { invalid: 'major' })
  assert.deepEqual([declare({ ...full, owner: ' ' }, []), declare({ ...full, effect: 'anything' }, [])], [{ invalid: 'owner' }, { invalid: 'effect' }])
})

test('BO-04 recovery: an upgrade to major 99 stops one command, and the earlier release brings it back', () => {
  const { answers, state } = run([...both, accounts, install('quota 99'), { do: 'restart' }, go, accounts, { do: 'choose', id: 'sample.read', major: 1 }, go, install('quota 1'), accounts, go])
  assert.deepEqual(answers.slice(3), ['unsupportedMajor', 'ready', 'stale', 'unknown', 'chosen', 'ran', 'bound', 'chosen', 'ran'])
  // The same release came back between the choice and the call. The choice is still old.
  assert.equal(run([install('quota 1'), accounts, install('quota 99'), install('quota 1'), go]).last.is, 'stale')
  assert.equal(run([install('quota 1'), accounts, install('quota 99'), install('quota 1'), go], 'a returned release revives the choice').last.is, 'ran')
  assert.deepEqual(state.bound.sample, { id: 'sample.read', major: 1, path: null })
  // The limit in exclusions: the freed command goes to nobody until the next install.
  const freed = [install('quota 1'), install('rival 1'), install('quota 99'), { do: 'restart' }, accounts] as Action[]
  assert.equal(run(freed).last.is, 'unknown')
  assert.equal(run([...freed, install('rival 1'), accounts, go]).last.imported, 'rival')
})

test('BO-04 bounded: every order of installs, upgrades, removals and calls', () => {
  const { states, steps, answers, found } = explore()
  assert.deepEqual(found, [])
  assert.deepEqual([states, steps], [1_846, 40_333])
  for (const outcome of ['install bound', 'install duplicate', 'install unsupportedMajor', 'install invalid examples[1]', 'remove removed', 'restart ready', 'help help', 'choose chosen',
    'choose unknown', 'command chosen', 'command unknown', 'run ran', 'run stale'])
    assert.ok(answers.has(outcome), outcome)
})

test('BO-04 negative control: each weaker host breaks its promise', () => {
  const expected: Record<Weaker, string> = {
    'newcomer replaces the first': 'another package changed', 'names only': 'two owners', 'commands only': 'two owners', 'run the old choice': 'old choice kept',
      'a returned release revives the choice': 'old choice kept', 'help forgets a command': 'command hidden', 'refuse after a refusal': 'valid operation lost',
      'any major': 'binding without a valid package', 'examples unchecked': 'binding without a valid package',
    'restart chooses again': 'another package changed', 'keep the old binding': 'binding without a valid package', 'one bad package stops the host': 'another package changed',
    'help loads handlers': 'handler imported early', 'every operation is a command': 'library shown as a command',
    'a library needs a command': 'valid operation lost', 'a choice ignores the major': 'wrong choice', 'a choice ignores the ID': 'wrong choice',
      'the start of a command is enough': 'wrong choice',
  }
  for (const [weaker, fault] of Object.entries(expected)) assert.ok(explore(weaker as Weaker, fault).found.includes(fault), weaker)
  // The visible harm: after a restart the same words run the code of another package.
  const path: Action[] = [install('quota 1'), install('rival 1'), { do: 'restart' }, accounts, go]
  assert.deepEqual([run(path).last.imported, run(path, 'restart chooses again').last.imported], ['quota', 'rival'])
})

test('BO-04 bounded: every declaration of the domain is accepted whole or refused', () => {
  const kinds: Example[] = ['success', 'denied', 'undeclared error', 'both', 'neither', 'wrong input', 'wrong result']
  const lists: Example[][] = [[], ...kinds.map(kind => [kind]), ...kinds.flatMap(a => kinds.map(b => [a, b]))]
  const earlier: Binding[][] = [[], [{ id: 'quota.windows', major: 1, path: null }], [{ id: 'sample.read', major: 1, path: ['accounts'] }], [{ id: 'sample.read', major: 1,
    path: ['accounts', 'all'] }]]
  const count: Record<string, number> = {}
  for (const operation of ['quota.windows', 'quota', 'quota..windows']) for (const major of [1, 2, 0, '1', undefined]) for (const examples of lists)
    for (const [i, taken] of earlier.entries()) for (const path of [undefined, ['accounts'], [], ['--json']]) {
      const got = declare({ owner: 'someone', effect: 'read', operation, major, examples, path }, taken), is = typeof got === 'string' ? got : 'invalid' in got ? 'invalid' : 'accepted'
      count[is] = (count[is] ?? 0) + 1
      if (typeof got === 'object' && 'invalid' in got && got.invalid.includes('[')) assert.equal(got.invalid, 'examples[' + [...examples.keys()].find(n => !['success',
        'denied'].includes(examples[n])) + ']')
      if (is !== 'accepted') continue
      assert.deepEqual([operation, major, i === 1, examples.length > 0], ['quota.windows', 1, false, true])
      assert.ok(examples.every(example => ok.includes(example as 'success')) && !(i === 2 && path) && path?.[0] !== '--json' && path?.length !== 0)
    }
  assert.deepEqual(count, { invalid: 12_504, duplicate: 234, accepted: 30, unsupportedMajor: 912 })
})

// A token as it stands in the raw bytes. undefined: the field is missing. null: the field is there and holds null.
type Token = { as: 'text' | 'number', raw: string } | null | undefined
export type Message = { major: Token, result?: { revision?: Token, note?: string } | 'list' | null, error?: { code?: Token, reason?: string } | null }
export type Decoded = { revision: string } | { error: 'denied' } | 'unsupportedMajor' | 'invalid'
export type WeakerReader = 'revision through a float' | 'result before major' | 'strict fields' | 'first outcome wins' | 'empty means success' | 'major from text' | 'any spelling of one'


/** Reads the major version first, then exactly one outcome. */
export function decode(m: Message, weaker?: WeakerReader): Decoded {
  if (!m.major || (m.major.as !== 'number' && weaker !== 'major from text') || (!/^[1-9]\d*$/.test(m.major.raw) && weaker !== 'any spelling of one')) return 'invalid'
  if (m.major.raw !== '1' && weaker !== 'result before major' && !(weaker === 'any spelling of one' && Number(m.major.raw) === 1)) return 'unsupportedMajor'
  const { result, error } = m
  if (error !== undefined && (result === undefined || weaker === 'first outcome wins')) return error?.code?.as === 'text' && error.code.raw === 'denied' ? { error: 'denied' } : 'invalid'
  if (result === undefined && weaker === 'empty means success') return { revision: '' }
  if (error !== undefined || !result || result === 'list' || !result.revision) return 'invalid'
  if (weaker === 'strict fields' && result.note !== undefined) return 'invalid'
  if (weaker === 'revision through a float') return { revision: String(Number(result.revision.raw)) }
  return result.revision.as === 'text' ? { revision: result.revision.raw } : 'invalid'
}

const big = '9007199254740993', text = (raw: string): Token => ({ as: 'text', raw }), number = (raw: string): Token => ({ as: 'number', raw })
const majors = [number('1'), number('2'), number('99'), number('1.0'), number('1e0'), number('0'), number('-1'), text('1'), undefined]
const results: Message['result'][] = [undefined, null, 'list', {}, { revision: text(big) }, { revision: text('00' + big), note: 'later' }, { revision: number(big) }, { revision: null }]
const errors: Message['error'][] = [undefined, null, { code: text('denied'), reason: 'ended' }, { code: text('unheard of') }, { code: number('7') }]
// Judged on the sent bytes, field by field.
function misread(m: Message, got: Decoded) {
  const one = m.major?.as === 'number' && m.major.raw === '1', other = m.major?.as === 'number' && ['2', '99'].includes(m.major.raw)
  if (m.major?.as === 'number' && !one && !other && got !== 'invalid') return 'readers disagree on the major'

  if (other !== (got === 'unsupportedMajor')) return 'major misread'
  if (typeof got === 'object' && (!one || (m.result !== undefined && m.error !== undefined))) return 'outcome invented'
  if (typeof got === 'object' && 'revision' in got) {
    if (typeof m.result !== 'object' || m.result?.revision?.raw !== got.revision) return m.result === undefined ? 'outcome invented' : 'revision changed'
    if (m.result.revision.as !== 'text') return 'number taken as text'
  }
  if (typeof got === 'object' && 'error' in got && m.error?.code?.raw !== got.error) return 'outcome invented'
  if (got === 'invalid' && one && m.error === undefined && m.result && m.result !== 'list' && m.result.revision?.as === 'text') return 'good message refused'
}
function readAll(weaker?: WeakerReader) {
  const count: Record<string, number> = {}, found = new Set<string>()
  for (const major of majors) for (const result of results) for (const error of errors) {
    const message = { major, result, error }, got = decode(message, weaker), is = typeof got === 'string' ? got : Object.keys(got)[0], fault = misread(message, got)
    count[is] = (count[is] ?? 0) + 1
    if (fault) found.add(fault)
  }
  return { count, found }
}

test('BO-04 bounded: every message keeps its revision, its error or its refusal', () => {
  const { count, found } = readAll()
  assert.deepEqual([...found], [])
  assert.deepEqual(count, { invalid: 277, error: 1, revision: 2, unsupportedMajor: 80 })
  assert.deepEqual(decode({ major: number('1'), result: { revision: text(big), note: 'later' } }), { revision: big })
  assert.equal(decode({ major: number('99'), result: { revision: text(big) } }), 'unsupportedMajor')
})

test('BO-04 negative control: each weaker reader loses something', () => {
  const expected: Record<WeakerReader, string> = { 'revision through a float': 'revision changed', 'result before major': 'major misread', 'strict fields': 'good message refused',
    'first outcome wins': 'outcome invented', 'empty means success': 'outcome invented', 'major from text': 'outcome invented',
    'any spelling of one': 'readers disagree on the major' }
  for (const [weaker, fault] of Object.entries(expected)) assert.ok(readAll(weaker as WeakerReader).found.has(fault), weaker)
  assert.deepEqual(decode({ major: number('1'), result: { revision: text(big) } }, 'revision through a float'), { revision: '9007199254740992' })
})

export type Ran = { id: string, operation: string, major: number, error?: string, ran: boolean }
export type Report = { stale: string[], uncovered: string[] } | 'invalid'
export type WeakerReport = 'an error name covers all' | 'skipped counts' | 'one ID twice' | 'stale hides untested' | 'any major counts' | 'a success covers errors'
const outcome = (operation: string, major: number, error?: string) => operation + '@' + major + (error === undefined ? ' success' : ' error ' + error)
// The keys of declared are operations at major 1, the values their error codes.
/** Lists examples that match no declaration, and declared outcomes without an example that ran. */
export function coverage(declared: Readonly<Record<string, readonly string[]>>, examples: readonly Ran[], weaker?: WeakerReport): Report {
  if (!Object.keys(declared).length) return 'invalid'
  // One ID is one example. It cannot stand for two outcomes.
  if (examples.some(example => !example.id)) return 'invalid'
  if (new Set(examples.map(example => example.id)).size < examples.length && weaker !== 'one ID twice') return 'invalid'
  const wanted = Object.entries(declared).flatMap(([operation, codes]) => [outcome(operation, 1), ...codes.map(code => outcome(operation, 1, code))])
  const name = (row: Ran) => outcome(row.operation, weaker === 'any major counts' ? 1 : row.major, row.error)
  const ran = examples.filter(example => example.ran || weaker === 'skipped counts')
  const stale = examples.filter(example => !wanted.includes(name(example))).map(example => example.id).sort()
  const uncovered = wanted.filter(want => !ran.some(row => name(row) === want ||
    (weaker === 'an error name covers all' && row.error && want.endsWith(' ' + row.error)) || (weaker === 'a success covers errors' && !row.error && want.startsWith(name(row).split(' ')[0]))))
  // Both lists stand in one report. One never hides the other.
  return { stale, uncovered: weaker === 'stale hides untested' && stale.length ? [] : uncovered.sort() }
}

function reportAll(weaker?: WeakerReport) {
  const declared = { 'quota.windows': ['denied'], 'quota.limit': ['denied'] }, wanted = ['quota.limit@1 error denied', 'quota.limit@1 success', 'quota.windows@1 error denied',
    'quota.windows@1 success']
  const record = (id: string, operation: string, error?: string, major = 1, ran = true): Ran => ({ id, operation, major, error, ran })
  const records = [...['a', 'b'].flatMap(id => [record(id, 'quota.windows'), record(id, 'quota.windows', 'denied'), record(id, 'quota.windows', 'offline'), record(id, 'quota.limit'),
    record(id, 'quota.limit', 'denied'), record(id, 'quota.poll')]), record('c', 'quota.windows', undefined, 2), record('c', 'quota.limit', 'denied'), record('c', 'quota.poll'),
    record('c', 'quota.windows', undefined, 1, false), record('d', 'quota.windows', 'denied', 1, false)]
  let lists: Ran[][] = [[]], count = 0, invalid = 0, complete = 0
  const found = new Set<string>()
  for (let size = 0; size <= 3; size++) {
    for (const list of lists) {
      count++
      const got = coverage(declared, list, weaker), ids = list.map(row => row.id)
      if (got === 'invalid') { invalid++; if (ids.every((id, i) => ids.indexOf(id) === i)) found.add('good list refused'); continue }
      if (ids.some((id, i) => ids.indexOf(id) !== i)) found.add('one example counted twice')
      for (const name of wanted) if (list.some(row => row.ran &&
        row.operation + '@' + row.major + ' ' + (row.error ? 'error ' + row.error : 'success') === name) === got.uncovered.includes(name)) found.add('untested outcome hidden')
      if (list.some(row => (row.operation === 'quota.poll' || row.major === 2 || row.error === 'offline') !== got.stale.includes(row.id))) found.add('stale example hidden')
      if (new Set([...got.stale, ...got.uncovered]).size < got.stale.length + got.uncovered.length || got.uncovered.some(name => !wanted.includes(name))) found.add('report invented')
      if (!got.stale.length && got.uncovered.length === 1) complete++
      if (!weaker) assert.deepEqual(coverage(declared, [...list].reverse()), got)
    }
    lists = size < 3 ? lists.flatMap(list => records.map(row => [...list, row])) : []
  }
  return { count, invalid, complete, found }
}

test('BO-04 bounded: every list of up to three examples gives one full report', () => {
  const { count, invalid, complete, found } = reportAll()
  assert.deepEqual([...found], [])
  assert.deepEqual([count, invalid, complete], [5_220, 3_634, 36])
  assert.deepEqual(coverage({ 'quota.windows': ['denied'] }, [{ id: 'old', operation: 'quota.poll', major: 1, ran: true }, { id: 'one', operation: 'quota.windows', major: 1, ran: true }]),
    { stale: ['old'], uncovered: ['quota.windows@1 error denied'] })
  // An error may be called success. It still needs its own example.
  assert.deepEqual(coverage({ op: ['success'] }, [{ id: 'one', operation: 'op', major: 1, ran: true }]), { stale: [], uncovered: ['op@1 error success'] })
  assert.equal(coverage({ op: [] }, [{ id: '', operation: 'op', major: 1, ran: true }]), 'invalid')
  assert.equal(coverage({}, []), 'invalid')
})

test('BO-04 negative control: each weaker report hides an untested outcome', () => {
  for (const [weaker, fault] of Object.entries({ 'an error name covers all': 'untested outcome hidden', 'skipped counts': 'untested outcome hidden', 'one ID twice': 'one example counted twice',
    'stale hides untested': 'untested outcome hidden', 'any major counts': 'untested outcome hidden',
      'a success covers errors': 'untested outcome hidden' } satisfies Record<WeakerReport, string>)) assert.ok(reportAll(weaker as WeakerReport).found.has(fault), weaker)
})
