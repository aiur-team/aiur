import assert from 'node:assert/strict'
import test from 'node:test'

// Build Order. A model of its decisions, not a check of the shipped code.
// Sources: components/BO-40.md, reviews V1-40-A to V1-40-D, the V1-40-B row of
// methods.json, and integration/IMPACT.md for the unapproved impact count.
// Domains: 600 one-link plans over two tickets with one number and a gate; 729
// plans of three tickets; 4,096 projections; 512 impact counts; 7,776 viewer
// histories of five steps; 2,800 histories of one to four arrivals over two
// revisions.
export const contract = {
  owner: 'BO-40',
  scope: 'Which plans are valid, the order their hard links force, what a scoped reader may see, and which saved plan a viewer shows.',
  assumptions: [
    'The planner supplies every ticket and link of one revision. A missing link is not detected.',
    'The authority lists what a reader may see. Each verified result names the revision it is for.',
    'The planner trusts that name. It cannot see whether a host copied an old result into an object for a new revision.',
    'Impact counts need complete groups of steps. Extending #9212 to them needs a separate scope amendment.',
  ],
  invariants: [
    'Every ticket sits in the earliest wave that puts all its hard prerequisites in earlier waves.',
    'No waves exist when hard links form a cycle. The reported cycle uses only links that exist.',
    'Suggested order never changes a wave or creates a cycle.',
    'A reader who cannot see an unmet prerequisite learns that something holds the ticket, and nothing about what.',
    'A verified result of another revision, early or late, is refused before any hold is computed. A current one releases only what waits for it.',
    'The impact of one milestone equals the number of tickets that become ready, each counted once.',
    'A viewer never replaces a newer revision with an older one, and never shows a format it does not support.',
  ],
  progress: 'A finite plan without a hard cycle always gets a complete set of waves.',
  exclusions: [
    'Whether the planner chose the right links or split the work well. A person judges that.',
    'Whether a ticket may start. A wave position is not eligibility (BO-09, BO-30).',
    'Drawing, keyboard use, layout at 390px and real package loading. Those need the packed viewer.',
  ],
  tickets: {
    'V1-40-A': 'decide and endpoint: a link names exactly one known item of the right kind, or the plan is refused at that link.',
    'V1-40-B': 'order, receive and impact: earliest waves, a real cycle, no effect from suggestions, no result of another revision, one credit per ticket.',
    'V1-40-C': 'project: an unmet hidden prerequisite stays visible as an unnamed hold.',
    'V1-40-D': 'view: the newest supported revision stays, a removed selection clears, and nothing is written.',
  },
} as const

export type Item = { repo: string, id: string }
export type Link = { from: string, to: string, hard: boolean }

// A bare ID is accepted only when one repository uses it.
export function endpoint(name: string, items: readonly Item[]) {
  const found = items.filter(({ repo, id }) => name === id || name === repo + '/' + id)
  return found.length === 1 ? found[0] : found.length ? 'ambiguous' : 'unknown'
}

// The wave of a ticket is the length of the longest hard chain below it.
export function order(tickets: readonly string[], links: readonly Link[]): { waves: Map<string, number> } | { cycle: string[] } {
  const needs = (id: string) => links.filter(link => link.hard && link.from === id).map(link => link.to).sort()
  const waves = new Map<string, number>()
  function walk(id: string, trail: string[]): number | string[] {
    if (trail.includes(id)) return [...trail.slice(trail.indexOf(id)), id]
    let depth = 0
    for (const need of needs(id)) {
      const below = walk(need, [...trail, id])
      if (typeof below !== 'number') return below
      depth = Math.max(depth, below + 1)
    }
    return depth
  }
  for (const id of tickets) {
    const result = walk(id, [])
    if (typeof result !== 'number') return { cycle: result }
    waves.set(id, result)
  }
  return { waves }
}

export type Plan = { items: readonly (Item & { kind: 'ticket' | 'gate' })[], links: readonly { from: string, to: string, kind: 'hard' | 'soft' | 'gate' }[] }
export type Decision = ReturnType<typeof order> | { invalid: number, end: 'from' | 'to', why: 'unknown' | 'ambiguous' | 'wrong kind' }

// The whole decision. Nothing is ordered until every link has been resolved.
export function decide({ items, links }: Plan): Decision {
  const resolved: Link[] = []
  for (const [invalid, link] of links.entries()) {
    const names = { from: '', to: '' }
    for (const end of ['from', 'to'] as const) {
      const found = endpoint(link[end], items)
      if (typeof found === 'string') return { invalid, end, why: found }
      const wanted = end === 'to' && link.kind === 'gate' ? 'gate' : 'ticket'
      if (items.find(item => item.repo === found.repo && item.id === found.id)!.kind !== wanted) return { invalid, end, why: 'wrong kind' }
      names[end] = found.repo + '/' + found.id
    }
    if (link.kind !== 'gate') resolved.push({ ...names, hard: link.kind === 'hard' })
  }
  return order(items.filter(item => item.kind === 'ticket').map(({ repo, id }) => repo + '/' + id), resolved)
}

export type Hold = { ticket: string, on: string | null }
export function project(links: readonly Link[], readable: ReadonlySet<string>, verified: ReadonlySet<string>): Hold[] {
  const holds: Hold[] = []
  for (const { from, to, hard } of links) {
    if (!hard || !readable.has(from) || verified.has(to)) continue
    const on = readable.has(to) ? to : null
    // One unnamed hold per ticket. A count would describe what is hidden.
    if (!holds.some(hold => hold.ticket === from && hold.on === on)) holds.push({ ticket: from, on })
  }
  return holds
}

export type Progress = { revision: number, verified: ReadonlySet<string> }
export type Arrival = { plan: number } | { on: string, revision: number }
// A new plan starts with nothing verified. A refused result is not kept, so an
// early one has to arrive again.
export function receive(now: Progress, arrival: Arrival): Progress | 'other revision' {
  if ('plan' in arrival) return arrival.plan > now.revision ? { revision: arrival.plan, verified: new Set() } : now
  if (arrival.revision !== now.revision) return 'other revision'
  return { ...now, verified: new Set([...now.verified, arrival.on]) }
}

// A ticket can offer several steps. Each step lists the milestones it waits for.
export type Steps = readonly (readonly string[])[]
const ready = (steps: Steps, done: ReadonlySet<string>) => steps.some(step => step.every(milestone => done.has(milestone)))
export function impact(tickets: readonly Steps[], done: ReadonlySet<string>, milestone: string) {
  return tickets.filter(steps => !ready(steps, done) &&
    steps.some(step => step.every(needed => needed === milestone || done.has(needed)))).length
}

export type View = { revision: number, tickets: readonly string[], selected: string | null, notice: 'none' | 'unsupported', writes: number }
export type ViewEvent = { type: 'plan', revision: number, major: number, tickets: readonly string[] } | { type: 'select', ticket: string }
export function view(state: View, event: ViewEvent): View {
  if (event.type === 'select') return state.tickets.includes(event.ticket) ? { ...state, selected: event.ticket } : state
  if (event.major !== 1) return { ...state, notice: 'unsupported' }
  if (event.revision <= state.revision) return state
  const selected = state.selected && event.tickets.includes(state.selected) ? state.selected : null
  return { ...state, revision: event.revision, tickets: event.tickets, selected, notice: 'none' }
}

const ids = ['A', 'B', 'C'], pairs = ids.flatMap(from => ids.filter(to => to !== from).map(to => [from, to] as const))
function* choices<T>(options: readonly T[], length: number): Generator<T[]> {
  if (!length) { yield []; return }
  for (const rest of choices(options, length - 1)) for (const option of options) yield [...rest, option]
}
const subsets = <T,>(items: readonly T[]) => [...choices([false, true], items.length)].map(keep => items.filter((_, index) => keep[index]))
const link = (from: string, to: string, hard = true): Link => ({ from, to, hard })

test('allowed: a suggestion adds no wave and a shared prerequisite adds one', () => {
  assert.deepEqual(order(['A', 'B', 'C', 'D'], [link('B', 'A', false), link('D', 'A')]),
    { waves: new Map([['A', 0], ['B', 0], ['C', 0], ['D', 1]]) })
  // D waits on B and C, which both wait on A.
  assert.deepEqual(order(['A', 'B', 'C', 'D'], [link('D', 'C'), link('C', 'A'), link('D', 'B'), link('B', 'A')]),
    { waves: new Map([['A', 0], ['B', 1], ['C', 1], ['D', 2]]) })
})

test('refused: a two-way hard link is a cycle, and an unclear name is not guessed', () => {
  assert.deepEqual(order(['A', 'D'], [link('D', 'A'), link('A', 'D')]), { cycle: ['A', 'D', 'A'] })
  const items = [{ repo: 'repo-a', id: '42' }, { repo: 'repo-b', id: '42' }, { repo: 'plan', id: '7' }]
  assert.deepEqual(endpoint('repo-b/42', items), items[1])
  assert.deepEqual(endpoint('7', items), items[2])
  assert.deepEqual([endpoint('42', items), endpoint('8', items)], ['ambiguous', 'unknown'])
})

test('refused: an absent prerequisite, a gate used as a ticket and a ticket that needs itself', () => {
  const items = [{ repo: 'r', id: 'A', kind: 'ticket' }, { repo: 'r', id: 'G', kind: 'gate' }] as const
  const one = (to: string, kind: 'hard' | 'soft' | 'gate') => decide({ items, links: [{ from: 'A', to, kind }] })
  assert.deepEqual(one('B', 'hard'), { invalid: 0, end: 'to', why: 'unknown' })
  assert.deepEqual(one('G', 'hard'), { invalid: 0, end: 'to', why: 'wrong kind' })
  assert.deepEqual(one('A', 'gate'), { invalid: 0, end: 'to', why: 'wrong kind' })
  assert.deepEqual(one('A', 'hard'), { cycle: ['r/A', 'r/A'] })
  assert.deepEqual(one('A', 'soft'), { waves: new Map([['r/A', 0]]) })
  assert.deepEqual(one('G', 'gate'), { waves: new Map([['r/A', 0]]) })
})

test('recovery: removing the wrong link gives a full order, and a verified result lifts its hold', () => {
  const links = [link('B', 'A'), link('A', 'B')]
  assert.ok('cycle' in order(['A', 'B'], links))
  assert.deepEqual(order(['A', 'B'], links.slice(0, 1)), { waves: new Map([['A', 0], ['B', 1]]) })
  assert.deepEqual(project([link('B', 'A')], new Set(['B']), new Set()), [{ ticket: 'B', on: null }])
  assert.deepEqual(project([link('B', 'A')], new Set(['B']), new Set(['A'])), [])
})

// Two tickets share the number 42. Every subset of items, and every link between
// bare, qualified, gate and unknown names.
function checkLinks(rule: typeof decide) {
  const all = [{ repo: 'a', id: '42', kind: 'ticket' }, { repo: 'b', id: '42', kind: 'ticket' }, { repo: 'p', id: 'G', kind: 'gate' }] as const
  const names = ['42', 'a/42', 'b/42', 'G', 'X']
  let plans = 0
  for (const items of subsets(all)) for (const from of names) for (const to of names) for (const kind of ['hard', 'soft', 'gate'] as const) {
    const has = (name: string) => items.some(item => item.repo + '/' + item.id === name)
    // What each name means here, written out by hand.
    const meaning = (name: string) => name === 'G' ? has('p/G') ? 'gate' : 'unknown' : name === 'X' ? 'unknown'
      : name !== '42' ? has(name) ? name : 'unknown' : has('a/42') && has('b/42') ? 'ambiguous' : has('a/42') ? 'a/42' : has('b/42') ? 'b/42' : 'unknown'
    const [left, right] = [meaning(from), meaning(to)], result = rule({ items, links: [{ from, to, kind }] })
    const bad = (value: string, gate: boolean) => value === 'unknown' || value === 'ambiguous' ? value : (value === 'gate') !== gate ? 'wrong kind' : null
    const [first, second] = [bad(left, false), bad(right, kind === 'gate')]
    if (first) assert.deepEqual(result, { invalid: 0, end: 'from', why: first })
    else if (second) assert.deepEqual(result, { invalid: 0, end: 'to', why: second })
    else if (kind === 'hard' && left === right) assert.deepEqual(result, { cycle: [left, left] })
    else assert.deepEqual(result, { waves: new Map(['a/42', 'b/42'].filter(has).map(name => [name, kind === 'hard' && name === left ? 1 : 0])) })
    plans++
  }
  return plans
}

test('exhaustive: all 600 one-link plans with shared numbers, gates and unknown names', () => {
  assert.equal(checkLinks(decide), 2 ** 3 * 5 * 5 * 3)
})

// Compare with every way to place three tickets in three waves.
function checkOrder(decide: typeof order) {
  let plans = 0
  for (const kinds of choices(['none', 'hard', 'soft'], pairs.length)) {
    const links = pairs.flatMap(([from, to], index) => kinds[index] === 'none' ? [] : [link(from, to, kinds[index] === 'hard')])
    const hard = links.filter(({ hard }) => hard)
    const valid = [...choices([0, 1, 2], 3)].filter(place => hard.every(({ from, to }) => place[ids.indexOf(to)] < place[ids.indexOf(from)]))
    const result = decide(ids, links)
    if ('cycle' in result) {
      assert.equal(valid.length, 0)
      assert.ok(result.cycle.length > 2 && result.cycle[0] === result.cycle.at(-1))
      for (let at = 1; at < result.cycle.length; at++) {
        assert.ok(hard.some(({ from, to }) => from === result.cycle[at - 1] && to === result.cycle[at]))
      }
    } else {
      const place = ids.map(id => result.waves.get(id)!)
      assert.ok(valid.some(other => other.join() === place.join()))
      // No valid placement puts any ticket earlier.
      for (const other of valid) assert.ok(other.every((wave, index) => wave >= place[index]))
    }
    plans++
  }
  return plans
}

test('exhaustive: all 729 plans of three tickets with hard, suggested or no links', () => {
  assert.equal(checkOrder(order), 3 ** 6)
})

function checkProjection(decide: typeof project) {
  let views = 0
  for (const hard of subsets(pairs)) for (const readable of subsets(ids)) for (const verified of subsets(ids)) {
    const links = hard.map(([from, to]) => link(from, to)), holds = decide(links, new Set(readable), new Set(verified))
    const hidden = ids.filter(id => !readable.includes(id))
    for (const name of hidden) assert.ok(!JSON.stringify(holds).includes('"' + name + '"'))
    for (const ticket of readable) {
      const unmet = hard.filter(([from, to]) => from === ticket && !verified.includes(to)).map(([, to]) => to)
      const shown = holds.filter(hold => hold.ticket === ticket)
      // Held if and only if something is unmet. Hidden causes leave one unnamed hold.
      assert.equal(shown.length > 0, unmet.length > 0)
      assert.deepEqual(shown.flatMap(({ on }) => on ?? []).sort(), unmet.filter(to => readable.includes(to)).sort())
      assert.equal(shown.filter(({ on }) => on === null).length, Number(unmet.some(to => hidden.includes(to))))
    }
    views++
  }
  return views
}

test('exhaustive: all 4,096 combinations of hard links, readable tickets and verified results', () => {
  assert.equal(checkProjection(project), 2 ** 6 * 2 ** 3 * 2 ** 3)
})

// A waits for B and for G, which a person opens. C waits for nothing. Revision 1
// is current until P2 arrives. B1 is the verified result of B for revision 1.
const arrivals: Record<string, Arrival> = { P2: { plan: 2 }, B1: { on: 'B', revision: 1 }, B2: { on: 'B', revision: 2 },
  C1: { on: 'C', revision: 1 }, C2: { on: 'C', revision: 2 }, G1: { on: 'G', revision: 1 }, G2: { on: 'G', revision: 2 } }
function arrive(history: readonly string[], rule: typeof receive) {
  let now: Progress = { revision: 1, verified: new Set() }, refused = false
  for (const name of history) {
    const next = rule(now, arrivals[name])
    refused = next === 'other revision'
    if (next !== 'other revision') now = next
  }
  return { refused, holds: project([link('A', 'B'), link('A', 'G')], new Set(ids.concat('G')), now.verified).map(({ ticket, on }) => ticket + ' on ' + on) }
}

test('one result of B: early, fresh, delayed and replayed over two revisions', () => {
  const both = ['A on B', 'A on G'], gate = ['A on G']
  const table: [history: string, refused: boolean, holds: string[]][] = [
    ['B1', false, gate], ['B2', true, both], ['P2 B2', false, gate], ['P2 B1', true, both],
    ['B1 B1', false, gate], ['B1 P2', false, both], ['B1 P2 B1', true, both], ['B2 P2', false, both], ['B2 P2 B2', false, gate],
    ['P2 B2 B1', true, gate], ['P2 B2 P2', false, gate], ['C1', false, both], ['G1', false, ['A on B']], ['B1 G1', false, []], ['B1 G1 P2', false, both],
  ]
  for (const [history, refused, holds] of table) assert.deepEqual(arrive(history.split(' '), receive), { refused, holds }, history)
})

// Shortest histories first, so a failure names a smallest one.
function checkRevisions(rule: typeof receive) {
  let histories = 0
  for (let length = 1; length <= 4; length++) for (const history of choices(Object.keys(arrivals), length)) {
    // Only what arrived since the current plan counts, and only under its number.
    const start = history.indexOf('P2') + 1, revision = start ? '2' : '1', last = history.at(-1)!
    const holds = ['B', 'G'].filter(name => !history.slice(start).includes(name + revision)).map(name => 'A on ' + name)
    assert.deepEqual(arrive(history, rule), { refused: last !== 'P2' && !last.endsWith(revision), holds }, history.join(' '))
    histories++
  }
  return histories
}

test('exhaustive: all 2,800 histories of up to four arrivals over two revisions', () => {
  assert.equal(checkRevisions(receive), 7 + 7 ** 2 + 7 ** 3 + 7 ** 4)
})

function checkImpact(decide: typeof impact) {
  // Two tickets, each with any set of the steps "H", "T" and "H and T".
  const groups = subsets([['H'], ['T'], ['H', 'T']])
  let cases = 0
  for (const first of groups) for (const second of groups) for (const done of subsets(['H', 'T'])) for (const milestone of ['H', 'T']) {
    const count = (satisfied: string[]) => [first, second].filter(steps => ready(steps, new Set(satisfied))).length
    assert.equal(decide([first, second], new Set(done), milestone), count([...done, milestone]) - count(done))
    cases++
  }
  return cases
}

test('exhaustive: all 512 impact cases match a full recount', () => {
  assert.equal(checkImpact(impact), 8 * 8 * 4 * 2)
})

function checkViews(step: typeof view) {
  const events: ViewEvent[] = [...[7, 8, 9].map(revision => ({ type: 'plan' as const, revision, major: 1, tickets: revision === 9 ? ['A'] : ['A', 'D'] })),
    { type: 'plan', revision: 10, major: 2, tickets: ['A', 'D'] }, { type: 'select', ticket: 'A' }, { type: 'select', ticket: 'D' }]
  let histories = 0
  for (const history of choices(events, 5)) {
    let state: View = { revision: 0, tickets: [], selected: null, notice: 'none', writes: 0 }, newest = 0
    for (const event of history) {
      const before = state
      state = step(state, event)
      if (event.type === 'plan' && event.major === 1) newest = Math.max(newest, event.revision)
      assert.equal(state.revision, newest)
      assert.ok(state.selected === null || state.tickets.includes(state.selected))
      assert.equal(state.tickets.includes('D'), newest === 7 || newest === 8)
      if (event.type === 'plan' && event.major !== 1) assert.deepEqual({ ...state, notice: 'none' }, { ...before, notice: 'none' })
      assert.equal(state.writes, 0)
    }
    histories++
  }
  return histories
}

test('exhaustive: all 7,776 five-step viewer histories', () => {
  assert.equal(checkViews(view), 6 ** 5)
})

test('negative control: each check catches a real weaker rule', () => {
  const caught = (run: () => unknown) => assert.throws(run, assert.AssertionError)
  // Guessing the first match, and ignoring a link that names nothing.
  caught(() => checkLinks(({ items, links }) => decide({ items, links: links.map(link => ({ ...link, from: link.from === '42' ? 'a/42' : link.from })) })))
  caught(() => checkLinks(({ items, links }) => { const result = decide({ items, links }); return 'invalid' in result && result.why === 'unknown' ? decide({ items, links: [] }) : result }))
  // Suggestions treated as requirements.
  caught(() => checkOrder((tickets, links) => order(tickets, links.map(item => ({ ...item, hard: true })))))
  // Filtering out hidden links before looking for holds.
  caught(() => checkProjection((links, readable, verified) => project(links.filter(({ to }) => readable.has(to)), readable, verified)))
  // Ignoring the revision of a result, in both directions or in one. Keeping results for the next plan. Releasing everything at once.
  const smallest = (history: string, rule: typeof receive) =>
    assert.throws(() => checkRevisions(rule), (error: Error) => error instanceof assert.AssertionError && error.message.split('\n')[0] === history)
  const blind = (now: Progress, arrival: Arrival) => receive(now, 'plan' in arrival ? arrival : { ...arrival, revision: now.revision })
  smallest('B2', blind)
  // The visible harm: a result of the next plan releases A in this one.
  assert.deepEqual([arrive(['B2'], blind).holds, arrive(['B2'], receive).holds], [['A on G'], ['A on B', 'A on G']])
  smallest('B2', (now, arrival) => 'on' in arrival && arrival.revision > now.revision ? blind(now, arrival) : receive(now, arrival))
  smallest('P2 B1', (now, arrival) => 'on' in arrival && arrival.revision < now.revision ? blind(now, arrival) : receive(now, arrival))
  smallest('B1 P2', (now, arrival) => 'plan' in arrival ? { ...now, revision: arrival.plan } : receive(now, arrival))
  smallest('B1', (now, arrival) => { const next = receive(now, arrival); return 'on' in arrival && next !== 'other revision' ? { ...next, verified: new Set(['B', 'G']) } : next })
  // One credit per step, and credit for a ticket that could already run.
  caught(() => checkImpact((tickets, done, milestone) =>
    tickets.filter(steps => !ready(steps, done)).flatMap(steps => steps.filter(step => step.every(item => item === milestone || done.has(item)))).length))
  caught(() => checkImpact((tickets, done, milestone) => tickets.filter(steps => ready(steps, new Set([...done, milestone]))).length))
  // Showing whichever plan arrives last.
  caught(() => checkViews((state, event) => event.type === 'plan' && event.major === 1 ? view({ ...state, revision: 0 }, event) : view(state, event)))
})
