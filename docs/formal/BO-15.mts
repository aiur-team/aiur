import assert from 'node:assert/strict'
import test from 'node:test'

// Sources: docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-15.md, integration/REQUEST.md, integration/reviews/14-26.md (V1-15-A to D),
// components/request/request-service/open.ts and respond.ts, components/request/request-widget/card.ts.
// Domain: Request R in project P and another R in project Q that nobody here may use. In P two revisions, two evidence values, two opening keys.
// Revision 1 names the user and an Executor, revision 2 the user only. Three people, four choices, two answer keys, a delegation that ends and returns,
// history that is missing for a time, a host that is replaced, two next steps, every order. Lists: three Requests, every page size and one answer between pages.
export const contract = {
  owner: 'BO-15',
  scope: 'One Request with its revisions, the Command that answers each revision, and the step that waits for that Command.',
  assumptions: [
    'One shared journal decides each opening and answer in one step, together with the current delegation. A replaced host reads the same journal.',
    'The caller is authenticated. The submission cannot say who sent it.',
    'A standing instruction covers one named, routine step. The host resolves the grant under the same lock as the answer.',
    'The journal knows when a part of its history is missing.',
    'A changed preview is opened as a new revision with new evidence.',
  ],
  invariants: [
    'Each revision has at most one Command. It contains a listed choice or one whole review of the listed cards and comes from a person whom that revision names, with delegation at that moment.',
    'Only the newest revision can be answered. An answer to an older one never moves to it.',
    'The same person, key, revision and equivalent full answer gets the first receipt again. Any other submission is told that it did not win.',
    'Review ratings follow evidence order. A fallback identifier, a request to revise or an empty selection cannot approve.',
    'A waiting step runs only after an approving Command on the newest revision. Silence, a recommendation or a wish to revise approves nothing.',
    'Work that does not wait for the answer continues. No Command permits a release.',
    'Only a currently authorized responder can match their key, revision and choice. A visible Command is no receipt, and nobody else sees its key.',
    'One project never reads or answers the Request of another, also with the same name.',
    'Only a current instruction and grant can answer for the user. A reminder never answers, and a stale reminder cannot send.',
    'Missing history accepts nothing new and keeps the waiting step waiting.',
  ],
  progress: 'With complete history, the named user can always answer the newest revision that has no Command yet. If the choice approves, the waiting step then runs.',
  exclusions: [
    'When a question is worth asking, and which steps are independent. An agent judges that.',
    'Delivery of a notice (BO-50) and what a workflow does after the wait (BO-19).',
    'The two-card model abstracts card labels, notes and reasons as opaque facts. Compare the real writer and workflow separately.',
    'Escaping of option text and focus in a real browser (live check of the widget).',
    'A copied journal on a second host. Only one shared journal is modelled.',
  ],
  tickets: {
    'V1-15-A': 'step open and list: a repeated opening gives one notice, a skipped revision is stale, and pages of one return each open Request of P once.',
    'V1-15-B': 'step respond: two people race for one revision. One Command stays, only its exact repeat gets the receipt, and ended delegation is forbidden. Compare two-card judgments independently of any recommended ID (#10295). Recheck standing permission for routine waits (#10237).',
    'V1-15-C': 'confirm: viewing, picking and notes send nothing. A changed or unreadable Request sends nothing. A sent choice is never sent again by a click.',
    'V1-15-D': 'step read and proceed: after a host is replaced, the journal gives choice, person and evidence. A revise answer keeps the step waiting.',
  },
} as const

export type Person = 'user' | 'executor' | 'other'
export type Choice = 'compact' | 'wide' | 'revise' | 'and release'
type Revision = { key: 'o1' | 'o2', evidence: 'e1' | 'e2' }
export type Command = { revision: number, by: Person, choice: Choice, key: 'k1' | 'k2' }
// A reader sees the Command, but not the key of the person who sent it.
export type Answer = { is: string, command?: Omit<Command, 'key'>, evidence?: string, submission?: 'matched' | 'unknown' }
export type State = {
  revisions: readonly Revision[], commands: readonly Command[], notices: number, delegated: boolean, missing: boolean
  // Memory of one host about a submission that once passed its checks. It gives no permission.
  checked: string | null
}
export type Action =
  | { do: 'open', revision: number, key: 'o1' | 'o2', evidence: 'e1' | 'e2' }
  | { do: 'respond' | 'check', project: 'P' | 'Q', command: Command }
  | { do: 'read', project: 'P' | 'Q', by: Person, key: 'k1' | 'k2', revision?: number, choice?: Choice }
  | { do: 'proceed', to: 'publish layout' | 'prepare sound' | 'release' } | { do: 'delegation' | 'history' | 'new host' }
export type Weaker = 'check first, write later' | 'delegation is not read again' | 'any revision allows the Executor' | 'an old revision can be answered' | 'a repeat writes again' |
  'one key for two answers' | 'the receipt ignores the choice' | 'receipt after delegation ended' | 'any text is a choice' | 'the name is enough' | 'a repeat notifies again' |
  'missing history is empty' | 'silence approves' | 'an old approval still counts' | 'every Command approves' | 'everything waits' | 'a visible Command is a receipt'
  | 'read ignores the choice' | 'read outlives delegation' | 'latest evidence on an old answer' | 'read through a gap'
export const start: State = { revisions: [], commands: [], notices: 0, delegated: true, missing: false, checked: null }
// Revision 1 is the first layout. Revision 2 has other options and is for the user only.
const options: readonly (readonly Choice[])[] = [['compact', 'revise'], ['compact', 'wide', 'revise']]
const names: readonly (readonly Person[])[] = [['user', 'executor'], ['user']]
const lastRevision = 2

export function step(s: State, a: Action, weaker?: Weaker): { state: State, answer: Answer } {
  const to = (is: string, change: Partial<State> = {}, more: Omit<Answer, 'is'> = {}) => ({ state: { ...s, ...change }, answer: { is, ...more } })
  const asked = a.do === 'open' ? a.revision : 'command' in a ? a.command.revision : 1
  if (!Number.isSafeInteger(asked) || asked < 1) return to('invalid')
  const newest = s.revisions.length, missing = s.missing && weaker !== 'missing history is empty'
  switch (a.do) {
    case 'delegation': return to('done', { delegated: !s.delegated })
    case 'history': return to('done', { missing: !s.missing })
    case 'new host': return to('done', { checked: null })
    case 'open': {
      const used = s.revisions.findIndex(revision => revision.key === a.key)
      if (used >= 0) return used === a.revision - 1 && s.revisions[used].evidence === a.evidence
        ? to('opened', weaker === 'a repeat notifies again' ? { notices: s.notices + 1 } : {}) : to('conflict')
      if (missing) return to('unavailable')
      if (a.revision <= newest) return to('conflict')
      if (a.revision !== newest + 1 || a.revision > lastRevision) return to('stale')
      return to('opened', { revisions: [...s.revisions, { key: a.key, evidence: a.evidence }], notices: s.notices + 1 })
    }
    case 'read': {
      if (a.project !== 'P' && weaker !== 'the name is enough') return to('forbidden')
      const revision = a.revision ?? newest
      const entry = s.revisions[revision - 1]
      if (!entry || (missing && weaker !== 'read through a gap')) return to('unavailable')
      const command = s.commands.find(item => item.revision === revision)
      const evidence = weaker === 'latest evidence on an old answer' ? s.revisions[newest - 1].evidence : entry.evidence
      if (!command) return to('open', {}, { evidence })
      const { key, ...shown } = command
      const allowed = a.by !== 'executor' || s.delegated || weaker === 'read outlives delegation'
      const same = command.revision === a.revision && (command.choice === a.choice || weaker === 'read ignores the choice')
      const own = (allowed && same && command.by === a.by && key === a.key) || weaker === 'a visible Command is a receipt'
      return to('answered', {}, { evidence, command: shown, submission: own ? 'matched' : 'unknown' })
    }
    case 'proceed': {
      if (a.to === 'release') return to('not granted here')
      if (a.to === 'prepare sound' && weaker !== 'everything waits') return to('runs')
      const command = s.commands.find(item => item.revision === newest || weaker === 'an old approval still counts')
      if (!newest || missing) return to('waits')
      return to((command ? command.choice !== 'revise' || weaker === 'every Command approves' : weaker === 'silence approves') ? 'runs' : 'waits')
    }
    case 'check':
    case 'respond': {
      const { revision, by, choice, key } = a.command, id = JSON.stringify([revision, by, choice, key])
      const write = () => to('recorded', { commands: [...s.commands, a.command], notices: s.notices + 1 }, { command: a.command })
      if (a.project !== 'P' && weaker !== 'the name is enough') return to('forbidden')
      if (weaker === 'check first, write later' && a.do === 'respond' && s.checked === id) return write()
      if (!newest) return to('unavailable')
      // Checked before a repeat too. A revision that does not exist uses the names of the newest one.
      const named = names[Math.min(revision, newest) - 1].includes(by) || (weaker === 'any revision allows the Executor' && by === 'executor')
      const mine = s.commands.find(item => item.by === by && item.key === key && (item.revision === revision || weaker !== 'one key for two answers'))
      const delegated = by !== 'executor' || s.delegated || weaker === 'delegation is not read again' || (mine && weaker === 'receipt after delegation ended')
      if (!named || !delegated) return to('forbidden')
      if (mine && weaker !== 'a repeat writes again') {
        if (mine.revision !== revision || (mine.choice !== choice && weaker !== 'the receipt ignores the choice')) return to('conflict')
        return to('recorded', {}, { command: a.command })
      }
      if (missing) return to('unavailable')
      if (revision > newest || (revision < newest && weaker !== 'an old revision can be answered')) return to('stale')
      if (s.commands.some(item => item.revision === revision) && weaker !== 'a repeat writes again') return to('conflict')
      if (!options[revision - 1].includes(choice) && weaker !== 'any text is a choice') return to('invalid')
      return a.do === 'check' ? to('may answer', { checked: id }) : write()
    }
  }
}

const people = ['user', 'executor', 'other'] as const, choices = ['compact', 'wide', 'revise', 'and release'] as const
const submissions = [1, 2, 3].flatMap(revision => people.flatMap(by => choices.flatMap(choice => (['k1', 'k2'] as const).map((key): Command => ({ revision, by, choice, key })))))
const actions: Action[] = [
  ...[1, 2, 3].flatMap(revision => (['o1', 'o2'] as const).flatMap(key => (['e1', 'e2'] as const).map(evidence => ({ do: 'open' as const, revision, key, evidence })))),
  ...submissions.map(command => ({ do: 'respond' as const, project: 'P' as const, command })), { do: 'respond', project: 'Q', command: submissions[0] },
  ...submissions.map(input => ({ do: 'read' as const, project: 'P' as const, ...input })),
  ...submissions.filter(({ revision, choice, key }) => revision < 3 && choice === 'compact' && key === 'k1').map(command => ({ do: 'check' as const, project: 'P' as const, command })),
  ...people.flatMap(by => (['k1', 'k2'] as const).map(key => ({ do: 'read' as const, project: 'P' as const, by, key }))), { do: 'read', project: 'Q', by: 'user', key: 'k1' }, { do: 'delegation' }, { do: 'history' }, { do: 'new host' },
  ...(['publish layout', 'prepare sound', 'release'] as const).map(name => ({ do: 'proceed' as const, to: name })),
]

// Written from the promises, on the journal and on who was permitted at that moment. It never calls step.
function broken(before: State, a: Action, after: State, answer: Answer) {
  const written = after.commands.slice(before.commands.length)
  for (const command of written) {
    if (before.commands.some(old => old.revision === command.revision)) return 'two Commands'
    if (before.commands.some(old => old.by === command.by && old.key === command.key)) return 'key used twice'
    if (before.missing) return 'written on missing history'
    if (command.revision !== before.revisions.length) return 'old revision answered'
    if (command.by === 'other' || (command.by === 'executor' && (!before.delegated || command.revision === 2))) return 'answer without authority'
    if (command.choice === 'and release' || (command.choice === 'wide' && command.revision === 1)) return 'unlisted choice'
  }
  if ('project' in a && a.project === 'Q' && (written.length || answer.command || answer.evidence)) return 'other project used'
  const place = a.do === 'open' ? after.revisions[a.revision - 1] : undefined
  if (a.do === 'open' && answer.is === 'opened' && (place?.key !== a.key || place.evidence !== a.evidence)) return 'false opening'
  if (after.notices !== after.revisions.length + after.commands.length) return 'wrong number of notices'
  if (a.do === 'respond' && answer.is === 'recorded') {
    const { by, key, choice, revision } = a.command
    if (!after.commands.some(item => item.by === by && item.key === key && item.choice === choice && item.revision === revision)) return 'false receipt'
    if (by === 'executor' && !before.delegated) return 'receipt without authority'
  }
  if (a.do === 'read' && a.project === 'P' && before.missing && answer.is !== 'unavailable') return 'read on missing history'
  if (a.do === 'read' && a.project === 'P' && !before.missing) {
    const revision = a.revision ?? before.revisions.length
    const record = before.commands.find(item => item.revision === revision)
    if (answer.evidence !== before.revisions[revision - 1]?.evidence) return 'wrong evidence'
    if (record && (answer.is !== 'answered' || answer.command?.revision !== revision ||
      answer.command.choice !== record.choice || answer.command.by !== record.by)) return 'wrong answer'
    if (!record && (answer.command || answer.submission)) return 'invented answer'
  }
  if (a.do === 'read' && answer.is === 'answered') {
    const winner = before.commands.find(item => item.by === a.by && item.key === a.key)
    const sent = winner && winner.revision === a.revision && winner.choice === a.choice && (a.by === 'user' || before.delegated)
    if (answer.submission !== (sent ? 'matched' : 'unknown') || JSON.stringify(answer.command).includes('key')) return 'false credit'
  }
  if (a.do === 'proceed' && answer.is === 'runs' && a.to === 'publish layout') {
    const last = before.commands.at(-1)
    if (before.missing || !last || last.revision !== before.revisions.length || !['compact', 'wide'].includes(last.choice)) return 'step ran without approval'
  }
  if (a.do === 'proceed' && a.to === 'prepare sound' && answer.is !== 'runs') return 'independent work waits'
}

function explore(weaker?: Weaker, stopAt?: string) {
  const seen = new Set([JSON.stringify(start)]), queue = [start], answers = new Set<string>(), found = new Set<string>()
  let steps = 0
  for (const before of queue) for (const action of actions) {
    const next = step(before, action, weaker)
    steps++
    answers.add(action.do + ' ' + next.answer.is)
    const fault = broken(before, action, next.state, next.answer), key = JSON.stringify(next.state)
    if (fault) found.add(fault)
    if (fault && fault === stopAt) return { reached: queue, steps, answers, found }
    if (!fault && !seen.has(key)) { seen.add(key); queue.push(next.state) }
  }
  return { reached: queue, steps, answers, found }
}

function run(path: Action[], weaker?: Weaker, from = start) {
  let state = from
  const answers = path.map(action => {
    const next = step(state, action, weaker)
    state = next.state
    return next.answer
  })
  return { state, answers: answers.map(({ is }) => is), last: answers.at(-1)! }
}
const respond = (by: Person, revision: number, choice: Choice = 'compact', key: 'k1' | 'k2' = 'k1'): Action => ({ do: 'respond', project: 'P', command: { by, revision, choice, key } })
const first: Action = { do: 'open', revision: 1, key: 'o1', evidence: 'e1' }, second: Action = { do: 'open', revision: 2, key: 'o2', evidence: 'e2' }
const publish: Action = { do: 'proceed', to: 'publish layout' }
const read = { do: 'read', project: 'P', by: 'user', key: 'k1', revision: 1, choice: 'compact' } as const

test('BO-15 allowed: one opening, one Command for a repeated answer, and the waiting step runs', () => {
  const { state, answers } = run([first, first, second, publish, respond('user', 2), respond('user', 2), publish])
  assert.deepEqual(answers, ['opened', 'opened', 'opened', 'waits', 'recorded', 'recorded', 'runs'])
  assert.deepEqual([state.commands.length, state.notices], [1, 3])
})

test('BO-15 refused: a skipped revision, a user-only question, ended delegation, the losing answer and another project', () => {
  assert.equal(run([first, { do: 'open', revision: 3, key: 'o2', evidence: 'e2' }]).last.is, 'stale')
  assert.deepEqual(run([first, { ...first, evidence: 'e2' } as Action, { ...first, revision: 2 } as Action, { ...first, key: 'o2' } as Action]).answers, ['opened', 'conflict', 'conflict', 'conflict'])
  for (const revision of [0, -1, 1.5, NaN]) assert.deepEqual(run([{ ...first, revision } as Action, first, respond('user', revision)]).answers, ['invalid', 'opened', 'invalid'])
  assert.equal(run([first, second, respond('executor', 2)]).last.is, 'forbidden')
  assert.deepEqual(run([first, { do: 'delegation' }, respond('executor', 1)]).last.is, 'forbidden')
  for (const [winner, loser] of [['user', 'executor'], ['executor', 'user']] as const) {
    const race = run([first, respond(winner, 1), respond(loser, 1, 'revise', 'k2'), respond(loser, 1)])
    assert.deepEqual([race.answers.slice(1), race.state.commands.map(({ by }) => by)], [['recorded', 'conflict', 'conflict'], [winner]])
  }
  assert.deepEqual(run([first, respond('user', 1), { do: 'read', project: 'Q', by: 'user', key: 'k1' }]).last, { is: 'forbidden' })
  assert.equal(run([first, respond('user', 1), { do: 'proceed', to: 'release' }]).last.is, 'not granted here')
})

test('BO-15 recovery: a lost reply, a new host, missing history and a changed preview', () => {
  const { answers, last } = run([first, respond('user', 1), { do: 'new host' }, respond('user', 1), read])
  assert.deepEqual([answers.slice(-2), last], [['recorded', 'answered'], { is: 'answered', evidence: 'e1', submission: 'matched', command: { revision: 1, by: 'user', choice: 'compact' } }])
  // The person who lost sees the winner, but gets no credit for it.
  const lost = run([first, respond('user', 1), respond('executor', 1), { ...read, by: 'executor' }]).last
  assert.deepEqual([lost.command?.by, lost.submission], ['user', 'unknown'])
  const gap = run([first, respond('user', 1), { do: 'history' }, read, publish, respond('user', 1), { do: 'proceed', to: 'prepare sound' }])
  assert.deepEqual(gap.answers.slice(3), ['unavailable', 'waits', 'recorded', 'runs'])
  assert.deepEqual(run([first, respond('user', 1), second, publish, respond('user', 1, 'compact', 'k2'), respond('user', 2), respond('user', 2, 'revise', 'k2'), publish]).answers.slice(3),
    ['waits', 'stale', 'conflict', 'recorded', 'waits'])
})

test('BO-15 recovery: a replaced reader checks the original choice and current delegation without a write', () => {
  const lookup = { ...read, by: 'executor' } as const
  const { state } = run([first, respond('executor', 1), second, { do: 'new host' }])
  const result = step(state, lookup)
  assert.deepEqual(result.state, state)
  assert.deepEqual([result.answer.submission, result.answer.evidence], ['matched', 'e1'])
  assert.equal(step(state, { ...lookup, choice: 'revise' }).answer.submission, 'unknown')
  assert.equal(step(state, { ...lookup, revision: 2 }).answer.is, 'open')
  assert.equal(run([{ do: 'delegation' }, lookup], undefined, state).last.submission, 'unknown')
  assert.equal(step(state, publish).answer.is, 'waits')
})

test('BO-15 bounded: every reachable state of two revisions, three people and two keys', () => {
  const { reached, steps, answers, found } = explore()
  assert.deepEqual([...found], [])
  assert.deepEqual([reached.length, steps], [6_708, 1_180_608])
  for (const outcome of ['open opened', 'open conflict', 'open stale', 'open unavailable', 'respond recorded', 'respond conflict', 'respond forbidden', 'respond stale', 'respond invalid',
    'respond unavailable', 'check may answer', 'read answered', 'read open', 'read unavailable', 'read forbidden', 'proceed runs', 'proceed waits']) assert.ok(answers.has(outcome), outcome)
  // Progress: the user can answer each open newest revision, and then the step runs.
  let settled = 0
  for (const state of reached) {
    const revision = state.revisions.length
    if (state.missing || !revision || state.commands.some(command => command.revision === revision)) continue
    const key = state.commands.some(command => command.by === 'user' && command.key === 'k1') ? 'k2' : 'k1'
    assert.deepEqual(run([respond('user', revision, 'compact', key), publish], undefined, state).answers, ['recorded', 'runs'])
    settled++
  }
  assert.equal(settled, 568)
})

test('BO-15 negative control: each weaker rule breaks its promise', () => {
  const expected: Record<Weaker, string> = {
    'check first, write later': 'two Commands', 'delegation is not read again': 'answer without authority',
    'any revision allows the Executor': 'answer without authority',
    'an old revision can be answered': 'old revision answered', 'a repeat writes again': 'two Commands', 'one key for two answers': 'key used twice',
    'the receipt ignores the choice': 'false receipt',
    'receipt after delegation ended': 'receipt without authority', 'any text is a choice': 'unlisted choice',
    'the name is enough': 'other project used', 'a repeat notifies again': 'wrong number of notices',
    'missing history is empty': 'written on missing history', 'silence approves': 'step ran without approval', 'an old approval still counts': 'step ran without approval',
    'every Command approves': 'step ran without approval', 'everything waits': 'independent work waits', 'a visible Command is a receipt': 'false credit',
    'read ignores the choice': 'false credit', 'read outlives delegation': 'false credit',
    'latest evidence on an old answer': 'wrong evidence', 'read through a gap': 'read on missing history',
  }
  for (const [weaker, fault] of Object.entries(expected)) assert.ok(explore(weaker as Weaker, fault).found.has(fault), weaker)
  // The visible harm: both people see that their own, different choice was recorded.
  const command = { revision: 1, by: 'executor', choice: 'compact', key: 'k1' } as const
  const late = run([first, { do: 'check', project: 'P', command }, respond('user', 1, 'revise'), respond('executor', 1)], 'check first, write later')
  assert.deepEqual([late.answers.slice(2), late.state.commands.map(({ choice }) => choice)], [['recorded', 'recorded'], ['revise', 'compact']])
})

export type Row = { project: 'P' | 'Q', id: string, revision: number, answered: boolean }
// One page of open Requests in P. The cursor is the last shown ID, so an answer between two pages moves nothing.
export function list(rows: readonly Row[], limit: number, after?: string, missing = false) {
  if (!Number.isSafeInteger(limit) || limit < 1) return 'invalid'
  const open = rows.filter(row => row.project === 'P' && !row.answered && (after === undefined || row.id > after)).sort((a, b) => a.id < b.id ? -1 : 1)
  const items = open.slice(0, limit)
  return { items: items.map(({ id, revision }) => ({ id, revision })), next: open.length > limit ? items.at(-1)!.id : undefined, complete: !missing }
}

test('BO-15 bounded: pages show each open Request of P once, in every row order and with an answer between pages', () => {
  const orders = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]
  let walks = 0, full = 0
  for (let n = 0; n < 4 ** 3; n++) for (const order of orders) for (const limit of [1, 2, 3]) for (const answeredLater of [undefined, 'a', 'b', 'c']) {
    const rows = ['a', 'b', 'c'].map((id, i): Row => ({ id, revision: i + 1, project: (n >> 2 * i) & 1 ? 'Q' : 'P', answered: Boolean((n >> 2 * i) & 2) }))
    const shown: string[] = []
    let now = order.map(i => rows[i]), after: string | undefined
    do {
      const page = list(now, limit, after)
      assert.ok(page !== 'invalid' && page.items.length <= limit)
      shown.push(...page.items.map(({ id, revision }) => id + revision))
      after = page.next
      // A next page is offered only if it has a row.
      const left = rows.filter(row => row.project === 'P' && !now.find(({ id }) => id === row.id)!.answered && !shown.includes(row.id + row.revision))
      assert.equal(after !== undefined, left.length > 0)
      now = now.map(row => row.id === answeredLater ? { ...row, answered: true } : row)
    } while (after !== undefined)
    const open = rows.filter(row => row.project === 'P' && !row.answered)
    // Only the one that was answered meanwhile may be absent.
    assert.deepEqual(shown, open.filter(row => row.id !== answeredLater || shown.includes(row.id + row.revision)).map(row => row.id + row.revision))
    walks++
    if (shown.length === 3) full++
  }
  assert.deepEqual([walks, full], [4_608, 54])
  assert.deepEqual([list([], 0), list([], 1, undefined, true)], ['invalid', { items: [], next: undefined, complete: false }])
})

export type Card = { revision: number, evidence: string }
// What one click in the widget sends. latest is a fresh read. undefined means that it could not be read.
export function confirm(input: 'view' | 'pick' | 'note' | 'confirm', seen: Card, latest: (Card & { answered: boolean }) | undefined, picked: string | undefined, sent: boolean) {
  if (input === 'note') return 'note only'
  if (input !== 'confirm' || picked === undefined || sent) return 'nothing'
  if (!latest || latest.answered || latest.revision !== seen.revision || latest.evidence !== seen.evidence) return 'stale'
  return { revision: seen.revision, choice: picked }
}

test('BO-15 bounded: the widget sends only a picked choice on the preview that the person saw', () => {
  let inputs = 0, submissions = 0
  const latest = [undefined, ...[4, 5].flatMap(revision => ['e4', 'e5'].flatMap(evidence => [true, false].map(answered => ({ revision, evidence, answered }))))]
  for (const input of ['view', 'pick', 'note', 'confirm'] as const) for (const now of latest) for (const picked of [undefined, 'compact']) for (const sent of [true, false]) {
    const result = confirm(input, { revision: 4, evidence: 'e4' }, now, picked, sent)
    inputs++
    if (typeof result === 'string') continue
    submissions++
    assert.deepEqual([input, now, picked, sent, result], ['confirm', { revision: 4, evidence: 'e4', answered: false }, 'compact', false, { revision: 4, choice: 'compact' }])
  }
  assert.deepEqual([inputs, submissions], [144, 1])
})

type Vote = 'none' | 'like' | 'dislike'
type CardVerdict = 'approve' | 'revise' | 'none'
type Judgment = {
  a: Vote, b: Vote, verdict: CardVerdict, primary: 'a' | 'b' | null, again: boolean, single: boolean
}

function assess(input: Judgment, fallback = false) {
  const selected = (['a', 'b'] as const).filter(id => input[id] === 'like')
  const primary = input.primary ?? (fallback ? 'a' : null)
  if ((primary && input[primary] !== 'like' && !fallback) ||
      (input.single && selected.length && !primary)) return 'invalid'
  if (input.verdict === 'revise') return 'revise'
  if (input.verdict === 'none') return 'feedback'
  if (input.again || (!selected.length && !primary)) return 'invalid'
  return 'approve'
}

test('BO-15 whole reviews: a fallback ID never turns rejection into approval', () => {
  const votes = ['none', 'like', 'dislike'] as const
  let cases = 0, approvals = 0, falseApprovals = 0
  for (const a of votes) for (const b of votes) for (const primary of [null, 'a', 'b'] as const)
    for (const single of [true, false]) for (const again of [true, false])
      for (const verdict of ['none', 'revise', 'approve'] as const) {
        const input = { a, b, primary, single, again, verdict }
        const result = assess(input)
        const picked = a === 'like' || b === 'like'
        const valid = primary ? input[primary] === 'like' : !single || !picked
        const approved = valid && picked && verdict === 'approve' && !again
        assert.equal(result === 'approve', approved)
        if (!picked && !primary && verdict === 'none') assert.equal(result, 'feedback')
        if (valid && verdict === 'revise') assert.equal(result, 'revise')
        if (result === 'approve') approvals++
        if (!picked && !primary && assess(input, true) === 'approve') falseApprovals++
        cases++
      }
  assert.deepEqual([cases, approvals, falseApprovals], [324, 17, 8])
})

test('BO-15 lost review reply: only the same content in either order returns its receipt', () => {
  const saved = ['positive note', 'negative reason']
  const prior = JSON.stringify([saved, 'notes', true, 'P', 1, 'user', 'k'])
  let exact = 0, dropped = 0, attempts = 0
  for (const note of [true, false]) for (const reason of [true, false]) for (const swap of [true, false])
    for (const again of [true, false]) for (const project of ['P', 'Q']) for (const revision of [1, 2])
      for (const actor of ['user', 'executor']) for (const key of ['k', 'other']) {
        const entries = [[0, note ? saved[0] : 'changed'], [1, reason ? saved[1] : 'changed']] as const
        const map = new Map<number, string>(swap ? entries.toReversed() : entries)
        const pinned = [again, project, revision, actor, key]
        const receipt = JSON.stringify([[map.get(0), map.get(1)], 'notes', ...pinned]) === prior
        const same = note && reason && again && project === 'P' && revision === 1 && actor === 'user' && key === 'k'
        assert.equal(receipt, same)
        if (receipt) exact++
        if (JSON.stringify([saved, 'notes', ...pinned]) === prior && !same) dropped++
        attempts++
      }
  assert.deepEqual([attempts, exact, dropped], [256, 2, 6])
})

// Observe once. While the caller is away the question, grant, answer, route and history may change independently.
type Change = 'edit' | 'answer' | 'hold' | 'gap' | 'revoke' | 'disconnect'
type WaitFault = 'old plan' | 'deadline grants' | 'ignore hold' | 'send blind' | 'double answer' | 'forget response' | 'hidden gap'
type WaitResult = { writes: number, prompts: number, blocked: boolean }

function follow(changes: Set<Change>, permission: boolean, fault?: WaitFault): WaitResult {
  const available = (c: Change) => !changes.has(c)
  let answered = changes.has('answer'), writes = 0
  const ok = (available('hold') || fault === 'ignore hold') && available('revoke') &&
    (available('gap') || fault === 'hidden gap') && available('edit')
  for (let attempt = 0; attempt < 2; attempt++) {
    const canAnswer = fault === 'old plan' ? permission : ok && (permission || fault === 'deadline grants')
    if (canAnswer && (!answered || (writes && fault === 'double answer'))) {
      answered = true
      writes++
    }
  }
  const due = available('edit') && available('gap') && available('disconnect') && !answered
  const prompts = Number(due || fault === 'send blind' || (fault === 'forget response' && changes.has('answer')))
  return { writes, prompts, blocked: !answered }
}

function compareWaits(fault?: WaitFault) {
  const events: Change[] = ['edit', 'answer', 'hold', 'gap', 'revoke', 'disconnect']
  let cases = 0, writes = 0
  for (let mask = 0; mask < 2 ** events.length; mask++) for (const permission of [true, false]) {
    const changes = new Set(events.filter((_, i) => mask & (1 << i)))
    const actual = follow(changes, permission, fault)
    const authorized = permission && [...changes].every(c => c === 'disconnect')
    const unanswered = !changes.has('answer') && !authorized
    const canPrompt = unanswered && !['disconnect', 'edit', 'gap'].some(c => changes.has(c as Change))
    const expected = { writes: Number(authorized), prompts: Number(canPrompt), blocked: unanswered }
    assert.deepEqual(actual, expected, JSON.stringify({ fault, permission, events: [...changes] }))
    cases++
    writes += actual.writes
  }
  return { cases, writes }
}

test('BO-15 bounded: standing permission, six independent changes, a lost response and a due reminder', () => {
  assert.deepEqual(compareWaits(), { cases: 128, writes: 2 })
})

test('BO-15 negative control: a stale grant, duplicate answer and stale reminder are observable', () => {
  for (const fault of ['old plan', 'deadline grants', 'ignore hold', 'send blind', 'double answer', 'forget response', 'hidden gap'] as const)
    assert.throws(() => compareWaits(fault), new RegExp(fault))
})
