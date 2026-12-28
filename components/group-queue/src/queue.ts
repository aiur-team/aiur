import { isDeepStrictEqual } from 'node:util'

/** Named groups at one membership revision. Only the queue order determines member and group rank. */
export type QueueGroups = {
  revision: string
  names: Readonly<Record<string, string>>
  byWork: Readonly<Record<string, string>>
}

/** Move one group before a group’s first key, a singleton or the project end (null). */
export type QueueGroupMove = { project: string, id: string, membership: string, before: string | null }

type Scope = { queue: string, expected: string, project: string }

type Values = Readonly<Record<string, number>>
type Document = {
  queue: string
  order: readonly string[]
  holds: readonly string[]
  groups?: QueueGroups
  weights: Values
  weeklyBps: Readonly<Record<string, Values>>
}

/**
 * A complete proposal. Order and holds use canonical work keys. Each alias maps projects to weekly basis points.
 * Omit groups to preserve membership. To edit groups, supply the current membership revision or the initial
 * queue revision. An empty names and byWork pair removes all groups. Only the writer stamps the new revision.
 */
export type QueueEdit = Document & { key: string, expected: string, preview: true, move?: QueueGroupMove }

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

function groupOf(groups: QueueGroups, work: string) {
  return Object.hasOwn(groups.byWork, work) ? groups.byWork[work] : undefined
}

function validGroups(groups: QueueGroups, order: readonly string[], projects: Snapshot['projects']) {
  if (!record(groups) || !named(groups.revision) || !record(groups.names) || !record(groups.byWork) ||
      Object.keys(groups).length !== 3 || !Object.entries(groups.names).every(([id, name]) => named(id) && named(name))) return false
  const seen = new Set<string>()
  let previous: string | undefined, project: string | undefined, found = 0
  for (const work of order) {
    const id = groupOf(groups, work)
    if (id !== undefined) {
      if (!named(id) || !Object.hasOwn(groups.names, id) || !Object.hasOwn(projects, work) || !named(projects[work])) return false
      if (previous === id ? project !== projects[work] : seen.has(id)) return false
      project = projects[work]
      seen.add(id)
      found++
    }
    previous = id
  }
  return seen.size === Object.keys(groups.names).length && found === Object.keys(groups.byWork).length
}

function movedOrder(head: Snapshot, intent: QueueGroupMove) {
  const { groups, order, projects } = head
  if (!record(intent) || Object.keys(intent).length !== 4) return 'invalid'
  const { project, id, membership, before } = intent
  if (![project, id, membership].every(named) || !(before === null || named(before))) return 'invalid'
  if (!groups || membership !== groups.revision) return 'conflict'
  const start = order.findIndex(key => groupOf(groups, key) === id)
  if (start < 0 || projects[order[start]] !== project) return 'invalid'
  const end = order.findLastIndex(key => groupOf(groups, key) === id) + 1
  const to = before === null ? order.findLastIndex(key => projects[key] === project) + 1 : order.indexOf(before)
  if (to < 0 || (before !== null && projects[before] !== project) || (to >= start && to <= end)) return 'invalid'
  if (order.slice(Math.min(start, to), Math.max(end, to)).some(key => projects[key] !== project)) return 'invalid'
  const members = order.slice(start, end)
  const next = to < start
    ? order.slice(0, to).concat(members, order.slice(to, start), order.slice(end))
    : order.slice(0, start).concat(order.slice(end, to), members, order.slice(to))
  return validGroups(groups, next, projects) ? next : 'invalid'
}

function checkGroups(head: Snapshot, edit: QueueEdit, changed: string[]) {
  const groups = edit.groups === undefined ? head.groups : edit.groups
  if (groups === undefined) return edit.move === undefined ? undefined : 'conflict'
  if (!validGroups(groups, edit.order, head.projects)) return 'invalid'
  if (groups.revision !== (head.groups?.revision ?? head.revision)) return 'conflict'
  const assignment = !head.groups || !sameEntries(groups.names, head.groups.names) || !sameEntries(groups.byWork, head.groups.byWork)
  if (edit.move !== undefined) {
    if (assignment) return 'conflict'
    const order = movedOrder(head, edit.move)
    if (typeof order === 'string') return order
    if (changed.length !== 1 || !isDeepStrictEqual(edit.order, order)) return 'invalid'
    return
  }
  if (assignment) changed.push('groups')
  if (head.groups && changed.includes('order')) {
    const grouped = (keys: readonly string[]) => keys.filter(key => Object.hasOwn(groups.byWork, key))
    if (!isDeepStrictEqual(grouped(head.order), grouped(edit.order))) return 'invalid'
  }
}

function currentHead({ queue, expected }: Pick<Scope, 'queue' | 'expected'>, store: QueueStore, proposalValid = true) {
  if (!named(queue) || !allowed(store, queue)) return 'denied'
  if (!named(expected) || !proposalValid) return 'invalid'
  let current
  try {
    current = store.read(queue)
  } catch {
    return 'conflict'
  }
  if (!allowed(store, queue)) return 'denied'
  if (!current || current.queue !== queue || current.revision !== expected) return 'conflict'
  if (!complete(current) || !record(current.projects) || !Array.isArray(current.accounts)) return 'conflict'
  if (current.groups !== undefined &&
      (!validWork(current, current.projects) || !validGroups(current.groups, current.order, current.projects))) return 'conflict'
  return current
}

/** Read only this project's ordered work and complete groups at the expected queue revision. */
export function readQueueGroups(scope: Scope, store: QueueStore) {
  if (!scope || !named(scope.project)) return 'invalid'
  const head = currentHead(scope, store)
  if (typeof head === 'string') return head
  const { project } = scope
  const { queue, revision, groups, projects } = head
  if (!Object.hasOwn(head.weights, project) || (!groups && !validWork(head, projects))) return 'conflict'
  const order = head.order.filter(key => projects[key] === project)
  const held = new Set(head.holds)
  const rows = new Map<string, { id: string, name: string, members: string[], held: string[] }>()
  if (groups) for (const key of order) {
    const id = groupOf(groups, key)
    if (id === undefined) continue
    const group = rows.get(id) ?? { id, name: groups.names[id], members: [], held: [] }
    group.members.push(key)
    if (held.has(key)) group.held.push(key)
    rows.set(id, group)
  }
  return { queue, project, revision, membership: groups?.revision ?? null, order, groups: [...rows.values()] }
}

/**
 * Preview one move for an editor with access to the complete queue. Never send its allocation data to a partial viewer.
 * @returns A proposal for commitQueue. Supply the authenticated actor and set preview to false after review.
 */
export function previewGroupMove(input: Scope & QueueGroupMove & { key: string }, store: QueueStore) {
  if (!input || !named(input.key)) return 'invalid'
  const head = currentHead(input, store)
  if (typeof head === 'string') return head
  const { project, id, membership, before, expected, key } = input
  const move = { project, id, membership, before }
  const order = movedOrder(head, move)
  if (typeof order === 'string') return order
  const { queue, holds, weights, weeklyBps, groups } = head
  const proposal = { queue, key, expected, preview: true, change: 'move', move, order, holds, weights, weeklyBps, groups } as const
  if (!validWork(proposal, head.projects) || !validShares(proposal, head.accounts)) return 'invalid'
  return structuredClone(proposal)
}

/**
 * Compare a complete replacement without saving, claiming work or changing allowances.
 * @returns The reviewed revision and changed fields. Missing permission denies the read. An unconfirmed
 * revision conflicts. An invalid proposal or ambiguous provider alias requires a corrected preview.
 */
export function editQueue(edit: QueueEdit, store: QueueStore) {
  if (!edit) return 'invalid'
  const valid = named(edit.key) && edit.preview === true && complete(edit)
  const current = currentHead(edit, store, valid)
  if (typeof current === 'string') return current
  if (!validWork(edit, current.projects) || !validShares(edit, current.accounts)) return 'invalid'

  const changed: string[] = []
  if (!isDeepStrictEqual(edit.order, current.order)) changed.push('order')
  if (!isDeepStrictEqual(new Set(edit.holds), new Set(current.holds))) changed.push('holds')
  if (!sameEntries(edit.weights, current.weights)) changed.push('weights')
  if (!sameEntries(edit.weeklyBps, current.weeklyBps, sameEntries)) changed.push('weeklyBps')
  const problem = checkGroups(current, edit, changed)
  return problem ?? { revision: current.revision, changed }
}
