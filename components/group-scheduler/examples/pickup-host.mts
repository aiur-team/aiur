import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { git } from '../../workspace-manager/inspection.ts'
import { privateRoot } from '../../workspace-manager/examples/local.mts'
import type { ReadyHost } from '../../workspace-prewarming/examples/ready.mts'

const inputs = ['.github/ci/package.json', '.github/ci/package-lock.json']
const reader = resolve(import.meta.dirname, '../../..')
const project = 'aiur-team/aiur'
const origin = 'https://github.com/' + project + '.git'

function directory(path: string) {
  if (realpathSync.native(path) !== path || !lstatSync(path).isDirectory()) throw Error('Unavailable directory')
}

function contains(root: string, path: string) {
  const part = relative(root, path)
  return !part || (part !== '..' && !part.startsWith('..' + sep) && !isAbsolute(part))
}

/** Read one bounded local file. The CLI never echoes its contents or path on failure. */
export function readInput(file: string): unknown {
  const info = lstatSync(file)
  if (!info.isFile() || info.size > 65_536) throw Error('Unreadable input')
  return JSON.parse(readFileSync(file, 'utf8'))
}

/** Bind a trusted host profile and a new absolute writer path, independently of the assignment. */
export function readHost(state: string, writer: string) {
  const data = readInput(join(privateRoot(state), 'host.json'))
  if (!data || typeof data !== 'object') throw Error('Missing host')
  const { holder, journal, repo, tools } = data as Record<string, unknown>
  if (typeof holder !== 'string' || typeof journal !== 'string' ||
      typeof repo !== 'string' || typeof tools !== 'string') throw Error('Missing host fields')
  directory(repo)
  directory(tools)
  directory(dirname(writer))
  if (resolve(writer) !== writer || lstatSync(writer, { throwIfNoEntry: false })) throw Error('Need a new folder')
  for (const root of [repo, reader, tools, state]) {
    if (contains(root, writer) || (root !== state && (contains(root, state) || contains(state, root))))
      throw Error('Keep private state and work separate')
  }
  if ([repo, reader].some(root => contains(root, tools) || contains(tools, root)))
    throw Error('Use tools outside the checkout')
  return { repo, holder, journal, tools, writer, state }
}

type Profile = ReturnType<typeof readHost>

/** Check the two local remote-tracking refs. The lead still verifies the live remote before acknowledgement. */
export function pinned(repo: string, branch: string, base: string) {
  const ref = (name: string) => git(repo, ['show-ref', '--verify', '--hash', '--', 'refs/remotes/origin/' + name])
  return git(repo, ['remote', 'get-url', '--all', 'origin']) === origin + '\n' &&
    ref('v1') === base + '\n' && ref(branch) === base + '\n' && git(reader, ['rev-parse', 'HEAD']) === base + '\n' &&
    git(reader, ['status', '--porcelain=v1', '--untracked-files=all']) === ''
}

function probe(root: string) {
  const files = inputs.map(name => readFileSync(join(reader, name)))
  const modules = join(root, 'node_modules')
  if (process.versions.node.split('.')[0] !== '24' ||
      !files.every((data, i) => data.equals(readFileSync(join(root, inputs[i].slice('.github/ci/'.length))))))
    throw Error('Need a matching isolated installation')
  const versions = JSON.parse(files[0].toString()).devDependencies
  for (const name of ['typescript', '@types/node']) {
    const installed = JSON.parse(readFileSync(join(modules, name, 'package.json'), 'utf8'))
    if (installed.name !== name || installed.version !== versions[name]) throw Error('Tool version changed')
  }
  const compiler = join(modules, 'typescript/bin/tsc')
  if (realpathSync.native(compiler) !== compiler || !lstatSync(join(modules, '@types/node/index.d.ts')).isFile())
    throw Error('Missing compiler or declarations')
  return {
    compiler, version: versions.typescript as string,
    tools: { native: true, envDigest: createHash('sha256').update(files[1]).digest('hex'),
      toolchain: process.versions.node + '-' + versions.typescript },
  }
}

/** Use only the host's existing compiler. No install or command from the worktree. */
export function localTools(host: Profile): Pick<ReadyHost, 'inputs' | 'project' | 'recipe' | 'tools' | 'verify'> {
  return {
    inputs, project, recipe: 'aiur-local-typescript',
    tools: () => probe(host.tools).tools,
    verify(cwd, deadline) {
      const { compiler, version } = probe(host.tools)
      const timeout = Math.min(10_000, deadline - Date.now())
      if (timeout <= 0) return false
      const output = execFileSync(process.execPath, [compiler, '--version'], {
        cwd, env: { PATH: process.env.PATH }, timeout, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
      })
      return output.trim() === 'Version ' + version && git(cwd, ['status', '--porcelain', '--ignored']) === ''
    },
  }
}
