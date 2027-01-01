// The saved run of BO-19: steps A and B, then C.
type Outcome = 'verified' | 'retryable' | 'final' | 'cancelled' | 'notStarted'
// truth is what happened to the worker. known is what the store has recorded.
type Attempt = { input: number, truth: 'sent' | 'lost' | 'running' | Outcome, known: Outcome | null, restartPlan: boolean
  failure: 'f1' | 'f2' | null, overdue: boolean }
export type Host = 'x' | 'y'
export type Work = 'start' | 'retry' | 'offer' | 'check' | 'done' | 'overdue' | 'stop'
// One permission to start C. It names the exact work that it was given for, and it can be used once.
export type Admission = { input: number, attempt: number, open: boolean, overdue: boolean }
export type State = {
  a: 'idle' | 'running' | 'verified', aStarts: number
  input: number, b: readonly Attempt[], retries: number, retriesLeft: number
  // What a host read. old: the store has moved to a newer version since.
  read: Record<Host, { work: Work, old: boolean } | null>
  // Each Command: Request, attempt of B whose output was shown, and who answered.
  commands: readonly string[], paused: boolean, blocked: boolean
  // The attempt of B whose output is exported now. 0: there is no export.
  exported: number, stopped: boolean, released: readonly Admission[], cStarts: number
}
export type Action =
  | { do: 'startA' | 'verifyA' | 'arrive' | 'lose' | 'timeout' | 'lookup' | 'changeInput' | 'restart' | 'stop' | 'deadline' | 'deadlineC' | 'pause' | 'block' }
  | { do: 'read' | 'resume', host: Host } | { do: 'finish', as: 'verified' | 'final' | 'f1' | 'f2' } | { do: 'cancel', restartPlan: boolean }
  | { do: 'receipt', attempt: number } | { do: 'approve', request: 'R1' | 'R2', output: number, by: 'person' | 'agent' } | { do: 'release', admitted: boolean }
  | { do: 'export', output: number } | { do: 'arriveC', admission: number }
export type Weaker = 'a timeout is a failure' | 'commit without the version' | 'save the debit later' | 'restart refills the retries' | 'restart repeats finished work' |
  'any receipt is for the current attempt' | 'restart every cancelled check' | 'count Commands' | 'approval of any output' | 'an agent may approve' | 'look at the pause only' |
  'look at the blocker only' | 'any verified B releases' | 'do not look at A' | 'do not look at the export' | 'a late worker starts after the stop' |
  'a late worker starts after the deadline' | 'a late worker uses old input' | 'a late worker starts during a hold' |
  'C trusts the check at sending' | 'C starts after its deadline' | 'the first start skips the holds' | 'a retry skips the holds' | 'a second offer skips the holds' | 'offer an overdue attempt again' |
  'a second offer for everyone' | 'repeat the same failure' | 'an old admission counts for new work' | 'a used admission counts again' | 'any export counts' |
  'a refused start gets new time'
export const start: State = { a: 'idle', aStarts: 0, input: 1, b: [], retries: 1, retriesLeft: 1, read: { x: null, y: null },
  commands: [], paused: false, blocked: false, exported: 0, stopped: false, released: [], cStarts: 0 }

type Next = { state: State, answer: string }
const to = (s: State, answer: string, change: Partial<State> = {}): Next => ({ answer, state: { ...s, ...change } })
const edit = (s: State, index: number, change: Partial<Attempt>) => ({ b: s.b.map((item, i) => i === index ? { ...item, ...change } : item) })
const turnLast = (s: State, change: Partial<Attempt>, answer = 'silence') => to(s, answer, edit(s, s.b.length - 1, change))
// Every change of the attempts of A or B, or of the input, is a new version of the one saved run.
const newVersion = (read: State['read']) => ({ read: { x: read.x && { ...read.x, old: true }, y: read.y && { ...read.y, old: true } } })
const currentOf = (s: State) => s.b.at(-1)?.input === s.input ? s.b.at(-1) : undefined
const isHeld = (s: State, weaker?: Weaker) => (s.paused && weaker !== 'look at the blocker only') || (s.blocked && weaker !== 'look at the pause only')

// An outcome is recorded once. A repeat changes nothing.
function record(s: State, index: number, known: Outcome) {
  return s.b[index].known ? to(s, 'already known') : to(s, known, { ...edit(s, index, { known }), ...newVersion(s.read) })
}

function mayRetry(s: State, current: Attempt, weaker?: Weaker) {
  if (s.retriesLeft <= 0) return false
  if (current.known === 'cancelled') return current.restartPlan || weaker === 'restart every cancelled check'
  const repeated = s.b.slice(0, -1).some(item => item.input === s.input && item.failure === current.failure)
  return current.known === 'retryable' && (!repeated || weaker === 'repeat the same failure')
}

function workFor(s: State, weaker?: Weaker): Work {
  const last = s.b.at(-1), current = currentOf(s)
  if (s.stopped) return 'stop'
  if (last && !last.known) return weaker === 'a second offer for everyone' ? 'offer' : 'check'
  if (!current) return 'start'
  if (current.known === 'verified') return 'done'
  // It keeps its key, so a late answer about it still counts.
  if (current.known === 'notStarted') return current.overdue && weaker !== 'offer an overdue attempt again' ? 'overdue' : 'offer'
  return mayRetry(s, current, weaker) ? 'retry' : 'stop'
}

function resume(s: State, host: Host, weaker?: Weaker) {
  const seen = s.read[host], read = { ...s.read, [host]: null }, last = s.b.at(-1)
  if (!seen) return
  if (s.stopped) return to(s, 'stop', { read })
  if (seen.old && weaker !== 'commit without the version') return to(s, 'stale', { read })
  if (seen.work !== 'start' && seen.work !== 'retry' && seen.work !== 'offer') return to(s, seen.work, { read })
  const skips = ({ start: 'the first start skips the holds', retry: 'a retry skips the holds', offer: 'a second offer skips the holds' } as const)[seen.work]
  if (isHeld(s, weaker) && weaker !== skips) return to(s, 'held', { read })
  if (seen.work === 'offer') {
    // The deadline can pass after the read. That makes no new version.
    if (last!.overdue && weaker !== 'offer an overdue attempt again') return to(s, 'overdue', { read })
    return to(s, 'offered again', { ...newVersion(read), ...edit(s, s.b.length - 1, { truth: 'sent', known: null }) })
  }
  const attempt: Attempt = { input: s.input, truth: 'sent', known: null, restartPlan: false, failure: null, overdue: false }
  const debit = seen.work === 'retry' && weaker !== 'save the debit later' ? 1 : 0
  return to(s, seen.work === 'retry' ? 'retried' : 'started', { ...newVersion(read), b: [...s.b, attempt], retriesLeft: s.retriesLeft - debit })
}

// The request may be old, so the run is asked again in the step that starts the worker.
function arrive(s: State, weaker?: Weaker) {
  const last = s.b.at(-1)
  if (last?.truth !== 'sent') return
  const refused = (s.stopped && weaker !== 'a late worker starts after the stop') ||
    (last.overdue && weaker !== 'a late worker starts after the deadline') ||
    (isHeld(s, weaker) && weaker !== 'a late worker starts during a hold') ||
    (!currentOf(s) && weaker !== 'a late worker uses old input')
  return refused ? turnLast(s, { truth: 'notStarted' }, 'refused') : turnLast(s, { truth: 'running' }, 'running')
}

function finish(s: State, as: 'verified' | 'final' | 'f1' | 'f2') {
  if (s.b.at(-1)?.truth !== 'running') return
  return turnLast(s, as === 'f1' || as === 'f2' ? { truth: 'retryable', failure: as } : { truth: as })
}

function lookup(s: State) {
  const last = s.b.at(-1)
  if (!last) return
  if (last.truth === 'sent' || last.truth === 'lost') return to(s, 'unknown')
  return last.truth === 'running' ? to(s, 'running') : record(s, s.b.length - 1, last.truth)
}

function receipt(s: State, attempt: number, weaker?: Weaker) {
  const item = s.b[attempt - 1]
  if (!item || item.truth === 'sent' || item.truth === 'lost' || item.truth === 'running') return
  return record(s, weaker === 'any receipt is for the current attempt' ? s.b.length - 1 : attempt - 1, item.truth)
}

// What C still waits for. This is asked before C is sent, and again when C starts.
function missing(s: State, weaker?: Weaker) {
  const output = weaker === 'any verified B releases' ? s.b.findLast(item => item.known === 'verified') : currentOf(s)
  if ((s.a !== 'verified' && weaker !== 'do not look at A') || output?.known !== 'verified') return 'waits for work'
  const answered = (request: string) => s.commands.some(command => {
    const [name, seen, by] = command.split('/')
    return name === request && (Number(seen) === s.b.indexOf(output) + 1 || weaker === 'approval of any output') &&
      (by === 'person' || weaker === 'an agent may approve')
  })
  if (weaker === 'count Commands' ? s.commands.length < 2 : !answered('R1') || !answered('R2')) return 'waits for approval'
  const exported = weaker === 'any export counts' ? s.exported > 0 : s.exported === s.b.indexOf(output) + 1
  if (!exported && weaker !== 'do not look at the export') return 'waits for export'
  if (isHeld(s, weaker) || s.stopped) return 'held'
}

const isFor = (item: Admission, s: State) => item.input === s.input && item.attempt === s.b.length
const closed = (s: State) => s.released.map(item => ({ ...item, open: false }))

// A run gets at most two admissions here. A newer one replaces an open one that was given for older work.
function release(s: State, admitted: boolean, weaker?: Weaker) {
  const last = s.released.at(-1), reason = s.cStarts || (last?.open && isFor(last, s)) ? 'already sent' : missing(s, weaker)
  if (reason) return to(s, reason)
  if (!admitted) return to(s, 'not admitted')
  if (s.released.length === 2) return
  return to(s, 'sent', { released: [...closed(s), { input: s.input, attempt: s.b.length, open: true, overdue: false }] })
}

// The start names its admission. An admission for older work starts nothing, also when newer work is approved by now.
function arriveC(s: State, admission: number, weaker?: Weaker) {
  const item = s.released[admission - 1]
  if (!item) return
  if (!item.open && weaker !== 'a used admission counts again') return to(s, 'stale')
  if (!isFor(item, s) && weaker !== 'an old admission counts for new work') return to(s, 'stale', { released: closed(s) })
  const late = item.overdue && weaker !== 'C starts after its deadline'
  const reason = weaker === 'C trusts the check at sending' ? undefined : late ? 'overdue' : missing(s, weaker)
  // The refusal uses this admission up. A new try needs a new admission with its own deadline.
  if (reason === 'overdue' && weaker === 'a refused start gets new time') return to(s, reason, { released: s.released.map(old => ({ ...old, overdue: false })) })
  return reason ? to(s, reason, { released: closed(s) }) : to(s, 'started', { released: closed(s), cStarts: s.cStarts + 1 })
}

function deadlineC(s: State) {
  const last = s.released.at(-1)
  return last?.open && !last.overdue ? to(s, 'done', { released: [...s.released.slice(0, -1), { ...last, overdue: true }] }) : undefined
}

function restart(s: State, weaker?: Weaker) {
  return to(s, 'restarted', { read: { x: null, y: null }, ...(weaker === 'restart refills the retries' && { retriesLeft: s.retries }),
    ...(weaker === 'restart repeats finished work' && { a: 'idle' }) })
}

/** One event of the run and its answer. Undefined means that this cannot happen now. */
export function step(s: State, action: Action, weaker?: Weaker): Next | undefined {
  const last = s.b.at(-1)
  switch (action.do) {
    case 'startA':
      if (s.a !== 'idle') return
      return s.stopped || isHeld(s, weaker) ? to(s, 'held') : to(s, 'started', { a: 'running', aStarts: s.aStarts + 1, ...newVersion(s.read) })
    case 'verifyA': return s.a === 'running' ? to(s, 'verified', { a: 'verified', ...newVersion(s.read) }) : undefined
    case 'read': {
      const work = workFor(s, weaker)
      return to(s, work, { read: { ...s.read, [action.host]: { work, old: false } } })
    }
    case 'resume': return resume(s, action.host, weaker)
    case 'arrive': return arrive(s, weaker)
    case 'lose': return last?.truth === 'sent' ? turnLast(s, { truth: 'lost' }) : undefined
    case 'finish': return finish(s, action.as)
    // The plan is saved before the worker is stopped.
    case 'cancel': return last?.truth === 'running' ? turnLast(s, { truth: 'cancelled', restartPlan: action.restartPlan }) : undefined
    case 'timeout':
      if (!last || last.known) return
      return weaker === 'a timeout is a failure' ? record(s, s.b.length - 1, 'retryable') : to(s, 'unknown')
    case 'lookup': return lookup(s)
    case 'receipt': return receipt(s, action.attempt, weaker)
    case 'changeInput': return s.input === 1 && !s.cStarts ? to(s, 'changed', { input: 2, ...newVersion(s.read) }) : undefined
    case 'restart': return restart(s, weaker)
    case 'stop': return s.stopped ? undefined : to(s, 'done', { stopped: true })
    // The time of the newest attempt is over. A worker that already runs may still finish.
    case 'deadline': return last && !last.overdue ? turnLast(s, { overdue: true }, 'done') : undefined
    case 'deadlineC': return deadlineC(s)
    case 'approve': {
      if (s.b[action.output - 1]?.truth !== 'verified') return
      const command = [action.request, action.output, action.by].join('/')
      return to(s, 'noted', { commands: [...new Set([...s.commands, command])].sort() })
    }
    case 'pause': return to(s, 'done', { paused: !s.paused })
    case 'block': return to(s, 'done', { blocked: !s.blocked })
    case 'export': return !action.output || s.b[action.output - 1]?.truth === 'verified' ? to(s, 'done', { exported: action.output }) : undefined
    case 'release': return release(s, action.admitted, weaker)
    case 'arriveC': return arriveC(s, action.admission, weaker)
  }
}
