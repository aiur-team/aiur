// Offline launcher microbenchmark only. Every arm replaces itself with the same local Git binary.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { arch, platform } from 'node:process'

const root = mkdtempSync(join(tmpdir(), 'aiur-launch-'))
const env = { PATH: process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: '/dev/null', GIT_ALLOW_PROTOCOL: 'file', LC_ALL: 'C' }
const run = (cmd: string[], expected = 0) => {
  const child = spawnSync(cmd[0], cmd.slice(1), { cwd: root, env, timeout: 15_000, encoding: 'utf8' })
  if (child.error) throw child.error
  assert.equal(child.status, expected, child.stderr)
  return child.stdout.trim()
}

function setup() {
  const repo = join(root, 'check out')
  mkdirSync(repo)
  const git = ['git', '-C', repo]
  run([...git, 'init', '--quiet', '--initial-branch=main'])
  run([...git, '-c', 'user.email=fixture@example.invalid', '-c', 'user.name=Fixture',
    'commit', '--quiet', '--allow-empty', '-m', 'fixture'])
  const executable = run(['sh', '-c', 'command -v git'])
  assert(executable.startsWith('/'))
  const source = join(root, 'forward.rs')
  const native = join(root, 'forward')
  writeFileSync(source, `use std::{env, os::unix::process::CommandExt, process::Command};
fn main() {
    let mut args = env::args_os().skip(1);
    let err = Command::new(args.next().unwrap()).args(args).exec();
    panic!("{}", err);
}`)
  run(['rustc', '--edition=2024', '-O', '-o', native, source])
  const arms = {
    direct: [],
    sh: ['sh', '-c', 'exec "$@"', 'forward'],
    bash: ['bash', '--norc', '--noprofile', '-c', 'exec "$@"', 'forward'],
    rust: [native],
    node: [process.execPath, '--no-warnings', '-e',
      'process.execve(process.argv[1], process.argv.slice(1), process.env)']
  }
  return { arms, check: [executable, '-C', repo, 'rev-parse', '--verify'] }
}

function measure() {
  const { arms, check } = setup()
  const command = [...check, 'HEAD']
  const hash = run(command)
  assert.match(hash, /^[0-9a-f]{40,64}$/)
  const order = Object.keys(arms) as (keyof typeof arms)[]
  for (const name of order) {
    run([...arms[name], ...check, 'refs/heads/missing'], 128)
    for (let i = 0; i < 5; i++) assert.equal(run([...arms[name], ...command]), hash)
  }
  const blocks: number[][] = []
  for (let round = 0; round < 120; round++) {
    const sample: number[] = []
    const rotation = [...order.slice(round % 5), ...order.slice(0, round % 5)]
    for (const name of (round % 10 < 5 ? rotation : rotation.reverse())) {
      const args = [...arms[name], ...command]
      const start = process.hrtime.bigint()
      const result = run(args)
      sample[order.indexOf(name)] = Number(process.hrtime.bigint() - start)
      assert.equal(result, hash)
    }
    blocks.push(sample)
  }
  const tools = [run(['git', '--version']), run(['rustc', '--version']), run(['bash', '--version']).split('\n')[0],
    process.version, platform, arch, run(['readlink', '-f', run(['sh', '-c', 'command -v sh'])])]
  const meta = { tools, order, unit: 'nanoseconds' }
  console.log(JSON.stringify(meta).slice(0, -1) + ',"blocks":[\n' + blocks.map(b => JSON.stringify(b)).join(',\n') + '\n]}')
}

try {
  measure()
} finally {
  rmSync(root, { recursive: true, force: true })
}
