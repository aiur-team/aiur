type Identity = { id: string, generation: string }
type Progress = { completed: number, total: number }
type Ticket = Identity & { held: boolean }

/** One display rank. Only a named group carries a complete list of authorized ticket identities. */
export type PriorityRow = Ticket & {
  kind?: string, progress?: Progress, group?: { name: string, members: readonly Ticket[] }
}

/** Current authorized tickets plus the independently pinned admission bindings for a grouped project. */
export type PriorityScope = {
  queue: string, project: string, revision: string
  members: readonly (Identity & {
    work: string | null, ref?: string, kind?: string, progress?: Progress, completed?: boolean
  })[]
  groups?: {
    revision: string
    bindings: readonly { project: string, work: string, ref: string, generation: string }[]
  }
}

type QueueRead = {
  queue: string, project: string, revision: string, membership: string | null
  order: readonly string[]
  groups: readonly { id: string, name: string, members: readonly string[], held: readonly string[] }[]
}

const named = (s: unknown) => typeof s === 'string' && !!s.trim() && s.isWellFormed()

function authorized(pin: PriorityScope, page: QueueRead, holds: readonly string[]) {
  if (![pin.queue,pin.project,pin.revision].every(named) || pin.queue !== page.queue ||
      pin.project !== page.project || pin.revision !== page.revision ||
      new Set(page.order).size !== page.order.length) return
  const byWork = new Map<string, PriorityScope['members'][number]>()
  const tickets = new Set<string>()
  for (const member of pin.members) {
    const { id, generation, work } = member
    if (!named(id) || !named(generation) || tickets.has(id)) return
    tickets.add(id)
    if (work === null) continue
    if (!named(work) || byWork.has(work)) return
    byWork.set(work,member)
  }
  if (!page.order.every(key=>byWork.has(key))) return
  if (!pin.groups) return page.groups.length ? undefined : byWork
  if (!named(pin.groups.revision) || page.membership !== pin.groups.revision) return
  const seen = new Set<string>(), refs = new Set<string>()
  for (const { project, work, generation, ref } of pin.groups.bindings) {
    const member = byWork.get(work)
    if (!member || project !== pin.project || !named(ref) || refs.has(ref) || seen.has(work) ||
        member.ref !== ref || member.generation !== generation) return
    seen.add(work)
    refs.add(ref)
  }
  const required = new Set([...page.order,...holds])
  if (required.size === seen.size && [...required].every(key=>seen.has(key))) return byWork
}

function ranked(pin: PriorityScope, page: QueueRead, holds: readonly string[]) {
  const work = authorized(pin,page,holds)
  const held = new Set(holds)
  if (!work || held.size !== holds.length || holds.some(key=>!work.has(key))) return null
  const rows: PriorityRow[] = [], ids = new Set<string>()
  let cursor = 0
  for (let i = 0; i < page.order.length;) {
    const key = page.order[i], group = page.groups[cursor]
    if (!group || group.members[0] !== key) {
      const { id, generation, kind, progress } = work.get(key)!
      rows.push({ id, generation, held:held.has(key), kind,
        progress:progress && { completed:progress.completed, total:progress.total } })
      i++
      continue
    }
    if (!page.membership || !named(group.id) || !named(group.name) || ids.has(group.id)) return null
    ids.add(group.id)
    const heldKeys = new Set(group.held)
    const members: Ticket[] = []
    let known = true, completed = 0
    for (const member of group.members) {
      if (member !== page.order[i++] || heldKeys.delete(member) !== held.has(member)) return null
      const item = work.get(member)!
      members.push({ id:item.id, generation:item.generation, held:held.has(member) })
      if (typeof item.completed !== 'boolean') known = false
      else if (item.completed) completed++
    }
    if (heldKeys.size || new Set(group.held).size !== group.held.length) return null
    rows.push({ id:group.id, generation:page.membership, group:{ name:group.name, members },
      held:group.held.length === members.length, ...(known && {progress:{ completed,total:members.length }}) })
    cursor++
  }
  return cursor === page.groups.length ? rows : null
}

/**
 * Join Queue's readQueueGroups result to current project tickets before display filters.
 * Supply only that project's holds from the same queue revision. A reopened or missing member
 * invalidates Priority. Other ticket views keep their own authorization checks.
 */
export function projectPriority(pin: PriorityScope, page: QueueRead, holds: readonly string[]) {
  try { return ranked(pin,page,holds) }
  catch { return null }
}
