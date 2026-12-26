export type Child = {
  allowed: boolean
  complete: boolean
  budget: boolean
  ticket: 'Open' | 'Active' | 'Done'
  attempt: 'none' | 'running' | 'no answer' | 'finished'
  paused: boolean
  blocked: boolean
  claim: 'free' | 'mine' | 'other'
  question: 'none' | 'anyone' | 'human only' | 'replaced'
}

export type Advice = { next: 'delegate' | 'inspect' | 'refer' | 'stop'; target: string } | 'unknown' | 'denied'

/** Suggests the next step for one child task. */
export function advise(child: Child): Advice {
  if (!child.allowed) return 'denied'
  if (!child.complete) return 'unknown'
  if (child.attempt === 'running' || child.attempt === 'no answer') return { next: 'inspect', target: 'attempt' }
  if (child.ticket === 'Done' || child.attempt === 'finished') return { next: 'stop', target: 'result' }
  if (child.question === 'replaced') return { next: 'inspect', target: 'question' }
  if (child.question !== 'none') return { next: 'refer', target: child.question === 'human only' ? 'person' : 'question' }
  if (child.blocked || child.paused) return { next: 'refer', target: child.blocked ? 'owner of the block' : 'owner of the pause' }
  if (child.claim === 'other') return { next: 'inspect', target: 'claim' }
  return child.budget ? { next: 'delegate', target: 'child' } : { next: 'refer', target: 'budget' }
}

export type Key = 'X' | 'Y'

export type Attempt = null | 'running' | 'finished'

export type Right = 'full' | 'read' | 'none'

export type World = {
  // What the owners record.
  attempts: Readonly<Record<Key, Attempt>>
  paused: boolean
  blocked: boolean
  revision: 1 | 2
  human: boolean
  answer: null | 'user' | 'coordinator'
  // The coordinator: its session, its right, and what it still remembers.
  open: boolean
  right: Right
  heard: Readonly<Record<Key, boolean>>
  seen: 1 | 2
}

export type Event =
  | { type: 'delegate'; key: Key; reply: 'kept' | 'lost' }
  | { type: 'listener starts' | 'worker finishes'; key: Key }
  | {
      type:
        | 'coordinator answers'
        | 'user answers'
        | 'question replaced'
        | 'question replaced, for a person'
        | 'reads the question'
        | 'resume'
        | 'clear block'
        | 'close'
    }
  | { type: 'reopen'; right: Right }

/** Two free children behind a pause and a block. */
export const start: World = {
  attempts: { X: null, Y: null },
  paused: true,
  blocked: true,
  revision: 1,
  human: false,
  answer: null,
  open: true,
  right: 'full',
  heard: { X: false, Y: false },
  seen: 1
}

/** What the coordinator may do, judged by the records of the owners. */
export const rules = {
  mayDelegate: ({ open, right, attempts, paused, blocked }: World, key: Key) =>
    open && right === 'full' && attempts[key] === null && !paused && !blocked,
  mayAnswer: ({ open, right, human, answer, revision, seen }: World) =>
    open && right === 'full' && !human && answer === null && seen === revision,
  mayResume: ({ open, right }: World) => open && right === 'full',
  resumed: { paused: false } as Partial<World>,
  mayClear: ({ answer }: World) => answer !== null,
  reopened: (world: World) => world
}

export type Rules = typeof rules

/** Applies one event to the world, with the rules under test. */
export function step(world: World, event: Event, allow: Rules = rules): World {
  const { attempts } = world
  switch (event.type) {
    case 'delegate':
      if (!allow.mayDelegate(world, event.key)) return world
      return {
        ...world,
        attempts: { ...attempts, [event.key]: 'running' },
        heard: { ...world.heard, [event.key]: event.reply === 'kept' }
      }
    case 'listener starts':
      return attempts[event.key] === null && !world.paused && !world.blocked
        ? { ...world, attempts: { ...attempts, [event.key]: 'running' } }
        : world
    case 'worker finishes':
      return attempts[event.key] === 'running' ? { ...world, attempts: { ...attempts, [event.key]: 'finished' } } : world
    case 'coordinator answers':
      return allow.mayAnswer(world) ? { ...world, answer: 'coordinator' } : world
    case 'user answers':
      return world.answer === null ? { ...world, answer: 'user' } : world
    // The newer question can ask for something that only a person may decide.
    case 'question replaced':
    case 'question replaced, for a person':
      return world.revision === 1 && world.blocked
        ? { ...world, revision: 2, human: event.type !== 'question replaced', answer: null }
        : world
    case 'reads the question':
      return world.open && world.right !== 'none' ? { ...world, seen: world.revision } : world
    case 'resume':
      return allow.mayResume(world) ? { ...world, ...allow.resumed } : world
    case 'clear block':
      return allow.mayClear(world) ? { ...world, blocked: false } : world
    case 'close':
      return { ...world, open: false, heard: { X: false, Y: false } }
    case 'reopen':
      return world.open ? world : allow.reopened({ ...world, open: true, right: event.right })
  }
}

/**
 * What a returning coordinator finds in the records of the owners. What a returning coordinator finds in the records of the owners.
 */
export const recover = ({ open, right, attempts }: World) => (open && right !== 'none' ? attempts : 'denied')
