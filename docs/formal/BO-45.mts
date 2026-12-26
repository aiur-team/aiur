import assert from 'node:assert/strict'
import test from 'node:test'

// CLI. A model of its decisions, not a check of shipped code.
// Sources: components/BO-45.md, reviews V1-45-A to V1-45-D and the V1-45-B row
// of methods.json.
// Domains: 68,921 sets of three commands where two share a name, with private
// entries, reserved options, two versions and shortcuts that look like a name;
// 15,550 runs of command lines of up to four arguments with every kind of owner
// answer; 256 results to print.
export const contract = {
  owner: 'BO-45',
  scope: 'Which command a name means, when an owner is loaded, how often it is called, and what goes to each output.',
  assumptions: [
    'Declarations describe their handlers truthfully (BO-04). A path of one word is treated like a shortcut.',
    'The parser reports every argument in order, including repeated ones.',
    'The caller supplies the project, person and key. The owner checks them.',
  ],
  invariants: [
    'Help and name lookup load no handler.',
    'A name with a dot and a path of several words are qualified. Each means its one declared command in a supported version, or nothing. No shortcut can stand in for it, also after it was removed.',
    'Two valid declarations of one name disable that name only, also when their versions differ. A shared shortcut lists its commands and runs none.',
    'A shortcut is one plain word, and never help or json. Any other shortcut is ignored and the command keeps its name.',
    'A command that claims help or json as an option, with or without dashes, is left out alone. The others keep working.',
    'A repeated single value, an unknown argument, or not exactly one input ends with status 2 before anything is read or loaded.',
    'One valid command loads one owner and calls it at most once, with the project and key it was given.',
    'With --json, standard output holds one line: the result or a typed error. Warnings go elsewhere.',
    'Status 0 means the owner succeeded, 1 that the owner or its loading failed, 2 that the command was wrong.',
  ],
  progress: 'A valid command for an installed and compatible owner always reaches it.',
  exclusions: [
    'Whether an action is allowed or a reason is good (BO-15, BO-09).',
    'Wording and layout of help. A person judges those.',
    'Real processes, streams, startup time and package removal. Those need the packed command.',
  ],
  tickets: {
    'V1-45-A': 'resolve: stable qualified names, listed collisions, reserved flags, no import.',
    'V1-45-B': 'run: status 2 with zero reads and loads for a wrong command, otherwise one owner and one call.',
    'V1-45-C': 'emit: every field kept, one JSON line, warnings apart, status unchanged.',
    'V1-45-D': 'run and resolve traces: a broken or removed owner changes nothing for the graph reader.',
  },
} as const

export type Command = { name: string, path: readonly string[], major: number, shortcut: string | null, callable: boolean, options: readonly string[] }
// The one version of declarations that this host can call.
const supported = 1, reserved = /^(--)?(help|json)$/
const valid = (command: Command) => command.callable && !command.options.some(option => reserved.test(option))
const short = ({ path, shortcut }: Command) => [...path.length === 1 ? path : [], shortcut].filter(word => word !== null && /^[a-z][a-z0-9-]*$/.test(word) && !reserved.test(word))
// `typed` holds the words as the shell passed them. They are never joined.
export function resolve(commands: readonly Command[], typed: readonly string[]): { command: string } | { choose: string[] } | 'unknown' | 'declared twice' {
  const listed = commands.filter(valid), named = (name: string) => listed.filter(command => command.name === name)
  if (typed.length !== 1 || typed[0].includes('.')) {
    // A qualified name that is gone stays gone, even if a shortcut looks like it.
    const found = typed.length === 1 ? named(typed[0]) : listed.filter(({ path }) => path.length === typed.length && path.every((word, index) => word === typed[index]))
    if (found.length > 1 || found.some(command => named(command.name).length > 1)) return 'declared twice'
    return found[0]?.major === supported ? { command: found[0].name } : 'unknown'
  }
  const using = listed.filter(command => command.major === supported && named(command.name).length === 1 && short(command).includes(typed[0])).map(command => command.name).sort()
  return using.length > 1 ? { choose: using } : using.length ? { command: using[0] } : 'unknown'
}

export type Arg = '--file=a' | '--file=b' | '--stdin' | '--json' | '--key=k' | '--other'
export type Plan = { input: 'a' | 'b' | 'stdin', json: boolean, key: string | null }
export function parse(args: readonly Arg[]): Plan | 'usage' {
  const count = (start: string) => args.filter(arg => arg.split('=')[0] === start).length
  if (args.includes('--other') || ['--json', '--key'].some(flag => count(flag) > 1)) return 'usage'
  // Two files are two inputs, and so is a file beside standard input.
  if (count('--file') + count('--stdin') !== 1) return 'usage'
  const file = args.find(arg => arg.startsWith('--file='))
  return { input: file ? file.slice(7) as 'a' | 'b' : 'stdin', json: args.includes('--json'), key: args.includes('--key=k') ? 'k' : null }
}

export type Owner = 'succeeds' | 'refuses' | 'cannot load' | 'wrong version' | 'loses the reply'
export type Seen = { reads: string[], loads: number, calls: { project: string, key: string | null, input: string }[], status: 0 | 1 | 2, code: string }
export function run(args: readonly Arg[], project: string | null, owner: Owner): Seen {
  const seen: Seen = { reads: [], loads: 0, calls: [], status: 2, code: 'usage' }, plan = parse(args)
  if (plan === 'usage') return seen
  // Without a session there is nothing to act for, so do not even load the owner.
  if (project === null) return { ...seen, status: 1, code: 'no session' }
  if (owner === 'wrong version') return { ...seen, status: 1, code: 'incompatible' }
  if (owner === 'cannot load') return { ...seen, loads: 1, status: 1, code: 'unavailable' }
  const code = { succeeds: 'ok', refuses: 'refused', 'loses the reply': 'uncertain' }[owner]
  return { reads: [plan.input], loads: 1, calls: [{ project, key: plan.key, input: plan.input }], status: owner === 'succeeds' ? 0 : 1, code }
}

export type Ticket = { active: boolean, paused: boolean, blocked: boolean, reasons: string[], ageMs: number | null }
export type Outcome = { ok: true, value: Ticket } | { ok: false, code: string }
export function emit(outcome: Outcome, warnings: readonly string[], json: boolean) {
  const text = json ? JSON.stringify(outcome) : outcome.ok
    ? [outcome.value.active && 'Active', outcome.value.paused && 'Paused', outcome.value.blocked && 'Blocked', ...outcome.value.reasons, 'age ' + (outcome.value.ageMs ?? 'unknown')].filter(Boolean).join(', ')
    : 'Failed: ' + outcome.code
  return { stdout: text + '\n', stderr: warnings.map(warning => warning + '\n').join(''), status: outcome.ok ? 0 : 1 }
}

function* choices<T>(options: readonly T[], length: number): Generator<T[]> {
  if (!length) { yield []; return }
  for (const rest of choices(options, length - 1)) for (const option of options) yield [...rest, option]
}
const command = (name: string, change: Partial<Command> = {}): Command => ({ name, path: name.split('.'), major: 1, shortcut: 'show', callable: true, options: [], ...change })
const find = (commands: readonly Command[], text: string) => resolve(commands, text.split(' '))

test('allowed: a saved order on standard input reaches one owner once', () => {
  assert.deepEqual(run(['--stdin', '--json'], 'A', 'succeeds'), { reads: ['stdin'], loads: 1, calls: [{ project: 'A', key: null, input: 'stdin' }], status: 0, code: 'ok' })
  assert.deepEqual(find([command('graph.show', { shortcut: null }), command('outside.show')], 'show'), { command: 'outside.show' })
  assert.deepEqual(find([command('doctor.run', { path: ['doctor'], shortcut: null })], 'doctor'), { command: 'doctor.run' })
})

test('refused: two inputs, two files, and a shortcut that two owners use', () => {
  const nothing = { reads: [], loads: 0, calls: [], status: 2, code: 'usage' }
  assert.deepEqual(run(['--file=a', '--stdin'], 'A', 'succeeds'), nothing)
  assert.deepEqual(run(['--file=a', '--file=b'], 'A', 'succeeds'), nothing)
  assert.deepEqual(find([command('request.show'), command('graph.show')], 'show'), { choose: ['graph.show', 'request.show'] })
  // The library entry and the one that claims --json are left out alone.
  assert.equal(find([command('lib.show', { callable: false }), command('bad.show', { options: ['--json'] })], 'bad.show'), 'unknown')
  for (const option of ['--json', '--help', 'json', 'help']) assert.equal(find([command('bad.show', { options: [option] })], 'bad show'), 'unknown')
  // graph.show was removed. A shortcut with its text belongs to someone else.
  const other = command('request.answer', { shortcut: 'graph.show' })
  assert.equal(find([other], 'graph.show'), 'unknown')
  assert.deepEqual(find([other], 'request.answer'), { command: 'request.answer' })
  // The same for a path, and for one argument that holds a space.
  for (const text of ['graph show', 'graph.show', 'help', 'json', '--help']) {
    const fake = command('request.answer', { shortcut: text })
    assert.deepEqual([find([fake], text), resolve([fake], [text]), find([fake], 'request answer')], ['unknown', 'unknown', { command: 'request.answer' }])
  }
  // Two owners share a path but not a name. Only the path stops working.
  const paths = [command('graph.show'), command('graph.view', { path: ['graph', 'show'] })]
  assert.deepEqual([find(paths, 'graph show'), find(paths, 'graph.view')], ['declared twice', { command: 'graph.view' }])
  // Two owners share a name but not a path, so neither path is safe. Extra words match nothing.
  const same = [command('graph.show'), command('graph.show', { path: ['graph', 'view'] })]
  assert.deepEqual([find(same, 'graph view'), find([command('graph.show')], 'graph show now')], ['declared twice', 'unknown'])
  // Two owners claim one name. Only that name stops working,
  // whether their versions agree or not.
  const twice = [command('graph.show'), command('graph.show'), command('quota.show')]
  assert.deepEqual([find(twice, 'graph.show'), find(twice, 'show')], ['declared twice', { command: 'quota.show' }])
  const versions = [command('graph.show'), command('graph.show', { major: 2 }), command('quota.show')]
  assert.deepEqual([find(versions, 'graph.show'), find(versions, 'show')], ['declared twice', { command: 'quota.show' }])
  assert.equal(find([command('graph.show', { major: 2 })], 'graph.show'), 'unknown')
  // A private entry with the same name claims nothing.
  assert.deepEqual(find([command('graph.show'), command('graph.show', { callable: false })], 'graph.show'), { command: 'graph.show' })
})

test('recovery: one file works after the usage error, and a broken Request owner leaves the graph alone', () => {
  assert.equal(run(['--file=a'], 'A', 'succeeds').status, 0)
  const graph = command('graph.show'), request = command('request.show')
  for (const installed of [[graph], [graph, request], [request, graph]]) assert.deepEqual(find(installed, 'graph.show'), { command: 'graph.show' })
  assert.deepEqual(run(['--file=a'], 'A', 'cannot load').calls, [])
  // The reply was lost. The key goes back to the caller and nothing is sent again.
  assert.deepEqual(run(['--file=a', '--key=k'], 'A', 'loses the reply'), { reads: ['a'], loads: 1, calls: [{ project: 'A', key: 'k', input: 'a' }], status: 1, code: 'uncertain' })
})

function checkNames(rule: typeof resolve) {
  // The first two claim the same name.
  const names = ['a.show', 'a.show', 'b.show'], shapes = [null, 'show', 'a.show', 'a show', 'help'].flatMap(shortcut => ['good', 'private', '--json', 'help'].flatMap(kind => [1, 2].map(major => ({ shortcut, major, kind, callable: kind !== 'private', options: kind === 'good' || kind === 'private' ? [] : [kind] }))))
  let sets = 0
  for (const picked of choices([null, ...shapes], 3)) {
    const commands = picked.flatMap((shape, index) => shape ? [{ name: names[index], path: names[index].split('.'), ...shape }] : [])
    const [first, second, third] = picked.map(shape => shape?.kind === 'good' ? shape : null)
    const only = first && second ? null : first ?? second, one = only?.major === 1, other = third?.major === 1
    for (const typed of [['a.show'], ['a', 'show']]) {
      if (first && second) assert.equal(rule(commands, typed), 'declared twice', 'two owners share a name')
      else if (one) assert.deepEqual(rule(commands, typed), { command: 'a.show' }, 'lost a good command')
      else assert.equal(rule(commands, typed), 'unknown', only ? 'ran an unsupported version' : 'replaced a missing name')
    }
    for (const typed of [['b.show'], ['b', 'show']]) assert.deepEqual(rule(commands, typed), other ? { command: 'b.show' } : 'unknown', other ? 'lost a good command' : third ? 'ran an unsupported version' : 'replaced a missing name')
    const using = [...one && only!.shortcut === 'show' ? ['a.show'] : [], ...other && third!.shortcut === 'show' ? ['b.show'] : []]
    assert.deepEqual(rule(commands, ['show']), !using.length ? 'unknown' : using.length === 1 ? { command: using[0] } : { choose: using }, 'wrong meaning of a shortcut')
    for (const typed of [['a show'], ['help'], ['x'], []]) assert.equal(rule(commands, typed), 'unknown', 'used a shortcut that is not allowed')
    assert.deepEqual([['a', 'show'], ['show']].map(typed => rule(commands.toReversed(), typed)), [['a', 'show'], ['show']].map(typed => rule(commands, typed)))
    sets++
  }
  return sets
}

function checkRuns(rule: typeof run) {
  const args: Arg[] = ['--file=a', '--file=b', '--stdin', '--json', '--key=k', '--other'], owners: Owner[] = ['succeeds', 'refuses', 'cannot load', 'wrong version', 'loses the reply']
  // Every correct line, written as a sorted list, with the input it names.
  const good = new Map<string, string>()
  for (const [arg, input] of [['--file=a', 'a'], ['--file=b', 'b'], ['--stdin', 'stdin']]) for (const extra of [[], ['--json'], ['--key=k'], ['--json', '--key=k']]) good.set([arg, ...extra].sort().join(' '), input)
  let runs = 0
  for (const length of [0, 1, 2, 3, 4]) for (const line of choices(args, length)) for (const owner of owners) for (const project of [null, 'A']) {
    const seen = rule(line, project, owner), input = good.get([...line].sort().join(' ')), label = line.join(' ') + ' / ' + owner
    assert.equal(seen.status === 2, input === undefined, 'wrong status 2: ' + label)
    if (input === undefined) assert.deepEqual([seen.reads, seen.loads, seen.calls], [[], 0, []], 'acted on a wrong command: ' + label)
    else {
      assert.equal(seen.status === 0, project !== null && owner === 'succeeds', 'wrong success: ' + label)
      assert.ok(seen.loads <= 1 && seen.calls.length <= 1, 'more than one try: ' + label)
      const reached = project !== null && ['succeeds', 'refuses', 'loses the reply'].includes(owner)
      assert.deepEqual(seen.calls, reached ? [{ project, key: line.includes('--key=k') ? 'k' : null, input }] : [], 'wrong call: ' + label)
      assert.deepEqual(seen.reads, reached ? [input] : [], 'read without need: ' + label)
    }
    runs++
  }
  return runs
}

function checkOutput(rule: typeof emit) {
  let results = 0
  for (const [active, paused, blocked, json, warn] of choices([false, true], 5)) for (const reasons of [[], ['needs #7'], ['needs #7', 'line\nbreak'], ['"quoted" → ok']]) for (const ageMs of [null, 0]) {
    const value = { active, paused, blocked, reasons, ageMs }, printed = rule({ ok: true, value }, warn ? ['old cache'] : [], json)
    assert.deepEqual([printed.status, printed.stderr], [0, warn ? 'old cache\n' : ''], 'warning in the wrong place')
    assert.ok(!printed.stdout.includes('old cache'), 'warning in the wrong place')
    if (json) {
      assert.equal(printed.stdout.indexOf('\n'), printed.stdout.length - 1, 'not one line')
      assert.deepEqual(JSON.parse(printed.stdout), { ok: true, value }, 'lost a field')
    } else for (const [word, on] of [['Active', active], ['Paused', paused], ['Blocked', blocked], ['unknown', ageMs === null]] as const) assert.equal(printed.stdout.includes(word), on, 'lost a field')
    results++
  }
  return results
}

test('exhaustive: 68,921 sets of commands and 256 results', () => {
  assert.equal(checkNames(resolve), 41 ** 3)
  assert.equal(checkOutput(emit), 2 ** 5 * 4 * 2)
  assert.deepEqual(emit({ ok: false, code: 'stale' }, [], true), { stdout: '{"ok":false,"code":"stale"}\n', stderr: '', status: 1 })
})

test('exhaustive: 15,550 command lines with every owner answer', () => {
  assert.equal(checkRuns(run), (1 + 6 + 6 ** 2 + 6 ** 3 + 6 ** 4) * 5 * 2)
})

test('negative control: each check catches a real weaker rule, for the expected reason', () => {
  assert.equal(checkRuns((...input) => structuredClone(run(...input))), 15_550)
  const weaker: [typeof run, RegExp][] = [
    // Keeping the last of two files, as a strict parser can do silently.
    [(args, project, owner) => run(args.filter((arg, index) => !arg.startsWith('--file') || !args.slice(index + 1).some(later => later.startsWith('--file'))), project, owner), /wrong status 2/],
    // Loading the owner before the command is checked.
    [(args, project, owner) => { const seen = run(args, project, owner); return seen.status === 2 ? { ...seen, loads: 1 } : seen }, /acted on a wrong command/],
    // Trying again after a lost reply, and losing the key.
    [(args, project, owner) => { const seen = run(args, project, owner); return seen.code === 'uncertain' ? { ...seen, calls: [...seen.calls, ...seen.calls] } : seen }, /more than one try/],
    [(args, project, owner) => { const seen = run(args, project, owner); return { ...seen, calls: seen.calls.map(item => ({ ...item, key: null })) } }, /wrong call/],
    // Acting without a session, and reporting a refusal as success.
    [(args, project, owner) => run(args, project ?? 'A', owner), /wrong success|wrong call/],
    [(args, project, owner) => { const seen = run(args, project, owner); return seen.code === 'refused' ? { ...seen, status: 0 } : seen }, /wrong success/],
  ]
  for (const [change, reason] of weaker) assert.throws(() => checkRuns(change), { name: 'AssertionError', message: reason })
  // Running the first of two shortcuts, and dropping every command for one bad flag.
  assert.throws(() => checkNames((commands, name) => { const found = resolve(commands, name); return typeof found !== 'string' && 'choose' in found ? { command: found.choose[0] } : found }), { name: 'AssertionError', message: /wrong meaning of a shortcut/ })
  assert.throws(() => checkNames((commands, typed) => commands.some(item => item.options.length) ? 'unknown' : resolve(commands, typed)), { name: 'AssertionError', message: /lost a good command/ })
  // Letting a shortcut replace a removed name, comparing a path with a shortcut of several words, and a shortcut called help.
  assert.throws(() => checkNames((commands, typed) => { const found = resolve(commands, typed), others = commands.filter(item => item.shortcut === typed[0]); return found === 'unknown' && typed[0]?.includes('.') && others.length === 1 ? { command: others[0].name } : found }), { name: 'AssertionError', message: /replaced a missing name/ })
  assert.throws(() => checkNames((commands, typed) => { const found = resolve(commands, typed), others = commands.filter(item => item.shortcut === typed.join(' ')); return found === 'unknown' && typed.length > 1 && others.length === 1 ? { command: others[0].name } : found }), { name: 'AssertionError', message: /replaced a missing name/ })
  assert.throws(() => checkNames((commands, typed) => { const found = resolve(commands, typed), others = commands.filter(item => item.shortcut === typed[0]); return typed[0] === 'help' && others.length === 1 ? { command: others[0].name } : found }), { name: 'AssertionError', message: /used a shortcut that is not allowed/ })
  assert.throws(() => checkNames((commands, typed) => { const found = resolve(commands, typed); return found === 'declared twice' ? { command: 'a.show' } : found }), { name: 'AssertionError', message: /two owners share a name/ })
  assert.throws(() => checkNames((commands, word) => resolve(commands.map(item => ({ ...item, major: 1 })), word)), { name: 'AssertionError', message: /ran an unsupported version/ })
  assert.equal(checkNames((commands, word) => structuredClone(resolve(commands, word))), 41 ** 3)
  // Printing a warning into the result, showing one reason, and more than one line.
  assert.throws(() => checkOutput((outcome, warnings, json) => { const printed = emit(outcome, warnings, json); return { ...printed, stdout: warnings.join('') + printed.stdout } }), /warning in the wrong place/)
  assert.throws(() => checkOutput((outcome, warnings, json) => emit(outcome.ok ? { ...outcome, value: { ...outcome.value, reasons: outcome.value.reasons.slice(0, 1) } } : outcome, warnings, json)), /lost a field/)
  assert.throws(() => checkOutput((outcome, warnings, json) => { const printed = emit(outcome, warnings, json); return json ? { ...printed, stdout: JSON.stringify(outcome, null, 1) + '\n' } : printed }), /not one line/)
})
