import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { prepare } from '../../workspace-manager/prepare.ts'
import { createManaged, type CreateRequest, type ManagedHost } from '../../workspace-manager/worktree.ts'
import { directory, inspect, publishSeed } from '../src/publish.ts'
import { restoreSeed } from '../src/restore.ts'
import { prepareSeed } from '../src/seed.ts'

type Reply<T> = T | Promise<T>

/** One new managed worktree, pinned to the approved full ref and commit until handoff. */
export type ReadyRequest = Omit<CreateRequest, 'ref' | 'seedDigest'> & { ref: string, deadlineMs: number }

/** Caller-owned local tools and approved setup operations. No command is read from a checkout. */
export type ReadyHost = {
  managed: Omit<ManagedHost, 'restore'>
  project: string
  recipe: string
  inputs: readonly string[]
  root?: string
  portable?: readonly string[]
  bound?: readonly string[]
  admit?: Parameters<typeof publishSeed>[1]['admit']
  /** Check the approved project, ref, recipe and active writer reservation. */
  current(request: ReadyRequest): boolean
  /** Probe required tools. Native means no portable installation is needed. */
  tools(): { toolchain: string, envDigest: string, native: boolean } | undefined
  /** Run only the trusted local step. Return true after the step and its helpers have finished. */
  setup?(folder: string, step: 'portable' | 'bound', deadlineMs: number): Reply<boolean>
  /** Exercise actual required features in the checkout, including any local products. */
  verify(checkout: string, deadlineMs: number): Reply<boolean>
}

type Build = ReturnType<typeof publishSeed>
type Seed = Extract<Awaited<ReturnType<typeof prepareSeed>>, { key: string }>
const held = (reason: string) => ({ kind: 'held' as const, reason })
const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex')
const present = (path: string) => lstatSync(path, { throwIfNoEntry: false }) !== undefined
const overlap = (a: string, b: string) => a === b || a.startsWith(b + sep) || b.startsWith(a + sep)

// A missing directory can still have an ancestor pointing into the seed store.
function direct(path: string) {
  if (resolve(path) !== path) return false
  let parent = path
  while (!present(parent)) parent = dirname(parent)
  return realpathSync.native(parent) === parent
}

function git({ repo, deadlineMs }: ReadyRequest, ...args: string[]) {
  const remaining = deadlineMs - Date.now()
  if (remaining <= 0) throw Error('expired')
  return execFileSync('git', ['--no-optional-locks', '--literal-pathspecs', ...args], {
    cwd: repo, timeout: Math.min(remaining, 10_000), maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
    env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1' },
  })
}

function named(path: string) {
  return typeof path === 'string' && !/[:\\\p{Cc}]/u.test(path) && path.split('/').every(part =>
    !!part && !/^(\.|\.\.|\.git|\.env(\..*)?|\.npmrc|\.yarnrc(\.yml)?|\.netrc|\.gitconfig)$/i.test(part))
}

function file(folder: string, name: string) {
  const path = join(folder, name), stat = lstatSync(path)
  if (!stat.isFile() || stat.nlink !== 1 || realpathSync.native(path) !== path) throw Error('not private')
  return hash(readFileSync(path))
}

// Read only approved regular blobs from the pinned commit. Never copy the working directory.
function inputs(request: ReadyRequest, names: readonly string[]) {
  return names.map(name => {
    const row = git(request, 'ls-tree', '-z', request.revision, '--', name).toString()
    if (!/^100(644|755) blob /.test(row) || !row.endsWith('\t' + name + '\0')) throw Error('missing input')
    const bytes = git(request, 'cat-file', 'blob', request.revision + ':' + name)
    return { name, bytes, digest: hash(bytes) }
  })
}

function profile(host: ReadyHost) {
  return JSON.stringify([host.project, host.recipe, host.inputs, host.portable, host.bound, host.root])
}

/** Wait for the setup of another caller, at most until this caller's own deadline. The setup goes on either way. */
function share(pending: Build, deadlineMs: number): Build {
  const expired = Promise.withResolvers<Awaited<Build>>()
  // A longer delay than this would fire at once.
  const delay = Math.min(deadlineMs - Date.now(), 2 ** 31 - 1)
  const timer = setTimeout(() => expired.resolve({ cold: 'timeout' }), delay)
  return Promise.race([pending, expired.promise]).finally(() => clearTimeout(timer))
}

async function warm(host: ReadyHost, running: Map<string, Build>, root: string, input: Parameters<typeof prepareSeed>[0],
  files: ReturnType<typeof inputs>, approved: () => boolean) {
  const { portable = [], bound = [], admit } = host
  directory(root)
  let unavailable = false, shared = false
  const result = await prepareSeed(input, {
    approved, nowMs: Date.now,
    read(key) {
      const folder = join(root, key)
      if (!present(folder)) return null
      try {
        const { entries, receipt } = inspect(folder, key)
        const expected = [...portable.map(path => ['file', path]), ...bound.map(path => ['bound', path])]
        if (JSON.stringify(entries.map(entry => [entry.kind, entry.path])) === JSON.stringify(expected)) return receipt
      } catch { /* A damaged local seed can be left alone. */ }
      unavailable = true
      return { cold: 'invalid' }
    },
    async build(key, deadlineMs) {
      const pending = running.get(key)
      if (pending) {
        shared = true
        return share(pending, deadlineMs)
      }
      if (!admit) return { cold: 'busy' }
      const build = publishSeed({ root, key, deadlineMs }, {
        approved, nowMs: Date.now, admit,
        async setup(work) {
          for (const { name, bytes } of files) {
            const path = join(work, name)
            mkdirSync(dirname(path), { recursive: true })
            writeFileSync(path, bytes, { flag: 'wx' })
          }
          if (!approved() || await host.setup?.(work, 'portable', deadlineMs) !== true) return null
          return [
            ...portable.map(path => ({ path, kind: 'file' as const, digest: file(work, path) })),
            ...bound.map(path => ({ path, kind: 'bound' as const })),
          ]
        },
      })
      running.set(key, build)
      try { return await build }
      finally { running.delete(key) }
    },
  })
  // An expired caller is no longer approved either. Name the cause it can act on.
  if (shared && Date.now() >= input.deadlineMs) return { cold: 'timeout' as const }
  return unavailable ? undefined : result
}

/**
 * Prepare a new worktree per attempt using one host for parallel writers.
 * @returns A checked ownership receipt or a hold. The manager retains interrupted and unverified checkouts.
 */
export function createReadyHost(host: ReadyHost) {
  const running = new Map<string, Build>()
  return async function ready(input: ReadyRequest) {
    const request = Object.freeze({ ...input })
    const { repo, revision, ref, deadlineMs } = request
    const { project, recipe, root, portable = [], bound = [], managed } = host
    try {
      const names = [...host.inputs, ...portable, ...bound]
      if (!/^refs\/(heads|remotes)\/.+/.test(ref) || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(revision) ||
          !project.trim() || !recipe.trim() || !Number.isSafeInteger(deadlineMs) || deadlineMs <= Date.now() ||
          !names.every(named) || names.length !== new Set(names).size || host.current(request) !== true) return held('inputs')
      directory(repo)
      const separate = () => direct(request.path) && (root === undefined ||
        direct(root) && !overlap(root, repo) && !overlap(root, request.path))
      if (!separate()) return held('inputs')
      if (present(request.path)) return held('occupied')
      const snapshot = profile(host), tools = host.tools()
      if (!tools?.toolchain.trim() || !tools.envDigest.trim() || typeof tools.native !== 'boolean') return held('tools')
      const { native, toolchain, envDigest } = tools
      const approved = () => {
        const now = host.tools()
        return now?.toolchain === toolchain && now.envDigest === envDigest && now.native === native &&
          snapshot === profile(host) && separate() && host.current(request) === true && Date.now() < deadlineMs &&
          git(request, 'show-ref', '--hash', '--verify', '--', ref).toString().trim() === revision
      }
      if (!approved()) return held('inputs')
      const files = inputs(request, host.inputs)
      const matches = (checkout: string) => files.every(({ name, digest }) => file(checkout, name) === digest)
      let seed: Seed | undefined
      if (!native && portable.length && root && present(root)) {
        const result = await warm(host, running, root, {
          project, revision, recipeDigest: hash(JSON.stringify([recipe, portable, bound])),
          lockDigests: files.map(({ name, digest }) => ({ name, digest })),
          toolchain: JSON.stringify([toolchain, process.version, process.versions.modules]),
          platform: process.platform, arch: process.arch, envDigest, deadlineMs,
        }, files, approved)
        if (result && 'cold' in result) return held(result.cold)
        seed = result
      }
      if (!approved()) return held('inputs')
      // A replay may refer to a checkout already edited by its worker. Never run setup there.
      if (present(request.path) || managed.exclusive(records => records.all().some(item => item.attempt === request.attempt)))
        return held('occupied')
      let restored = false
      let fresh: string | undefined
      const managedRequest = Object.freeze({ ...request, seedDigest: seed?.manifestDigest })
      const checkout = await createManaged(managedRequest, {
        log: (id, note) => managed.log(id, note),
        exclusive: visit => managed.exclusive(records => visit({
          all: () => records.all(),
          save(record) {
            if (!record.made) {
              if (!separate() || record.path !== request.path || records.all().some(item => item.attempt === request.attempt))
                throw Error('changed reservation')
              fresh = record.ownershipRef
            }
            if (record.ownershipRef !== fresh) throw Error('different reservation')
            records.save(record)
          },
        })),
        async restore(checkout, manifestDigest) {
          if (!fresh || !root || !seed || seed.manifestDigest !== manifestDigest || !matches(checkout)) throw Error('changed checkout')
          const result = restoreSeed({ root, checkout, key: seed.key, manifestDigest, deadlineMs }, { approved, nowMs: Date.now })
          if ('cold' in result) return false
          if (JSON.stringify(result.skipped) !== JSON.stringify(bound)) throw Error('unexpected setup')
          restored = true
          return true
        },
      })
      if (typeof checkout === 'string') return held(checkout)
      const { path, head, ownershipRef } = checkout
      // The manager can also return an existing writer. Only the caller that reserved it may run setup.
      if (ownershipRef !== fresh) return held('occupied')
      const current = () => approved() && head === revision && matches(path) && managed.exclusive(records =>
        records.all().some(item => item.ownershipRef === ownershipRef && item.path === path && item.made))
      if (!current()) return held('checkout')
      if (!native && !restored) {
        if (!portable.length || await host.setup?.(path, 'portable', deadlineMs) !== true) return held('setup')
      }
      if (bound.length && (!current() || await host.setup?.(path, 'bound', deadlineMs) !== true)) return held('setup')
      if (!current() || await host.verify(path, deadlineMs) !== true) return held('verify')
      for (const name of [...(native ? [] : portable), ...bound]) file(path, name)
      if (!current()) return held('checkout')
      // Only the manager can validate its registration, branch and private ownership marker.
      const confirmed = await createManaged(managedRequest, {
        log: (id, note) => managed.log(id, note),
        exclusive: visit => managed.exclusive(records => visit({
          all: () => records.all(), save() { throw Error('confirmation is read only') },
        })),
      })
      if (typeof confirmed === 'string' || confirmed.ownershipRef !== ownershipRef || confirmed.head !== revision ||
          prepare({ mode: 'borrowed', repo, path, revision }) === 'mismatch' || !approved()) return held('checkout')
      const source = native ? 'native' as const : restored ? 'restored' as const : 'cold' as const
      return { kind: 'ready' as const, ...checkout, source }
    } catch { return held('unresolved') }
  }
}
