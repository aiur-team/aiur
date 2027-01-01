import type { DatabaseSync, SQLInputValue } from 'node:sqlite'
import { validAttemptKey } from './identity.ts'
import type { Provider, Saved, Store } from './session.ts'

/** A turn that Runner sent. Worker is the saved session handle. Scope is the original coordinated claim, if any. */
export type SentTurn = {
  attempt: string, scope?: { work: string, generation: string, child: string }
  worker: string, session: string, turn: number
}
/**
 * One exact live turn. Runner takes back a turn that it could not send, and the next one can have the same number, handle
 * and session. Only `accepted`, the receiver's own identity of the turn that it really accepted, tells them apart.
 */
export type PauseTarget = SentTurn & { accepted: string }
/** Apply an operation at most once, only to this turn, before the deadline (Unix ms) and under current authority. */
export type TurnCommand = { target: PauseTarget, operation: string, deadlineMs: number }
/** The receiver's own claim for one exact turn. Anything but true for both means unsupported. */
export type TurnSupport = { target: PauseTarget, interrupt: boolean, resume: boolean }
/**
 * What the original worker owner observes for one operation. Accepting a command is not an observation.
 * Use `refused` only if the operation had no effect and can never have one. Use `stopped` only on evidence of a stop.
 */
export type TurnEvidence = {
  target: PauseTarget, operation: string, state: 'paused' | 'running' | 'refused' | 'ended' | 'stopped'
}
/** Optional receiver controls. Bound every call in time. Replies to interrupt and resume are ignored. */
export interface TurnControl {
  /** Name this turn with its own identity, never used for another turn. Answer nothing until the turn is really accepted. */
  accepted(sent: SentTurn): Promise<PauseTarget | undefined>
  supports(target: PauseTarget): Promise<TurnSupport | undefined>
  interrupt(command: TurnCommand): Promise<unknown>
  resume(command: TurnCommand & { pause: string }): Promise<unknown>
  /** Look up one operation without causing, repeating or canceling it. */
  observe(target: PauseTarget, operation: string): Promise<TurnEvidence | undefined>
}
/** Give an authorized caller the journal. The db must be the connection behind sessions, outside a transaction. */
export type PauseHost = {
  db: DatabaseSync, sessions: Store, control?: TurnControl
  /** Current Unix time in ms, on the clock of the session deadline. */
  now(): number
  /** Current right to this exact turn. Coordinated control also needs the store's live owns check. */
  access(turn: SentTurn): 'control' | 'status' | undefined
}
/**
 * Unpaused means no pause is in effect through Runner. It says nothing about the worker's health.
 * Pausing and resuming are requests without evidence yet. Busy, conflict, denied, expired, stale and unsupported
 * have no effect. After uncertain, read or repeat the same operation. Never choose a new one.
 */
export type PauseState =
  | { kind: 'unpaused' | 'ended' | 'stopped' }
  | { kind: 'pausing' | 'paused', pause: string } | { kind: 'resuming', pause: string, resume: string }
  | { kind: 'unsupported' | 'denied' | 'expired' | 'stale' | 'busy' | 'conflict' | 'uncertain' }
/**
 * What `find` knows about the turn that is open now. After uncertain, ask again. Idle means that the last turn has
 * ended. Unsupported means that no turn here can be paused now: none was sent yet, or nobody can name it. */
export type FoundTurn = { kind: 'accepted', target: PauseTarget } | { kind: 'idle' | 'unsupported' | 'denied' | 'uncertain' }
/** A provider whose turn may also learn how Runner names it. Keep the turn pending while it is paused. */
export type TrackedProvider = Omit<Provider, 'turn'> & {
  turn(session: string, input: Parameters<Provider['turn']>[1],
    worker: Parameters<Provider['turn']>[2] & { sent?: SentTurn }): ReturnType<Provider['turn']>
}

type State = 'running' | 'pausing' | 'paused' | 'resuming' | 'ended' | 'stopped'
type Row = { sent: string, accepted: string | null, state: State, pause: string | null, resume: string | null }

function copySent(input: SentTurn): SentTurn | undefined {
  const { attempt, scope, worker, session, turn } = input ?? {}
  const fields = scope === undefined ? [] : [scope?.work, scope?.generation, scope?.child]
  if (![attempt, worker, session, ...fields].every(validAttemptKey) || !Number.isSafeInteger(turn) || turn < 1) return
  return { attempt, worker, session, turn,
    ...(scope && { scope: { work: scope.work, generation: scope.generation, child: scope.child } }) }
}

function copyTarget(input: PauseTarget): PauseTarget | undefined {
  const sent = copySent(input)
  if (sent && validAttemptKey(input.accepted)) return { ...sent, accepted: input.accepted }
}

const encode = ({ attempt, scope, worker, session, turn }: SentTurn) =>
  JSON.stringify([attempt, scope ? [scope.work, scope.generation, scope.child] : null, worker, session, turn])
const same = (left: PauseTarget | undefined, right: PauseTarget) =>
  !!left && encode(left) === encode(right) && left.accepted === right.accepted

/** A receiver that throws or disconnects has told us nothing. */
async function ask<T>(call: () => Promise<T> | undefined) {
  try { return structuredClone(await call()) } catch { return }
}

function one(db: DatabaseSync, sql: string, ...values: SQLInputValue[]) {
  const query = db.prepare(sql)
  query.setReturnArrays(false)
  query.setReadBigInts(false)
  return query.get(...values)
}

// The journal and the session commit together, so a turn cannot close between the check and the save.
function locked<T>(db: DatabaseSync, sessions: Store, attempt: string, decide: (saved: Saved | undefined) => T): T {
  if (db.isTransaction) throw Error('Uncommitted pause journal')
  return sessions.transact(attempt, saved => {
    if (!db.isTransaction) throw Error('The session store must use the same connection')
    return { result: decide(saved) }
  })
}

function journal(db: DatabaseSync, { attempt, turn }: Pick<SentTurn, 'attempt' | 'turn'>) {
  if (!one(db, "SELECT 1 FROM main.sqlite_master WHERE type='table' AND name='turn_controls'")) return
  return one(db, 'SELECT sent, accepted, state, pause, resume FROM main.turn_controls WHERE attempt=? AND turn=?',
    attempt, turn) as Row | undefined
}

function move(db: DatabaseSync, { attempt, turn }: SentTurn, { state, pause, resume }: Pick<Row, 'state' | 'pause' | 'resume'>) {
  db.prepare('UPDATE main.turn_controls SET state=?, pause=?, resume=? WHERE attempt=? AND turn=?')
    .run(state, pause, resume, attempt, turn)
}

/** How Runner names the last counted turn. */
function lastTurn(db: DatabaseSync, saved: Saved | undefined) {
  if (!saved?.handle || !saved.session) return
  const { binding, handle: worker, session, turns: turn } = saved
  const row = one(db, 'SELECT scope FROM main.attempts WHERE attempt=? AND binding IS NOT NULL', binding.attempt)
  if (!row) return
  const fields = row.scope === null ? undefined : JSON.parse(String(row.scope)) as string[]
  if (fields?.[1] !== binding.generation) return
  return copySent({ attempt: binding.attempt, worker, session, turn,
    ...(fields && { scope: { work: fields[0], generation: fields[1], child: fields[2] } }) })
}

function register(db: DatabaseSync, saved: Saved | undefined) {
  const sent = lastTurn(db, saved)
  if (!sent) return
  db.exec(`CREATE TABLE IF NOT EXISTS main.turn_controls (
    attempt TEXT NOT NULL, turn INTEGER NOT NULL, sent TEXT NOT NULL, accepted TEXT, state TEXT NOT NULL,
    pause TEXT, resume TEXT, PRIMARY KEY (attempt, turn), UNIQUE (attempt, accepted)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS main.turn_operations (
    operation TEXT PRIMARY KEY, attempt TEXT NOT NULL, turn INTEGER NOT NULL, pause TEXT
  ) STRICT`)
  db.prepare("INSERT INTO main.turn_controls VALUES (?, ?, ?, NULL, 'running', NULL, NULL)")
    .run(sent.attempt, sent.turn, encode(sent))
  return sent
}

/**
 * Record each turn when it is sent, so that it can be paused later. Runner never takes back a turn from then on. Use the result with openSession.
 * A turn that cannot be recorded still runs as before and stays unsupported.
 * @param provider - The adapter. It must keep an interrupted turn pending until it is resumed and finished.
 * @param host - The connection and store of this session.
 * @returns The same provider. A reply during an acknowledged pause, or after a stop, leaves the turn open and uncertain.
 */
export function trackTurns(provider: TrackedProvider, host: Pick<PauseHost, 'db' | 'sessions'>): Provider {
  const { db, sessions } = host
  async function turn(...[session, input, worker]: Parameters<Provider['turn']>) {
    const { attempt } = worker.binding
    let sent: SentTurn | undefined
    try {
      sent = locked(db, sessions, attempt, saved => register(db, saved))
    } catch { /* No record means no pause. */ }
    const reply = await provider.turn(session, input, { ...worker, ...(sent && { sent: structuredClone(sent) }) })
    if (sent) locked(db, sessions, attempt, () => {
      const row = journal(db, sent)
      if (!row || row.state === 'paused' || row.state === 'stopped') throw Error('Turn replied without its resume')
      move(db, sent, { ...row, state: 'ended' })
    })
    return reply
  }
  // Read the adapter each time. Its answers may change, and its methods may need their own `this`.
  return new Proxy({} as Provider, { get(_, key) {
    if (key === 'turn') return turn
    const value = Reflect.get(provider, key)
    return typeof value === 'function' ? value.bind(provider) : value
  } })
}

function show({ state, pause, resume }: Row): PauseState {
  if (state === 'running') return { kind: 'unpaused' }
  if (state === 'ended' || state === 'stopped') return { kind: state }
  return state === 'resuming' ? { kind: state, pause: pause!, resume: resume! } : { kind: state, pause: pause! }
}

// Evidence moves only the operation it names. A pause that nobody can confirm now is uncertain.
function settle(state: State, seen: TurnEvidence['state'] | undefined): State | 'uncertain' {
  if (seen === 'stopped') return seen
  if (state === 'paused') return seen === 'paused' ? state : 'uncertain'
  if (seen === 'ended') return seen
  if (state === 'pausing') return seen === 'paused' ? seen : seen === 'refused' ? 'running' : state
  return seen === 'running' ? seen : seen === 'refused' ? 'paused' : state
}

/**
 * Pause, resume or read one exact turn of a tracked session. The session stays open and its turn stays counted.
 * Nothing here stops a worker. A ticket hold or a cancellation never reads as a pause.
 * @param host - Current rights, the shared journal and, if the receiver has them, its controls.
 * @returns Operations that check current rights before an effect and again before an answer.
 */
export function turnPause(host: PauseHost) {
  const { db, sessions, control } = host

  function may(turn: SentTurn, level: 'control' | 'status') {
    const access = host.access(structuredClone(turn))
    if (level === 'status') return access === 'control' || access === 'status'
    const { attempt, scope } = turn
    return access === 'control' && (!scope || sessions.owns?.(attempt, scope.generation) === true)
  }

  function locate(saved: Saved | undefined, target: PauseTarget): Row | PauseState {
    const row = journal(db, target)
    if (!row) return { kind: 'unsupported' }
    if (row.sent !== encode(target) || row.accepted !== target.accepted) return { kind: 'stale' }
    if (row.state === 'ended' || row.state === 'stopped') return { kind: row.state }
    if (saved?.turnOpen && saved.turns === target.turn && saved.handle === target.worker) return row
    return { kind: row.state === 'paused' ? 'uncertain' : 'ended' }
  }

  // A saved operation is only ever looked up again. Everything else must hold at the moment of the save.
  function admit(saved: Saved | undefined, target: PauseTarget, operation: string, pause: string | null):
    PauseState | { kind: 'saved' } | { kind: 'ready', deadlineMs: number } {
    if (!may(target, 'control')) return { kind: 'denied' }
    const row = locate(saved, target)
    if ('kind' in row && (row.kind === 'unsupported' || row.kind === 'stale')) return row
    const prior = one(db, 'SELECT attempt, turn, pause FROM main.turn_operations WHERE operation=?', operation)
    if (prior) return prior.attempt === target.attempt && prior.turn === target.turn && prior.pause === pause
      ? { kind: 'saved' } : { kind: 'conflict' }
    if ('kind' in row) return row
    const now = host.now(), deadlineMs = saved?.deadlineMs
    if (!Number.isFinite(now) || now < 0 || deadlineMs === undefined || now >= deadlineMs) return { kind: 'expired' }
    if (pause !== null && (row.pause !== pause || row.state === 'running')) return { kind: 'conflict' }
    return row.state === (pause === null ? 'running' : 'paused') ? { kind: 'ready', deadlineMs } : { kind: 'busy' }
  }

  async function supported(target: PauseTarget) {
    const claim = await ask(() => control?.supports(structuredClone(target)))
    return !!claim && same(copyTarget(claim.target), target) && claim.interrupt === true && claim.resume === true
  }

  async function submit(target: PauseTarget, operation: string, pause: string | null): Promise<PauseState> {
    const first = locked(db, sessions, target.attempt, saved => admit(saved, target, operation, pause))
    if (first.kind === 'saved') return look(target)
    if (first.kind !== 'ready') return first
    if (!await supported(target)) return { kind: 'unsupported' }
    const claim = locked(db, sessions, target.attempt, saved => {
      const ready = admit(saved, target, operation, pause)
      if (ready.kind !== 'ready') return ready
      db.prepare('INSERT INTO main.turn_operations VALUES (?, ?, ?, ?)').run(operation, target.attempt, target.turn, pause)
      move(db, target, pause === null ? { state: 'pausing', pause: operation, resume: null }
        : { state: 'resuming', pause, resume: operation })
      return ready
    })
    if (claim.kind === 'saved') return look(target)
    if (claim.kind !== 'ready') return claim
    const command = { target: structuredClone(target), operation, deadlineMs: claim.deadlineMs }
    // The reply is no evidence and a lost one is no failure. Only the lookup can tell.
    await ask(() => pause === null ? control!.interrupt(command) : control!.resume({ ...command, pause }))
    return look(target)
  }

  async function look(target: PauseTarget): Promise<PauseState> {
    const check = (saved: Saved | undefined) => may(target, 'status') ? locate(saved, target) : { kind: 'denied' } as const
    const before = locked(db, sessions, target.attempt, check)
    if ('kind' in before) return before
    if (before.state === 'running') return show(before)
    const operation = before.state === 'resuming' ? before.resume! : before.pause!
    const evidence = await ask(() => control?.observe(structuredClone(target), operation))
    const seen = evidence && same(copyTarget(evidence.target), target) && evidence.operation === operation ? evidence.state : undefined
    return locked(db, sessions, target.attempt, saved => {
      const row = check(saved)
      if ('kind' in row) return row
      // Someone else moved on, so this evidence changes nothing. Their pause still needs its confirmation from this read.
      if (row.state !== before.state || row.pause !== before.pause || row.resume !== before.resume)
        return row.state === 'paused' && (seen !== 'paused' || row.pause !== operation) ? { kind: 'uncertain' } : show(row)
      const state = settle(row.state, seen)
      if (state === 'uncertain') return { kind: state }
      if (state !== row.state) move(db, target, { ...row, state })
      return show({ ...row, state })
    })
  }

  async function find(attempt: string): Promise<FoundTurn> {
    const open = () => locked(db, sessions, attempt, (saved): FoundTurn | { kind: 'sent', sent: SentTurn } => {
      const sent = lastTurn(db, saved)
      if (!sent) return { kind: 'unsupported' }
      if (!may(sent, 'status')) return { kind: 'denied' }
      if (!saved!.turnOpen) return { kind: 'idle' }
      const row = journal(db, sent)
      // A counted turn without a record has not been sent yet, or its adapter is not tracked.
      if (row?.sent !== encode(sent)) return { kind: 'unsupported' }
      return row.accepted === null ? { kind: 'sent', sent } : { kind: 'accepted', target: { ...sent, accepted: row.accepted } }
    })
    const before = open()
    if (before.kind !== 'sent') return before
    if (!control?.accepted) return { kind: 'unsupported' }
    const { sent } = before, answer = await ask(() => control.accepted(structuredClone(sent)))
    const named = answer && copyTarget(answer)
    if (!named || encode(named) !== encode(sent)) return { kind: 'uncertain' }
    // The first saved identity stays. One that already names another turn of this attempt is refused by the table.
    locked(db, sessions, attempt, () => db.prepare(
      "UPDATE main.turn_controls SET accepted=? WHERE attempt=? AND turn=? AND sent=? AND accepted IS NULL")
      .run(named.accepted, attempt, sent.turn, encode(sent)))
    const after = open()
    return after.kind === 'sent' || (after.kind === 'accepted' && !same(after.target, named)) ? { kind: 'uncertain' } : after
  }

  async function guard(input: PauseTarget, ids: string[], run: (target: PauseTarget) => Promise<PauseState>) {
    try {
      const target = copyTarget(input)
      return target && ids.every(validAttemptKey) ? await run(target) : { kind: 'stale' } as const
    } catch {
      return { kind: 'uncertain' } as const
    }
  }

  return {
    /** Ask the receiver which turn of this attempt it has accepted and is still open. Every other call needs that exact target. */
    async find(attempt: string): Promise<FoundTurn> {
      try { return validAttemptKey(attempt) ? await find(attempt) : { kind: 'unsupported' } } catch { return { kind: 'uncertain' } }
    },
    /** Ask once to interrupt this turn. Only `paused` is an acknowledged pause. */
    pause: (target: PauseTarget, operation: string) => guard(target, [operation], it => submit(it, operation, null)),
    /** Continue the same turn after the named pause, under a new operation. It gains no time. */
    resume: (target: PauseTarget, pause: string, operation: string) =>
      guard(target, [pause, operation], it => submit(it, operation, pause)),
    /** Look up the actual state and save what the worker owner confirms. It never repeats an effect. */
    read: (target: PauseTarget) => guard(target, [], look),
  }
}
