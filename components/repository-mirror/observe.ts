import { createHash } from 'node:crypto'

const kinds = ['comment', 'review', 'check', 'pullRequest', 'issue', 'branch'] as const
const verdicts = ['APPROVED', 'CHANGES_REQUESTED', 'COMMENTED', 'DISMISSED', 'PENDING'] as const

/**
 * Normalize an authenticated webhook or poll. Set repoId to the numeric ID as text so renames keep
 * the same identity. Each check attempt needs a distinct objectId.
 */
export type Observation = {
  repoId: string, scope: string, visibility: string
  kind: typeof kinds[number], objectId: string
  // Prefer the provider's change time. Other values cannot be put in order.
  version: string
  normalizedHash: string, source: 'hook' | 'sweep'
  deleted?: boolean, head?: string, before?: string, forced?: boolean
  draft?: boolean, open?: boolean
  // The review state, or a pull request's overall decision, as received.
  review?: string | null
}

// A Date holds milliseconds. A finer time stays text, so it is never rounded.
const instant = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,3})?(Z|[+-]\d\d:\d\d)$/

function time(version: string) {
  return instant.test(version) ? Date.parse(version) : NaN
}

// One source can leave a field out. Two known values must match.
function agrees(a: Observation, b: Observation) {
  return (['head', 'before', 'forced', 'draft', 'open'] as const)
    .every(key => a[key] === undefined || b[key] === undefined || a[key] === b[key])
}

function verdict({ review }: Observation) {
  // A delivery can lack the decision. Never read that as no objection.
  return verdicts.find(known => known === review?.toUpperCase()) ?? 'UNKNOWN'
}

/**
 * Classify a verified webhook or sweep against the last accepted revision of the same object.
 * On `emit`, store this input. On `refresh`, reread the object before accepting a revision.
 */
export function observe(input: Observation, latest: (object: string) => Observation | null | 'unavailable') {
  const { repoId, scope, visibility, kind, objectId, version, normalizedHash, head } = input
  const branch = kind === 'branch', deleted = input.deleted === true
  if ([repoId, scope, visibility, objectId, version, normalizedHash].some(id => typeof id !== 'string' || !id.trim()) ||
      !kinds.includes(kind) || (branch && (!objectId.startsWith('refs/') || (!deleted && !head?.trim())))) {
    return 'missingIdentity'
  }

  const object = JSON.stringify([repoId, scope, visibility, kind, objectId])
  const prior = latest(object)
  if (prior === 'unavailable') return prior

  // The source and content stay out, so both sources agree and a conflict shows.
  const at = time(version), revision = Number.isNaN(at) ? version : new Date(at).toISOString()
  const eventId = createHash('sha256').update(JSON.stringify([object, revision, deleted])).digest('hex')
  const review = kind === 'review' || kind === 'pullRequest' ? { review: verdict(input) } : {}
  const result = (action: 'emit' | 'duplicate' | 'older' | 'refresh') => ({ eventId, action, ...review })

  if (!prior) return result('emit')
  const ordered = version === prior.version ? 0 : at - time(prior.version)
  // Only a branch name can be created again after its deletion.
  if (!branch && prior.deleted) return result(deleted ? 'duplicate' : ordered <= 0 ? 'older' : 'refresh')
  // A deletion older than a known edit contradicts it.
  if (!branch && deleted) return result(ordered >= 0 ? 'emit' : 'refresh')
  if (Number.isNaN(ordered)) return result('refresh')
  if (ordered) return result(ordered > 0 ? 'emit' : 'older')

  // A review needs the head. When a pull request was saved without one, confirm the first head by a fresh read.
  const found = kind === 'pullRequest' && prior.open !== false && prior.head === undefined && !!head?.trim()
  const same = !found && normalizedHash === prior.normalizedHash && deleted === (prior.deleted === true) &&
    agrees(input, prior) && verdict(input) === verdict(prior) &&
    // A branch can return to an earlier commit. Without a time, only the same
    // move is a repeat.
    (!branch || !Number.isNaN(at) || input.before === prior.before)
  return result(same ? 'duplicate' : 'refresh')
}

/** A changed head and the repository facts needed to identify affected pull requests. */
export type Changed = {
  repoId: string, head: string
  files: { path: string, previousPath?: string }[]
  // True only after every page of the file list was read.
  complete: boolean
}

/**
 * Find open heads touching either side of a merged rename in this repository.
 * An incomplete list can leave overlap unknown. A match warrants a recheck, never a write.
 */
export function affectedHeads(merged: Changed, open: Changed[]) {
  const names = ({ files }: Changed) => files.flatMap(file => file.previousPath ? [file.path, file.previousPath] : [file.path])
  const changed = new Set(names(merged)), affected: string[] = [], unknown: string[] = []
  for (const pull of open) {
    if (pull.repoId !== merged.repoId) continue
    if (names(pull).some(name => changed.has(name))) affected.push(pull.head)
    else if (merged.complete !== true || pull.complete !== true) unknown.push(pull.head)
  }
  return { affected, unknown }
}
