import assert from 'node:assert/strict'
import test from 'node:test'
import './BO-11/admission.test.mts'
import './BO-11/diagnosis.test.mts'
export { admit } from './BO-11/admission.mts'
export { plan, step as diagnosisStep } from './BO-11/diagnosis.mts'

// Sources: docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-11.md, integration/LANDING.md, integration/QUEUE-PROVIDERS.md,
// integration/BISECT.md, integration/reviews/01-13.md (V1-11-A to D), components/merge-queue/src/admit.ts, integration/history/ogm.md#ogm-08.
// Domain of admission: two ordered members and every set of up to two of 39 changes to one right input.
// Domain of landing: pull requests a and b that pass alone and fail together, one outside commit x, one new push to a, one end of authority,
// a new approval for each moved base, one fence for the old writer and one switch, one request for each member, one removal of a, one merge of a to another branch,
// a request of a that is lost or that a person gives up, and every order.
// Domain of the split: four members, every set of up to two causes (one member or a pair), budgets 0 to 13, one probe reply lost or none, one second try that ends in another way or none.
// Domain of the probes: two members, budgets 0, 3 and 5, each run red, green or red for another reason, one change of the inputs, one end of permission, a lost request,
// a lost record of a reader, and every order.
export const contract = {
  owner: 'BO-11',
  scope: 'The way of reviewed pull requests into one target branch through one writer: admission, one request, landing proof and recovery.',
  assumptions: [
    'The destination compares repository, head, base, writer generation and authority in the same step that adds an entry or lands a group.',
    'Before the destination confirms a fence, it has no open entry of the old writer. After it, it refuses every request of that writer.',
    'An approval names the head and the base that the person saw. A test never changes it.',
    'A test destination for probes checks permission and inputs itself, has one run for one key and cannot publish.',
    'Provider history shows an entry, a refusal or an exit for the original request, or shows nothing. Showing nothing proves nothing.',
    'Review decisions (BO-14), latest checks (BO-10) and branch health (BO-06) arrive bound to one revision.',
    'The host supplies one effective cap and durable ready times for the current ordered heads. The clock is a read-only observation.',
  ],
  invariants: [
    'No entry is made for another head or base than the reviewed one, or after authority ended, also when the request arrives late.',
    'One request is sent for each reviewed revision. A lost reply, an absent entry or an exit never sends another.',
    'A group lands only if exactly this group on exactly this base passed. Passing members, or a pass on an older base, clear nothing.',
    'A BO-14 worker exception requires matching attestation and handoff. Only an independent human satisfies after_approval.',
    'Each member of a landing has review evidence for exactly this base. After the base moved, a green test does not renew the old approval. The entry waits for a new one.',
    'Landed means that the target branch contains this pull request. A closed entry or a commit on another branch is not enough.',
    'Only a recorded exit without a landing is reported as left. A gap stays uncertain.',
    'One writer owns a target. The writer changes only when no request of the old one is uncertain and the destination refuses its late requests.',
    'To give up a request withdraws nothing. It can still enter until that fence, and it permits no second request and no switch by itself.',
    'A diagnosis blames a member only if this member failed alone twice, for the same reason as the group, on unchanged inputs.',
    'A probe is recorded before it is sent and is sent once. An unknown probe is looked up by its key and blocks every other probe, also after a restart. The budget counts it.',
    'If inputs change or permission ends, no probe of the old plan is sent. After changed inputs no member is blamed. A diagnosis never permits a landing.',
    'Batch timing never skips an ineligible head or resets the earliest deadline. A full prefix needs no extra delay. Advice grants no write.',
  ],
  progress: 'If authority and head stay, an entry that works with the target lands after one new approval if the base moved, one test and one landing, and one look confirms it. After a lost reply one look finds the same entry.',
  exclusions: [
    'A provider that cannot check head, base and authority in its own write. Such a target gets a preview for a person, which admit names.',
    'A request that the provider lost without a record. It stays uncertain and holds the writer until a person gives it up and the destination has a fence.',
    'What a new writer submits after a switch. It must look at every old request first.',
    'The review model checks where an exception comes from. The caller must also pin the reviewer, rule and request through submission.',
    'A target whose readable rules require no check. Such a target passes the check rule.',
    'A new request after a recorded refusal or exit. It needs a new admission and its own key.',
    'A member that hides the fault of another one. The survivors must pass together again before they land.',
    'Service time, choosing the cap or window, releases after a landing, and closing the ticket (BO-09).',
    'Merge methods. A squash counts through its verified link to the reviewed members.',
  ],
  tickets: {
    'V1-11-A': 'admit and plan: a changed head is stale, unknown rules admit nothing, and a group is split only after the same failure twice and within budget.',
    'V1-11-B': 'step with submit and arrive: the destination checks the revision and authority again. An uncertain reply never sends again.',
    'V1-11-C': 'step with look: a landing needs the target branch. A missing entry or a commit on another branch stays uncertain.',
    'V1-11-D': 'step with test, land and look: a new reader finds the first entry, and the second member needs an approval and a pass on the new base. diagnosisStep: a lost probe is found by key. batchClock: a sparse prefix is due at its original deadline.',
  },
} as const

type Pr = 'a' | 'b'
type Known = 'none' | 'uncertain' | 'queued' | 'landed' | 'left' | 'refused' | 'given up'
// The provider's truth for one request, and what our durable record says about it.
type Request = { at: 'none' | 'travelling' | 'lost' | 'refused' | 'queued' | 'left' | 'landed', base: string, known: Known, entries: number }
export type State = { main: string, head: 'reviewed' | 'new', authority: boolean, writer: 1 | 2, fence: 1 | 2, approved: { a: string, b: string }, elsewhere: boolean, passed: readonly string[], a: Request, b: Request }
export type Action = { do: 'outside commit' | 'push' | 'withdraw' | 'fence' | 'switch' | 'merge elsewhere' | 'remove' } | { do: 'approve' | 'submit' | 'arrive' | 'lose' | 'refuse', pr: Pr } |
  { do: 'reply' | 'give up', pr: Pr } | { do: 'look', pr: Pr, whole: boolean } | { do: 'test' | 'land', group: 'a' | 'b' | 'ab' }
export type Weaker = 'trust the admission' | 'trust the base' | 'trust the head' | 'a destination without a fence' | 'giving up replaces the fence' | 'a fence settles everything' |
  'a test renews the approval' | 'send again when absent' | 'send again on repeat' |
  'members clear the group' | 'an old pass counts' |
  'an exit is a landing' | 'any branch counts' | 'absent means left' | 'switch at once' | 'land without authority'
const none: Request = { at: 'none', base: '', known: 'none', entries: 0 }
export const start: State = { main: '', head: 'reviewed', authority: true, writer: 1, fence: 1, approved: { a: '', b: '' }, elsewhere: false, passed: [], a: none, b: none }
const tree = (group: string, main: string) => [...group + main].sort().join('')
// a and b work alone. Together they break the build.
const works = (content: string) => !(content.includes('a') && content.includes('b'))

/** One move of the world, the provider or the reader. undefined: this cannot happen now. */
export function step(s: State, a: Action, weaker?: Weaker): { state: State, answer: string } | undefined {
  const to = (answer: string, change: Partial<State> = {}) => ({ answer, state: { ...s, ...change } })
  const set = (pr: Pr, change: Partial<Request>, answer: string) => to(answer, { [pr]: { ...s[pr], ...change } })
  const approvedHead = (pr: Pr) => pr === 'b' || s.head === 'reviewed'
  switch (a.do) {
    case 'outside commit': return s.main.includes('x') ? undefined : to('done', { main: s.main + 'x' })
    case 'push': return s.head === 'reviewed' && s.a.at !== 'landed' && !s.elsewhere ? to('done', { head: 'new' }) : undefined
    case 'withdraw': return s.authority ? to('done', { authority: false }) : undefined
    case 'merge elsewhere': return !s.elsewhere && s.a.at === 'left' ? to('done', { elsewhere: true }) : undefined
    case 'remove': return s.a.at === 'queued' ? set('a', { at: 'left' }, 'done') : undefined
    // A person looks at the head on the present base. Only this renews an approval.
    case 'approve': return s.authority && approvedHead(a.pr) && s.approved[a.pr] !== s.main && ['none', 'queued'].includes(s[a.pr].at)
      ? to('approved', { approved: { ...s.approved, [a.pr]: s.main } }) : undefined
    // From now on the destination refuses each request of writer 1.
    case 'fence': return s.fence === 2 ? undefined : [s.a, s.b].some(({ at }) => at === 'queued') ? to('held') : to('fenced', { fence: 2 })
    case 'switch': {
      if (s.writer === 2) return
      // The record must be settled, and the destination must have the fence.
      const settled = [s.a, s.b].every(({ known }) => known !== 'uncertain' && known !== 'queued') || weaker === 'a fence settles everything'
      const fenced = s.fence === 2 || (weaker === 'giving up replaces the fence' && [s.a, s.b].some(({ known }) => known === 'given up'))
      return (settled && fenced) || weaker === 'switch at once' ? to('switched', { writer: 2 }) : to('held')
    }
    case 'submit': {
      const request = s[a.pr]
      // Any earlier request is settled by looking, never by sending.
      if (request.known !== 'none' && !(weaker === 'send again on repeat' && request.known === 'uncertain')) return to(request.known)
      if (!s.authority || !approvedHead(a.pr) || s.writer !== 1 || s.fence !== 1 || s.approved[a.pr] !== s.main) return to('blocked')
      return set(a.pr, { at: 'travelling', base: s.approved[a.pr], known: 'uncertain' }, 'sent')
    }
    case 'arrive': {
      const request = s[a.pr]
      if (request.at !== 'travelling') return
      const allowed = weaker === 'trust the admission' || (s.authority && (approvedHead(a.pr) || weaker === 'trust the head') &&
        (request.base === s.main || weaker === 'trust the base') && (s.fence === 1 || weaker === 'a destination without a fence'))
      return allowed ? set(a.pr, { at: 'queued', entries: request.entries + 1 }, 'done') : set(a.pr, { at: 'refused' }, 'done')
    }
    case 'lose': return s[a.pr].at === 'travelling' ? set(a.pr, { at: 'lost' }, 'silence') : undefined
    case 'refuse': return s[a.pr].at === 'travelling' ? set(a.pr, { at: 'refused' }, 'done') : undefined
    case 'give up': return s[a.pr].known === 'uncertain' && ['travelling', 'lost'].includes(s[a.pr].at) ? set(a.pr, { known: 'given up' }, 'given up') : undefined
    case 'reply':
      if (s[a.pr].known !== 'uncertain' || !['queued', 'refused'].includes(s[a.pr].at)) return
      return s[a.pr].at === 'queued' ? set(a.pr, { known: 'queued' }, 'queued') : set(a.pr, { known: 'refused' }, 'refused')
    case 'look': {
      const { at, known } = s[a.pr]
      if (known === 'none') return to('uncertain')
      if (s.main.includes(a.pr) || (a.pr === 'a' && s.elsewhere && weaker === 'any branch counts')) return set(a.pr, { known: 'landed' }, 'landed')
      if (at === 'queued') return set(a.pr, { known: 'queued' }, 'queued')
      if (at === 'left' && weaker === 'an exit is a landing') return set(a.pr, { known: 'landed' }, 'landed')
      if (a.whole && (at === 'left' || at === 'refused')) return set(a.pr, { known: at }, at)
      if (weaker === 'absent means left') return set(a.pr, { known: 'left' }, 'left')
      if (weaker === 'send again when absent') return set(a.pr, { at: 'travelling', base: s.main, known: 'uncertain' }, 'uncertain')
      return to('uncertain')
    }
    case 'test': {
      const members = [...a.group] as Pr[], content = tree(a.group, s.main)
      if (members.some(pr => s[pr].at !== 'queued')) return
      if (!works(content)) return to('red')
      return s.passed.includes(a.group + '@' + content) ? undefined : to('green', { passed: [...s.passed, a.group + '@' + content].sort() })
    }
    case 'land': {
      const members = [...a.group] as Pr[], content = tree(a.group, s.main)
      if (members.some(pr => s[pr].at !== 'queued')) return
      const proven = s.passed.includes(a.group + '@' + content) || (weaker === 'an old pass counts' && s.passed.some(pass => pass.startsWith(a.group + '@'))) ||
        (weaker === 'members clear the group' && members.every(pr => s.passed.some(pass => pass.startsWith(pr + '@'))))
      const consent = members.every(pr => s.approved[pr] === s.main) || weaker === 'a test renews the approval'
      if (!proven || !consent || !members.every(approvedHead) || (!s.authority && weaker !== 'land without authority')) return to('held')
      return to('landed', { main: s.main + a.group, ...Object.fromEntries(members.map(pr => [pr, { ...s[pr], at: 'landed' }])) })
    }
  }
}

// Written from the promises, on the branch and the provider as they really are. It never calls step.
function broken(before: State, a: Action, after: State) {
  for (const pr of ['a', 'b'] as const) {
    const old = before[pr], now = after[pr]
    if (now.entries > 1 || (old.at !== 'none' && old.at !== 'travelling' && now.at === 'travelling')) return 'sent twice'
    if (now.entries > old.entries) {
      if (!before.authority) return 'entry without authority'
      if (pr === 'a' && before.head === 'new') return 'entry for a new head'
      if (now.base !== before.main) return 'entry on a moved base'
      if (before.writer !== 1) return 'entry of an old writer'
      if (before.fence !== 1) return 'entry past the fence'
    }
    if (now.known !== old.known) {
      if (now.known === 'landed' && !after.main.includes(pr)) return 'false landing'
      if (now.known === 'left' && !(old.at === 'left' && !before.main.includes(pr))) return 'false exit'
    }
  }
  const landed = after.main.slice(before.main.length)
  if (landed && landed !== 'x') {
    if (!works(after.main)) return 'broken main'
    if (!before.passed.some(pass => pass.split('@')[1] === [...after.main].sort().join(''))) return 'untested landing'
    if (!before.authority || (landed.includes('a') && before.head === 'new')) return 'landing not permitted'
    if ((['a', 'b'] as const).some(pr => landed.includes(pr) && before.approved[pr] !== before.main)) return 'landing on an old approval'
    if ([...landed].some(pr => before.main.includes(pr))) return 'landed twice'
  }
  for (const pr of ['a', 'b'] as const) if (after.approved[pr] !== before.approved[pr] && a.do !== 'approve') return 'approval without a person'
  if (after.writer > before.writer) {
    // A request on its way can still enter where nothing refuses it. What a person gave up is still on its way.
    if ([before.a, before.b].some(({ at }) => at === 'queued' || (at === 'travelling' && before.fence === 1))) return 'two writers'
    if ([before.a, before.b].some(({ known }) => known === 'uncertain' || known === 'queued')) return 'switched with an open question'
  }
}

const actions: Action[] = [...(['outside commit', 'push', 'withdraw', 'fence', 'switch', 'merge elsewhere', 'remove'] as const).map(name => ({ do: name })),
  ...(['lose', 'give up'] as const).map(name => ({ do: name, pr: 'a' as const })),
  ...(['a', 'b'] as const).flatMap((pr): Action[] => [...(['approve', 'submit', 'arrive', 'refuse', 'reply'] as const).map(name => ({ do: name, pr })),
    { do: 'look', pr, whole: true }, { do: 'look', pr, whole: false }]),
  ...(['a', 'b', 'ab'] as const).flatMap((group): Action[] => [{ do: 'test', group }, { do: 'land', group }])]
function explore(weaker?: Weaker, stopAt?: string) {
  const seen = new Set([JSON.stringify(start)]), queue = [start], answers = new Set<string>(), found = new Set<string>()
  let steps = 0
  for (const before of queue) for (const action of actions) {
    const next = step(before, action, weaker)
    if (!next) continue
    steps++
    answers.add(action.do + ' ' + next.answer)
    const fault = broken(before, action, next.state), key = JSON.stringify(next.state)
    if (fault) found.add(fault)
    if (fault && fault === stopAt) return { states: seen.size, steps, answers, found, all: queue }
    else if (!fault && !seen.has(key)) { seen.add(key); queue.push(next.state) }
  }
  return { states: seen.size, steps, answers, found, all: queue }
}
const everything = explore()
function run(path: Action[], weaker?: Weaker) {
  let state = start
  const answers = path.map(action => {
    const next = step(state, action, weaker)
    assert.ok(next, JSON.stringify(action))
    state = next.state
    return next.answer
  })
  return { state, answers }
}

const each = (name: 'approve' | 'submit' | 'arrive' | 'lose' | 'reply' | 'give up', ...prs: Pr[]): Action[] => prs.map(pr => ({ do: name, pr }))
const look = (pr: Pr, whole = true): Action => ({ do: 'look', pr, whole }), group = (name: 'test' | 'land', members: 'a' | 'b' | 'ab'): Action => ({ do: name, group: members })

test('BO-11 allowed: one member lands and is confirmed on the target', () => {
  const { state, answers } = run([...each('submit', 'a'), ...each('arrive', 'a'), ...each('reply', 'a'), group('test', 'a'), group('land', 'a'), look('a')])
  assert.deepEqual([answers.at(-1), state.main], ['landed', 'a'])
})

test('BO-11 refused: a late request after a stop, a moved base, two green members that fail together, and a wrong branch', () => {
  for (const move of ['push', 'withdraw', 'outside commit'] as const) assert.equal(run([...each('submit', 'a'), { do: move }, ...each('arrive', 'a')]).state.a.entries, 0, move)
  // A decision that is already too old sends nothing.
  for (const move of ['push', 'withdraw', 'outside commit', 'fence'] as const) {
    const late = run([{ do: move }, ...each('submit', 'a')])
    assert.deepEqual([late.answers.at(-1), late.state.a.at], ['blocked', 'none'], move)
  }
  const both = [...each('submit', 'a', 'b'), ...each('arrive', 'a', 'b'), group('test', 'a'), group('test', 'b')]
  assert.deepEqual(run([...both, group('test', 'ab'), group('land', 'ab')]).answers.slice(-2), ['red', 'held'])
  const elsewhere = run([...each('submit', 'a'), ...each('arrive', 'a'), { do: 'remove' }, { do: 'merge elsewhere' }, look('a', false)])
  assert.equal(elsewhere.answers.at(-1), 'uncertain')
})

test('BO-11 recovery: a lost reply finds entry E without a second request, and the second member needs an approval and a pass on the new base', () => {
  const { answers, state } = run([...each('submit', 'a', 'b'), look('a'), ...each('arrive', 'a', 'b'), ...each('submit', 'a'), look('a'), look('b'), group('test', 'a'), group('test', 'b'),
    group('land', 'a'), group('land', 'b'), look('b'), { do: 'switch' }])
  assert.deepEqual(answers.slice(2, 3), ['uncertain'])
  assert.deepEqual(answers.slice(5, 8), ['uncertain', 'queued', 'queued'])
  assert.deepEqual(answers.slice(-4), ['landed', 'held', 'queued', 'held'])
  assert.deepEqual([state.a.entries, state.b.entries, state.main], [1, 1, 'a'])
  // A request that vanished stays uncertain and holds the writer.
  assert.deepEqual(run([...each('submit', 'a'), ...each('lose', 'a'), look('a'), ...each('submit', 'a'), { do: 'switch' }]).answers.slice(2), ['uncertain', 'uncertain', 'held'])
  // A person gives it up. That alone changes nothing at the destination: no switch, no second request, and the late request can still enter.
  const given = [...each('submit', 'a'), ...each('give up', 'a')]
  const open = run([...given, { do: 'switch' }, ...each('submit', 'a'), ...each('arrive', 'a'), look('a')])
  assert.deepEqual([open.answers.slice(2), open.state.a.entries], [['held', 'given up', 'done', 'queued'], 1])
  // With the fence the switch is safe, and the late request is refused.
  const late = run([...given, { do: 'fence' }, { do: 'switch' }, ...each('arrive', 'a'), look('a')])
  assert.deepEqual([late.answers.slice(2), late.state.a.entries], [['fenced', 'switched', 'done', 'refused'], 0])
  // The fence does not answer the open question by itself.
  assert.deepEqual(run([...each('submit', 'a'), { do: 'fence' }, { do: 'switch' }, ...each('arrive', 'a'), look('a'), { do: 'switch' }]).answers.slice(1), ['fenced', 'held', 'done', 'refused', 'switched'])
})

test('BO-11 recovery: a moved base holds an entry until a person approves it on the new base', () => {
  const moved = run([...each('submit', 'a'), ...each('arrive', 'a'), { do: 'outside commit' }, group('test', 'a'), group('land', 'a')])
  assert.deepEqual([moved.answers.slice(-2), moved.state.main], [['green', 'held'], 'x'])
  const again = run([...each('submit', 'a'), ...each('arrive', 'a'), { do: 'outside commit' }, group('test', 'a'), ...each('approve', 'a'), group('land', 'a'), look('a')])
  assert.deepEqual([again.answers.slice(-3), again.state.main, again.state.a.entries], [['approved', 'landed', 'landed'], 'xa', 1])
})

test('BO-11 bounded: every reachable state of two requests to one branch', () => {
  const { states, steps, answers, found } = everything
  assert.deepEqual([...found], [])
  assert.deepEqual([states, steps], [40_308, 418_810])
  for (const outcome of ['submit sent', 'submit blocked', 'submit uncertain', 'reply queued', 'reply refused', 'look landed', 'look left', 'look refused', 'look uncertain', 'test green', 'test red',
    'land landed', 'land held',
    'switch switched', 'switch held']) assert.ok(answers.has(outcome), outcome)
})

test('BO-11 progress: a permitted entry lands after at most one new approval, in one test, one landing and one look, and one look finds any entry', () => {
  let landed = 0, renewed = 0, seen = 0
  for (const from of everything.all) for (const pr of ['a', 'b'] as const) {
    const request = from[pr]
    if (request.known !== 'none' && (request.at === 'queued' || request.at === 'landed')) { seen++; assert.equal(step(from, look(pr))!.answer, request.at) }
    if (request.at !== 'queued' || !from.authority || (pr === 'a' && from.head === 'new') || !works(from.main + pr)) continue
    landed++
    // A moved base needs a new approval first. A pass that already exists for this exact group and base is not run again.
    const ready = from.approved[pr] === from.main ? from : step(from, { do: 'approve', pr })!.state
    if (ready !== from) renewed++
    const tested = step(ready, group('test', pr)), at = step(tested?.state ?? ready, group('land', pr))!
    assert.deepEqual([tested?.answer ?? 'green', at.answer, step(at.state, look(pr))!.answer], ['green', 'landed', 'landed'])
  }
  assert.deepEqual([landed, renewed, seen], [6_168, 2_352, 38_368])
})

test('BO-11 negative control: each weaker rule breaks its promise', () => {
  const expected: Record<Weaker, string> = { 'trust the admission': 'entry without authority', 'trust the base': 'entry on a moved base', 'trust the head': 'entry for a new head',
    'a destination without a fence': 'entry of an old writer', 'giving up replaces the fence': 'two writers', 'a fence settles everything': 'switched with an open question',
    'a test renews the approval': 'landing on an old approval',
    'send again when absent': 'sent twice', 'send again on repeat': 'sent twice', 'members clear the group': 'broken main', 'an old pass counts': 'broken main',
    'an exit is a landing': 'false landing',
    'any branch counts': 'false landing', 'absent means left': 'false exit', 'switch at once': 'two writers', 'land without authority': 'landing not permitted' }
  for (const [weaker, fault] of Object.entries(expected)) assert.ok(explore(weaker as Weaker, fault).found.has(fault), weaker)
  // The visible harm: a landed first, b passed only on the old base, and main is broken.
  const old = run([...each('submit', 'a', 'b'), ...each('arrive', 'a', 'b'), group('test', 'a'), group('test', 'b'), group('land', 'a'), ...each('approve', 'b'), group('land', 'b')], 'an old pass counts')
  assert.deepEqual([old.state.main, works(old.state.main)], ['ab', false])
  // The visible harm: the owner approved a on the empty base, and it lands on x after a green test alone.
  assert.equal(run([...each('submit', 'a'), ...each('arrive', 'a'), { do: 'outside commit' }, group('test', 'a'), group('land', 'a')], 'a test renews the approval').state.main, 'xa')
  // The visible harm: the new writer works, and the request that was given up enters the queue of the old one.
  const ghost = run([...each('submit', 'a'), ...each('give up', 'a'), { do: 'fence' }, { do: 'switch' }, ...each('arrive', 'a')], 'a destination without a fence').state
  assert.deepEqual([ghost.writer, ghost.a.entries], [2, 1])
})

// OGM-08. Count occupied ticks, independent of the production deadline arithmetic.
// Times in this model range from zero to four. A null member fails admission on this observation.
export function batchClock(rows: readonly (number | null)[], cap: number, window: number, now: number) {
  const chosen: number[] = []
  for (const ready of rows) {
    if (ready === null || chosen.length === cap) break
    chosen.push(ready)
  }
  if (!chosen.length) return { size: 0, timing: 'blocked' }
  let spent = 0
  for (let tick = 0; tick <= now; tick++) {
    const present = chosen.filter(ready => ready <= tick).length
    if (!present) continue
    if (present === cap || spent === window) return { size: chosen.length, timing: 'available', due: tick }
    spent++
  }
  return { size: chosen.length, timing: 'wait' }
}

test('batch advice respects the first barrier, cap and time already spent before a restart', () => {
  const times = [null, 0, 1, 2]
  let cases = 0
  for (const a of times) for (const b of times) for (const c of times) {
    const usable = a === null ? [] : b === null ? [a] : c === null ? [a, b] : [a, b, c]
    for (const cap of [1, 2, 3]) for (const wait of [0, 1, 2]) for (const now of [2, 3, 4]) {
      const prefix = usable.slice(0, cap)
      const deadline = Math.min(...prefix) + wait
      const due = prefix.length === cap ? Math.min(deadline, Math.max(...prefix)) : deadline
      const result = batchClock([a, b, c], cap, wait, now)
      assert.equal(result.size, prefix.length)
      assert.equal(result.timing, !prefix.length ? 'blocked' : due <= now ? 'available' : 'wait')
      if (result.timing === 'available') assert.equal(result.due, due)
      cases++
    }
  }
  assert.equal(cases, 1728)
  assert.equal(batchClock([0, 1], 3, 2, 2).timing, 'available')
  assert.equal(batchClock([1, 1], 3, 2, 2).timing, 'wait') // Losing the oldest timestamp would postpone the same pair.
})
