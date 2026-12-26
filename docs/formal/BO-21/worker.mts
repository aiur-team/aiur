// The worker of BO-21: what it was sent, what it applied and when a job may start.
import { review, workspace } from './owners.mts'
import { resolve, type Refusal, type Settings } from './settings.mts'

const known = new Map<string, Settings | Refusal>()
// Only eight different inputs exist here, so each result is kept.
function wantedNow({ slotsDefault, overrideEnded, cap }: State) {
  const key = [slotsDefault, overrideEnded, cap].join(), result = known.get(key) ?? resolve({ project: 'garden', activeRun: 'r', nowMs: overrideEnded ? 20 : 10,
    owners: [workspace(slotsDefault), review], profile: {}, projectValues: {}, run: { id: 'r', project: 'garden', endsMs: 20, values: { workspace: { slots: 3 } } },
    bounds: [{ key: 'workspace.slots', by: 'machine', max: cap }] })
  known.set(key, result)
  return result
}

const parts = ['project', 'run', 'worker', 'boot', 'issue', 'revision'] as const
type Part = typeof parts[number]
export type Answer = { project: string, run: string, worker: string, boot: number, issue: number, revision: string, slots: number }
export type State = {
  // The wanted settings follow from these three.
  slotsDefault: 1 | 2, overrideEnded: boolean, cap: 4 | 2
  // What really happens at the worker: its boot, and the last settings that each boot applied.
  boot: number, applied: Record<number, Answer>
  // Answers on their way. They can arrive late, twice or never.
  answers: readonly Answer[]
  // The boot at the other end of the open connection. A boot and its connection end together, and the host sees that.
  connected: number | null
  // What the host saved. confirmed is the last proven answer. It stays as history when the worker is gone. lowest is the smallest number that this boot may use, counted from its last answer.
  sent: Answer | null, confirmed: Answer | null, lowest: number | null
}
export type Action = { do: 'send' | 'apply' | 'restart' | 'hello' | 'change default' | 'override ends' | 'cap drops' } | { do: 'answer', index: number } |
  { do: 'foreign answer', part: 'project' | 'run' | 'worker' | 'revision' } |
  { do: 'admit', running: number }
export type Looser = `ignore the ${Part}` | 'keep the old boot confirmed' | 'an old confirmation is enough' | 'a higher number counts at once' | 'the cap waits for the worker' |
  'a new boot uses the old number' | 'forget what was sent between' |
  'a confirmation outlives its connection' | 'an answer counts after its connection'
export const start: State = { slotsDefault: 1, overrideEnded: false, cap: 4, boot: 1, applied: {}, answers: [], connected: null, sent: null, confirmed: null, lowest: null }
const same = (a: Answer | null | undefined, b: Answer | null, looser?: Looser) => !!a && !!b && parts.every(part => a[part] === b[part] || looser === `ignore the ${part}`)

/** confirmed, pending, disconnected or refused, for the settings that are wanted now. */
export function view(s: State, looser?: Looser) {
  const wanted = wantedNow(s)
  if (wanted.error !== undefined) return 'refused'
  if (looser === 'an old confirmation is enough') return s.confirmed ? 'confirmed' : 'pending'
  if (looser !== 'a confirmation outlives its connection' && looser !== 'an answer counts after its connection') {
    if (s.connected === null) return 'disconnected'
    if (s.connected !== s.sent?.boot) return 'pending'
  }
  return same(s.confirmed, s.sent, looser) && s.sent!.revision === wanted.revision ? 'confirmed' : 'pending'
}

// What the host saves before it sends the wanted settings to one boot. Undefined: they are refused.
function issue(s: State, boot: number, number: number, looser?: Looser): Partial<State> | undefined {
  const wanted = wantedNow(s)
  if (wanted.error !== undefined) return
  const slots = Number(wanted.values['workspace.slots']), old = s.sent?.boot === boot
  const before = old || looser === 'a new boot uses the old number' ? s.lowest : null
  return { sent: { project: 'garden', run: 'r', worker: 'A', boot, issue: number, revision: wanted.revision, slots },
    lowest: before === null || !old || looser === 'forget what was sent between' ? before : Math.min(before, slots) }
}

// This is asked when the job really starts, in any state. An earlier yes permits nothing.
function admit(s: State, running: number, looser?: Looser) {
  // The job goes to the boot that the host knows. Another boot does not take it.
  if (s.sent?.boot !== s.connected) return 'no worker'
  if (s.lowest === null) return 'waits'
  const wanted = wantedNow(s), wish = wanted.error === undefined ? Number(wanted.values['workspace.slots']) : Infinity
  const cap = looser === 'the cap waits for the worker' ? Infinity : s.cap
  const confirmed = looser === 'a higher number counts at once' && wanted.error === undefined ? Infinity : s.lowest
  return running < Math.min(cap, confirmed, wish) ? 'starts' : 'waits'
}

/** One event between host and worker, and its answer. Undefined means that this cannot happen now. */
export function step(s: State, action: Action, looser?: Looser): { state: State, answer: string } | undefined {
  const to = (answer: string, change: Partial<State> = {}) => ({ answer, state: { ...s, ...change } }), wanted = wantedNow(s)
  const open = s.connected === s.sent?.boot || looser === 'an answer counts after its connection'
  const take = (answer: Answer) => open && same(answer, s.sent, looser) ? to('confirmed', { confirmed: answer, lowest: s.sent!.slots }) : to('ignored')
  switch (action.do) {
    case 'send': {
      if (!s.sent) return
      if (s.connected !== s.sent.boot) return to('no worker')
      if (wanted.error !== undefined) return to('refused')
      if (s.sent.revision === wanted.revision) return to('already sent')
      return s.sent.issue === 3 ? undefined : to('sent', issue(s, s.sent.boot, s.sent.issue + 1, looser))
    }
    // The worker says which boot it is. A repeat changes nothing.
    case 'hello': {
      if (s.sent?.boot === s.boot) return to('known', { connected: s.boot })
      const next: Partial<State> | undefined = issue(s, s.boot, 1, looser)
      if (!next) return to('refused', { connected: s.boot })
      next.connected = s.boot
      return to('sent', looser === 'keep the old boot confirmed' && s.confirmed
        ? { ...next, confirmed: { ...s.confirmed, boot: s.boot, issue: 1, revision: next.sent!.revision } } : next)
    }
    case 'apply':
      if (s.sent?.boot !== s.boot || same(s.applied[s.boot], s.sent)) return
      return to('applied', { applied: { ...s.applied, [s.boot]: s.sent }, answers: [...s.answers, s.sent] })
    case 'answer': return s.answers[action.index] ? take(s.answers[action.index]) : undefined
    case 'foreign answer': return s.sent ? take({ ...s.sent, [action.part]: 'other' }) : undefined
    case 'restart': return s.boot === 1 ? to('done', { boot: 2, connected: null }) : undefined
    case 'change default': return to('done', { slotsDefault: s.slotsDefault === 1 ? 2 : 1 })
    case 'override ends': return s.overrideEnded ? undefined : to('done', { overrideEnded: true })
    case 'cap drops': return s.cap === 4 ? to('done', { cap: 2 }) : undefined
    case 'admit': return to(admit(s, action.running, looser))
  }
}
