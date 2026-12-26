import assert from 'node:assert/strict'
import test from 'node:test'

// Sources: docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-07.md, integration/methods.json (V1-07-B), integration/reviews/01-13.md,
// integration/FRESHNESS.md, integration/INTAKE.md, components/group-tracker/src/tracker.ts, github.ts and linear.ts.
// Domain of the edit: issue 7 in repositories A and B. A/7 has a pause that people may set again and a block, B/7 has a pause. Revisions count from 1 in each place on purpose.
// One tracker with and one without conditional edits, two requests under way, lost replies, restart, an ended grant for each repository, another account, and every order.
// Domain of the read: 2 providers, 6 native states, 7 launch records, 5 label sets, 2 label coverages, 7 dependency pages, 8 identities.
// Domain of the page view: 2 accounts, 2 projects, 2 purposes, 7 cursors, 4 lists of saved pages, 4 sets of access.
export const contract = {
  owner: 'BO-07',
  scope: 'One tracker item: what a read may say about it, what a saved page may show, and one guarded removal of a manual stop.',
  assumptions: [
    'Each application of a label is a new event with its own revision. A history with a label event that lacks its revision or its label name is not full.',
    'A and B stand for a full provider, instance and project.',
    'A tracker with conditional support checks the account and the expected revision in the same step as the edit.',
    'The record of a sent edit is saved before it is sent, and another host can read it. The merged adapter keeps it only in memory.',
    'An expired grant is an ended grant. A grant is for one repository. The caller proved who asks.',
  ],
  invariants: [
    'A stop is removed only by a request for that repository, issue, label and revision. A stop that was set again survives every older request.',
    'No edit is sent without conditional support, the full history, a current grant for that repository and the account that looked at the item. All of this must still hold when the edit arrives.',
    'One request is under way at most once. A lost reply stays uncertain until the history moves, also after a restart.',
    'A full history in which the label moved past the named revision settles the request. It then holds no place, and says nothing about who removed the label.',
    'A removal is reported as done only after the tracker did it. Other labels stay.',
    'An item is known by provider, instance, project and permanent ID, and each reading names the revision that it came from. A display key or a number alone never identifies it.',
    'A launch that is uncertain, unreachable or not known to belong to this life is unknown. It is never reported as no launch.',
    'Active needs a confirmed launch of this item in its current life, or a native state that says so. Closed never means delivered. An unknown native state is unmapped.',
    'Pause, block and prerequisites are reported side by side. A page that could not be read is unknown, never empty. An entry without a name makes its list incomplete. Only the reason may be absent from an item.',
    'A viewer sees only saved pages of its own account and of a project that it may still read, at their original time, and causes no request.',
  ],
  progress: 'With support, history and a grant, one request removes the stop that it names, if nothing changes before it arrives. ' +
    'If its reply is lost, the next full history settles it when the label is gone. If the label stays, a person decides.',
  exclusions: [
    'GitHub offers no conditional label removal today, so its real adapter answers unsupported. A live check must prove any other tracker.',
    'What a ticket does next (BO-09), whether tickets are merged (BO-08), the request budget (BO-02) and the launch record (BO-03).',
    'The model follows two open requests at a time. A third one is outside this model, not refused.',
    'The revision after a removal. The tracker gives it with its reply, and the next read shows it.',
    'Who caused a removal that people and a lost request could both have made. The answer is stale in both cases.',
  ],
  tickets: {
    'V1-07-A': 'read: two projects with item 7 stay distinct, manual stops and prerequisites are separate, and unknown coverage is no empty list.',
    'V1-07-B': 'step: a stale resume cannot remove a stop that was set again, no support means no edit, and a lost reply is never sent again. read: Active only with a confirmed launch.',
    'V1-07-C': 'read: a renamed Linear key keeps its permanent ID, a reused key is another item, and a failed relation page leaves the prerequisites unknown.',
    'V1-07-D': 'view and step: saved pages cost nothing, an ended account loses its cursor, and a changed account sends no edit. The run over both real adapters needs its own test.',
  },
} as const

const stops = ['A/7 paused', 'A/7 blocked', 'B/7 paused'] as const
export type Stop = typeof stops[number]
export type Repo = 'A' | 'B'
const repo = (stop: Stop) => stop[0] as Repo
// now: the revision that is set, or 0. made: how often people set it.
type Label = { now: number, made: number }
// closed: the caller settled it from the history, but the request can still be on its way.
type Sent = { closed?: true, stop: Stop, expected: number, at: 'travelling' | 'removed' | 'refused' | 'lost' }
export type State = { conditional: boolean, labels: Record<Stop, Label>, sent: readonly Sent[], granted: Record<Repo, boolean>, account: 'one' | 'two' }
export type Action =
  | { do: 'person sets' | 'person removes', stop: Stop } | { do: 'remove', stop: Stop, expected: number, history: 'full' | 'page missing' }
  | { do: 'arrive' | 'vanish' | 'reply' | 'lose', at: number } | { do: 'settle', at: number, history: 'full' | 'page missing' } | { do: 'revoke', repo: Repo } | { do: 'other account' | 'restart' }
export type Weaker = 'send without support' | 'trust a partial history' | 'look only at the name' | 'tracker ignores the revision' | 'ignore the grant' | 'late edit ignores the grant' |
  'ignore the account' | 'late edit ignores the account' | 'one grant fits all' | 'one request for each repository' | 'every reply says refused' |
  'send again after a lost reply' | 'restart forgets the request' | 'lost means done' | 'same number is the same item' | 'one label is like another' |
  'settle while the label stays' | 'settle on a partial history' | 'settle without a grant' | 'a settled request keeps its place'
const begin = (conditional: boolean): State => ({ conditional, granted: { A: true, B: true }, account: 'one', sent: [],
  labels: { 'A/7 paused': { now: 1, made: 1 }, 'A/7 blocked': { now: 1, made: 1 }, 'B/7 paused': { now: 1, made: 1 } } })
const mostSets = 2, inFlight = 2

/** Makes one step of a person, the caller or the tracker. Undefined means that this cannot happen now. */
export function step(s: State, a: Action, weaker?: Weaker): { state: State, answer: string } | undefined {
  const to = (answer: string, change: Partial<State> = {}) => ({ answer, state: { ...s, ...change } })
  const may = (stop: Stop) => s.granted[repo(stop)] || (weaker === 'one grant fits all' && (s.granted.A || s.granted.B))
  const label = (stop: Stop, change: Partial<Label>) => ({ ...s.labels, [stop]: { ...s.labels[stop], ...change } })
  // Nobody waits for the end of a closed request.
  const mark = (at: number, change: Partial<Sent> | null) => s.sent.flatMap((item, i) => i !== at ? [item] : change && !item.closed ? [{ ...item, ...change }] : [])
  switch (a.do) {
    case 'person sets': {
      const { now, made } = s.labels[a.stop]
      return now || made === mostSets ? undefined : to('done', { labels: label(a.stop, { now: made + 1, made: made + 1 }) })
    }
    case 'person removes': return s.labels[a.stop].now ? to('done', { labels: label(a.stop, { now: 0 }) }) : undefined
    case 'remove': {
      if (!s.conditional && weaker !== 'send without support') return to('unsupported')
      if (!may(a.stop) && weaker !== 'ignore the grant') return to('denied')
      // The capability was read by account one.
      if (s.account !== 'one' && weaker !== 'ignore the account') return to('denied')
      if (a.history !== 'full' && weaker !== 'trust a partial history') return to('unsupported')
      const { now } = s.labels[a.stop]
      if (!now || (now !== a.expected && weaker !== 'look only at the name')) return to('stale')
      if (s.sent.some(item => item.stop === a.stop && item.expected === a.expected) && weaker !== 'send again after a lost reply') return to('uncertain')
      if (weaker === 'one request for each repository' && s.sent.some(item => repo(item.stop) === repo(a.stop))) return to('uncertain')
      if (s.sent.filter(item => !item.closed).length === inFlight || s.sent.length === inFlight + 1) return
      return to('sent', { sent: [...s.sent, { stop: a.stop, expected: a.expected, at: 'travelling' }] })
    }
    case 'arrive': {
      const item = s.sent[a.at]
      if (item?.at !== 'travelling') return
      if ((!may(item.stop) && weaker !== 'late edit ignores the grant') || (s.account !== 'one' && weaker !== 'late edit ignores the account')) return to('refused', { sent: mark(a.at,
        { at: 'refused' }) })
      const target = weaker === 'same number is the same item' ? item.stop.replace('B', 'A') as Stop : weaker === 'one label is like another' ? item.stop.replace('blocked',
        'paused') as Stop : item.stop
      if (s.labels[target].now !== item.expected && s.conditional && weaker !== 'tracker ignores the revision') return to('refused', { sent: mark(a.at, { at: 'refused' }) })
      return to('removed', { sent: mark(a.at, { at: 'removed' }), labels: label(target, { now: 0 }) })
    }
    // The request itself disappears. Nobody can see that from outside.
    case 'vanish': return s.sent[a.at]?.at === 'travelling' ? to('done', { sent: mark(a.at, { at: 'lost' }) }) : undefined
    case 'reply': {
      const item = s.sent[a.at]
      if (!item || item.at === 'travelling' || item.at === 'lost') return weaker === 'lost means done' && item?.at === 'lost' ? to('changed', { sent: mark(a.at, null) }) : undefined
      return to(item.at === 'removed' && weaker !== 'every reply says refused' ? 'changed' : 'refused', { sent: mark(a.at, null) })
    }
        case 'settle': {
      const item = s.sent[a.at]
      if (!item || item.closed) return
      if ((!may(item.stop) || s.account !== 'one') && weaker !== 'settle without a grant') return to('denied')
      if (a.history !== 'full' && weaker !== 'settle on a partial history') return to('uncertain')
      if ((s.labels[item.stop].now === item.expected && weaker !== 'settle while the label stays') || weaker === 'a settled request keeps its place') return to('uncertain')
      return to('settled', { sent: item.at === 'travelling' ? s.sent.map((one, i) => i === a.at ? { ...one, closed: true as const } : one) : mark(a.at, null) })
    }
    case 'lose': return ['removed', 'refused'].includes(s.sent[a.at]?.at) ? to('uncertain', { sent: mark(a.at, { at: 'lost' }) }) : undefined
    case 'revoke': return s.granted[a.repo] ? to('done', { granted: { ...s.granted, [a.repo]: false } }) : undefined
    case 'other account': return s.account === 'one' ? to('done', { account: 'two' }) : undefined
    case 'restart': return to('done', weaker === 'restart forgets the request' ? { sent: s.sent.filter(item => item.at !== 'lost') } : {})
  }
}

const requests = [['A/7 paused', 1], ['A/7 paused', 2], ['A/7 blocked', 1], ['B/7 paused', 1]] as const
const actions: Action[] = [{ do: 'person sets', stop: 'A/7 paused' }, { do: 'person removes', stop: 'A/7 paused' }, { do: 'person removes', stop: 'B/7 paused' },
  ...requests.flatMap(([stop, expected]) => (['full', 'page missing'] as const).map(history => ({ do: 'remove' as const, stop, expected, history }))),
  ...[0, 1, 2].flatMap((at): Action[] => [...(['arrive', 'vanish', 'reply', 'lose'] as const).map(name => ({ do: name, at })), { do: 'settle', at, history: 'full' }, { do: 'settle', at,
    history: 'page missing' }]),
  { do: 'revoke', repo: 'A' }, { do: 'revoke', repo: 'B' },
    { do: 'other account' }, { do: 'restart' }]

// Written from the promises, on the labels that people see. It never calls step.
function broken(before: State, a: Action, after: State, answer: string) {
  const gone = stops.filter(stop => before.labels[stop].now && !after.labels[stop].now)
  if (a.do !== 'person removes') for (const stop of gone) {
    const request = a.do === 'arrive' ? before.sent[a.at] : undefined
    if (!request || request.stop !== stop) return 'wrong label removed'
    if (request.expected !== before.labels[stop].now) return 'newer stop erased'
    if (!before.granted[stop.startsWith('A') ? 'A' : 'B']) return 'removed after the grant ended'
    if (before.account === 'two') return 'removed for another account'
  }
  if (answer === 'sent' && a.do === 'remove') {
    if (!before.conditional || a.history !== 'full') return 'unsafe edit sent'
    if (!before.granted[a.stop.startsWith('A') ? 'A' : 'B'] || before.account !== 'one') return 'edit without permission'
    if (before.labels[a.stop].now !== a.expected) return 'old resume sent'
  }
  for (const one of after.sent) if (after.sent.filter(two => two.stop === one.stop && two.expected === one.expected).length > 1) return 'sent twice'
  const waiting = (s: State) => s.sent.filter(item => !item.closed).length
  if (a.do === 'settle') {
    const { stop, expected } = before.sent[a.at], moved = before.labels[stop].now !== expected
    const allowed = before.granted[stop.startsWith('A') ? 'A' : 'B'] && before.account === 'one'
    if (waiting(after) < waiting(before) && !(allowed && moved && a.history === 'full')) return allowed ? 'settled too early' : 'read without permission'
    if (allowed && moved && a.history === 'full' && waiting(after) === waiting(before)) return 'settled request still waits'
  } else if (waiting(after) < waiting(before) && a.do !== 'reply') return 'open request forgotten'
  if (a.do === 'remove' && answer !== 'sent' && before.conditional && a.history === 'full' && before.account === 'one' && before.granted[a.stop.startsWith('A') ? 'A' : 'B'] &&
    before.labels[a.stop].now === a.expected && !before.sent.some(item => item.stop === a.stop && item.expected === a.expected)) return 'good request refused'
  if (a.do === 'reply' && answer !== 'changed' && before.sent[a.at].at === 'removed') return 'success hidden'
  if (answer === 'changed' && (a.do !== 'reply' || before.sent[a.at].at !== 'removed')) return 'false success'
}

function explore(conditional: boolean, weaker?: Weaker, stopAt?: string) {
  const first = begin(conditional), seen = new Set([JSON.stringify(first)]), queue = [first], answers = new Set<string>(), found = new Set<string>()
  let steps = 0
  for (const before of queue) for (const action of actions) {
    if (stopAt && found.has(stopAt)) break
    const next = step(before, action, weaker)
    if (!next) continue
    steps++
    answers.add(action.do + ' ' + next.answer)
    const fault = broken(before, action, next.state, next.answer)
    if (fault) { found.add(fault); continue }
    // A refusal keeps every part, so there is no new state to look up.
    if ((Object.keys(before) as (keyof State)[]).every(part => before[part] === next.state[part])) continue
    const key = JSON.stringify(next.state)
    if (!seen.has(key)) { seen.add(key); queue.push(next.state) }
  }
  return { states: seen.size, steps, answers, found }
}

function run(path: Action[], weaker?: Weaker, conditional = true) {
  let state = begin(conditional)
  const answers = path.map(action => {
    const next = step(state, action, weaker)
    assert.ok(next, action.do)
    state = next.state
    return next.answer
  })
  return { state, answers }
}
const remove = (stop: Stop, expected = 1, history: 'full' | 'page missing' = 'full'): Action => ({ do: 'remove', stop, expected, history })
const again: Action[] = [{ do: 'person removes', stop: 'A/7 paused' }, { do: 'person sets', stop: 'A/7 paused' }]
const arrive: Action = { do: 'arrive', at: 0 }, reply: Action = { do: 'reply', at: 0 }, lose: Action = { do: 'lose', at: 0 }

test('BO-07 allowed: one guarded removal takes the block of A/7 and leaves its pause and B/7', () => {
  const { state, answers } = run([remove('A/7 blocked'), arrive, reply])
  assert.deepEqual(answers, ['sent', 'removed', 'changed'])
  assert.deepEqual(stops.map(stop => state.labels[stop].now), [1, 0, 1])
})

test('BO-07 refused: an old resume, no conditional support, a missing page, another account and an ended grant send nothing', () => {
  const none = (path: Action[], conditional = true) => { const { state, answers } = run(path, undefined, conditional); assert.equal(state.sent.length, 0); return answers.at(-1) }
  assert.equal(none([...again, remove('A/7 paused')]), 'stale')
  assert.equal(none([remove('A/7 paused')], false), 'unsupported')
  assert.equal(none([remove('A/7 paused', 1, 'page missing')]), 'unsupported')
  assert.equal(none([{ do: 'other account' }, remove('A/7 paused')]), 'denied')
  assert.equal(none([{ do: 'revoke', repo: 'A' }, remove('A/7 paused')]), 'denied')
  // The end of one grant leaves the other repository alone.
  assert.deepEqual(run([{ do: 'revoke', repo: 'A' }, remove('B/7 paused')]).answers, ['done', 'sent'])
  // The stop was set again, or the grant ended, while the edit was on its way.
  assert.deepEqual(run([remove('A/7 paused'), ...again, arrive]).answers.at(-1), 'refused')
  assert.deepEqual(run([remove('A/7 paused'), { do: 'revoke', repo: 'A' }, arrive]).state.labels['A/7 paused'].now, 1)
  assert.deepEqual(run([remove('A/7 paused'), { do: 'other account' }, arrive]).answers.at(-1), 'refused')
})

test('BO-07 recovery: a lost reply is not repeated after a restart, and the history settles it', () => {
  assert.deepEqual(run([remove('A/7 paused'), arrive, lose, { do: 'restart' }, remove('A/7 paused')]).answers.slice(2), ['uncertain', 'done', 'stale'])
  const { answers, state } = run([remove('A/7 paused'), { do: 'vanish', at: 0 }, { do: 'restart' }, remove('A/7 paused'), ...again, remove('A/7 paused'), remove('A/7 paused', 2)])
  assert.deepEqual([answers.slice(3), state.sent.length], [['uncertain', 'done', 'done', 'stale', 'sent'], 2])
})

test('BO-07 recovery: two lost replies are settled from the history, and the other repository can go on', () => {
  const settle = (at: number, history: 'full' | 'page missing' = 'full'): Action => ({ do: 'settle', at, history })
  const lost = (stop: Stop, at: number): Action[] => [remove(stop), { do: 'arrive', at }, { do: 'lose', at }], both: Action[] = [...lost('A/7 paused', 0), ...lost('A/7 blocked', 1)]
  assert.deepEqual(run([...both, settle(0, 'page missing'), settle(0), settle(0), remove('B/7 paused')]).answers.slice(6), ['uncertain', 'settled', 'settled', 'sent'])
  assert.equal(step(run([...both, settle(0)], 'a settled request keeps its place').state, remove('B/7 paused')), undefined)
  // The label is still there, so the request can still arrive. The other place is free for B.
  const open: Action[] = [remove('A/7 paused'), { do: 'vanish', at: 0 }, settle(0), remove('B/7 paused'), { do: 'arrive', at: 1 }]
  assert.deepEqual(run(open).answers.slice(2), ['uncertain', 'sent', 'removed'])
  // A person moved the label while the request was on its way. It is settled, and its late arrival changes nothing.
  const late = run([remove('A/7 paused'), ...again, settle(0), remove('A/7 paused', 2), { do: 'arrive', at: 0 }])
  assert.deepEqual([late.answers.slice(3), late.state.labels['A/7 paused'].now, late.state.sent.length], [['settled', 'sent', 'refused'], 2, 1])
})

test('BO-07 bounded: every order of people, requests, lost replies and endings, with and without conditional edits', () => {
  const guarded = explore(true), plain = explore(false)
  assert.deepEqual([...guarded.found, ...plain.found], [])
  assert.deepEqual([guarded.states, guarded.steps, plain.states, plain.steps], [30_318, 558_939, 64, 752])
  for (const outcome of ['remove sent', 'remove stale', 'remove uncertain', 'remove denied', 'remove unsupported', 'arrive removed', 'arrive refused', 'reply changed', 'reply refused',
    'lose uncertain', 'vanish done', 'settle settled', 'settle uncertain', 'settle denied'])
    assert.ok(guarded.answers.has(outcome), outcome)
  assert.deepEqual([...plain.answers].filter(answer => answer.startsWith('remove')), ['remove unsupported'])
})

test('BO-07 negative control: each weaker edit rule breaks its promise', () => {
  const expected: Record<Weaker, string> = {
    'send without support': 'unsafe edit sent', 'trust a partial history': 'unsafe edit sent', 'look only at the name': 'old resume sent', 'tracker ignores the revision': 'newer stop erased',
    'ignore the grant': 'edit without permission', 'late edit ignores the grant': 'removed after the grant ended', 'ignore the account': 'edit without permission',
    'late edit ignores the account': 'removed for another account', 'one grant fits all': 'edit without permission', 'one request for each repository': 'good request refused',
    'every reply says refused': 'success hidden',
    'send again after a lost reply': 'sent twice', 'restart forgets the request': 'open request forgotten', 'lost means done': 'false success',
    'same number is the same item': 'wrong label removed', 'one label is like another': 'wrong label removed',
    'settle while the label stays': 'settled too early', 'settle on a partial history': 'settled too early', 'settle without a grant': 'read without permission',
    'a settled request keeps its place': 'settled request still waits',
  }
  for (const [weaker, fault] of Object.entries(expected)) assert.ok(explore(weaker !== 'send without support', weaker as Weaker, fault).found.has(fault), weaker)
  // The visible harm: a person paused the work again, and an old resume starts it.
  const path: Action[] = [remove('A/7 paused'), ...again, arrive]
  assert.deepEqual([run(path).state.labels['A/7 paused'].now, run(path, 'tracker ignores the revision').state.labels['A/7 paused'].now], [2, 0])
})

type Provider = 'github' | 'linear'
export type Asked = { provider: Provider, instance: string, project: string, id: string }
// life counts how often the item was opened. A launch names the item and the life that it started.
export type Page = Asked & { key: string, revision: string, kind: 'issue' | 'pull request', state: string, reason?: string, life: number | null, labels: readonly string[],
  labelsRead: 'complete' | 'partial',
  needs: { items: readonly string[], read: 'complete' | 'partial' } | null }
export type Launch = { item: string, life: number, status: 'confirmed' | 'uncertain' } | null | 'unreachable'
export type Reading = 'inaccessible' | { unmapped: string } |
  { ref: string, revision: string, lifecycle: 'Open' | 'Active' | 'Done', started: 'yes' | 'no' | 'unknown', reason?: string, stops: string[], stopsKnown: boolean, needs: string[],
    needsKnown: boolean,
    delivered: 'not known' | 'yes' }
export type WeakerRead = 'match the number' | 'match the display key' | 'any provider' | 'unmapped is open' | 'any launch is active' | 'uncertain is active' | 'one reason only' |
  'partial is complete' | 'missing page is empty' |
  'a pull request is an issue' | 'closed is delivered' |
  'a launch of another item' | 'an absent field is fine' | 'copies stay' |
  'an unknown launch is none' | 'an unnamed entry is dropped' | 'any instance'
const mapping: Record<string, 'Open' | 'Active' | 'Done'> = { 'github open': 'Open', 'github closed': 'Done', 'linear s-new': 'Open', 'linear s-doing': 'Active', 'linear s-done': 'Done' }

/** Maps one native item, or says what is unknown about it. */
export function read(asked: Asked & { key: string }, page: Page | null, launch: Launch, weaker?: WeakerRead): Reading {
  if (!page || !asked.instance || !asked.project || !asked.id) return 'inaccessible'
  // Only the reason may be absent. A known gap is written as null or partial.
  const required = ['provider', 'instance', 'revision', 'project', 'id', 'key', 'kind', 'state', 'life', 'labels', 'labelsRead', 'needs'] as const
  if (required.some(name => page[name] === undefined) && weaker !== 'an absent field is fine') return 'inaccessible'
  const ref = JSON.stringify([page.provider, page.instance, page.project, page.id])
  const matches = weaker === 'match the display key' ? page.key === asked.key : page.id === asked.id && (page.project === asked.project || weaker === 'match the number')
  if (!page.revision || (page.provider !== asked.provider && weaker !== 'any provider') || (page.instance !== asked.instance && weaker !== 'any instance') || !matches ||
    (page.kind !== 'issue' && weaker !== 'a pull request is an issue')) return 'inaccessible'
  const mapped = mapping[page.provider + ' ' + page.state] ?? (weaker === 'unmapped is open' ? 'Open' : undefined)
  if (!mapped) return { unmapped: page.state }
  const started = launch !== null && launch !== 'unreachable' && (launch.item === ref || weaker === 'a launch of another item') && (launch.status === 'confirmed' ||
    weaker === 'uncertain is active') &&
    ((page.life !== null && launch.life === page.life) || weaker === 'any launch is active')
  // No record is an answer. A record that may belong to something else is not.
  const none = launch === null || (launch !== 'unreachable' && launch.item === ref && page.life !== null && launch.life !== page.life)
  const named = (items: readonly string[]) => items.every(Boolean) || weaker === 'an unnamed entry is dropped'
  const manual = ['aiur:blocked', 'aiur:paused'].filter(name => page.labels.includes(name))
  return {
    ref, revision: page.revision, lifecycle: mapped === 'Open' && started ? 'Active' : mapped, started: started ? 'yes' : none || weaker === 'an unknown launch is none' ? 'no' : 'unknown',
      ...(page.reason &&
      { reason: page.reason }),
    stops: weaker === 'one reason only' ? manual.slice(0, 1) : manual, stopsKnown: (page.labelsRead === 'complete' && named(page.labels)) || weaker === 'partial is complete',
    needs: weaker === 'copies stay' ? (page.needs?.items ?? []).filter(Boolean).sort() : [...new Set(page.needs?.items.filter(Boolean))].sort(),
      needsKnown: page.needs ? (page.needs.read === 'complete' && named(page.needs.items)) ||
      weaker === 'partial is complete' : weaker === 'missing page is empty',
    delivered: weaker === 'closed is delivered' && mapped === 'Done' ? 'yes' : 'not known',
  }
}

function readAll(weaker?: WeakerRead, stopAt?: string) {
  const count: Record<string, number> = {}, found = new Set<string>()
  const pages: Page['needs'][] = [null, ...(['complete', 'partial'] as const).flatMap(read => [[], ['C']].map(items => ({ items, read }))), { items: ['D', 'C', 'C'], read: 'complete' },
    { items: ['C', ''], read: 'complete' }]
  for (const provider of ['github', 'linear'] as const) {
    const item = JSON.stringify([provider, 'host', 'A', '7'])
    const launches: Launch[] = [null, 'unreachable', { item, life: 2, status: 'confirmed' }, { item, life: 1, status: 'confirmed' }, { item, life: 2, status: 'uncertain' },
      { item: JSON.stringify([provider, 'host', 'A', '9']), life: 2, status: 'confirmed' }, { item: '', life: 2, status: 'confirmed' }]
    const asked = { provider, instance: 'host', project: 'A', id: '7', key: 'A-7' }
    // The right item, a renamed key, another project, a reused key, a pull request, an unknown life, the other tracker, and another instance.
    const identities: Partial<Page>[] = [{}, { key: 'B-7' }, { project: 'B' }, { id: '9' }, { kind: 'pull request' }, { life: null },
      { provider: provider === 'github' ? 'linear' : 'github' }, { instance: 'other' }]
    for (const [i, identity] of identities.entries()) for (const state of ['open', 'closed', 's-new', 's-doing', 's-done', 'triage']) for (const launch of launches)
      for (const labels of [[], ['aiur:paused'], ['bug', 'aiur:blocked'], ['aiur:paused', 'aiur:blocked'], ['', 'aiur:paused']]) for (const labelsRead of ['complete',
        'partial'] as const) for (const needs of pages) {
        if (stopAt && found.has(stopAt)) return { count, found }
        const page: Page = { ...asked, revision: 'r5', kind: 'issue', state, life: 2, labels, labelsRead, needs, ...identity }, got = read(asked, page, launch, weaker)
        const is = got === 'inaccessible' ? got : 'unmapped' in got ? 'unmapped' : got.lifecycle
        count[is] = (count[is] ?? 0) + 1
        // Judged on the native page.
        if (got === 'inaccessible') { if (![2, 3, 4, 6, 7].includes(i)) found.add('item lost'); continue }
        if ([2, 3, 6, 7].includes(i)) found.add('another item')
        if (i === 4) found.add('pull request read as an issue')
        const known = provider === 'github' ? ['open', 'closed'] : ['s-new', 's-doing', 's-done']
        if ('unmapped' in got) { if (known.includes(state)) found.add('known state lost'); continue }
        if (!known.includes(state)) found.add('state invented')
        if (got.lifecycle === 'Active' && state !== 's-doing' && !(launch === launches[2] && i !== 5)) found.add('active without a confirmed launch')
        if ((got.lifecycle === 'Done') !== ['closed', 's-done'].includes(state)) found.add('ending misread')
        if (got.revision !== 'r5' || got.ref !== item) found.add('wrong identity')
        if (got.delivered === 'yes') found.add('delivery invented')
        if (got.stops.join() !== ['aiur:blocked', 'aiur:paused'].filter(name => labels.some(label => label === name)).join()) found.add('stop hidden')
        // The seven launch records in order. Only the first, the third and the fourth say something about this life.
        const truth = launch === null ? 'no' : i === 5 ? 'unknown' : launch === launches[2] ? 'yes' : launch === launches[3] ? 'no' : 'unknown'
        if (got.started !== truth) found.add('launch misreported')
        if (got.stopsKnown !== (labelsRead === 'complete' && labels[0] !== '') || got.needsKnown !== (needs !== null && needs.read === 'complete' && needs.items[1] !== '')) found.add('gap hidden')
        if (got.needs.join() !== (!needs?.items.length ? '' : needs.items[0] === 'C' ? 'C' : 'C,D')) found.add('wrong prerequisites')
      }
  }
  return { count, found }
}

test('BO-07 bounded: every native page is mapped, refused or marked unknown', () => {
  const { count, found } = readAll()
  assert.deepEqual([...found], [])
  assert.deepEqual(count, { Open: 2_660, Active: 1_750, Done: 2_940, unmapped: 10_290, inaccessible: 29_400 })
  const asked = { provider: 'linear', instance: 'host', project: 'A', id: 'uuid-1', key: 'A-7' } as const
  const page: Page = { ...asked, revision: 'r5', kind: 'issue', key: 'B-7', state: 's-new', life: null, labels: ['aiur:paused', 'aiur:blocked'], labelsRead: 'complete',
    needs: { items: ['C'], read: 'partial' } }
  assert.deepEqual(read(asked, page, null), { ref: '["linear","host","A","uuid-1"]', revision: 'r5', lifecycle: 'Open', started: 'no', stops: ['aiur:blocked', 'aiur:paused'],
    stopsKnown: true, needs: ['C'],
    needsKnown: false, delivered: 'not known' })
  assert.deepEqual(read(asked, { ...page, state: 's-done', reason: 'canceled' }, null), { ref: '["linear","host","A","uuid-1"]', revision: 'r5', lifecycle: 'Done', started: 'no',
    reason: 'canceled',
    stops: ['aiur:blocked', 'aiur:paused'], stopsKnown: true, needs: ['C'], needsKnown: false, delivered: 'not known' })
  for (const name of ['provider', 'instance', 'revision', 'project', 'id', 'key', 'kind', 'state', 'life', 'labels', 'labelsRead', 'needs'] as const) {
    const partly = { ...page, [name]: undefined } as unknown as Page
    assert.equal(read(asked, partly, null), 'inaccessible', name)
    if (name === 'needs') assert.notEqual(read(asked, partly, null, 'an absent field is fine'), 'inaccessible')
  }
  assert.deepEqual([read({ ...asked, id: '' }, { ...page, id: '' }, null), read({ ...asked, project: '' }, { ...page, project: '' }, null),
    read({ ...asked, instance: '' }, { ...page, instance: '' }, null), read(asked, { ...page, revision: '' }, null)], Array(4).fill('inaccessible'))
  // A 404 says nothing about the state.
  assert.equal(read(asked, null, null), 'inaccessible')
})

test('BO-07 negative control: each weaker read says too much', () => {
  const expected: Record<Exclude<WeakerRead, 'an absent field is fine'>, string> = { 'match the number': 'another item', 'match the display key': 'another item',
    'any provider': 'another item', 'any instance': 'another item', 'unmapped is open': 'state invented',
    'any launch is active': 'active without a confirmed launch',
    'uncertain is active': 'active without a confirmed launch', 'one reason only': 'stop hidden', 'partial is complete': 'gap hidden', 'missing page is empty': 'gap hidden',
    'a pull request is an issue': 'pull request read as an issue', 'closed is delivered': 'delivery invented', 'a launch of another item': 'active without a confirmed launch',
      'copies stay': 'wrong prerequisites', 'an unknown launch is none': 'launch misreported', 'an unnamed entry is dropped': 'gap hidden' }
  for (const [weaker, fault] of Object.entries(expected)) assert.ok(readAll(weaker as WeakerRead, fault).found.has(fault), weaker)
})

type Account = 'ann' | 'ben'
type Access = { account: Account, project: Repo }
export type Saved = Access & { page: 1 | 2, observed: number, rows: readonly string[] }
export type View = { is: 'saved' | 'live' | 'unavailable' | 'denied', rows?: readonly string[], observed?: number, requests: number }
export type WeakerView = 'opening a page reads the tracker' | 'a missing page is empty' | 'a cursor works for anyone' | 'show the time of the visit' | 'a decision uses the saved page' |
  'an old cursor still works' |
  'a cursor works for every project' | 'access to one project is enough' | 'an old cursor shows page one'
// allowed is the access at this moment. It is checked again for every page.
/** Shows one saved page, or asks for a live read when somebody decides. */
export function view(q: { by: Account, project: Repo, purpose: 'show' | 'decide', cursor?: Access & { page: 1 | 2 } }, saved: readonly Saved[], allowed: readonly Access[], now: number,
  weaker?: WeakerView): View {
  const { by, project, cursor } = q
  const may = allowed.some(item => item.account === by && (item.project === project || weaker === 'access to one project is enough'))
  if (!may && !(weaker === 'an old cursor still works' && cursor)) return { is: 'denied', requests: 0 }
  if (cursor && ((cursor.account !== by && weaker !== 'a cursor works for anyone') || (cursor.project !== project && weaker !== 'a cursor works for every project'))) return { is: 'denied',
    requests: 0 }
  if (q.purpose === 'decide' && weaker !== 'a decision uses the saved page') return { is: 'live', requests: 1 }
  const at = cursor ?? { account: by, project, page: 1 }, number = weaker === 'an old cursor shows page one' ? 1 : at.page
  const page = saved.find(item => item.account === at.account && item.project === at.project && item.page === number)
  const requests = weaker === 'opening a page reads the tracker' ? 1 : 0
  if (!page) return weaker === 'a missing page is empty' ? { is: 'saved', rows: [], observed: now, requests } : { is: 'unavailable', requests }
  return { is: 'saved', rows: page.rows, observed: weaker === 'show the time of the visit' ? now : page.observed, requests }
}

function viewAll(weaker?: WeakerView) {
  const page = (account: Account, project: Repo, number: 1 | 2, observed: number): Saved => ({ account, project, page: number, observed, rows: [account + project + number] })
  const pages = [page('ann', 'A', 1, 3), page('ann', 'A', 2, 4), page('ben', 'A', 1, 5), page('ann', 'B', 1, 6), page('ann', 'B', 2, 7)]
  const [annA, annB, benA]: Access[] = [{ account: 'ann', project: 'A' }, { account: 'ann', project: 'B' }, { account: 'ben', project: 'A' }]
  const cursors = [undefined, ...[annA, annB, benA].flatMap(item => ([1, 2] as const).map(number => ({ ...item, page: number })))]
  const count: Record<string, number> = {}, found = new Set<string>()
  for (const by of ['ann', 'ben'] as const) for (const project of ['A', 'B'] as const) for (const purpose of ['show', 'decide'] as const) for (const cursor of cursors)
    for (const saved of [pages, [...pages].reverse(), pages.slice(0, 1), []]) for (const allowed of [[annA, annB, benA], [annA, benA], [annB], []]) {
      const got = view({ by, project, purpose, cursor }, saved, allowed, 9, weaker), may = allowed.some(item => item.account + item.project === by + project)
      count[got.is] = (count[got.is] ?? 0) + 1
      if (!may && got.is !== 'denied') found.add('shown without access')
      if (may && got.is === 'denied' && (!cursor || cursor.account + cursor.project === by + project)) found.add('own page refused')
      if (purpose === 'show' && got.requests) found.add('viewer caused a request')
      if (purpose === 'decide' && got.is !== 'denied' && (got.is !== 'live' || got.requests !== 1)) found.add('decision on a saved page')
      if (got.is !== 'saved') continue
      // The row says whose page it is, of which project, and which page.
      if (got.rows?.some(row => !row.startsWith(by + project))) found.add('rows of another account or project')
      if (got.rows?.join() !== by + project + (cursor?.page ?? 1)) found.add('wrong page')
      if (!saved.some(item => item.observed === got.observed && item.rows === got.rows)) found.add('page or time invented')
    }
  return { count, found }
}

test('BO-07 bounded: every viewer, cursor and saved page', () => {
  const { count, found } = viewAll()
  assert.deepEqual([...found], [])
  assert.deepEqual(count, { saved: 36, denied: 752, unavailable: 36, live: 72 })
})

test('BO-07 negative control: each weaker view breaks its promise', () => {
  for (const [weaker, fault] of Object.entries({ 'opening a page reads the tracker': 'viewer caused a request', 'a missing page is empty': 'page or time invented',
    'a cursor works for anyone': 'rows of another account or project', 'a cursor works for every project': 'rows of another account or project',
    'access to one project is enough': 'shown without access', 'an old cursor shows page one': 'wrong page',
    'show the time of the visit': 'page or time invented', 'a decision uses the saved page': 'decision on a saved page',
      'an old cursor still works': 'shown without access' } satisfies Record<WeakerView, string>))
    assert.ok(viewAll(weaker as WeakerView).found.has(fault), weaker)
})
