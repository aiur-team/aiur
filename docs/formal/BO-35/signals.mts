export type Event = {
  kind: 'failure' | 'recovered' | 'deployed' | 'fix verified'
  project: string, origin: string, topic: string, generation: number, sequence: number, id: string
  // evidence points to what the source saw. The same ID with other evidence is another fact.
  resource: string, cause: string | null, evidence: string, run?: string | null, episode?: string, revision?: string
}
type Episode = { group: string, first: string, otherFailure: boolean, runs: readonly string[], unknownRun: boolean, active: boolean, fixed: boolean, began: number,
  latest: Readonly<Record<string, number>> }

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
  'one incident for each cause' | 'one incident for each resource' | 'ignore an unknown run' | 'an inherited name is a kind' |
  'compare two generations' | 'a check before its deployment' | 'a repeat keeps its place' | 'every event since the stream began' |
  'a blank run is a run' | 'ignore changed evidence'
export const empty: Book = { episodes: [], seen: {}, heard: [], ended: {}, recovered: {}, deployed: {} }
// JSON keeps ['a', 'b/c'] and ['a/b', 'c'] apart.
const filled = (text: unknown) => typeof text === 'string' && text.trim() !== ''
const join = (...parts: (string | number | null)[]) => JSON.stringify(parts)

// The first event of an outage can be heard again at an older position. Then the outage began there.
const earlier = (episodes: Book['episodes'], id: string, sequence: number, stream: string) =>
  episodes.map(item => {
    if (item.first !== id || item.latest[stream] === undefined || sequence >= item.began) return item
    // An opening reported twice is still one failure, even if it was copied after recovery.
    return { ...item, began: sequence, latest: item.otherFailure ? item.latest : { [stream]: sequence } }
  })

/** What one signal changes in the saved outages. */
export function record(s: Book, e: Event, authority: boolean, weaker?: Weaker): { state: Book, answer: Answer } {
  const stay = (is: Answer['is']) => ({ state: s, answer: { is } })
  const named = [e.project, e.origin, e.topic, e.id, e.resource, e.evidence, e.cause === null ? 'unknown' : e.cause].every(filled) &&
    [e.sequence, e.generation].every(number => Number.isSafeInteger(number) && number > 0)
  const needs = { 'failure': e.run === null || filled(e.run) || (weaker === 'a blank run is a run' && !!e.run), 'recovered': filled(e.episode), 'deployed': filled(e.revision),
    'fix verified': filled(e.episode) && filled(e.revision) }
  const whole = (Object.hasOwn(needs, e.kind) || weaker === 'an inherited name is a kind') && needs[e.kind]
  if (!named || !whole) return stay('invalid')
  if (!authority && weaker !== 'anyone may close') return stay('no authority')
  const stream = join(e.project, e.origin, e.topic, e.generation), position = stream + e.sequence
  const heard = s.heard.includes(position) ? s.heard : [...s.heard, position].sort(), base = { ...s, heard }
  const id = join(weaker === 'ignore the project' ? '' : e.project, weaker === 'ignore the origin' ? '' : e.origin, weaker === 'ignore the topic' ? '' : e.topic, e.id)
  const facts = join(e.kind, e.resource, e.cause, e.run ?? '', e.episode ?? '', e.revision ?? '', weaker === 'ignore changed evidence' ? '' : e.evidence), known = s.seen[id]
  if (known !== undefined && weaker !== 'a repeat counts') {
    if (known !== facts && weaker !== 'other facts are a repeat') return stay('conflict')
    // The source can send an event again at a new position. Only that position is new.
    return s.heard.includes(position) || weaker === 'a repeat keeps its place' ? stay('repeat') : { state: { ...base, episodes: earlier(s.episodes, id, e.sequence, stream) },
      answer: { is: 'repeat' } }
  }

  const group = join(e.project, weaker === 'one incident for each cause' ? '' : e.resource, weaker === 'one incident for each resource' ? '' : e.cause)
  const line = join(group, stream)
  const save = (is: Answer['is'], change: Partial<Book>, at?: Episode) =>
    ({ state: { ...base, seen: { ...s.seen, [id]: facts }, ...change }, answer: { is, ...(at && { runs: at.runs.length, atLeast: at.unknownRun }) } })
  const replace = (next: Episode) => s.episodes.map(item => item.first === next.first ? next : item)

  const site = join(weaker === 'a deployment anywhere' ? '' : e.project, weaker === 'a deployment anywhere' ? '' : e.resource, stream), running = s.deployed[site]
  if (e.kind === 'deployed') return save('noted', running && running.sequence >= e.sequence ? {} : { deployed: { ...s.deployed, [site]: { revision: e.revision!, sequence: e.sequence } } })
  if (e.kind === 'failure') {
    // A late delivery belongs to the outage that this stream already closed.
    if (e.sequence <= (s.recovered[line] ?? 0) && weaker !== 'an old failure counts') return { state: base, answer: { is: 'stale' } }
    const open = s.episodes.find(item => item.group === group && item.active)
    const old: Episode = open ?? { group, first: id, otherFailure: false, runs: [], unknownRun: false, active: true, fixed: false, began: e.sequence, latest: {} }
    const runs = e.run && (weaker === 'a repeat counts' || !old.runs.includes(e.run)) ? [...old.runs, e.run].sort() : old.runs
    const next = { ...old, otherFailure: !!open, runs, unknownRun: old.unknownRun || (!e.run && weaker !== 'ignore an unknown run'), latest: { ...old.latest, [stream]: Math.max(e.sequence, old.latest[stream] ?? 0) } }
    return save(open ? 'counted' : 'opened', { episodes: open ? replace(next) : [...s.episodes, next] }, next)
  }
  const name = join(group, stream, e.episode!), first = Math.min(e.sequence, s.ended[name] ?? e.sequence)
  const ended = e.kind === 'recovered' ? { ...s.ended, [name]: first } : s.ended
  const refuse = (is: Answer['is']) => ({ state: { ...base, ended }, answer: { is } })
  const target = s.episodes.find(item => weaker === 'close whatever is open' ? item.active : item.group === group && item.first === join(e.project, e.origin, e.topic, e.episode!))
  if (!target) return refuse('gap')
  const alone = Object.keys(target.latest).every(name => name === stream)
  // Two streams have no common order, so their numbers are never compared.
  if (e.kind === 'fix verified' && !alone && weaker !== 'compare two generations') return refuse('gap')
  // The outage begins with the event that its recovery names. Older holes say nothing about it, so a monitor may join late.
  const from = weaker === 'every event since the stream began' ? 1 : alone ? target.began : e.kind === 'fix verified' ? running?.sequence ?? 1 : 1
  const whatCame = Array.from({ length: Math.max(0, e.sequence - from + 1) }, (_, i) => stream + (from + i)).every(position => heard.includes(position))
  if (!whatCame && weaker !== 'close without the missing events') return refuse('gap')
  if (e.kind === 'fix verified') {
    if (running && running.sequence >= e.sequence && weaker !== 'a check before its deployment') return refuse('gap')
    if (weaker !== 'a fix of any revision' && running?.revision !== e.revision) return refuse('gap')
    // A revision that already ran when the resource failed cannot be the fix.
    if (weaker !== 'an earlier deployment is the fix' && !(running && running.sequence > Math.max(...Object.values(target.latest)))) return refuse('gap')
    return target.active ? refuse('gap') : save('fixed', { episodes: replace({ ...target, fixed: true }) })
  }
  if (!target.active) return refuse('stale')
  if (!alone && weaker !== 'trust the order of two streams') return refuse('gap')
  // This outage already ended before its last failure. That failure is a newer outage that joined because an event was late.
  const claimed = weaker === 'a repeated recovery is enough' || weaker === 'close whatever is open' ? e.sequence : first
  if (claimed <= target.latest[stream] && weaker !== 'close by an old sequence') return refuse('gap')
  return save('closed', { ended, recovered: { ...s.recovered, [line]: e.sequence },
    episodes: replace({ ...target, active: false, fixed: weaker === 'a deployment is a fix' && running !== undefined }) },
    target)
}

const shared = { project: 'P', origin: 'O', topic: 'T', generation: 1, resource: 'account', cause: 'billing', evidence: 'log' }
/** One event of the shared account. */
export const at = (sequence: number, kind: Event['kind'], more: Partial<Event> = {}): Event => ({ ...shared, kind, sequence, id: 'e' + sequence, ...more })
/** One failure of the shared account. */
export const failed = (sequence: number, run: string, more: Partial<Event> = {}) => at(sequence, 'failure', { run, ...more })
// What really happened, in this order. For each event the number of its real outage, the events at which the account
// recovered, and for each true check of a fix the deployment that it checked.
type History = { log: Event[], outage: number[], recoveredAt: number[], fixes: Record<number, number> }
export const main: History = {
  log: [failed(1, 'r1'), failed(2, 'r2'), failed(2, 'r3', { id: 'e2 again' }), at(3, 'recovered', { episode: 'e1' }), at(4, 'deployed', { revision: 'v1' }), failed(5, 'r1'),
    at(6, 'recovered', { episode: 'e1' }), at(7, 'recovered', { episode: 'e5' }), at(8, 'fix verified', { episode: 'e5', revision: 'v1' }), at(9, 'deployed', { revision: 'v2' }),
    at(10, 'fix verified', { episode: 'e5', revision: 'v2' }), failed(1, 'r3', { generation: 2, id: 'g1' })],
  outage: [1, 1, 1, 1, 1, 2, 1, 2, 2, 2, 2, 3], recoveredAt: [3, 7], fixes: { 10: 9 },
}
// Generation 2 deploys and checks v2, but nobody knows whether that was after the failures of generation 1.
const second = { generation: 2, episode: 'e1', revision: 'v2' }
export const generations: History = {
  log: [failed(1, 'r1'), failed(2, 'r2'), at(3, 'recovered', { episode: 'e1' }), at(1, 'deployed', { ...second, id: 'g1' }), at(2, 'fix verified', { ...second, id: 'g2' }),
    at(3, 'deployed', { ...second, id: 'g3' }), at(4, 'fix verified', { ...second, id: 'g4' })],
  outage: [1, 1, 1, 1, 1, 1, 1], recoveredAt: [2], fixes: {},
}
// The monitor joined at 49. Everything before is gone for ever, also the recovery of the older outage.
export const late: History = {
  log: [failed(49, 'r1'), failed(50, 'r1'), failed(51, 'r2'), at(52, 'recovered', { episode: 'e50' }), at(53, 'deployed', { revision: 'v1' }),
    at(54, 'fix verified', { episode: 'e50', revision: 'v1' })],
  outage: [1, 2, 2, 2, 2, 2], recoveredAt: [3], fixes: { 5: 4 },
}
// The check of v2 was made before v2 was deployed, while v1 was running.
export const early: History = {
  log: [failed(1, 'r1'), at(2, 'recovered', { episode: 'e1' }), at(3, 'deployed', { revision: 'v1' }), at(4, 'fix verified', { episode: 'e1', revision: 'v2' }),
    at(5, 'deployed', { revision: 'v2' })],
  outage: [1, 1, 1, 1, 1], recoveredAt: [1], fixes: {},
}
// The source sends failure 1 again at position 3.
export const again: History = {
  log: [failed(1, 'r1'), failed(2, 'r2'), failed(3, 'r1', { id: 'e1' }), at(4, 'recovered', { episode: 'e1' })],
  outage: [1, 1, 1, 1], recoveredAt: [3], fixes: {},
}
const forged = failed(1, 'r9', { resource: 'other account' })
const place = (event: Event) => join(event.project, event.origin, event.topic, event.generation) + event.sequence
const name = (event: Event) => join('P', 'O', 'T', event.id)

// Written from the promises, against the real history. It never calls record.
function broken(before: Book, e: Event, authority: boolean, after: Book, answer: Answer, { log, outage, recoveredAt, fixes }: History) {
  const open = (s: Book) => s.episodes.filter(item => item.active).length, runs = (s: Book) => s.episodes.reduce((sum, item) => sum + item.runs.length, 0)
  const mine = log.indexOf(e), known = mine >= 0 && before.seen[name(e)] !== undefined
  if ((!authority || answer.is === 'conflict') && JSON.stringify(after) !== JSON.stringify(before)) return 'changed without authority'
  const heard = log.map(event => after.heard.includes(place(event))), newest = log.findLastIndex((item, i) => heard[i] && item.kind === 'failure')
  if (newest >= 0 && !open(after) && !recoveredAt.some(i => i > newest && heard[i])) return 'closed while it fails'
  if (open(after) > 1) return 'two open outages'
  // The outage begins where its first event was heard first. A copy of it can be the first one heard.
  const start = log.findIndex((item, i) => heard[i] && name(item) === name(log[outage.indexOf(outage[mine])]))
  const missing = log.some((item, i) => i > start && i < mine && outage[i] === outage[mine] && item.generation === e.generation && !heard[i])
  if (e.kind === 'recovered' && open(after) < open(before) && missing) return 'closed over a hole'
  if (e.kind === 'failure' && runs(after) + after.episodes.length > runs(before) + before.episodes.length) {
    if (known) return 'repeat counted'
    const outageOf = (item: Episode) => outage[log.findIndex(event => name(event) === item.first)]
    if (before.episodes.some(item => !item.active && outageOf(item) === outage[mine])) return 'old failure counted'
  }
  if (after.episodes.some((item, i) => item.fixed && !before.episodes[i]?.fixed) && !(fixes[mine] !== undefined && heard[fixes[mine]])) return 'unproven fix'
}

/** Every order, repeat and loss of the events, or the first broken promise. */
export function explore(weaker?: Weaker, stopAt?: string, from = empty, history = main) {
  const key = (s: Book) => JSON.stringify([s.episodes, Object.keys(s.seen).sort(), s.heard, s.ended, s.recovered, Object.entries(s.deployed)])
  const seen = new Set([key(from)]), queue = [from], answers = new Set<string>()
  let steps = 0
  for (const before of queue) for (const event of [...history.log, ...history === main ? [forged] : []]) for (const authority of [true, false]) {
    const next = record(before, event, authority, weaker)
    // The forgery is only a question once the real e1 is known.
    if (event === forged && before.seen[name(main.log[0])] === undefined) continue
    steps++
    answers.add(next.answer.is)
    if (next.state === before) continue
    const fault = broken(before, event, authority, next.state, next.answer, history), saved = key(next.state)
    if (fault && (!stopAt || stopAt === fault)) return { states: seen.size, steps, answers, fault }
    if (!fault && !seen.has(saved)) { seen.add(saved); queue.push(next.state) }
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
  const fields = ['project', 'origin', 'topic', 'id', 'resource', 'cause', 'evidence'] as const, events: Event[] = [{ ...failed(1, 'r1') }]
  for (const field of fields) events.push(...events.map(event => ({ ...event, [field]: 'other' })))
  events.push(...events.filter(event => event.cause === 'other').map(event => ({ ...event, cause: null })))
  const all = events.flatMap(event => ['r1', 'r2', null].map(run => ({ ...event, run })))
  const counts: Record<string, number> = {}, wrong = new Set<string>()
  // The first run is r1 or unknown and its evidence is the log. Another first value would only change the names.
  for (const a of weaker ? all.slice(0, 3) : all.filter(event => event.run !== 'r2' && event.evidence === 'log')) for (const b of all) {
    const { state, answer } = record(record(empty, a, true, weaker).state, { ...b, sequence: 2 }, true, weaker)
    const same = (...names: (keyof Event)[]) => names.every(field => a[field] === b[field])
    const published = same('project', 'origin', 'topic', 'id'), incident = same('project', 'resource', 'cause')
    const outages = published || incident ? 1 : 2, expected = published ? (incident && a.run === b.run && a.evidence === b.evidence ? 'repeat' : 'conflict') : incident ? 'counted' : 'opened'
    counts[answer.is] = (counts[answer.is] ?? 0) + 1
    if (answer.is !== expected || state.episodes.length !== outages) wrong.add('wrong incident')
    // Two sightings stay two facts, also when only their evidence differs.
    if (Object.keys(state.seen).length !== (published ? 1 : 2)) wrong.add('fact lost')
    if (expected === 'counted' && (answer.runs !== new Set([a.run, b.run].filter(Boolean)).size || answer.atLeast !== (a.run === null || b.run === null) ||
      JSON.stringify(state.episodes[0].runs) !== JSON.stringify([...new Set([a.run, b.run].filter(Boolean))].sort()))) wrong.add('wrong count')
  }
  return { counts, wrong: [...wrong] }
}
