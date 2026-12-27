import { lstatSync, mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs'
import { dirname, join, sep } from 'node:path'
import { directory, inspect, ownership, refused } from './publish.ts'

type Input = Parameters<typeof refused>[0] & { checkout: string, manifestDigest: string }
type Host = Parameters<typeof refused>[1]
type Result = { skipped: string[] } | NonNullable<ReturnType<typeof refused>>

// Move the first absent branch of each path. Existing directories keep all their own files.
function additions(checkout: string, paths: string[]) {
  const moves = new Set<string>()
  for (const path of paths) {
    let name = ''
    for (const part of path.split('/')) {
      name = join(name, part)
      const target = join(checkout, name)
      const existing = lstatSync(target, { throwIfNoEntry: false })
      if (!existing) {
        moves.add(name)
        break
      }
      if (!existing.isDirectory() || target === join(checkout, path)) throw new Error('occupied destination')
    }
  }
  return moves
}

function install(stage: string, checkout: string, moves: Set<string>, discard: () => void) {
  const moved: string[] = []
  try {
    for (const name of moves) {
      const target = join(checkout, name)
      directory(dirname(target))
      if (lstatSync(target, { throwIfNoEntry: false })) throw new Error('destination changed')
      renameSync(join(stage, name), target)
      moved.push(name)
    }
    discard()
    return true
  } catch {
    // Only undo this call's moves. BO-26 holds exclusive access through the last rename.
    for (const name of moved.reverse()) {
      const source = join(stage, name)
      mkdirSync(dirname(source), { recursive: true })
      renameSync(join(checkout, name), source)
    }
    return false
  }
}

/**
 * Restore verified private setup files into a checkout owned by BO-26.
 * @param input - Use the prepareSeed key and manifest digest with an absolute host deadline.
 * Supply disjoint canonical cache and checkout directories. The checkout owner must allow sibling
 * staging on the same volume and exclude other writers until return, including during recovery.
 * @param host - Recheck the current build inputs and recipe approval in approved. Supply host milliseconds.
 * @returns The path-bound folders that need local setup, or a cold fallback without installing any files.
 * @throws If rollback also fails, BO-26 must treat this checkout as interrupted.
 */
export function restoreSeed(input: Input, host: Host): Result {
  let installing = false
  try {
    const request = { ...input }
    const { root, checkout, key, manifestDigest } = request
    const denied = refused(request, host)
    if (denied) return denied
    directory(root)
    const ownCheckout = ownership(checkout)
    if (checkout === root || checkout.startsWith(root + sep) || root.startsWith(checkout + sep)) {
      return { cold: 'invalid' }
    }

    const stage = mkdtempSync(join(dirname(checkout), '.seed-'))
    const ownStage = ownership(stage)
    let removed = false
    const discard = () => {
      if (removed) return
      ownStage()
      rmSync(stage, { recursive: true })
      removed = true
    }
    try {
      const { entries } = inspect(join(root, key), key, { to: stage, manifestDigest })
      const skipped: string[] = []
      const paths: string[] = []
      for (const entry of entries) {
        if (entry.kind === 'bound') skipped.push(entry.path)
        else paths.push(entry.path)
      }
      const moves = additions(checkout, paths)
      const beforeWrite = refused(request, host)
      if (beforeWrite) return beforeWrite
      ownCheckout()
      ownStage()
      installing = true
      const complete = install(stage, checkout, moves, discard)
      installing = false
      return complete ? { skipped } : { cold: 'invalid' }
    } finally {
      discard()
    }
  } catch (error) {
    // A failed move returns false. Only a failed rollback escapes install.
    if (installing) throw new Error('interrupted checkout after failed restore', { cause: error })
    return { cold: 'invalid' }
  }
}
