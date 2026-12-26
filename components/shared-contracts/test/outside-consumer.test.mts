import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test, { type TestContext } from 'node:test'

const here = import.meta.dirname, owner = join(here, '..')
const versions = JSON.parse(readFileSync(join(owner, 'fixtures/versions.json'), 'utf8'))
const json = (value: unknown) => JSON.stringify(value)

const accounts = {
  owner: 'quota-monitor', operation: 'quota.windows', major: 1, effect: 'read', errorCodes: ['denied'],
  inputSchema: { type: 'object', properties: { accountRef: { type: 'string' }, days: { type: 'integer' } }, required: ['accountRef'], additionalProperties: false },
  resultSchema: { type: 'object', properties: { remaining: { type: 'integer' } }, required: ['remaining'] },
  examples: [{ input: { accountRef: 'acct_7F' }, result: { remaining: 42 } }, { input: { accountRef: 'acct_7F' }, error: 'denied' }],
  cli: { path: ['accounts'], options: {}, help: 'Show quota windows', example: 'aiur accounts --json', entryRef: 'quota-monitor/accounts' },
}
const { cli, ...libraryOnly } = accounts
const notes = { ...libraryOnly, owner: 'sample', operation: 'sample.read' }

// The outside program. It takes package names as arguments, so adding one needs no edit.
const app = `import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { readOutsidePackage } from './outside-consumer.mts'
const { forms, wires, packages } = JSON.parse(process.argv[2])
const { operations, refused, readWire } = await readOutsidePackage(import.meta.dirname, packages)
const { declaration } = JSON.parse(readFileSync(createRequire(import.meta.url).resolve('@aiur/shared-contracts/fixtures/versions.json')))
console.log(JSON.stringify({ refused, wires: wires.map(wire => readWire(wire, declaration)),
  operations: operations.map(o => ({ id: o.id, cliPath: o.cliPath, help: o.help, checks: forms.map(form => o.check(form)) })) }))
`
// Any connection or name lookup ends the process with a distinct code.
const offline = `import dns from 'node:dns'
import net from 'node:net'
const stop = () => { process.exit(97) }
net.Socket.prototype.connect = stop
dns.lookup = stop
`

// An empty project whose PATH holds only Node. No Cargo, registry or host is reachable.
function outside(t: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'aiur-outside-')))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const project = join(root, 'project'), bin = join(root, 'bin'), marker = join(root, 'handler-loaded')
  for (const dir of [project, bin]) mkdirSync(dir)
  symlinkSync(process.execPath, join(bin, 'node'))
  const env = { PATH: bin, HOME: root, npm_config_cache: join(root, 'cache'), npm_config_update_notifier: 'false', npm_config_offline: 'true' }
  const node = (args: string[], cwd = project) => spawnSync(process.execPath, args, { cwd, env, encoding: 'utf8', timeout: 60_000 })
  const npm = (args: string[], cwd: string) => {
    // Only packing and installing see the normal PATH. npm may be a shell wrapper.
    const ran = spawnSync('npm', args, { cwd, env: { ...env, PATH: process.env.PATH }, encoding: 'utf8', timeout: 60_000 })
    assert.equal(ran.status, 0, ran.stderr)
  }
  let packs = 0
  function add(name: string, version: string, files: Record<string, string>, exports: object) {
    const source = join(root, 'pack' + ++packs), out = source + '-out'
    mkdirSync(source)
    mkdirSync(out)
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(dirname(join(source, file)), { recursive: true })
      writeFileSync(join(source, file), text)
    }
    writeFileSync(join(source, 'package.json'), json({ name, version, type: 'module', exports, files: Object.keys(files) }))
    npm(['pack', '--ignore-scripts', '--pack-destination', out], source)
    npm(['install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', join(out, readdirSync(out)[0])], project)
  }
  const handler = "import { writeFileSync } from 'node:fs'\nwriteFileSync(" + json(marker) + ", '')\n"
  const operation = (name: string, version: string, declaration: object, withHandler = true) =>
    add(name, version, { 'operation.json': json(declaration), ...(withHandler && { 'handler.js': handler }) },
      { '.': './handler.js', './operation.json': './operation.json' })

  writeFileSync(join(project, 'package.json'), json({ name: 'outside', private: true, type: 'module' }))
  writeFileSync(join(project, 'app.mjs'), app)
  writeFileSync(join(project, 'offline.mjs'), offline)
  copyFileSync(join(here, 'outside-consumer.mts'), join(project, 'outside-consumer.mts'))
  // Node does not strip types inside node_modules, so pack the real validator as JavaScript.
  add('@aiur/shared-contracts', '1.0.0', {
    'declaration.js': stripTypeScriptTypes(readFileSync(join(owner, 'src/declaration.ts'), 'utf8')),
    'fixtures/versions.json': readFileSync(join(owner, 'fixtures/versions.json'), 'utf8'),
  }, { '.': './declaration.js', './fixtures/*': './fixtures/*' })
  function read(packages: string[], forms: object[] = [], wires: string[] = []) {
    const ran = node(['--import', './offline.mjs', 'app.mjs', json({ packages, forms, wires })])
    assert.equal(ran.status, 0, ran.stderr)
    return JSON.parse(ran.stdout)
  }
  return { project, marker, node, operation, read }
}

test('help and form checks work from packed data, offline and without the handler', t => {
  const { project, marker, node, operation, read } = outside(t)
  operation('quota-command', '1.0.0', accounts, false)
  operation('sample-library', '1.0.0', notes)
  assert.equal(existsSync(join(project, 'node_modules/quota-command/handler.js')), false)
  const forms = [{ accountRef: 'acct_7F' }, {}, { accountRef: 7, days: 1.5 }, { accountRef: 'acct_7F', extra: true }]
  const checks = [[], ['accountRef is missing'], ['accountRef is invalid', 'days is invalid'], ['form is invalid']]
  const fields = '  accountRef <string> required\n  days <integer>'
  assert.deepEqual(read(['quota-command', 'sample-library'], forms), { refused: [], wires: [], operations: [
    { id: 'quota.windows', cliPath: ['accounts'], help: 'Show quota windows\nUsage: aiur accounts\nExample: aiur accounts --json\n' + fields, checks },
    { id: 'sample.read', help: 'sample.read (library only)\n' + fields, checks },
  ] })
  assert.equal(existsSync(marker), false)
  // Controls: the marker and the network stop both work when something does use them.
  assert.equal(node(['--input-type=module', '--eval', "await import('sample-library')"]).status, 0)
  assert.equal(existsSync(marker), true)
  assert.equal(node(['--import', './offline.mjs', '--input-type=module', '--eval', "await fetch('http://127.0.0.1:40009')"]).status, 97)
})

test('an unsupported command upgrade is refused and the library keeps working', t => {
  const { marker, operation, read } = outside(t)
  operation('quota-command', '1.0.0', accounts)
  operation('sample-library', '1.0.0', notes)
  const both = ['quota-command', 'sample-library'], ids = (view: any) => view.operations.map((o: any) => o.id)
  assert.deepEqual(ids(read(both)), ['quota.windows', 'sample.read'])
  operation('quota-command', '2.0.0', { ...accounts, major: 2 })
  const upgraded = read(both, [{}])
  assert.deepEqual(upgraded.refused, [{ package: 'quota-command', refused: 'unsupportedMajor' }])
  assert.deepEqual(ids(upgraded), ['sample.read'])
  assert.deepEqual(upgraded.operations[0].checks, [['accountRef is missing']])
  // Restoring the old version recovers it.
  operation('quota-command', '1.0.1', accounts)
  assert.deepEqual(read(both).refused, [])
  // A path conflict, a malformed declaration and an absent package each refuse only themselves.
  operation('copycat', '1.0.0', { ...accounts, owner: 'other', operation: 'other.read' })
  operation('broken', '1.0.0', { ...notes, operation: 'broken.read', effect: 'magic' })
  const mixed = read(['quota-command', 'copycat', 'broken', 'absent', 'sample-library'])
  assert.deepEqual(mixed.refused, [{ package: 'copycat', refused: 'duplicate' }, { package: 'broken', refused: 'invalid effect' }, { package: 'absent', refused: 'unavailable' }])
  assert.deepEqual(ids(mixed), ['quota.windows', 'sample.read'])
  assert.equal(existsSync(marker), false)
})

// Compare only what the fixture asks for. Unknown optional fields may be kept or dropped.
function disagreements(read: (wire: string) => any) {
  return versions.cases.filter(({ wire, expect }: any) => {
    const got = read(wire)
    if (expect.reject) return got.reject !== expect.reject || 'result' in got || 'error' in got
    if (expect.error) return got.error?.code !== expect.error.code
    return Buffer.from(String(got.result?.revision)).toString('hex') !== expect.revisionUtf8Hex
  }).map((row: any) => row.name)
}

test('the packed Node reader agrees with every wire fixture', t => {
  const { read } = outside(t)
  const wires = versions.cases.map((row: any) => row.wire), got = read([], [], [...wires, 'not json', 'null']).wires
  assert.ok(wires.length > 0)
  assert.deepEqual(disagreements(wire => got[wires.indexOf(wire)]), [])
  assert.deepEqual(got.slice(-2), [{ reject: 'invalid' }, { reject: 'invalid' }])
  // Control: a reader that ignores the major is caught.
  assert.deepEqual(disagreements(wire => got[wires.indexOf(wire.replace('"major":99,"result":{', '"major":1,"result":{'))] ?? { result: JSON.parse(wire).result }),
    ['unsupported major'])
})

// The reader takes one message on standard input and prints one JSON outcome:
// {"result":{…}}, {"error":{"code":…}} or {"reject":"invalid" | "unsupportedMajor"}.
const rust = process.env.AIUR_RUST_READER
test('a separate Rust reader agrees with every wire fixture', { skip: !rust && 'unverified: set AIUR_RUST_READER to a built reader' }, () => {
  assert.deepEqual(disagreements(wire => {
    const ran = spawnSync(rust!, [], { input: wire, encoding: 'utf8', timeout: 10_000 })
    assert.equal(ran.status, 0, ran.stderr)
    return JSON.parse(ran.stdout)
  }), [])
})
