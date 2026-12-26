// Tools of the BO-19 tests: the judge, the four groups of actions and the search through every state.
import assert from 'node:assert/strict'
import { start, step, type Action, type State, type Weaker } from './run.mts'

// Written from the promises, on what the workers and people really did. It never calls step.
function broken(before: State, action: Action, after: State) {
  const added = after.b.length > before.b.length, began = after.b.findIndex((item, i) => item.truth === 'running' && before.b[i]?.truth === 'sent')
  if (after.b.filter(item => ['sent', 'running'].includes(item.truth)).length > 1) return 'two attempts at once'
  const again = after.b.find((item, i) => item.truth === 'sent' && before.b[i] && before.b[i].truth !== 'sent'), made = before.b.length
  if (added || again || began >= 0 || after.aStarts > before.aStarts || after.cStarts > before.cStarts || after.released.length > before.released.length) {
    if (before.stopped) return 'start after the stop'
    if (before.paused || before.blocked) return 'start during a hold'
  }
  if (again && before.b.at(-1)!.truth !== 'notStarted') return 'offered while it may run'
  if ((again && again.overdue) || (began >= 0 && before.b[began].overdue)) return 'start after the deadline'
  if (began >= 0 && after.b[began].input !== before.input) return 'old input used'
  if (added) {
    const old = before.b.at(-1), sameInput = before.b.filter(item => item.input === before.input)
    if (old?.input === before.input && old.truth !== 'retryable' && !(old.truth === 'cancelled' && old.restartPlan)) return 'retry without a proven reason'
    if (after.b.length - new Set(after.b.map(item => item.input)).size > before.retries) return 'too many retries'
    if (new Set(sameInput.map(item => item.failure).filter(Boolean)).size < sameInput.filter(item => item.failure).length) return 'same failure tried again'
  }
  if (after.b.some(item => item.known && item.known !== item.truth)) return 'result of another attempt'
  if (after.aStarts > 1) return 'finished work repeated'
  if (before.released.some((item, i) => item.overdue && !after.released[i].overdue)) return 'deadline forgotten'
  if (after.released.length > before.released.length && !(action.do === 'release' && action.admitted)) return 'C sent without admission'
  if (after.cStarts > before.cStarts) {
    const output = before.b[made - 1], used = action.do === 'arriveC' ? before.released[action.admission - 1] : undefined
    if (!used?.open) return 'C under a used admission'
    if (used.attempt !== made || used.input !== before.input) return 'C under an old admission'
    if (used.overdue) return 'start after the deadline'
    if (before.a !== 'verified' || output?.truth !== 'verified' || output.input !== before.input) return 'C before its work'
    if (['R1', 'R2'].some(request => !before.commands.includes(request + '/' + made + '/person'))) return 'C without approval'
    if (before.exported !== made) return 'C without export'
    if (before.cStarts) return 'C twice'
  }
}

const plain = <T extends string>(...names: T[]) => names.map(name => ({ do: name }))
const finish = (...names: ('verified' | 'final' | 'f1' | 'f2')[]) => names.map(as => ({ do: 'finish' as const, as }))
const cancel = [true, false].map(restartPlan => ({ do: 'cancel' as const, restartPlan })), receipts = [1, 2, 3].map(attempt => ({ do: 'receipt' as const, attempt }))
const byX: Action[] = [{ do: 'read', host: 'x' }, { do: 'resume', host: 'x' }]
export type Group = 'race' | 'input' | 'repeat' | 'gate' | 'agent'
const groups: Record<Group, Action[]> = {
  race: [...plain('arrive', 'lose', 'timeout', 'lookup', 'restart', 'stop', 'deadline', 'pause'), ...byX,
    { do: 'read', host: 'y' }, { do: 'resume', host: 'y' }, ...finish('verified', 'final', 'f1'), ...cancel],
  input: [...plain('arrive', 'timeout', 'lookup', 'changeInput', 'restart', 'stop', 'deadline', 'pause'), ...byX, ...finish('verified', 'f1'), ...receipts],
  repeat: [...plain('arrive', 'lookup', 'restart', 'stop', 'deadline', 'block'), ...byX, ...finish('verified', 'f1', 'f2'), ...receipts],
  gate: [...plain('startA', 'verifyA', 'arrive', 'lookup', 'changeInput', 'pause', 'block', 'deadlineC', 'restart'), ...byX, ...finish('verified'),
    ...[true, false].map(admitted => ({ do: 'release' as const, admitted })), ...[1, 2].map(admission => ({ do: 'arriveC' as const, admission })),
    ...[0, 1, 2].map(output => ({ do: 'export' as const, output })),
    ...(['R1', 'R2'] as const).flatMap(request => [1, 2].map(output => ({ do: 'approve' as const, request, output, by: 'person' as const })))],
  agent: [...plain('startA', 'verifyA', 'stop', 'pause', 'deadlineC'), { do: 'release', admitted: true }, { do: 'arriveC', admission: 1 }, { do: 'export', output: 1 },
    ...(['R1', 'R2'] as const).flatMap(request => (['person', 'agent'] as const).map(by => ({ do: 'approve' as const, request, output: 1, by })))],
}
// Groups "gate" and "agent" begin when the first attempt of B has passed.
/** The first state of a group. */
export const firstOf = (group: Group): State => group === 'repeat' ? { ...start, retries: 2, retriesLeft: 2 } : group === 'gate' || group === 'agent' ? run(go('verified')).state : start
// The two hosts are alike, so a state and its mirror count once.
const order = { stop: 1, check: 2, start: 3, retry: 4, done: 5, offer: 6, overdue: 7 }
const rank = (read: State['read']['x']) => read ? order[read.work] * 2 + Number(read.old) : 0
const keyOf = (s: State) => JSON.stringify(rank(s.read.x) > rank(s.read.y) ? { ...s, read: { x: s.read.y, y: s.read.x } } : s)
/** Every state that one group can reach, with each answer and each broken promise. */
export function explore(group: Group, weaker?: Weaker, stopAt?: string) {
  const from = firstOf(group)
  const seen = new Set([keyOf(from)]), queue = [from], answers = new Set<string>(), found = new Set<string>()
  let steps = 0
  for (const before of queue) for (const action of groups[group]) {
    const next = step(before, action, weaker)
    if (!next) continue
    steps++
    answers.add(action.do + ' ' + next.answer)
    const fault = next.state === before ? undefined : broken(before, action, next.state)
    if (fault) found.add(fault)
    if (fault && fault === stopAt) return { states: seen.size, steps, answers, found }
    if (fault) continue
    const key = keyOf(next.state)
    if (!seen.has(key)) { seen.add(key); queue.push(next.state) }
  }
  return { states: seen.size, steps, answers, found }
}

/** Plays one path. Each action must be possible. */
export function run(path: Action[], weaker?: Weaker) {
  let state = start
  const answers = path.map((action, i) => {
    const next = step(state, action, weaker)
    assert.ok(next, i + ' ' + action.do)
    state = next.state
    return next.answer
  })
  return { state, answers }
}
export const [read, resume, readY, resumeY] = (['x', 'y'] as const).flatMap(host => [{ do: 'read', host }, { do: 'resume', host }] as Action[])
export const go = (as: 'verified' | 'final' | 'f1' | 'f2'): Action[] => [read, resume, { do: 'arrive' }, { do: 'finish', as }, { do: 'lookup' }]
export const approve = (request: 'R1' | 'R2', output = 1, by: 'person' | 'agent' = 'person'): Action => ({ do: 'approve', request, output, by })
export const checked: Action[] = [{ do: 'startA' }, { do: 'verifyA' }, ...go('verified')], pause: Action = { do: 'pause' }, block: Action = { do: 'block' }
export const release: Action = { do: 'release', admitted: true }, arriveC: Action = { do: 'arriveC', admission: 1 }
export const exportOf = (output: number): Action => ({ do: 'export', output })
export const approved: Action[] = [...checked, exportOf(1), approve('R1'), approve('R2')]
