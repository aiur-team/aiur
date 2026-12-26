export type Stage = 'queued' | 'retry' | 'delivered' | 'unregistered' | 'rejected' | 'error'

export type Row = { stage: Stage; sentAt: number }

export type Status = {
  admission: 'accepted' | 'unknown'
  provider: 'accepted' | 'gone' | 'failed' | 'unknown'
  hint?: 'retryable'
}

/** The answer when nothing can be shown. */
export const nothing: Status = { admission: 'unknown', provider: 'unknown' },
  day = 86_400

/** What each stored stage says about the provider. */
export const provider = {
  queued: 'unknown',
  retry: 'unknown',
  delivered: 'accepted',
  unregistered: 'gone',
  rejected: 'failed',
  error: 'unknown'
} as const satisfies Record<Stage, Status['provider']>

/** Reads one receipt for one sender and device. */
export function inspect(registered: boolean, now: number, look: () => Row | null | 'broken'): Status | 'denied' | 'unavailable' {
  if (!registered) return 'denied'
  const row = look()
  if (row === 'broken') return 'unavailable'
  // A receipt from the future means that a clock moved. Its age is unknown.
  if (row === null || now < row.sentAt || now - row.sentAt >= day) return nothing
  return { admission: 'accepted', provider: provider[row.stage], ...(row.stage === 'retry' && { hint: 'retryable' as const }) }
}

/** One alert for device A. Device B uses the same key for its own alert. */
export type World = {
  registered: boolean
  old: boolean
  intent: boolean // saved by the sender
  inFlight: number // copies of the submission that have not reached the relay
  row: Stage | null
  other: Stage // what the relay stores for A and for B
  calls: number
  truth: 'none' | 'accepted' | 'rejected'
}

export type Event =
  | 'submit'
  | 'submit, reply lost'
  | 'two submit at once'
  | 'a copy arrives'
  | 'accepts'
  | 'accepts, not recorded'
  | 'rejects'
  | 'connection breaks'
  | 'a day passes'
  | 'row removed'
  | 'registration ends'

/** Nothing has been submitted yet. */
export const start: World = {
  registered: true,
  old: false,
  intent: false,
  inFlight: 0,
  row: null,
  other: 'delivered',
  calls: 0,
  truth: 'none'
}

/** The decisions of the sender and the relay. */
export const rules = {
  // The sender looks at its own record, never at a missing receipt.
  maySubmit: (world: World) => !world.intent,
  // The relay reserves in one step. After a day the row may be gone, so an old copy is refused.
  reserve: (world: World) => world.registered && world.row === null && !world.old,
  look: (world: World): Row | null | 'broken' => world.row && { stage: world.row, sentAt: world.old ? 0 : day },
  inspect
}

export type Rules = typeof rules

/** Applies one event to the world, with the rules under test. */
export function step(world: World, event: Event, allow: Rules = rules): World {
  const arrive = (now: World): World => (allow.reserve(now) ? { ...now, row: 'queued', calls: now.calls + 1 } : now)
  const open = world.row === 'queued' && world.truth === 'none' && world.calls === 1
  switch (event) {
    case 'submit':
    case 'submit, reply lost':
      return allow.maySubmit(world) ? arrive({ ...world, intent: true }) : world
    // Both processes read the same saved intent before either copy arrives.
    case 'two submit at once':
      return allow.maySubmit(world) ? { ...world, intent: true, inFlight: 2 } : world
    case 'a copy arrives':
      return world.inFlight ? arrive({ ...world, inFlight: world.inFlight - 1 }) : world
    case 'accepts':
      return open ? { ...world, row: 'delivered', truth: 'accepted' } : world
    case 'accepts, not recorded':
      return open ? { ...world, truth: 'accepted' } : world
    case 'rejects':
      return open ? { ...world, row: 'rejected', truth: 'rejected' } : world
    // Nobody knows whether the provider took it.
    case 'connection breaks':
      return open ? { ...world, row: 'error' } : world
    case 'a day passes':
      return world.intent ? { ...world, old: true } : world
    case 'row removed':
      return world.old ? { ...world, row: null } : world
    case 'registration ends':
      return { ...world, registered: false }
  }
}
