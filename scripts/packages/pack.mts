import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createHash } from 'node:crypto'
import { promisify } from 'node:util'
import { compile } from './compile.mts'
import { inventory, root, select, type Owner } from './index.mts'
import { waitForInstall } from './installs.mts'

type Pack = { name: string, filename: string, size: number, files: {path: string}[], integrity: string }

function command(home: string, cwd: string, args: string[]) {
  return ['npm', [...args, '--prefix', cwd, '--workspaces=false', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', '--no-update-notifier'], {
    cwd, env: {
      HOME: home, PATH: dirname(process.execPath), TMPDIR: home, npm_config_cache: join(home, 'cache'),
      npm_config_userconfig: join(home, 'user.npmrc'), npm_config_globalconfig: join(home, 'global.npmrc'),
    }, encoding: 'utf8', timeout: 60_000,
  }] as const
}

/** No inherited npm configuration or credentials. Arguments are paths to local, reviewed inputs. */
export function npm(home: string, cwd: string, args: string[]) {
  return execFileSync(...command(home, cwd, args))
}

const execute = promisify(execFile)

/** Run the same isolated command without blocking another independent consumer. */
export async function npmAsync(home: string, cwd: string, args: string[]) {
  const [file, argv, { timeout, ...options }] = command(home, cwd, args)
  const signal = AbortSignal.timeout(timeout)
  await waitForInstall(execute(file, argv, { ...options, signal }))
  signal.throwIfAborted()
}

function stage(owner: Owner, work: string, compiled: Map<string,string>) {
  const target = join(work, owner.slug)
  mkdirSync(join(target, 'dist'), { recursive: true })
  copyFileSync(join(owner.dir, 'package.json'), join(target, 'package.json'))
  for (const file of ['LICENSE','NOTICE']) copyFileSync(join(root, file), join(target, file))
  for (const file of owner.manifest.files) {
    if (file === 'NOTICE') continue
    if (file.endsWith('.css')) copyFileSync(owner.inputs.get(file.slice(5))!, join(target, file))
    else {
      const content = compiled.get(owner.slug + '/' + file)
      assert(content, 'Missing compiled entry ' + file)
      writeFileSync(join(target, file), content)
    }
  }
  return target
}

/** Build local tarballs without installing other owners or touching a registry. */
export function pack(output: string, names: string[], peers = false) {
  const owners = inventory(names), selected = select(owners, names, peers)
  const dir = realpathSync(output)
  assert.equal(readdirSync(dir).length, 0, 'Choose a new empty output directory')
  const compiled = compile(owners, selected)
  const work = mkdtempSync(join(dir, 'build-'))
  try {
    const stages = selected.map(owner => stage(owner, work, compiled))
    const rows: Pack[] = JSON.parse(npm(work, work, ['pack', '--json', '--pack-destination', dir, ...stages]))
    assert.equal(rows.length, selected.length)
    return selected.map(owner => {
      const row = rows.find(item => item.name === owner.manifest.name)
      assert(row && /^[\w.-]+\.tgz$/.test(row.filename))
      const contents = row.files.map(item => item.path).sort()
      assert.deepEqual(contents, ['package.json', 'LICENSE', ...owner.manifest.files].sort())
      const file = join(dir, row.filename)
      const integrity = 'sha512-' + createHash('sha512').update(readFileSync(file)).digest('base64')
      assert.equal(row.integrity, integrity)
      return { owner, file, contents, integrity, size: row.size }
    })
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

if (import.meta.main) {
  const [, , dir, ...names] = process.argv
  if (!dir) throw Error('Usage: node scripts/packages/pack.mts EMPTY_DIRECTORY SLUG ...')
  for (const { file, size, integrity } of pack(dir, names)) console.log(file, size, integrity)
}
