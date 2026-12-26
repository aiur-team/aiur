export type Row = { repository: string; ticket: number }

/** Finds one ticket by its full name. */
export function find(rows: readonly Row[], wanted: string): number | 'not found' | 'listed twice' {
  const found = rows.flatMap(({ repository, ticket }, index) => (`${repository}/${ticket}` === wanted ? [index] : []))
  return found.length === 1 ? found[0] : found.length ? 'listed twice' : 'not found'
}

export type File = { access: boolean; there: boolean; readable: boolean }

/** Opens the file first, then chooses a viewer. */
export function open(
  { access, there, readable }: File,
  viewer: 'less' | 'built in' | 'none'
): 'less' | 'built in' | 'denied' | 'missing source' | 'no viewer' {
  if (!access) return 'denied'
  if (!there || !readable) return 'missing source'
  return viewer === 'none' ? 'no viewer' : viewer
}

export type Target = { host: string; account: string; project: string; session: string; pane: number; worker: number }

export type Pane = Target & { state: 'awake' | 'asleep' | 'gone'; mode: 'read-only' | 'writable' | 'wakes the worker' }

/** Every part that has to match. */
export const parts = ['host', 'account', 'project', 'session', 'pane', 'worker'] as const

/** Decides whether one live pane may be shown. */
export function attach(target: Target, panes: readonly Pane[]): 'show' | 'ambiguous' | 'unsupported' | 'stay' {
  const found = panes.filter(pane => parts.every(part => pane[part] === target[part]))
  if (found.length > 1) return 'ambiguous'
  if (found.length === 0 || found[0].state !== 'awake') return 'stay'
  return found[0].mode === 'read-only' ? 'show' : 'unsupported'
}

/** The pane of the examples. */
export const target: Target = { host: 'h', account: 'A', project: 'p', session: 's', pane: 1, worker: 1 }

export type World = {
  view: 'saved' | 'live'
  mark: string
  worker: 1 | 2
  state: Pane['state']
  mode: Pane['mode']
  account: 'A' | 'B'
  intent: boolean
  sent: number
  accepted: boolean
  told: boolean
  // What the viewer did to a worker. It has to stay zero.
  touched: number
}

export type Event =
  | 'look'
  | 'leave'
  | 'connection drops'
  | 'worker sleeps'
  | 'worker is replaced'
  | 'worker ends'
  | 'only writable views'
  | 'only waking views'
  | 'command'
  | 'command, reply lost'
  | 'look up'
  | 'other account'

/** A reader in the saved plan, beside one awake worker. */
export const start: World = {
  view: 'saved',
  mark: 'repo-a/42',
  worker: 1,
  state: 'awake',
  mode: 'read-only',
  account: 'A',
  intent: false,
  sent: 0,
  accepted: false,
  told: false,
  touched: 0
}

/** The decisions of the viewer. */
export const rules = {
  attach,
  leave: (world: World): World => ({ ...world, view: 'saved' }),
  maySend: ({ intent, account }: World) => !intent && account === 'A',
  mayLookUp: ({ intent, account }: World) => intent && account === 'A'
}

export type Rules = typeof rules

/** Applies one event to the world, with the rules under test. */
export function step(world: World, event: Event, allow: Rules = rules): World {
  switch (event) {
    case 'look': {
      const { worker, state, mode, account } = world,
        pane: Pane = { ...target, worker, state, mode }
      if (allow.attach({ ...target, account }, state === 'gone' ? [] : [pane]) !== 'show') return world
      // A view that can write or wake is a change, and so is a view of a sleeper.
      return { ...world, view: 'live', touched: world.touched + Number(mode !== 'read-only' || state !== 'awake') }
    }
    case 'leave':
      return world.view === 'live' ? allow.leave(world) : world
    case 'connection drops':
      return { ...world, view: 'saved' }
    case 'worker sleeps':
      return world.state === 'awake' ? { ...world, state: 'asleep' } : world
    case 'worker is replaced':
      return world.worker === 1 ? { ...world, worker: 2, state: 'awake', view: 'saved' } : world
    case 'worker ends':
      return { ...world, state: 'gone', view: 'saved' }
    case 'only writable views':
      return { ...world, mode: 'writable', view: 'saved' }
    case 'only waking views':
      return { ...world, mode: 'wakes the worker', view: 'saved' }
    case 'command':
    case 'command, reply lost':
      return allow.maySend(world)
        ? { ...world, intent: true, sent: world.sent + 1, accepted: true, told: event === 'command' }
        : world
    case 'look up':
      return allow.mayLookUp(world) ? { ...world, told: world.accepted } : world
    case 'other account':
      return { ...world, account: 'B', view: 'saved', told: false }
  }
}

/** A pane that may be shown. */
export const pane: Pane = { ...target, state: 'awake', mode: 'read-only' }
