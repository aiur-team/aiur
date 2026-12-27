import { createHash } from 'node:crypto'

type Setup = {
  project: string
  revision: string
  lockDigests: readonly { name: string, digest: string }[]
  recipeDigest: string
  toolchain: string
  platform: string
  arch: string
  envDigest: string
  deadlineMs: number
}
type Generation = { manifest: string, manifestDigest: string }
type Cold = { cold: 'busy' | 'invalid' | 'timeout' }
type Result = { key: string, manifestDigest: string, source: 'built' | 'hit' } | Cold | { cold: 'unknown-input' }
type Reply<T> = T | Promise<T>
type LocalCache = {
  nowMs(): number
  approved(key: string): boolean
  read(key: string, deadlineMs: number): Reply<Generation | Cold | null>
  build(key: string, deadlineMs: number): Reply<Generation | Cold>
}

const hash = (text: string) => createHash('sha256').update(text).digest('hex')

function present(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function fingerprint(input: Setup) {
  if (!Array.isArray(input?.lockDigests) || !input.lockDigests.length) return
  const fields = [input.project, input.revision, input.recipeDigest, input.toolchain,
    input.platform, input.arch, input.envDigest]
  if (!fields.every(present)) return
  const pairs = new Map<string, string>()
  for (const lock of input.lockDigests) {
    const { name, digest } = lock ?? {}
    if (!present(name) || !present(digest) || pairs.has(name)) return
    pairs.set(name, digest)
  }
  const locks = [...pairs].sort(([left], [right]) => left < right ? -1 : 1)
  return hash(JSON.stringify([fields, locks]))
}

function inspect(key: string, record: Generation | Cold, source: 'hit' | 'built'): Result {
  if ('cold' in record) {
    const { cold } = record
    return { cold: cold === 'busy' || cold === 'timeout' ? cold : 'invalid' }
  }
  const { manifest, manifestDigest } = record
  if (typeof manifest !== 'string' || hash(manifest) !== manifestDigest) return { cold: 'invalid' }
  const saved = JSON.parse(manifest)
  if (saved?.key !== key || !Array.isArray(saved.entries)) return { cold: 'invalid' }
  return { key, manifestDigest, source }
}

/**
 * Match a setup to a verified generation in the trusted host's native cache.
 * @param input - Identify all build inputs, including ABI in toolchain. Digests describe the actual bytes.
 * Use an absolute deadline in the same milliseconds as the host clock.
 * @param cache - Check current approval and read by key. Only null means a miss. Each callback must honor
 * the deadline and return only complete generations with a UTF-8 JSON manifest containing key and entries.
 * The builder owns admission and publication. The restore step verifies the declared files.
 * @returns The setup key and SHA-256 manifest digest, or a reason to perform normal setup.
 */
export async function prepareSeed(input: Setup, cache: LocalCache): Promise<Result> {
  const key = fingerprint(input)
  const deadline = input?.deadlineMs
  if (!key || !Number.isSafeInteger(deadline) || deadline < 0) return { cold: 'unknown-input' }
  const stop = (): Cold | undefined => {
    if (cache.approved(key) !== true || fingerprint(input) !== key || input.deadlineMs !== deadline) {
      return { cold: 'invalid' }
    }
    const now = cache.nowMs()
    if (!Number.isSafeInteger(now) || now < 0) return { cold: 'invalid' }
    if (now >= deadline) return { cold: 'timeout' }
  }

  try {
    const beforeRead = stop()
    if (beforeRead) return beforeRead
    const hit = await cache.read(key, deadline)
    if (hit !== null) {
      const result = inspect(key, hit, 'hit')
      return stop() ?? result
    }
    const beforeBuild = stop()
    if (beforeBuild) return beforeBuild
    const result = inspect(key, await cache.build(key, deadline), 'built')
    return stop() ?? result
  } catch {
    return { cold: 'invalid' }
  }
}
