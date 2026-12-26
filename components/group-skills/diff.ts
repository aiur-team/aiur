import { createHash } from 'node:crypto'
import { portable, type Plan } from './manifest.ts'

type Staged = NonNullable<Plan['stage']>[number]
/** Files the installer verified for one client. Matching bytes alone cannot establish ownership. */
export type Receipt = { client: string, files: readonly Staged[] }
/** One path’s observed file digest, absence, link or other file kind. */
export type Observed = { sha256: string } | 'absent' | 'link' | 'other'
/** Current path observations for one client. A missing entry means the path was never read. */
export type Target = { client: string, files: ReadonlyMap<string, Observed> }

/** A preview of files to write, release, keep or leave untouched, or the paths blocking the update. */
export type Diff =
  | { error: 'otherClient' | 'invalidPath' | 'pathConflict' | 'notRead' | 'localEdit' | 'unownedPath', at: string[], stage?: undefined }
  | { error?: undefined, client: string, baseDigest: string
      // from is the managed digest to replace, or null when nothing is there.
      stage: (Staged & { from: string | null })[]
      release: { path: string, sha256: string }[]
      // Files that still match the receipt and need no change.
      keep: Staged[]
      // Left alone and not owned: a user's link, edit or own copy.
      retain: string[] }

/** Fingerprint one client’s path observations independently of input order. */
export function baseDigest(client: string, files: Iterable<readonly [string, Observed]>) {
  const rows = [...files].map(([path, state]) => [path, typeof state === 'object' ? state.sha256 : state])
  return createHash('sha256').update(JSON.stringify([client, rows.sort((a, b) => a[0] < b[0] ? -1 : 1)])).digest('hex')
}

/** Compare the complete desired set with the receipt and current files. Include every remaining skill to keep shared guides. */
export function diffTarget({ client, desired, installed, target }:
  { client: string, desired: readonly Staged[], installed: Receipt | null, target: Target }): Diff {
  if (target.client !== client || (installed && installed.client !== client)) return { error: 'otherClient', at: [client] }
  const next = new Map(desired.map(file => [file.path, { ...file, owners: [...file.owners] }]))
  const prior = new Map(installed?.files.map(file => [file.path, file]))
  const paths = [...new Set([...next.keys(), ...prior.keys()])].sort()

  const spellings = new Map<string, string>(), base: [string, Observed][] = []
  for (const path of paths) {
    if (!portable(path)) return { error: 'invalidPath', at: [path] }
    // Some disks treat these as one file, so releasing one would remove the other.
    const other = spellings.get(path.toLowerCase())
    if (other) return { error: 'pathConflict', at: [other, path] }
    spellings.set(path.toLowerCase(), path)
    const state = target.files.get(path)
    if (!state) return { error: 'notRead', at: [path] }
    base.push([path, state])
  }

  const result = { client, baseDigest: baseDigest(client, base), stage: [] as (Staged & { from: string | null })[],
    release: [] as { path: string, sha256: string }[], keep: [] as Staged[], retain: [] as string[] }
  const edited: string[] = [], unowned: string[] = []
  for (const [path, state] of base) {
    const want = next.get(path), had = prior.get(path)
    const actual = typeof state === 'object' ? state.sha256 : null
    if (state === 'absent') {
      if (want) result.stage.push({ ...want, from: null })
    } else if (!had) {
      // The same bytes still belong to whoever put them there.
      if (actual === want!.sha256) result.retain.push(path)
      else unowned.push(path)
    } else if (!want) {
      if (actual === had.sha256) result.release.push({ path, sha256: actual })
      else if (state === 'link') result.retain.push(path)
      else edited.push(path)
    } else if (actual === had.sha256) {
      if (want.sha256 === actual) result.keep.push(want)
      else result.stage.push({ ...want, from: actual })
    // No write is needed. Even with the desired bytes, a file that differs from
    // the receipt may be the user's own, so it is not claimed.
    } else if (actual === want.sha256 || want.sha256 === had.sha256) result.retain.push(path)
    else edited.push(path)
  }
  // One blocked file stops the whole plan, so a skill is never half updated.
  if (edited.length) return { error: 'localEdit', at: edited }
  if (unowned.length) return { error: 'unownedPath', at: unowned }
  return result
}
