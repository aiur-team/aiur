// A script in a clean project uses the packed CLI. The graph reader and the Request owner are the real packages.
// The two contributions, the launcher that joins them and the caller's grant are fixtures.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after, before } from 'node:test'
import { pathToFileURL } from 'node:url'
import { deserialize, serialize } from 'node:v8'
// The programs below name the packed entries in text only. These types make a change of an entry's source select this test.
import type { readOrder } from '../../group-build-order/planner/readOrder.ts'
import type { Project } from '../../request/request-service/open.ts'
import type { Command } from '../../request/request-service/respond.ts'
import type { validateOperation } from '../../shared-contracts/src/declaration.ts'
import type { resolveCommand } from '../commands.ts'
import type { invokeCommand } from '../invoke.ts'
import type { emitResult } from '../output.ts'

type Outcome = Awaited<ReturnType<typeof invokeCommand>>['outcome']
type Order = Extract<ReturnType<typeof readOrder>, { ok: true }>['value']
type Listing = Extract<ReturnType<typeof resolveCommand>, { kind: 'help' }>['commands']
type Run = { stdout: string, stderr: string, status: number | null, imports: string[], reads: number, calls: number }
type Kit = { root: string, tar: string, npm: (home: string, cwd: string, args: string[]) => string, own: Record<string, string>, count: number, graph: string[], request: string[], made: Map<string, string> }

const graph = {
  owner: 'graph-command', operation: 'order.show', major: 1, effect: 'read',
  inputSchema: { type: 'object', properties: { revision: { type: 'string' } }, required: ['revision'] }, resultSchema: { type: 'object' }, errorCodes: ['invalid'],
  examples: [{ input: { revision: 'r7' }, error: 'invalid' }],
  cli: { path: ['order', 'show'], shortcut: 'order', options: { file: { type: 'string' } }, sources: ['file'], help: 'Read a saved order', example: 'aiur order show --file saved.json', entryRef: 'graph-command' },
}
const ask = {
  owner: 'request-command', operation: 'request.show', major: 1, effect: 'read',
  inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] }, resultSchema: { type: 'object' }, errorCodes: ['unavailable'],
  examples: [{ input: { id: 'layout' }, error: 'unavailable' }],
  cli: { path: ['request', 'show'], options: { id: { type: 'string' } }, help: 'Read a question', example: 'aiur request show --id layout', entryRef: 'request-command' },
}
const answer = {
  ...ask, operation: 'request.answer', effect: 'execute', errorCodes: ['stale', 'conflict', 'invalid', 'forbidden', 'unavailable'],
  inputSchema: { type: 'object', properties: Object.fromEntries(['id', 'choice', 'key'].map(name => [name, { type: 'string' }]).concat([['revision', { type: 'integer' }]])), required: ['id', 'choice', 'key', 'revision'] },
  examples: [{ input: { id: 'layout', choice: 'soft', key: 'k', revision: 1 }, error: 'stale' }],
  cli: { ...ask.cli, path: ['request', 'answer'], options: { id: { type: 'string' }, choice: { type: 'string' }, key: { type: 'string' }, revision: { type: 'integer' } }, help: 'Answer a question', example: 'aiur request answer --id layout --revision 1 --choice soft --key k' },
}

/** The owner side of a contribution: one function for each operation, on top of the real package. */
const graphOwner = `import { appendFileSync } from 'node:fs'
import { readOrder } from '@aiur/group-build-order/readOrder'
export const owner = 'graph-command', major = 1
export const operations = { 'order.show'(input) { appendFileSync(process.env.TRACE, 'call\\n'); const read = readOrder(input); return read.ok ? read : { ok: false, code: 'invalid' } } }
`
const requestOwner = `import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { deserialize, serialize } from 'node:v8'
import { request } from '@aiur/request-service/open'
import { request as answers } from '@aiur/request-service/respond'
export const owner = 'request-command', major = 1
// request.read gives an open question a command of undefined, and the CLI refuses a value that JSON would drop.
const reply = result => typeof result === 'string' ? { ok: false, code: result } : { ok: true, value: JSON.parse(JSON.stringify(result)) }
const load = () => { appendFileSync(process.env.TRACE, 'call\\n'); return deserialize(readFileSync('requests.bin')) }
export const operations = {
  'request.show': ({ id }, { actor }) => reply(request.read({ transact: (_, decide) => decide(load(), actor, 1) }, id)),
  'request.answer': ({ id, ...input }, { actor }) => reply(answers.respond({ transact(_, decide) {
    const project = load(), result = decide(project, { kind: 'user', id: actor })
    if (typeof result !== 'string') writeFileSync('requests.bin', serialize(project))
    return result
  } }, { request_id: id, ...input })),
}
`
/** The command of one package without the CLI: its own flags, one JSON line and an exit status. */
const direct = `import { readFileSync, appendFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { operations } from './owner.mjs'
const [operation, ...args] = process.argv.slice(2), names = ['file', 'id', 'choice', 'key', 'revision']
const { values } = parseArgs({ args, options: Object.fromEntries(names.map(name => [name, { type: 'string' }])) })
const { file, revision, ...rest } = values
if (file) appendFileSync(process.env.TRACE, 'read\\n')
const input = file ? JSON.parse(readFileSync(file, 'utf8')) : { ...rest, ...(revision && { revision: Number(revision) }) }
const outcome = operations[operation](input, { actor: 'kim' })
console.log(JSON.stringify(outcome))
process.exitCode = outcome.ok ? 0 : 1
`
/** The composed entry. It reads the declarations as data and loads an owner only for its own command. */
const launcher = `import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { resolveCommand } from '@aiur/cli/commands'
import { invokeCommand } from '@aiur/cli/invoke'
import { emitResult } from '@aiur/cli/output'
import { validateOperation } from '@aiur/shared-contracts/declaration'
const json = path => JSON.parse(readFileSync(path, 'utf8'))
const names = Object.keys(json('package.json').dependencies).filter(name => existsSync('node_modules/' + name + '/commands.json'))
const installed = name => json('node_modules/' + name + '/commands.json')
const selected = existsSync('discovered.json') ? json('discovered.json') : names.flatMap(installed)
const argv = process.argv.slice(2), { stdout, stderr } = process
if (argv.includes('--help')) {
  const found = resolveCommand({ selected, validateOperation, help: true, words: argv.filter(word => !word.startsWith('-')) })
  if (found.kind === 'help' && !argv.includes('--json')) stdout.write(found.text + '\\n')
  else process.exitCode = emitResult({ json: true, status: 2, stdout, stderr, outcome: found.kind === 'help' ? { ok: true, value: found.commands } : { ok: false, code: 'usage' } })
} else {
  const [operation] = argv, reply = await invokeCommand({
    selected, validateOperation, argv, scope: { project: 'demo', actor: 'kim', grant: 'local' },
    read({ path }) { appendFileSync(process.env.TRACE, 'read\\n'); return readFileSync(path, 'utf8') },
    lookup(name) {
      if (!names.includes(name)) return
      const { command } = resolveCommand({ selected, validateOperation, words: argv.slice(0, argv.findIndex(word => word.startsWith('-'))) })
      const now = installed(name).find(row => row.operation === command.operation)
      return now && { ...now, async load() {
        const module = await import(name)
        return { owner: module.owner, major: module.major, operation: now.operation, invoke: module.operations[now.operation] }
      } }
    },
  })
  process.exitCode = emitResult({ ...reply, stdout, stderr })
}
`
/**
 * Record every module that a process loads, also the built-in ones, and every use of the global fetch.
 * It is a tripwire for ordinary code and no sandbox: process.getBuiltinModule and native code are not seen.
 */
const watch = `import { registerHooks } from 'node:module'
import { appendFileSync } from 'node:fs'
registerHooks({ load(url, context, next) { appendFileSync(process.env.TRACE, url + '\\n'); return next(url, context) } })
globalThis.fetch = async () => { appendFileSync(process.env.TRACE, 'fetch\\n'); throw new Error('offline') }
`

let kit: Kit
before(async () => {
  const { pack, npm } = await import('../../../scripts/packages/pack.mts')
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'cli consumer '))), tar = join(root, 'tar')
  mkdirSync(tar)
  const own = Object.fromEntries(pack(tar, ['cli', 'shared-contracts', 'group-build-order', 'request-service']).map(({ owner, file }) => [owner.slug, file]))
  kit = { root, tar, npm, own, count: 0, graph: [], request: [], made: new Map() }
  kit.graph = [contribution('graph-command', [graph], graphOwner)]
  kit.request = [contribution('request-command', [ask, answer], requestOwner)]
})
after(() => { if (kit) rmSync(kit.root, { recursive: true, force: true }) })

/** Pack one contribution. It brings its own owner package, so one name adds or removes both. */
function contribution(name: string, commands: Parameters<typeof validateOperation>[0][], source: string, version = '1.0.0') {
  const dir = join(kit.root, 'source-' + ++kit.count), owner = name === 'graph-command' ? 'group-build-order' : 'request-service'
  mkdirSync(dir)
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, version, type: 'module', exports: { '.': './owner.mjs' }, dependencies: { ['@aiur/' + owner]: 'file:' + kit.own[owner] } }))
  writeFileSync(join(dir, 'commands.json'), JSON.stringify(commands))
  writeFileSync(join(dir, 'owner.mjs'), source)
  writeFileSync(join(dir, 'direct.mjs'), direct)
  const [packed] = JSON.parse(kit.npm(kit.root, dir, ['pack', '--json', '--pack-destination', dir]))
  return join(dir, packed.filename)
}

/** A clean project with a saved graph, one open question and only the named packages. */
function scriptConsumer(...packages: string[]) {
  const dir = join(kit.root, 'project-' + ++kit.count)
  let traces = 0
  mkdirSync(dir)
  const file = (name: string, content: string | Uint8Array) => writeFileSync(join(dir, name), content)
  const question = { request_id: 'layout', revision: 1, question: 'Which marker?', options: ['soft', 'none'], evidenceHash: 'h1', responder: { user: 'kim' }, blocking: true, requiredEffect: { step: 'marker', reason: 'look' } }
  file('package.json', '{"private":true,"type":"module"}')
  file('saved.json', JSON.stringify({ revision: 'r7', tickets: [{ id: 'A' }, { id: 'B' }], gates: [], edges: [{ kind: 'depends_on', from: 'B', to: 'A' }] }))
  file('bad.json', JSON.stringify({ revision: 'r8', tickets: [{ id: 'A' }], gates: [], edges: [{ kind: 'depends_on', from: 'A', to: 'A' }] }))
  const requests = { history: new Map([['layout', [{ input: { ...question, key: 'ask' }, optionsHash: 'o1', createdMs: 1 }]]]), receipts: new Map(), notifications: new Map(), gaps: [] } as unknown as Project
  file('requests.bin', serialize(requests))
  file('aiur.mjs', launcher)
  file('watch.mjs', watch)
  const command = (args: string[]) => ['--import', './watch.mjs', '--permission', '--allow-fs-read=' + dir, '--allow-fs-write=' + dir, ...args]
  /** Every process writes a trace of its own, also when several run at the same time. */
  const traceable = () => {
    const name = 'trace-' + ++traces + '.log', TRACE = join(dir, name)
    file(name, '')
    return { options: { cwd: dir, timeout: 20_000, killSignal: 'SIGKILL' as const, env: { PATH: '', HOME: dir, TRACE } }, traced() {
      const lines = readFileSync(TRACE, 'utf8').split('\n').filter(Boolean), inside = pathToFileURL(join(dir, 'node_modules')).href + '/'
      for (const line of lines) assert.doesNotMatch(line, /^fetch$|^node:(net|http|https|http2|tls|dgram|dns|child_process)$|dashboard/)
      return { reads: lines.filter(line => line === 'read').length, calls: lines.filter(line => line === 'call').length, imports: lines.filter(line => line.startsWith(inside)).map(line => line.slice(inside.length)) }
    } }
  }
  const project = {
    dir, file,
    install: (...files: string[]) => { kit.npm(kit.root, dir, ['install', '--save-exact', '--package-lock=false', ...files]) },
    remove: (name: string) => { kit.npm(kit.root, dir, ['uninstall', '--package-lock=false', name]) },
    /** Damage or replace one installed file. */
    replace: (name: string, content: string) => file(join('node_modules/request-command', name), content),
    /** Keep the declarations of now, as a shell that was started before an upgrade does. */
    discover: (names: string[]) => { file('discovered.json', JSON.stringify(names.flatMap(name => JSON.parse(readFileSync(join(dir, 'node_modules', name, 'commands.json'), 'utf8'))))) },
    run(...args: string[]): Run {
      const { options, traced } = traceable(), { stdout, stderr, status } = spawnSync(process.execPath, command(args), { ...options, encoding: 'utf8' })
      return { stdout, stderr, status, ...traced() }
    },
    aiur: (...args: string[]) => project.run('aiur.mjs', ...args),
    direct: (name: string, ...args: string[]) => project.run('node_modules/' + name + '/direct.mjs', ...args),
    /** Start without waiting. */
    start: (...args: string[]) => new Promise<Run>((resolve, reject) => {
      const { options, traced } = traceable(), child = spawn(process.execPath, command(args), { ...options, stdio: 'pipe' })
      let stdout = '', stderr = ''
      child.stdout.setEncoding('utf8').on('data', text => { stdout += text })
      child.stderr.setEncoding('utf8').on('data', text => { stderr += text })
      child.on('error', reject).on('close', status => { try { resolve({ stdout, stderr, status, ...traced() }) } catch (error) { reject(error) } })
      child.stdin.end()
    }),
    /** Everything that is installed, with its version, and the exact bytes of the project's own files. */
    state: () => {
      const root = join(dir, 'node_modules'), names = readdirSync(root).filter(name => !name.startsWith('.')).flatMap(name => name.startsWith('@') ? readdirSync(join(root, name)).map(part => name + '/' + part) : [name]).sort()
      return { installed: names.map(name => name + ' ' + JSON.parse(readFileSync(join(root, name, 'package.json'), 'utf8')).version), files: ['package.json', 'saved.json', 'requests.bin'].map(name => readFileSync(join(dir, name), 'latin1')) }
    },
    /** The recorded answers, their receipts and their notices. */
    requests: () => { const { history, receipts, notifications }: Project = deserialize(readFileSync(join(dir, 'requests.bin'))); return { answer: history.get('layout')![0].command, receipts: [...receipts.values()], notifications: [...notifications] } },
  }
  // A second project with the same packages is a copy of the first installation.
  const key = packages.join(), made = kit.made.get(key)
  if (made) { cpSync(join(made, 'node_modules'), join(dir, 'node_modules'), { recursive: true }); file('package.json', readFileSync(join(made, 'package.json'))) }
  else {
    project.install(kit.own.cli, kit.own['shared-contracts'], ...packages)
    const copy = join(kit.root, 'made-' + kit.count)
    cpSync(dir, copy, { recursive: true })
    kit.made.set(key, copy)
  }
  return project
}
const show = ['order', 'show', '--file', 'saved.json', '--json'], question = ['request', 'show', '--id', 'layout', '--json']
const contributed = ({ imports }: Run) => imports.filter(file => !/^@aiur\/(cli|shared-contracts)\//.test(file))
const read = (text: string): Outcome => JSON.parse(text)
const value = <T>(text: string) => { const outcome = read(text); assert.ok(outcome.ok, text); return outcome.value as T }
const failed = (code: string) => JSON.stringify({ ok: false, code } satisfies Parameters<typeof emitResult>[0]['outcome']) + '\n'

test('graph output keeps every byte while a Request contribution is added and removed, and help names it only then', () => {
  const [contributionFile] = kit.request, project = scriptConsumer(...kit.graph), start = project.state()
  const look = () => ({ graph: project.aiur(...show), short: project.aiur('order', '--file', 'saved.json', '--json'), words: project.aiur(...show.slice(0, -1)), help: project.aiur('--help'), one: project.aiur('order', 'show', '--help'), ask: project.aiur(...question) })
  const alone = look()
  assert.deepEqual(start.installed.map(row => row.split(' ')[0]), ['@aiur/cli', '@aiur/group-build-order', '@aiur/shared-contracts', 'graph-command'])
  assert.deepEqual([alone.graph.status, alone.graph.stderr, value<Order>(alone.graph.stdout).revision, alone.graph.reads, alone.graph.calls], [0, '', 'r7', 1, 1])
  assert.equal(alone.short.stdout, alone.graph.stdout)
  assert.deepEqual(contributed(alone.graph), ['graph-command/owner.mjs', '@aiur/group-build-order/dist/readOrder.js'])
  assert.deepEqual([alone.ask.status, alone.ask.stdout, contributed(alone.ask)], [2, failed('usage'), []])
  project.install(contributionFile)
  const both = look()
  assert.deepEqual(project.state().installed.filter(row => !start.installed.includes(row)).map(row => row.split(' ')[0]), ['@aiur/request-service', 'request-command'])
  for (const name of ['graph', 'short', 'words', 'one'] as const) assert.deepEqual(both[name], alone[name], name)
  assert.deepEqual([both.ask.status, value<{ question: string }>(both.ask.stdout).question], [0, 'Which marker?'])
  assert.equal(contributed(both.ask).some(file => /graph|build-order/.test(file)), false)
  // One removal takes the whole contribution away: the same packages, manifest, graph and questions as at the start.
  project.remove('request-command')
  assert.deepEqual([look(), project.state()], [alone, start])
  // Help reads declarations only. It loads no owner and no saved graph, also with JSON.
  const listed = (run: Run) => run.stdout.split('\n').slice(1).filter(line => line.startsWith('aiur ')).map(line => line.split(' --')[0])
  assert.deepEqual([listed(alone.help), listed(both.help)], [['aiur order show'], ['aiur order show', 'aiur request answer', 'aiur request show']])
  const packed = scriptConsumer(...kit.graph, ...kit.request).aiur('--help', '--json')
  assert.deepEqual(value<Listing>(packed.stdout).map(({ operation }) => operation), ['order.show', 'request.answer', 'request.show'])
  assert.match(both.help.stdout, /\n  Read a saved order \(graph-command, order\.show@1, read\)\n[^]*\n  Answer a question \(request-command, request\.answer@1, execute\)\n/)
  for (const run of [alone.help, both.help, alone.one, packed, project.aiur('--help', '--json')]) assert.deepEqual([contributed(run), run.reads, run.status], [[], 0, 0])
  assert.deepEqual([project.aiur('request', '--help').status, project.aiur('request', '--help').stdout], [2, failed('usage')])
})

test('a removal keeps a package that was there before and an answer that was given', () => {
  const [contributionFile] = kit.request, project = scriptConsumer(...kit.graph, kit.own['request-service']), start = project.state()
  assert.ok(start.installed.some(row => row.startsWith('@aiur/request-service ')))
  project.install(contributionFile)
  const given = project.aiur('request', 'answer', '--id', 'layout', '--revision', '1', '--choice', 'soft', '--key', 'k', '--json'), [, , answered] = project.state().files
  assert.equal(given.status, 0)
  project.remove('request-command')
  const [manifest, graphBytes] = start.files
  assert.deepEqual(project.state(), { installed: start.installed, files: [manifest, graphBytes, answered] })
  // Installed again, the same key finds the same answer.
  project.install(contributionFile)
  assert.equal(project.aiur('request', 'answer', '--id', 'layout', '--revision', '1', '--choice', 'soft', '--key', 'k', '--json').stdout, given.stdout)
})

test('each command gives the same JSON, code, status and effect directly and through the CLI: alone, together, and mixed', async () => {
  const answers = (choice: string, key: string, revision = '1', id = 'layout') => ['--id', id, '--revision', revision, '--choice', choice, '--key', key]
  const calls: [string, string, string[], number, string?][] = [
    ['graph-command', 'order.show', ['--file', 'saved.json'], 0], ['graph-command', 'order.show', ['--file', 'bad.json'], 1, 'invalid'],
    ['request-command', 'request.show', ['--id', 'layout'], 0], ['request-command', 'request.show', ['--id', 'gone'], 1, 'unavailable'],
    ['request-command', 'request.answer', answers('soft', 'k', '2'), 1, 'stale'], ['request-command', 'request.answer', answers('loud', 'k'), 1, 'invalid'],
    ['request-command', 'request.answer', answers('soft', 'k'), 0], ['request-command', 'request.answer', answers('soft', 'k'), 0], ['request-command', 'request.show', ['--id', 'layout'], 0],
    ['request-command', 'request.answer', answers('none', 'k'), 1, 'conflict'], ['request-command', 'request.answer', answers('none', 'other'), 1, 'conflict'],
  ]
  // The command and its receipt get new random names in each project. The names are compared with the saved answer before they are left out.
  const plain = (text: string) => text.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, 'ID')
  const seen: Record<string, string[]> = {}, names = new Set<string>()
  for (const [setup, packages] of [['alone graph-command', kit.graph], ['alone request-command', kit.request], ['together', [...kit.graph, ...kit.request]]] as const) {
    for (const way of ['direct', 'composed', 'mixed']) {
      const project = scriptConsumer(...packages), rows: string[] = []
      let first: Command | undefined
      calls.forEach(([name, operation, args, status, code], index) => {
        if (setup.startsWith('alone') && setup !== 'alone ' + name) return
        const through = way === 'composed' || (way === 'mixed' && index % 2 === 1)
        const run = through ? project.aiur(operation, ...args, '--json') : project.direct(name, operation, ...args)
        const reply = read(run.stdout), { answer: stored, receipts, notifications } = project.requests()
        assert.deepEqual([run.status, reply.ok ? undefined : reply.code, run.stderr], [status, code, ''], [setup, way, operation, args].join(' '))
        // After the answer, a read shows the saved command with both of its names.
        if (reply.ok && operation === 'request.show') assert.deepEqual((reply.value as { command?: Command }).command, stored)
        if (stored) assert.ok(stored.command_id && stored.receipt && stored.command_id !== stored.receipt)
        if (reply.ok && operation === 'request.answer') {
          const command = reply.value as Command, receipt = { request_id: 'layout', revision: 1, receipt: command.receipt }
          // Also a repeated call names the one command of this project, with its one receipt and notice.
          assert.deepEqual([command, receipts, notifications], [{ ...stored, request_id: 'layout', revision: 1 }, [receipt], [[command.receipt, receipt]]])
          assert.equal(command.command_id, (first ??= command).command_id)
          assert.equal(command.receipt, first.receipt)
          names.add(command.receipt)
        }
        rows.push(plain(run.stdout) + contributed(run).filter(file => !file.endsWith('direct.mjs')).sort() + [run.reads, run.calls] + JSON.stringify(project.requests()).replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, 'ID'))
      })
      if (!setup.includes('graph')) assert.deepEqual([project.requests().answer?.choice, project.requests().receipts.length], ['soft', 1])
      seen[setup] ??= rows
      assert.deepEqual(rows, seen[setup], setup + ' ' + way)
    }
  }
  // Six projects gave an answer, and no two of them share a receipt.
  assert.equal(names.size, 6)
  assert.deepEqual([...seen['alone graph-command'], ...seen['alone request-command']].map(row => row.split('\n')[0]), seen.together.map(row => row.split('\n')[0]))
  // Four processes at the same time do not mix their output.
  const project = scriptConsumer(...kit.graph, ...kit.request)
  const [a, b, c, d] = await Promise.all([project.start('aiur.mjs', ...show), project.start('node_modules/graph-command/direct.mjs', 'order.show', '--file', 'saved.json'), project.start('aiur.mjs', ...question), project.start('node_modules/request-command/direct.mjs', 'request.show', '--id', 'layout')])
  assert.deepEqual([a.stdout, c.stdout, [a, b, c, d].map(run => [run.status, run.stderr, run.reads, run.calls])], [b.stdout, d.stdout, [[0, '', 1, 1], [0, '', 1, 1], [0, '', 0, 1], [0, '', 0, 1]]])
  // Each one loaded its own owner only.
  for (const [run, name, other] of [[a, 'graph-command', 'request'], [b, 'graph-command', 'request'], [c, 'request-command', 'graph'], [d, 'request-command', 'graph']] as const) {
    assert.ok(contributed(run).includes(name + '/owner.mjs'))
    assert.equal(contributed(run).some(file => file.includes(other)), false)
  }
  assert.notEqual(a.stdout, c.stdout)
})

test('a Request package that cannot load fails alone, and the graph and help stay as they are', () => {
  const project = scriptConsumer(...kit.graph, ...kit.request), good = project.aiur(...show), help = project.aiur('--help')
  for (const source of ['throw new Error("broken: secret path")\n', 'import "./missing.mjs"\n', 'export const owner = ', 'export const owner = "request-command", major = 1, operations = {}\n']) {
    project.replace('owner.mjs', source)
    const run = project.aiur(...question)
    assert.equal(run.status, 1)
    assert.ok([failed('unavailable'), failed('incompatible')].includes(run.stdout), run.stdout)
    assert.deepEqual([run.stderr, project.aiur(...show), project.aiur('--help')], ['', good, help])
  }
  assert.equal(existsSync(join(project.dir, 'node_modules/@aiur/dashboard')), false)
  assert.deepEqual(readdirSync(join(project.dir, 'node_modules/@aiur')).sort(), ['cli', 'group-build-order', 'request-service', 'shared-contracts'])
})

test('an upgrade to another major after discovery is refused before the graph is read, and the other command works', () => {
  const project = scriptConsumer(...kit.graph, ...kit.request), saved = readFileSync(join(project.dir, 'saved.json'))
  const good = project.aiur(...show), other = project.aiur(...question)
  project.discover(['graph-command', 'request-command'])
  assert.deepEqual(project.aiur(...show), good)
  // The new package says major 2. Nothing of it is loaded.
  project.install(contribution('graph-command', [{ ...graph, major: 2 }], graphOwner.replace('major = 1', 'major = 2'), '2.0.0'))
  const refused = project.aiur(...show)
  assert.deepEqual([refused.status, refused.stdout, refused.stderr, contributed(refused), refused.reads], [1, failed('incompatible'), '', [], 0])
  // Its declaration still says 1 and only the handler is newer. The handler is loaded once to see that, and is never called.
  project.install(contribution('graph-command', [graph], graphOwner.replace('major = 1', 'major = 2'), '2.0.1'))
  const late = project.aiur(...show)
  assert.deepEqual([late.status, late.stdout, contributed(late), late.reads, late.calls], [1, failed('incompatible'), contributed(good), 0, 0])
  // The package went away and the discovered list still has it.
  project.remove('graph-command')
  const gone = project.aiur(...show)
  assert.deepEqual([gone.status, gone.stdout, contributed(gone), gone.reads], [1, failed('unavailable'), [], 0])
  assert.deepEqual([project.aiur(...question), readFileSync(join(project.dir, 'saved.json'))], [other, saved])
})

test('a package that claims the global help or the words of the graph changes neither, and leaves nothing behind', () => {
  const project = scriptConsumer(...kit.graph), help = project.aiur('--help'), good = project.aiur(...show)
  const loud = 'throw new Error("loaded")\n'
  project.install(contribution('request-command', [ask], loud, '1.1.0'))
  const claims = [
    { ...ask, cli: { ...ask.cli, path: ['--help'] } }, { ...ask, cli: { ...ask.cli, shortcut: '--help' } }, { ...ask, cli: { ...ask.cli, shortcut: 'help' } },
    { ...ask, cli: { ...ask.cli, options: { '--help': { type: 'boolean' } } } }, { ...ask, cli: { ...ask.cli, options: { json: { type: 'boolean' } } } },
  ]
  for (const claim of claims) {
    project.replace('commands.json', JSON.stringify([claim]))
    const now = project.aiur('--help'), at = JSON.stringify(claim.cli)
    // The first block of the graph is the same text. The new package can only add its own ordinary command.
    assert.ok(now.stdout.startsWith(help.stdout.trimEnd()), at)
    assert.deepEqual([contributed(now), now.reads, now.status], [[], 0, 0], at)
    assert.doesNotMatch(now.stdout, /Shortcut (--)?help|aiur --help/, at)
    assert.deepEqual([project.aiur(...show), project.aiur('help').status], [good, 2], at)
  }
  // The operation name or the words of another owner are a collision. No package wins, and no owner is loaded.
  for (const claim of [graph, { ...graph, operation: 'order.list' }, { ...graph, cli: { ...graph.cli, path: ['other', 'show'], shortcut: 'other' } }]) {
    project.replace('commands.json', JSON.stringify([{ ...claim, owner: 'request-command', cli: { ...claim.cli, entryRef: 'request-command' } }]))
    const taken = project.aiur(...show)
    assert.deepEqual([taken.status, taken.stdout, contributed(taken), taken.reads], [2, failed('usage'), [], 0], claim.operation)
  }
  project.remove('request-command')
  assert.deepEqual([project.aiur('--help'), project.aiur(...show)], [help, good])
})
