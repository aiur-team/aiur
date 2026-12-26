import { recordSignal, type Signal } from './signal.ts'
import { applyRecovery, type Monitor, type Recovery, type RecoveryState } from './recovery.ts'

/** Immutable identity and evidence for the opening or clearance of one episode. */
export type Notice = Readonly<{
  noticeKey: string, kind: 'opening' | 'recovery', incident: string, episode: string
  project: string, resource: string, code: string | null, evidenceRef: string
}>

/** The authorized destination's positive acknowledgement of this exact key. */
export type Receipt = { noticeKey: string, receipt: string }

type Intent = { notice: Notice, status: 'saved' | 'pending' | 'confirmed', receipt: string | null }

/** Persist notices for the lifetime of the corresponding incident history and event identities. */
export type NoticeState = RecoveryState & { notices: Map<string, Intent> }

/** Serialize decisions for all senders. Save every change atomically before returning and roll back on throw. */
export interface NoticeStore {
  /** Supply the current monitor grant for observations and restrict reads to the caller's authorized projects. */
  transact<T>(decide: (state: NoticeState, monitor: Monitor) => T): T
}

/** Bind one destination to each notice. Enforce current permission again at the actual send or lookup. */
export interface Delivery {
  /** Check locally when claiming and again after commit. No transport inside the transaction. */
  allowed(notice: Notice): boolean
  /** Send once using the notice key for receiver deduplication. A lost or uncertain reply returns null. */
  send(notice: Notice): Promise<Receipt | null>
  /** Read the original receipt without sending. Absence cannot establish non-delivery. */
  lookup?(notice: Notice): Promise<Receipt | null>
}

function view({ notice, status, receipt }: Intent) {
  const { incident, episode, noticeKey } = notice
  return { incident, episode, noticeKey, status, receipt }
}

function save(event: Signal | Recovery, state: NoticeState, monitor: Monitor) {
  const { project, resource, code, evidenceRef } = event
  if (event.kind === 'failure' && (monitor?.authorized !== true || monitor.project !== project ||
      monitor.resource !== resource || monitor.origin !== event.origin || monitor.topic !== event.topic ||
      monitor.streamGeneration !== event.streamGeneration)) return 'denied'
  const change = event.kind === 'failure' ? recordSignal(event, state) : applyRecovery(event, state, monitor)
  if (typeof change === 'string') return change
  const { incident, episode, noticeKey } = change
  if (noticeKey === null) return { ...change, noticeKey: null, status: 'noNotice' as const }
  if (state.notices.has(noticeKey)) throw Error('notice key already in use')
  const kind = event.kind === 'failure' ? 'opening' : 'recovery'
  const notice: Notice = { noticeKey, kind, incident, episode, project, resource, code, evidenceRef }
  const intent: Intent = { notice, status: 'saved', receipt: null }
  state.notices.set(noticeKey, intent)
  return view(intent)
}

function stored(state: NoticeState, key: string) {
  const intent = state.notices.get(key)
  if (!intent || intent.notice.noticeKey !== key) throw Error('notice changed or disappeared')
  return intent
}

async function deliver(key: string, store: NoticeStore, delivery: Delivery) {
  const action = store.transact(state => {
    const intent = stored(state, key)
    if (intent.status === 'confirmed') return view(intent)
    const notice = Object.freeze({ ...intent.notice })
    if (delivery.allowed(notice) !== true) return 'denied'
    const send = intent.status === 'saved'
    // A crash after this commit is indistinguishable from a lost reply.
    intent.status = 'pending'
    return { send, notice }
  })
  if (action === 'denied' || !('send' in action)) return action
  if (delivery.allowed(action.notice) !== true) {
    // Only the sender that has not yet called the destination can release this claim.
    if (action.send) store.transact(state => {
      const intent = stored(state, key)
      if (intent.status === 'pending') intent.status = 'saved'
    })
    return 'denied'
  }
  let receipt: string | null = null
  try {
    const reply = action.send ? await delivery.send(action.notice) : await delivery.lookup?.(action.notice)
    if (reply) {
      const { noticeKey, receipt: ref } = reply
      if (noticeKey === key && typeof ref === 'string' && ref.trim() && ref.isWellFormed()) receipt = ref
    }
  } catch {
    // A timeout or unavailable lookup leaves the durable intent pending.
  }
  return store.transact(state => {
    const intent = stored(state, key)
    if (receipt !== null && intent.status === 'pending') {
      intent.receipt = receipt
      intent.status = 'confirmed'
    }
    return view(intent)
  })
}

/**
 * Commit an observation and any new intent together. Omit delivery to save without sending.
 * Resume a saved notice by key. Pending notices permit receipt lookup only, even after restart.
 * A delivery denial leaves the committed intent available. Store failures propagate to the caller.
 */
export async function commitNotice(input: Signal | Recovery | { noticeKey: string }, store: NoticeStore, delivery?: Delivery) {
  const request = { ...input }
  const result = store.transact((state, monitor) => {
    if (!('noticeKey' in request)) return save(request, state, monitor)
    if ('kind' in request) return 'invalidSignal'
    return state.notices.has(request.noticeKey) ? view(stored(state, request.noticeKey)) : 'unknownNotice'
  })
  if (typeof result === 'string' || result.status === 'noNotice' || result.status === 'confirmed' || !delivery) return result
  return deliver(result.noticeKey, store, delivery)
}
