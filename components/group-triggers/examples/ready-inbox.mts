// The installed ready inbox on the SQLite file of feedback-inbox.mts, with one ledger for reviews and repairs.
import { observe, type Observation } from '../../repository-mirror/observe.ts'
import * as inbox from '../ready-inbox.ts'
import type { Inbox } from './feedback-inbox.mts'

export { reconcileReady } from '../ready-inbox.ts'

/** A file that only had findings needs an empty `ready` once. */
export type ReadyInbox = Inbox & inbox.ReadyInbox<Observation>

/** The booking of this example keeps no signal, so `admit` needs only the order and the check. */
export type ReadyHost<S extends ReadyInbox> = Omit<inbox.ReadyHost<S>, 'admit'> & {
  admit(order: Parameters<inbox.ReadyHost<S>['admit']>[0], recheck: (state: S) => boolean): ReturnType<inbox.ReadyHost<S>['admit']>
}

/** Repository Mirror compares a repeated event with the saved one. */
export function receiveReady(store: inbox.ReadyStore<ReadyInbox>, id: string, input: Observation) {
  return inbox.receiveReady(store, id, input, (input, known) => {
    const seen = observe(input, () => known)
    return typeof seen !== 'string' && seen.action === 'duplicate'
  })
}
