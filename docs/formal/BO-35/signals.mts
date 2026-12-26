export type Event = {
  kind: 'failure' | 'recovered' | 'deployed' | 'fix verified'
  project: string, origin: string, topic: string, generation: number, sequence: number, id: string
  resource: string, cause: string | null, run?: string | null, episode?: string, revision?: string
}
type Episode = { group: string, first: string, runs: readonly string[], unknownRun: boolean, active: boolean, fixed: boolean, latest: Readonly<Record<string, number>> }

export type Book = {
  episodes: readonly Episode[], seen: Readonly<Record<string, string>>
  // The newest deployment that each stream reported for each resource.
  deployed: Readonly<Record<string, { revision: string, sequence: number }>>
  // For each stream every position heard, also when the event was refused as a gap or as old.
  // ended: the first recovery heard for each outage name, also when it was refused.
  heard: readonly string[], ended: Readonly<Record<string, number>>, recovered: Readonly<Record<string, number>>
}

export type Answer = { is: 'opened' | 'counted' | 'closed' | 'fixed' | 'noted' | 'repeat' | 'conflict' | 'stale' | 'gap' | 'no authority' | 'invalid', runs?: number, atLeast?: boolean }
export type Weaker = 'close whatever is open' | 'a repeated recovery is enough' | 'close without the missing events' | 'close by an old sequence' | 'trust the order of two streams' |
  'anyone may close' | 'an old failure counts' | 'a deployment is a fix' | 'a fix of any revision' | 'an earlier deployment is the fix' | 'a deployment anywhere' |
  'a repeat counts' | 'other facts are a repeat' |
  'ignore the topic' | 'ignore the origin' | 'ignore the project' |
  'one incident for each cause' | 'one incident for each resource' | 'ignore an unknown run' | 'an inherited name is a kind'
export const empty: Book = { episodes: [], seen: {}, heard: [], ended: {}, recovered: {}, deployed: {} }
// JSON keeps ['a', 'b/c'] and ['a/b', 'c'] apart.
const join = (...parts: (string | number | null)[]) => JSON.stringify(parts)

/** What one signal changes in the saved outages. */
export function record(s: Book, e: Event, authority: boolean, weaker?: Weaker): { state: Book, answer: Answer } {
  const stay = (is: Answer['is']) => ({ state: s, answer: { is } })
  const named = [e.project, e.origin, e.topic, e.id, e.resource, e.cause === null ? 'unknown' : e.cause].every(text => typeof text === 'string' && text.trim() !== '') &&
    [e.sequence, e.generation].every(number => Number.isSafeInteger(number) && number > 0)
  const needs = { 'failure': e.run !== undefined && e.run !== '', 'recovered': !!e.episode, 'deployed': !!e.revision, 'fix verified': !!e.episode && !!e.revision }
  const whole = (Object.hasOwn(needs, e.kind) || weaker === 'an inherited name is a kind') && needs[e.kind]
  if (!named || !whole) return stay('invalid')
  if (!authority && weaker !== 'anyone may close') return stay('no authority')
  const id = join(weaker === 'ignore the project' ? '' : e.project, weaker === 'ignore the origin' ? '' : e.origin, weaker === 'ignore the topic' ? '' : e.topic, e.id)
  const facts = join(e.kind, e.resource, e.cause, e.run ?? '', e.episode ?? '', e.revision ?? ''), known = s.seen[id]
  if (known !== undefined && weaker !== 'a repeat counts') return stay(known === facts || weaker === 'other facts are a repeat' ? 'repeat' : 'conflict')

  const group = join(e.project, weaker === 'one incident for each cause' ? '' : e.resource, weaker === 'one incident for each resource' ? '' : e.cause)
  const stream = join(e.project, e.origin, e.topic, e.generation), line = join(group, stream)
  const position = stream + e.sequence, heard = s.heard.includes(position) ? s.heard : [...s.heard, position].sort(), base = { ...s, heard }
  const save = (is: Answer['is'], change: Partial<Book>, at?: Episode) =>
    ({ state: { ...base, seen: { ...s.seen, [id]: facts }, ...change }, answer: { is, ...(at && { runs: at.runs.length, atLeast: at.unknownRun }) } })
  const replace = (next: Episode) => s.episodes.map(item => item.first === next.first ? next : item)

  const site = join(weaker === 'a deployment anywhere' ? '' : e.project, weaker === 'a deployment anywhere' ? '' : e.resource, stream), running = s.deployed[site]
  if (e.kind === 'deployed') return save('noted', running && running.sequence >= e.sequence ? {} : { deployed: { ...s.deployed, [site]: { revision: e.revision!, sequence: e.sequence } } })
  if (e.kind === 'failure') {
    // A late delivery belongs to the outage that this stream already closed.
    if (e.sequence <= (s.recovered[line] ?? 0) && weaker !== 'an old failure counts') return { state: base, answer: { is: 'stale' } }
    const open = s.episodes.find(item => item.group === group && item.active)
    const old = open ?? { group, first: id, runs: [], unknownRun: false, active: true, fixed: false, latest: {} }
    const runs = e.run && (weaker === 'a repeat counts' || !old.runs.includes(e.run)) ? [...old.runs, e.run].sort() : old.runs
    const next = { ...old, runs, unknownRun: old.unknownRun || (!e.run && weaker !== 'ignore an unknown run'), latest: { ...old.latest, [stream]: Math.max(e.sequence, old.latest[stream] ?? 0) } }
    return save(open ? 'counted' : 'opened', { episodes: open ? replace(next) : [...s.episodes, next] }, next)
  }
  const name = join(group, stream, e.episode!), first = Math.min(e.sequence, s.ended[name] ?? e.sequence)
  const ended = e.kind === 'recovered' ? { ...s.ended, [name]: first } : s.ended
  const refuse = (is: Answer['is']) => ({ state: { ...base, ended }, answer: { is } })
  const target = s.episodes.find(item => weaker === 'close whatever is open' ? item.active : item.group === group && item.first === join(e.project, e.origin, e.topic, e.episode!))
  if (!target) return refuse('gap')
  const whatCame = Array.from({ length: e.sequence }, (_, i) => stream + (i + 1)).every(position => heard.includes(position))
  if (!whatCame && weaker !== 'close without the missing events') return refuse('gap')
  if (e.kind === 'fix verified') {
    if (weaker !== 'a fix of any revision' && running?.revision !== e.revision) return refuse('gap')
    // A revision that already ran when the resource failed cannot be the fix.
    if (weaker !== 'an earlier deployment is the fix' && !(running && running.sequence > Math.max(...Object.values(target.latest)))) return refuse('gap')
    return target.active ? refuse('gap') : save('fixed', { episodes: replace({ ...target, fixed: true }) })
  }
  if (!target.active) return refuse('stale')
  if (Object.keys(target.latest).some(name => name !== stream) && weaker !== 'trust the order of two streams') return refuse('gap')
  // This outage already ended before its last failure. That failure is a newer outage that joined because an event was late.
  const claimed = weaker === 'a repeated recovery is enough' || weaker === 'close whatever is open' ? e.sequence : first
  if (claimed <= target.latest[stream] && weaker !== 'close by an old sequence') return refuse('gap')
  return save('closed', { ended, recovered: { ...s.recovered, [line]: e.sequence },
    episodes: replace({ ...target, active: false, fixed: weaker === 'a deployment is a fix' && running !== undefined }) },
    target)
}

const shared = { project: 'P', origin: 'O', topic: 'T', generation: 1, resource: 'account', cause: 'billing' }
/** One event of the shared account. */
export const at = (sequence: number, kind: Event['kind'], more: Partial<Event> = {}): Event => ({ ...shared, kind, sequence, id: 'e' + sequence, ...more })
/** One failure of the shared account. */
export const failed = (sequence: number, run: string, more: Partial<Event> = {}) => at(sequence, 'failure', { run, ...more })
// The real history of one account. The order of this list is the order in which things really happened.
export const log: Event[] = [failed(1, 'r1'), failed(2, 'r2'), failed(2, 'r3', { id: 'e2 again' }), at(3, 'recovered', { episode: 'e1' }), at(4, 'deployed', { revision: 'v1' }), failed(5, 'r1'),
  at(6, 'recovered', { episode: 'e1' }), at(7, 'recovered', { episode: 'e5' }), at(8, 'fix verified', { episode: 'e5', revision: 'v1' }), at(9, 'deployed', { revision: 'v2' }),
  at(10, 'fix verified', { episode: 'e5', revision: 'v2' }), failed(1, 'r3', { generation: 2, id: 'g1' })]
const forged = failed(1, 'r9', { resource: 'other account' })
// The number of the real outage of each event, and the only two events at which the account really recovered.
const outage = [1, 1, 1, 1, 1, 2, 1, 2, 2, 2, 2, 3], recoveredAt = [3, 7]
const place = (event: Event) => join(event.project, event.origin, event.topic, event.generation) + event.sequence, places = log.map(place),
  names = log.map(event => join('P', 'O', 'T', event.id))

// Written from the promises, against the real history. It never calls record.
function broken(before: Book, e: Event, authority: boolean, after: Book, answer: Answer) {
  const open = (s: Book) => s.episodes.filter(item => item.active).length, runs = (s: Book) => s.episodes.reduce((sum, item) => sum + item.runs.length, 0)
  const mine = log.indexOf(e), known = mine >= 0 && before.seen[names[mine]] !== undefined
  if ((!authority || answer.is === 'conflict') && JSON.stringify(after) !== JSON.stringify(before)) return 'changed without authority'
  const heard = log.map((_, i) => after.heard.includes(places[i])), newest = log.findLastIndex((item, i) => heard[i] && item.kind === 'failure')
  if (newest >= 0 && !open(after) && !recoveredAt.some(i => i > newest && heard[i])) return 'closed while it fails'
  if (open(after) > 1) return 'two open outages'
  if (e.kind === 'recovered' && open(after) < open(before) && log.some((item, i) => i < mine && item.generation === e.generation && !heard[i])) return 'closed over a hole'
  if (e.kind === 'failure' && runs(after) + after.episodes.length > runs(before) + before.episodes.length) {
    if (known) return 'repeat counted'
    const outageOf = (item: Episode) => outage[names.indexOf(item.first)]
    if (before.episodes.some(item => !item.active && outageOf(item) === outage[mine])) return 'old failure counted'
  }
  // Only v2 was deployed after the last failure of its outage, and only event 10 checked it.
  if (after.episodes.some((item, i) => item.fixed && !before.episodes[i]?.fixed) && !(mine === 10 && after.heard.includes(places[9]))) return 'unproven fix'
}

/** Every order, repeat and loss of the events, or the first broken promise. */
export function explore(weaker?: Weaker, stopAt?: string, from = empty) {
  const key = (s: Book) => JSON.stringify([s.episodes, Object.keys(s.seen).sort(), s.heard, s.ended, s.recovered, Object.entries(s.deployed)])
  const seen = new Set([key(from)]), queue = [from], answers = new Set<string>()
  let steps = 0
  for (const before of queue) for (const event of [...log, forged]) for (const authority of [true, false]) {
    const next = record(before, event, authority, weaker)
    // The forgery is only a question once the real e1 is known.
    if (event === forged && before.seen[names[0]] === undefined) continue
    steps++
    answers.add(next.answer.is)
    if (next.state === before) continue
    const fault = broken(before, event, authority, next.state, next.answer), name = key(next.state)
    if (fault && (!stopAt || stopAt === fault)) return { states: seen.size, steps, answers, fault }
    if (!fault && !seen.has(name)) { seen.add(name); queue.push(next.state) }
  }
  return { states: seen.size, steps, answers, fault: undefined }
}

/** Plays one named order of events. */
export const replay = (events: Event[], weaker?: Weaker) => events.reduce<{ state: Book, answers: string[], last?: Answer }>(({ state, answers }, event) => {
  const next = record(state, event, true, weaker)
  return { state: next.state, answers: [...answers, next.answer.is], last: next.answer }
}, { state: empty, answers: [] })

/** Two failures in seven fields. Written from what a person would count, field by field. */
export function pairs(weaker?: Weaker) {
  const fields = ['project', 'origin', 'topic', 'id', 'resource', 'cause'] as const, events: Event[] = [{ ...failed(1, 'r1') }]
  for (const field of fields) events.push(...events.map(event => ({ ...event, [field]: 'other' })))
  events.push(...events.filter(event => event.cause === 'other').map(event => ({ ...event, cause: null })))
  const all = events.flatMap(event => ['r1', 'r2', null].map(run => ({ ...event, run })))
  const counts: Record<string, number> = {}, wrong = new Set<string>()
  // The first run is r1 or unknown. A first r2 would only change the names.
  for (const a of weaker ? all.slice(0, 3) : all.filter(event => event.run !== 'r2')) for (const b of all) {
    const { state, answer } = record(record(empty, a, true, weaker).state, { ...b, sequence: 2 }, true, weaker)
    const same = (...names: (keyof Event)[]) => names.every(field => a[field] === b[field])
    const published = same('project', 'origin', 'topic', 'id'), incident = same('project', 'resource', 'cause')
    const outages = published || incident ? 1 : 2, expected = published ? (incident && a.run === b.run ? 'repeat' : 'conflict') : incident ? 'counted' : 'opened'
    counts[answer.is] = (counts[answer.is] ?? 0) + 1
    if (answer.is !== expected || state.episodes.length !== outages) wrong.add('wrong incident')
    if (expected === 'counted' && (answer.runs !== new Set([a.run, b.run].filter(Boolean)).size || answer.atLeast !== (a.run === null || b.run === null) ||
      JSON.stringify(state.episodes[0].runs) !== JSON.stringify([...new Set([a.run, b.run].filter(Boolean))].sort()))) wrong.add('wrong count')
  }
  return { counts, wrong: [...wrong] }
}
