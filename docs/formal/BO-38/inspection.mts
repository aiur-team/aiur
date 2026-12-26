export type Facts = {
  enrolled: boolean, access: boolean, answers: boolean, identity: boolean, kind: 'local' | 'hosted', boot: number | null
  capable: boolean | null, freeSlots: number | null, ageMs: number, routes: 1 | 2, mayStart: boolean, providerAdmits: boolean, draining: boolean
}
export type WeakerInspect = 'show before the identity check' | 'show without access' | 'an old sample counts' | 'unknown slots are free' | 'a machine needs no boot' | 'an unknown tool is there' |
  'reading permits a start' |
  'a slot for each route' | 'ask the peers' | 'silence is an empty machine' | 'any connection admits unseen' | 'a draining machine starts work'
const validMs = 50

/** Whether one destination can start work now, and how old that answer is. */
export function inspect(f: Facts, weaker?: WeakerInspect) {
  if (!f.enrolled) return 'unknown-target'
  if (!f.access && weaker !== 'show without access') return 'denied'
  if (!f.answers && weaker !== 'silence is an empty machine') return 'unreachable'
  if (!f.identity && weaker !== 'show before the identity check') return 'wrong-target'
  const fresh = f.ageMs < validMs || weaker === 'an old sample counts', known = fresh ? f.freeSlots : null
  const spare = known === null ? weaker === 'unknown slots are free' ? 1 : null : known * (weaker === 'a slot for each route' ? f.routes : 1)
  const bound = f.kind === 'hosted' || f.boot !== null || weaker === 'a machine needs no boot'
  // Only a service that admits by itself can take one job without telling its free slots.
  const room = spare !== null ? spare > 0 : (f.kind === 'hosted' || weaker === 'any connection admits unseen') && f.providerAdmits && f.freeSlots === null ? true : null
  const tools = f.capable ?? (weaker === 'an unknown tool is there' ? true : null)
  const facts = [f.mayStart || weaker === 'reading permits a start', tools, room, bound && fresh ? true : null, !f.draining || weaker === 'a draining machine starts work']
  return { fit: facts.includes(false) ? 'no' as const : facts.includes(null) ? 'unknown' as const : 'yes' as const, spare, ageMs: f.ageMs, peersAsked: weaker === 'ask the peers' ? 1 : 0 }
}

/** Every combination of the facts about one destination. */
export function inspectAll(weaker?: WeakerInspect) {
  const yes = [true, false], found = new Set<string>(), results: Record<string, number> = {}
  let count = 0
  for (const enrolled of yes) for (const access of yes) for (const answers of yes) for (const identity of yes) for (const kind of ['local', 'hosted'] as const) for (const boot of [8, null])
    for (const capable of [true, false, null]) for (const freeSlots of [null, 0, 1]) for (const ageMs of [10, 50, 60]) for (const routes of [1, 2] as const)
      for (const mayStart of yes) for (const providerAdmits of yes) for (const draining of yes) {
      const result = inspect({ enrolled, access, answers, identity, kind, boot, capable, freeSlots, ageMs, routes, mayStart, providerAdmits, draining }, weaker),
        name = typeof result === 'string' ? result : result.fit
      count++
      results[name] = (results[name] ?? 0) + 1
      if (typeof result === 'string') continue
      if (!enrolled || !access) found.add('shown without access')
      if (!answers) found.add('silence shown as facts')
      if (!identity) found.add('facts of another machine')
      if (result.peersAsked) found.add('peers asked')
      if (result.spare !== null && result.spare !== freeSlots) found.add('invented slot')
      if (result.spare !== null && ageMs >= 50) found.add('old facts used')
      if (result.fit !== 'yes') continue
      if (draining) found.add('start on a draining machine')
      if (!mayStart) found.add('start without permission')
      if (capable !== true || ageMs >= 50 || (kind === 'local' && boot === null)) found.add('start on missing facts')
      if (freeSlots !== 1 && !(freeSlots === null && kind === 'hosted' && providerAdmits)) found.add('start without room')
    }
  return { count, results, found: [...found] }
}
