import assert from 'node:assert/strict'
import test from 'node:test'

// CLI. A model of its decisions, not a check of shipped code.
// Sources: components/BO-45.md, reviews V1-45-A to V1-45-D and the V1-45-B row
// of methods.json.
// Domains: 50,653 sets of three commands where two share a name, with private
// entries, reserved flags, two versions and shortcuts that look like a name; 15,550 runs of command lines of up to four
// arguments with every kind of owner answer; 256 results to print.
export const contract = {
  owner: 'BO-45',
  scope: 'Which command a name means, when an owner is loaded, how often it is called, and what goes to each output.',
  assumptions: [
    'Declarations describe their handlers truthfully (BO-04).',
    'The parser reports every argument in order, including repeated ones.',
    'The caller supplies the project, person and key. The owner checks them.',
  ],
  invariants: [
    'Help and name lookup load no handler.',
    'A name with a dot is qualified. It means its one declared command in a supported version, or nothing. No shortcut can stand in for it, also after it was removed.',
    'Two supported declarations of one name disable that name only. A shared shortcut lists its commands and runs none.',
    'A command that claims --json or --help is left out alone. The others keep working.',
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

export type Command = { name: string, major: number, shortcut: string | null, callable: boolean, flags: readonly string[] }
const usable = (command: Command) => command.callable && command.major === 1 && !command.flags.some(flag => flag === '--json' || flag === '--help')
export function resolve(commands: readonly Command[], word: string): { command: string } | { choose: string[] } | 'unknown' | 'declared twice' {
  const ready = commands.filter(usable), twice = (command: Command) => ready.filter(other => other.name === command.name).length > 1
  const exact = ready.find(command => command.name === word)
  if (exact) return twice(exact) ? 'declared twice' : { command: exact.name }
  // A qualified name that is gone stays gone, even if a shortcut looks like it.
  if (word.includes('.')) return 'unknown'
  const named = ready.filter(command => command.shortcut === word && !twice(command)).map(command => command.name).sort()
  return named.length > 1 ? { choose: named } : named.length ? { command: named[0] } : 'unknown'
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
const command = (name: string, change: Partial<Command> = {}): Command => ({ name, major: 1, shortcut: 'show', callable: true, flags: [], ...change })

test('allowed: a saved order on standard input reaches one owner once', () => {
  assert.deepEqual(run(['--stdin', '--json'], 'A', 'succeeds'), { reads: ['stdin'], loads: 1, calls: [{ project: 'A', key: null, input: 'stdin' }], status: 0, code: 'ok' })
  assert.deepEqual(resolve([command('graph.show', { shortcut: null }), command('outside.show')], 'show'), { command: 'outside.show' })
})

test('refused: two inputs, two files, and a shortcut that two owners use', () => {
  const nothing = { reads: [], loads: 0, calls: [], status: 2, code: 'usage' }
  assert.deepEqual(run(['--file=a', '--stdin'], 'A', 'succeeds'), nothing)
  assert.deepEqual(run(['--file=a', '--file=b'], 'A', 'succeeds'), nothing)
  assert.deepEqual(resolve([command('request.show'), command('graph.show')], 'show'), { choose: ['graph.show', 'request.show'] })
  // The library entry and the one that claims --json are left out alone.
  assert.equal(resolve([command('lib.show', { callable: false }), command('bad.show', { flags: ['--json'] })], 'bad.show'), 'unknown')
  assert.equal(resolve([command('bad.show', { flags: ['--help'] })], 'show'), 'unknown')
  // graph.show was removed. A shortcut with its text belongs to someone else.
  const other = command('request.answer', { shortcut: 'graph.show' })
  assert.equal(resolve([other], 'graph.show'), 'unknown')
  assert.deepEqual(resolve([other], 'request.answer'), { command: 'request.answer' })
  // Two owners claim one name. Only that name stops working. An old version does not count.
  const twice = [command('graph.show'), command('graph.show'), command('quota.show')]
  assert.deepEqual([resolve(twice, 'graph.show'), resolve(twice, 'show')], ['declared twice', { command: 'quota.show' }])
  assert.deepEqual(resolve([command('graph.show'), command('graph.show', { major: 2 })], 'graph.show'), { command: 'graph.show' })
})

test('recovery: one file works after the usage error, and a broken Request owner leaves the graph alone', () => {
  assert.equal(run(['--file=a'], 'A', 'succeeds').status, 0)
  const graph = command('graph.show'), request = command('request.show')
  for (const installed of [[graph], [graph, request], [request, graph]]) assert.deepEqual(resolve(installed, 'graph.show'), { command: 'graph.show' })
  assert.deepEqual(run(['--file=a'], 'A', 'cannot load').calls, [])
  // The reply was lost. The key goes back to the caller and nothing is sent again.
  assert.deepEqual(run(['--file=a', '--key=k'], 'A', 'loses the reply'), { reads: ['a'], loads: 1, calls: [{ project: 'A', key: 'k', input: 'a' }], status: 1, code: 'uncertain' })
})

function checkNames(rule: typeof resolve) {
  // The first two claim the same name.
  const names = ['a.show', 'a.show', 'b.show'], shapes = [null, 'show', 'a.show'].flatMap(shortcut => [false, true].flatMap(callable => [[], ['--json'], ['--help']].flatMap(flags => [1, 2].map(major => ({ shortcut, callable, flags, major })))))
  const good = new Set(shapes.filter(shape => shape.callable && shape.major === 1 && shape.flags.length === 0))
  let sets = 0
  for (const picked of choices([null, ...shapes], 3)) {
    const commands = picked.flatMap((shape, index) => shape ? [{ name: names[index], ...shape }] : [])
    const [first, second, third] = picked.map(shape => shape !== null && good.has(shape)), one = first !== second
    assert.deepEqual(rule(commands, 'a.show'), first && second ? 'declared twice' : one ? { command: 'a.show' } : 'unknown')
    assert.deepEqual(rule(commands, 'b.show'), third ? { command: 'b.show' } : 'unknown')
    const using = [...one && picked[first ? 0 : 1]!.shortcut === 'show' ? ['a.show'] : [], ...third && picked[2]!.shortcut === 'show' ? ['b.show'] : []]
    assert.deepEqual(rule(commands, 'show'), !using.length ? 'unknown' : using.length === 1 ? { command: using[0] } : { choose: using })
    assert.equal(rule(commands, 'x'), 'unknown')
    for (const word of ['a.show', 'show']) assert.deepEqual(rule(commands.toReversed(), word), rule(commands, word))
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

test('exhaustive: 50,653 sets of commands and 256 results', () => {
  assert.equal(checkNames(resolve), 37 ** 3)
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
  assert.throws(() => checkNames((commands, name) => { const found = resolve(commands, name); return typeof found !== 'string' && 'choose' in found ? { command: found.choose[0] } : found }), assert.AssertionError)
  assert.throws(() => checkNames((commands, name) => commands.some(item => item.flags.length) ? 'unknown' : resolve(commands, name)), assert.AssertionError)
  // Letting a shortcut replace a removed name, taking the first of two owners, and accepting any version.
  assert.throws(() => checkNames((commands, word) => { const found = resolve(commands, word), named = commands.filter(item => item.shortcut === word); return found === 'unknown' && named.length === 1 ? { command: named[0].name } : found }), assert.AssertionError)
  assert.throws(() => checkNames((commands, word) => { const found = resolve(commands, word); return found === 'declared twice' ? { command: word } : found }), assert.AssertionError)
  assert.throws(() => checkNames((commands, word) => resolve(commands.map(item => ({ ...item, major: 1 })), word)), assert.AssertionError)
  assert.equal(checkNames((commands, word) => structuredClone(resolve(commands, word))), 37 ** 3)
  // Printing a warning into the result, showing one reason, and more than one line.
  assert.throws(() => checkOutput((outcome, warnings, json) => { const printed = emit(outcome, warnings, json); return { ...printed, stdout: warnings.join('') + printed.stdout } }), /warning in the wrong place/)
  assert.throws(() => checkOutput((outcome, warnings, json) => emit(outcome.ok ? { ...outcome, value: { ...outcome.value, reasons: outcome.value.reasons.slice(0, 1) } } : outcome, warnings, json)), /lost a field/)
  assert.throws(() => checkOutput((outcome, warnings, json) => { const printed = emit(outcome, warnings, json); return json ? { ...printed, stdout: JSON.stringify(outcome, null, 1) + '\n' } : printed }), /not one line/)
})
