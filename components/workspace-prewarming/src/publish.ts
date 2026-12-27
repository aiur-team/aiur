import { createHash } from 'node:crypto'
import {
  closeSync, constants, copyFileSync, lstatSync, mkdirSync, openSync, readFileSync, readSync,
  realpathSync, renameSync, rmSync, writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'

type Entry = { path: string, kind: 'file', digest: string } | { path: string, kind: 'bound' }
type Cold = { cold: 'busy' | 'timeout' | 'invalid' }
type Result = Cold | { manifest: string, manifestDigest: string }
type Reply<T> = T | Promise<T>
type Grant = {
  current(): boolean
  drained(): Reply<boolean>
  release(): Reply<void>
}
type Host = {
  approved(key: string): boolean
  nowMs(): number
  admit(key: string, deadlineMs: number): Reply<Grant | null>
  setup(work: string, key: string, deadlineMs: number): Reply<readonly Entry[] | null>
}
type Input = { root: string, key: string, deadlineMs: number }

const digest = (value: unknown) => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')

/** @internal Check the caller's current setup identity, approval and time before an effect. */
export function refused({ key, deadlineMs }: Input, host: Pick<Host, 'approved' | 'nowMs'>): Cold | undefined {
  if (!digest(key) || !Number.isSafeInteger(deadlineMs) || deadlineMs < 0 ||
    host.approved(key) !== true) return { cold: 'invalid' }
  const now = host.nowMs()
  if (!Number.isSafeInteger(now) || now < 0) return { cold: 'invalid' }
  if (now >= deadlineMs) return { cold: 'timeout' }
}

/** @internal Use absolute physical paths. A link in any ancestor disqualifies the tree. */
export function directory(path: string) {
  if (realpathSync.native(path) !== path || !lstatSync(path).isDirectory() || dirname(path) === path) {
    throw new Error('invalid seed directory')
  }
}

/** @internal Recheck ownership across host calls before using or removing a private directory. */
export function ownership(path: string) {
  directory(path)
  const owner = lstatSync(path, { bigint: true })
  return () => {
    directory(path)
    const now = lstatSync(path, { bigint: true })
    if (owner.dev !== now.dev || owner.ino !== now.ino) throw new Error('directory replaced')
  }
}

function regular(path: string) {
  const stat = lstatSync(path)
  if (!stat.isFile() || stat.nlink !== 1 || realpathSync.native(path) !== path) {
    throw new Error('invalid seed file')
  }
  return path
}

function declarations(raw: unknown): Entry[] {
  if (!Array.isArray(raw)) throw new Error('missing setup result')
  const names = new Set<string>()
  const entries = Array.from(raw, ({ path, kind, digest: expected }): Entry => {
    if (typeof path !== 'string' || !path.isWellFormed() || names.has(path) || /[:\\\0]/.test(path) ||
      path.split('/').some(part => !part || part === '.' || part === '..' || part.toLowerCase() === '.git')) {
      throw new Error('invalid output path')
    }
    names.add(path)
    if (kind === 'bound') return { path, kind }
    if (kind === 'file' && digest(expected)) return { path, kind, digest: expected }
    throw new Error('invalid output kind or checksum')
  })
  for (const path of names) {
    for (let parent = dirname(path); parent !== '.'; parent = dirname(parent)) {
      if (names.has(parent)) throw new Error('output also declared as a directory')
    }
  }
  return entries
}

function verify(path: string, expected: string) {
  const hash = createHash('sha256')
  const buffer = Buffer.allocUnsafe(64 * 1024)
  const fd = openSync(regular(path), 'r')
  try {
    for (let n; (n = readSync(fd, buffer));) hash.update(buffer.subarray(0, n))
  } finally {
    closeSync(fd)
  }
  if (hash.digest('hex') !== expected) throw new Error('damaged output')
}

function files(from: string, entries: Entry[], to?: string) {
  directory(from)
  for (const entry of entries) {
    if (entry.kind === 'bound') continue
    const source = join(from, entry.path)
    if (!to) {
      verify(source, entry.digest)
      continue
    }
    const dest = join(to, entry.path)
    mkdirSync(dirname(dest), { recursive: true })
    copyFileSync(regular(source), dest, constants.COPYFILE_EXCL)
    verify(dest, entry.digest)
  }
}

/** @internal Check a generation in place or verify its private copies against a pinned receipt. */
export function inspect(folder: string, key: string, copy?: { to: string, manifestDigest: string }) {
  directory(folder)
  const raw = readFileSync(regular(join(folder, 'manifest.json')))
  const manifest = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw)
  const manifestDigest = readFileSync(regular(join(folder, 'manifest.sha256')), 'utf8')
  if (sha256(manifest) !== manifestDigest || (copy && manifestDigest !== copy.manifestDigest)) {
    throw new Error('damaged manifest')
  }
  const saved = JSON.parse(manifest)
  if (saved.key !== key) throw new Error('wrong generation')
  const entries = declarations(saved.entries)
  files(join(folder, 'files'), entries, copy?.to)
  return { receipt: { manifest, manifestDigest }, entries }
}

function stage(lock: string, work: string, key: string, outputs: readonly Entry[]) {
  const ready = join(lock, 'ready')
  const entries = declarations(outputs)
  const manifest = JSON.stringify({ key, entries })
  mkdirSync(ready)
  mkdirSync(join(ready, 'files'))
  files(work, entries, join(ready, 'files'))
  writeFileSync(join(ready, 'manifest.json'), manifest, { flag: 'wx' })
  writeFileSync(join(ready, 'manifest.sha256'), sha256(manifest), { flag: 'wx' })
  return { ready, manifest }
}

async function publish(input: Input, host: Host): Promise<Result> {
  const { root, key, deadlineMs } = input
  const target = join(root, key)
  const lock = join(root, '.' + key + '.build')
  const stop = refused(input, host)
  if (stop) return stop
  directory(root)
  const hit = () => inspect(target, key).receipt
  if (lstatSync(target, { throwIfNoEntry: false })) return hit()
  try {
    mkdirSync(lock, 0o700)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return { cold: 'busy' }
    throw error
  }

  const locked = ownership(lock)
  let grant: Grant | null = null
  let safeToRelease = true
  try {
    if (lstatSync(target, { throwIfNoEntry: false })) return hit()
    const slot = await host.admit(key, deadlineMs)
    if (!slot) return { cold: 'busy' }
    grant = slot
    if (typeof slot.drained !== 'function' || typeof slot.release !== 'function') return { cold: 'invalid' }
    const check = (): Cold | undefined => {
      const denied = refused(input, host)
      if (denied) return denied
      if (slot.current() !== true) return { cold: 'busy' }
      locked()
    }
    const beforeSetup = check()
    if (beforeSetup) return beforeSetup
    const work = join(lock, 'work')
    mkdirSync(work)

    let outputs
    safeToRelease = false
    try {
      outputs = await host.setup(work, key, deadlineMs)
    } finally {
      safeToRelease = await grant.drained() === true
    }
    if (!safeToRelease || !outputs) return { cold: 'invalid' }
    const beforeStage = check()
    if (beforeStage) return beforeStage
    const { ready, manifest } = stage(lock, work, key, outputs)
    const { receipt } = inspect(ready, key)
    if (manifest !== receipt.manifest) return { cold: 'invalid' }
    const beforeRename = check()
    if (beforeRename) return beforeRename
    if (lstatSync(target, { throwIfNoEntry: false })) return { cold: 'invalid' }
    renameSync(ready, target)
    return receipt
  } finally {
    if (safeToRelease) {
      try {
        locked()
        rmSync(lock, { recursive: true })
      } finally {
        await grant?.release()
      }
    }
  }
}

/**
 * Publish a single local generation for a prepareSeed build callback.
 * @param input - Existing private, canonical cache root, setup key and absolute deadline in host milliseconds.
 * @param host - Recheck current inputs and approval in approved. Admit against remaining host and volume
 * capacity, including other reservations. Only the trusted host writes this cache. Honor the deadline and
 * run the recipe in work. Return its declared files with SHA-256 digests and mark path-bound folders bound.
 * Confirm all helpers exited in drained. Without that proof BO-28 must retain the grant and lock for recovery.
 * @returns A checked UTF-8 manifest and SHA-256 digest, or a cold fallback. Contention returns immediately.
 */
export async function publishSeed(input: Input, host: Host): Promise<Result> {
  try {
    const request = { ...input }
    const result = await publish(request, host)
    return 'cold' in result ? result : refused(request, host) ?? result
  } catch {
    return { cold: 'invalid' }
  }
}
