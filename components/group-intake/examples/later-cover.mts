// One pass over saved outcomes that are still open. It calls `coverOutcome` for a few of them and then ends.
// Only the caller decides when the next pass runs. Nothing here waits, repeats, or saves the place in the round.
import { coverOutcome, readOutcomes, type Coverage, type Outcome, type OutcomeStore } from '../src/outcomes.ts'
import type { Desk } from '../src/submit.ts'
import { openHost } from './outcomes.mts'

/** An outcome that is still open, as the records show it. `left out` was not covered by this pass, and `next` says what a person or the caller can do. */
export type Open = { ref: string, version: number, state: 'covered now' | 'not reached' | 'left out', why: string[], next: string[] }
type Round = {
  /** What this pass covered, from the newest outcome to the oldest, with the answer of `coverOutcome`. */
  covered: { ref: string, version: number, answer: Coverage['kind'] | 'no answer' }[]
  /** Pass this name as `after` next time. Without it the next pass starts again with the newest outcome. */
  last?: string
  /** The pass reached the end of the list that it read. This does not mean that nothing is open. */
  endOfRound: boolean
  /** Was the name in `after` found? If not, this pass started with the newest outcome. */
  resumed: boolean
}
export type Later = { kind: 'invalid' } | { kind: 'denied' | 'unavailable' } & Round |
  { kind: 'passed', open: Open[], noOutcomes: string[], withdrawn: string } & Round

/** True for every answer, also if `open` is empty. The project list leaves these outcomes out and does not show that any are missing. */
const withdrawn = 'Withdrawn outcomes count only if their message was named.'
const look = 'Look in the tracker for a ticket of this old request. If there is one, its owner decides. If there is none, there is nothing to stop. The entry stays unsettled.'
const again = 'Cover again later. If this stays, a person has to look.'

/** No step of this version has a ticket or a saved reason. Somebody may have tried, but then no request was sent. */
const fresh = ({ steps }: Outcome) => steps.length > 0 && steps.every(({ ticket, why }) => !ticket && !why)
/**
 * May a pass cover this? It never makes the first cover of a version. An unreleased one is left out, also with an old request,
 * because a release during the pass does not change the version, and the same call would then go on to the first cover.
 */
function due(one: Outcome) {
  if (one.withdrawn) return one.unsettled.length > 0
  return one.released && !fresh(one) && (one.unsettled.length > 0 || one.steps.some(({ state, notice }) => state === 'pending' || notice === 'not confirmed'))
}

/** What is open about this outcome, and the next human action for each reason. */
function reasons(one: Outcome) {
  const found = new Map<string, string>(), { ref, version, steps, unsettled } = one
  if (!one.withdrawn) {
    if (!one.released) found.set('not released', 'Somebody with the right to release decides about this text. Then make the first cover.')
    else if (fresh(one)) found.set('no cover of this version is saved', `Make the first cover of ${ref} version ${version}.${version > 1 ? ' A notice of an earlier version can still be open until then.' : ''}`)
    else for (const { state, why, notice } of steps) {
      if (state === 'pending') found.set(why ?? 'not confirmed', why === 'no grant' ? 'A login with its own grant covers again.' : again)
      if (notice === 'not confirmed') found.set('notice not confirmed', 'Cover again later. If nobody has the ticket, a person has to look.')
    }
    if (steps.some(({ disputed }) => disputed)) found.set('disputed', 'A person settles the dispute.')
  }
  if (unsettled.length) found.set('unsettled earlier request', look)
  return { why: [...found.keys()], next: [...new Set(found.values())] }
}

/**
 * Cover at most `limit` open outcomes again, from the newest to the oldest. `after` is the `last` of the pass before, and the pass goes on with older ones.
 * After the oldest it starts again with the newest. `messages` names messages whose withdrawn outcomes count, too.
 * A cover can send the request of a cover that was begun before, so the login needs its own grant as always.
 */
export async function coverLater({ project, actor, limit, after, messages = [] }: { project: string, actor: string, limit: number, after?: string, messages?: readonly string[] }, store: OutcomeStore, desk: Desk): Promise<Later> {
  if (!Number.isSafeInteger(limit) || limit < 1) return { kind: 'invalid' }
  /** The project list and the named messages. The ledger itself gives the order, because it also has the withdrawn outcomes. */
  function read() {
    const lists = [readOutcomes(project, store), ...messages.map(source => readOutcomes(project, store, source))], all = new Map<string, Outcome>()
    for (const list of lists) {
      if (list.kind !== 'outcomes') return list
      for (const one of list.outcomes) all.set(one.ref, one)
    }
    // The right can end between two reads, and then no order does not mean no outcomes.
    const order = store.transact(project, ({ outcomes }, { access }) => access === 'publish' || access === 'history' ? [...outcomes.keys()].reverse() : access)
    if (typeof order === 'string') return { kind: order === 'unknown' ? 'unavailable' as const : 'denied' as const }
    return { kind: 'read' as const, order, all: order.flatMap(ref => all.get(ref) ?? []), noOutcomes: messages.filter((_, i) => { const list = lists[i + 1]; return list.kind === 'outcomes' && !list.outcomes.length }) }
  }
  const covered: Extract<Later, { kind: 'passed' }>['covered'] = [], answers = new Map<string, Outcome>()
  const start = read()
  if (start.kind !== 'read') return { kind: start.kind, covered, ...(after !== undefined && { last: after }), endOfRound: false, resumed: false }
  const at = after === undefined ? -1 : start.order.indexOf(after), waiting = start.all.filter(due), older = waiting.filter(({ ref }) => start.order.indexOf(ref) > at)
  const round = older.length ? older : waiting, now = round.slice(0, limit)
  function place() {
    const last = covered.at(-1)?.ref ?? (at < 0 ? undefined : after)
    return { covered, ...(last !== undefined && { last }), endOfRound: covered.length === round.length, resumed: at >= 0 }
  }
  for (const { ref, version } of now) {
    // One outcome without an answer does not hold up the older ones. If the records themselves are gone, the last read throws.
    const answer = await coverOutcome({ project, ref, version, actor }, store, desk).catch(() => undefined)
    // Without access nothing more can be covered. The next pass goes on with this outcome.
    if (answer?.kind === 'denied' || answer?.kind === 'unavailable') return { kind: answer.kind, ...place() }
    covered.push({ ref, version, answer: answer?.kind ?? 'no answer' })
    if (answer && 'outcome' in answer) answers.set(ref, answer.outcome)
  }
  const end = read()
  if (end.kind !== 'read') return { kind: end.kind, ...place() }
  const open = end.all.flatMap((saved): Open[] => {
    // What this pass could not confirm counts as open, also if an older answer is saved.
    const { ref, version } = saved, answer = answers.get(ref), one = answer?.version === version && answer.withdrawn === saved.withdrawn ? answer : saved, { why, next } = reasons(one)
    return why.length ? [{ ref, version, state: covered.some(done => done.ref === ref) ? 'covered now' : due(one) ? 'not reached' : 'left out', why, next }] : []
  })
  return { kind: 'passed', ...place(), open, noOutcomes: end.noOutcomes, withdrawn }
}

if (import.meta.main) {
  const [, , settingsFile, login, limit, after = '-', ...messages] = process.argv
  if (!settingsFile || !login || !limit) throw new Error('Usage: node later-cover.mts SETTINGS LOGIN LIMIT [AFTER or - [MESSAGE ...]]')
  const { project, store, desk, close } = openHost(settingsFile, login)
  const answer = await coverLater({ project, actor: login, limit: Number(limit), ...(after !== '-' && { after }), messages }, store, desk)
  close()
  console.log(JSON.stringify(answer, null, 2))
  // The pass ran. Read `open` before you call anything finished.
  if (answer.kind !== 'passed') process.exitCode = 3
}
