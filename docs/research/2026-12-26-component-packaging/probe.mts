// Node 24, npm 11. Run offline with two absolute paths to trusted esbuild and tsc executables.
// This is a synthetic fixture. It does not import or pack the checkout.
// Use a private, writable directory outside any checkout.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, sep } from 'node:path'

const [, , esbuild, tsc] = process.argv
assert.ok(esbuild && tsc && isAbsolute(esbuild) && isAbsolute(tsc))
for (let dir = realpathSync('.'); ; dir = dirname(dir)) {
  for (const name of ['node_modules', 'package.json', '.npmrc']) {
    assert.ok(!existsSync(join(dir, name)), 'Choose an isolated folder outside any package tree')
  }
  if (dirname(dir) === dir) break
}
const root = mkdtempSync(join(process.cwd(), 'component-fixture-'))
const env = { HOME: root, TMPDIR: root, PATH: dirname(process.execPath), COREPACK_ENABLE_NETWORK: '0',
  npm_config_offline: 'true', npm_config_ignore_scripts: 'true',
  npm_config_globalconfig: join(root, 'global.npmrc'), npm_config_userconfig: join(root, 'user.npmrc'),
  npm_config_audit: 'false', npm_config_fund: 'false', npm_config_update_notifier: 'false', npm_config_cache: join(root, '.cache') }
function run(cwd: string, command: string, args: string[], error?: RegExp) {
  const r = spawnSync(command, args, { cwd, env, timeout: 30000, encoding: 'utf8' })
  if (r.error) throw r.error
  if (error) {
    assert.ok(r.status && r.status > 0)
    assert.match(r.stdout + r.stderr, error)
  } else assert.equal(r.status, 0, r.stdout + r.stderr)
  return r.stdout.trim()
}
const read = (file: string) => JSON.parse(readFileSync(file, 'utf8'))
const put = (file: string, body: object | string) => writeFileSync(file, typeof body === 'string' ? body : JSON.stringify(body))
function pack(name: string, fields: object, files: Record<string, string>) {
  const dir = join(root, name)
  mkdirSync(dir)
  put(join(dir, 'package.json'), { name, version: '1.0.0', type: 'module', files: Object.keys(files), ...fields })
  for (const [file, text] of Object.entries(files)) put(join(dir, file), text)
  const [{ filename }] = JSON.parse(run(dir, 'npm', ['pack', '--json']))
  return join(dir, filename)
}
function contents(project: string, dir: string) {
  return readdirSync(join(project, dir), { recursive: true, withFileTypes: true })
    .filter(file => !file.isDirectory())
    .map(file => relative(project, join(file.parentPath, file.name)).split(sep).join('/')).sort()
}
function checkInstall(project: string, selected: boolean) {
  const host = 'node_modules/trial-host'
  const voice = 'node_modules/trial-voice'
  const lock = Object.keys(read(join(project, 'package-lock.json')).packages).filter(Boolean).sort()
  assert.deepEqual(lock, selected ? [host, voice] : [host])
  const files = contents(project, 'node_modules').filter(f => f !== 'node_modules/.package-lock.json')
  assert.deepEqual(files, [
    ...['index.d.ts', 'index.js', 'package.json', 'status.d.ts', 'status.js'].map(f => host + '/' + f),
    ...(selected ? ['package.json', 'voice.d.ts', 'voice.js'].map(f => voice + '/' + f) : []),
  ])
  console.log('Installed', lock.length, 'packages and', files.length, 'package files.')
}
try {
  console.log(process.platform, process.arch, process.version, run(root, 'npm', ['--version']), run(root, esbuild, ['--version']), run(root, tsc, ['--version']))
  const voice = pack('trial-voice', { exports: './voice.js' }, {
    'voice.js': "globalThis.loads = (globalThis.loads || 0) + 1; export const voice = '" + 'v'.repeat(16384) + "'",
    'voice.d.ts': 'export declare const voice: string',
  })
  const peers = { peerDependencies: { 'trial-voice': '^1' }, peerDependenciesMeta: { 'trial-voice': { optional: true } } }
  const host = pack('trial-host', { ...peers, exports: {
    '.': { types: './index.d.ts', default: './index.js' },
    './status': { types: './status.d.ts', default: './status.js' },
  } }, {
    'status.js': "export const status = () => 'ready'",
    'status.d.ts': "export declare const status: () => 'ready'",
    'index.js': "export { status } from './status.js'; export async function speak() { return (await import('trial-voice')).voice }",
    'index.d.ts': "export { status } from './status.js'; export declare function speak(): Promise<typeof import('trial-voice').voice>",
  })
  const styles = (name: string, sideEffects: boolean | string[]) => pack(name, { sideEffects, exports: './ui.js' },
    { 'ui.js': "import './register.js'; export const label = 'ready'", 'register.js': "import './style.css'; globalThis.styleRegistered = true", 'style.css': '.badge { color: red }' })
  const project = join(root, 'client')
  mkdirSync(project)
  put(join(project, 'package.json'), { name: 'trial-client', private: true, type: 'module' })
  const install = (...files: string[]) => run(project, 'npm', ['install', '--offline', '--ignore-scripts', ...files])
  const observe = (js: string) => run(project, process.execPath, ['--no-global-search-paths', '--input-type=module', '--eval',
    js + '; console.log(globalThis.loads || 0)'])
  const types = (entry: string, error?: RegExp) => {
    put(join(project, 'check.mts'), "import { status } from '" + entry + "'; const result: 'ready' = status()")
    run(project, tsc, ['--noEmit', '--strict', '--module', 'NodeNext', '--target', 'ES2022', 'check.mts'], error)
  }
  function build(id: string, source: string, split = true, expected = 'ready') {
    put(join(project, 'client.js'), source)
    run(project, esbuild, ['client.js', '--minify', '--bundle', '--format=esm', ...(split ? ['--splitting'] : []), '--outdir=' + id, '--metafile=meta.json'])
    const outputs = read(join(project, 'meta.json')).outputs as Record<string, { bytes: number, inputs: Record<string, { bytesInOutput: number }>, imports: unknown[] }>
    const files = Object.values(outputs)
    const paths = contents(project, id)
    assert.deepEqual(paths, Object.keys(outputs).sort())
    const emitted = paths.reduce((total, path) => total + statSync(join(project, path)).size, 0)
    assert.equal(emitted, files.reduce((total, f) => total + f.bytes, 0))
    const voiceBytes = files.reduce((total, f) => total + (f.inputs['node_modules/trial-voice/voice.js']?.bytesInOutput || 0), 0)
    const css = files.some(f => Object.keys(f.inputs).some(name => name.endsWith('/style.css') && f.inputs[name].bytesInOutput > 0))
    const actual = run(project, process.execPath, ['--no-global-search-paths', '--input-type=module', '--eval',
      "await import('./" + id + "/client.js'); console.log(JSON.stringify([!!globalThis.styleRegistered,globalThis.loads||0]))"])
    const [value, record, ...unexpected] = actual.split(/\r?\n/)
    assert.equal(value, expected, id + ' returned the wrong result')
    assert.deepEqual(unexpected, [])
    const [registered, loads] = JSON.parse(record)
    assert.equal(loads, id === 'speech' ? 1 : 0, id + ' evaluated an unexpected peer')
    console.log(id, JSON.stringify({ files: files.length, emitted, voiceBytes, css, registered, imports: files.map(f => f.imports.length) }))
    return { emitted, voiceBytes, css, registered, imports: files.reduce((n, f) => n + f.imports.length, 0) }
  }

  install(host)
  checkInstall(project, false)
  const call = "import {status} from 'trial-host'; if (status() !== 'ready') throw Error('wrong status in trial-host')"
  function status() {
    assert.equal(observe(call), '0')
    assert.equal(observe(call.replaceAll('trial-host', 'trial-host/status')), '0')
  }
  status()
  types('trial-host/status')
  types('trial-host', /TS2307.*trial-voice/)
  const statusOnly = "import { status } from 'trial-host'; console.log(status())"
  const statusDirect = statusOnly.replace('trial-host', 'trial-host/status')
  const bare = build('bare', statusDirect)
  assert.equal(bare.voiceBytes, 0)
  assert.equal(bare.imports, 0)
  put(join(project, 'client.js'), statusOnly)
  run(project, esbuild, ['client.js', '--bundle', '--format=esm', '--splitting', '--outdir=missing'], /Could not resolve "trial-voice"/)
  console.log('Absent peer. Node status and direct entry work. Aggregate types and aggregate bundle fail.')
  install(voice)
  checkInstall(project, true)
  types('trial-host')
  status()
  assert.equal(observe(call + "; await import('trial-voice')"), '1')
  assert.equal(observe("import { speak } from 'trial-host'; await speak(); await speak()"), '1')
  console.log('Chosen peer. Status loads 0 times, eager status mutant loads once, two speak calls load once.')
  const barrel = build('barrel', statusOnly)
  assert.ok(barrel.voiceBytes >= 16384)
  assert.equal(barrel.imports, 0)
  assert.equal(build('unsplit', statusOnly, false).voiceBytes, 0)
  assert.deepEqual(build('direct', statusDirect), bare)
  const speech = build('speech', "import { speak } from 'trial-host'; console.log(await speak())", true, 'v'.repeat(16384))
  assert.ok(speech.voiceBytes >= 16384 && speech.imports > 0)
  run(project, 'npm', ['uninstall', '--offline', '--ignore-scripts', 'trial-voice'])
  checkInstall(project, false)
  status()
  assert.deepEqual(build('removed', statusDirect), bare)
  install(styles('trial-pure', false), styles('trial-css', ['**/*.css']), styles('trial-registered', ['./register.js', '**/*.css']))
  const ui = (id: string) => build(id, "import { label } from '" + id + "'; console.log(label)")
  for (const id of ['trial-pure', 'trial-css']) {
    const result = ui(id)
    assert.ok(result.css && !result.registered)
  }
  const chosen = ui('trial-registered')
  assert.ok(chosen.registered && chosen.css)
} finally {
  rmSync(root, { recursive: true, force: true })
}
