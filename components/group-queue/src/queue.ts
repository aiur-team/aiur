import { isDeepStrictEqual } from 'node:util'

type Values = Readonly<Record<string, number>>
type Document = {
  queue: string
  order: readonly string[]
  holds: readonly string[]
  weights: Values
  weeklyBps: Readonly<Record<string, Values>>
}

/** A complete proposal. Order and holds use canonical work keys. Each alias maps projects to weekly basis points. */
export type QueueEdit = Document & { key: string, expected: string, preview: true }

type Snapshot = Document & {
  revision: string
  projects: Readonly<Record<string, string>>
  accounts: readonly { alias: string, provider: string, accountRef?: string }[]
}

/** The authenticated owner supplies a single revision with its work keys mapped to projects and verified quota bindings. */
export type QueueStore = {
  /** Check the current caller's permission to preview this exact queue. */
  allowed(queue: string): boolean
  /** Return one complete, read-only snapshot. Missing data cannot confirm a revision. */
  read(queue: string): Snapshot | undefined
}

const named = (s: unknown) => typeof s === 'string' && s.trim() !== '' && s.isWellFormed()
const record = (value: unknown) => value !== null && typeof value === 'object' &&
  (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)

function complete(doc: Document) {
  return Array.isArray(doc.order) && Array.isArray(doc.holds) && record(doc.weights) &&
    record(doc.weeklyBps) && Object.values(doc.weeklyBps).every(record)
}

function validWork({ order, holds, weights }: Document, projects: Snapshot['projects']) {
  if (!Object.entries(weights).every(([project, weight]) =>
    named(project) && Number.isSafeInteger(weight) && weight > 0)) return false
  for (const keys of [order, holds]) {
    if (new Set(keys).size !== keys.length) return false
    for (const key of keys) {
      if (!named(key) || !Object.hasOwn(projects, key)) return false
      const project = projects[key]
      if (!named(project) || !Object.hasOwn(weights, project)) return false
    }
  }
  return true
}

function validShares({ weeklyBps, weights }: Document, accounts: Snapshot['accounts']) {
  const bindings = Map.groupBy(accounts, row => row?.alias)
  const totals = new Map<string, number>()
  for (const [alias, shares] of Object.entries(weeklyBps)) {
    const sources = bindings.get(alias)
    if (!named(alias) || !sources) return false
    const [{ provider, accountRef }] = sources
    if (!named(provider) || !named(accountRef) ||
        sources.some(row => row.provider !== provider || row.accountRef !== accountRef)) return false
    const pool = JSON.stringify([provider, accountRef])
    let total = totals.get(pool) ?? 0
    for (const [project, bps] of Object.entries(shares)) {
      if (!Object.hasOwn(weights, project) || !Number.isSafeInteger(bps) || bps < 0) return false
      total += bps
      if (total > 10_000) return false
    }
    totals.set(pool, total)
  }
  return true
}

function sameEntries<T>(a: Readonly<Record<string, T>>, b: Readonly<Record<string, T>>, same = (x: T, y: T) => x === y) {
  return Object.keys(a).length === Object.keys(b).length &&
    Object.entries(a).every(([key, value]) => Object.hasOwn(b, key) && same(value, b[key]))
}

function allowed(store: QueueStore, queue: string) {
  try {
    return store.allowed(queue) === true
  } catch {
    return false
  }
}

/**
 * Compare a complete replacement without saving, claiming work or changing allowances.
 * @returns The reviewed revision and changed fields. Missing permission denies the read. An unconfirmed
 * revision conflicts. An invalid proposal or ambiguous provider alias requires a corrected preview.
 */
export function editQueue(edit: QueueEdit, store: QueueStore) {
  if (!edit) return 'invalid'
  const { queue, key, expected, preview } = edit
  if (!named(queue) || !allowed(store, queue)) return 'denied'
  if (!named(key) || !named(expected) || preview !== true || !complete(edit)) return 'invalid'
  let current
  try {
    current = store.read(queue)
  } catch {
    return 'conflict'
  }
  if (!allowed(store, queue)) return 'denied'
  if (!current || current.queue !== queue || current.revision !== expected) return 'conflict'
  if (!complete(current) || !record(current.projects) || !Array.isArray(current.accounts)) return 'conflict'
  if (!validWork(edit, current.projects) || !validShares(edit, current.accounts)) return 'invalid'

  const changed: string[] = []
  if (!isDeepStrictEqual(edit.order, current.order)) changed.push('order')
  if (!isDeepStrictEqual(new Set(edit.holds), new Set(current.holds))) changed.push('holds')
  if (!sameEntries(edit.weights, current.weights)) changed.push('weights')
  if (!sameEntries(edit.weeklyBps, current.weeklyBps, sameEntries)) changed.push('weeklyBps')
  return { revision: current.revision, changed }
}
