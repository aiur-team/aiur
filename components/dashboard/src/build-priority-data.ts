import type { PriorityRow } from '../../build-activity-board/src/priority.ts'
/** @internal Reuse the authorized Build Activity row on both sides of the host boundary. */
export type { PriorityRow }

/** @internal */
export type QueueRead<S> = { stamp: S, editable: boolean, rows: readonly PriorityRow[] }

/** @internal Zero-based destination in the complete reviewed queue. */
export type Move<S> = { stamp: S, id: string, generation: string, group?: true, to: number, key: string }

/** @internal */
export type Outcome = { key: string, revision: string } | 'conflict' | 'denied' | 'unavailable' | 'invalid'
