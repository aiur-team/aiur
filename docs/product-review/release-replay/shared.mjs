// Files for one disposable game only. No network clients, registry or deployment credentials.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

export const home = dirname(dirname(fileURLToPath(import.meta.url)))
assert.equal(tmpdir(), join(home, 'tmp'))
export const read = path => JSON.parse(readFileSync(path, 'utf8'))
export const save = (path, value) => writeFileSync(path, JSON.stringify(value, null, 2) + '\n',
  { flag: 'wx', flush: true })
export const bytes = path => readFileSync(path)
export const sha = (data, encoding = 'hex') => createHash('sha512').update(data).digest(encoding)
export const digest = path => 'sha512:' + sha(bytes(path))
export const baseEnv = { PATH: process.env.PATH, LANG: 'C', HOME: home, TMPDIR: tmpdir() }
export function npm(cwd, ...args) {
  return execFileSync('npm', [...args, '--offline', '--ignore-scripts', '--no-audit', '--no-fund',
    '--workspaces=false', '--cache', join(home, 'npm-cache')], {
    cwd, env: baseEnv, timeout: 20000, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8'
  })
}
export function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, timeout: 5000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...baseEnv, GIT_ALLOW_PROTOCOL: 'file', GIT_CONFIG_NOSYSTEM: '1' } })
}
export const planPath = join(home, 'plan.json')
export const fixture = join(home, 'fixture.json')
export const control = '@fixture/controls'
export const player = '@fixture/player'
export const packPath = (dir, name) => {
  assert([control, player].includes(name))
  return join(dir, name === control ? 'controls.tgz' : 'player.tgz')
}
export function filesMatch(dir, targets) {
  return targets.every(t => existsSync(packPath(dir, t.name)) && digest(packPath(dir, t.name)) === t.digest)
}
