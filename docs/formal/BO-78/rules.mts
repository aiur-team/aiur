export type Child = {
  allowed: boolean
  complete: boolean
  budget: boolean
  ticket: 'Open' | 'Active' | 'Done'
  attempt: 'none' | 'running' | 'no answer' | 'finished'
  // Who paused it. This stays apart from the question that blocks it.
  paused: null | 'user' | 'another agent'
  blocked: boolean
  claim: 'free' | 'mine' | 'other'
  question: 'none' | 'anyone' | 'human only' | 'replaced'
}

/** One next step, and every hold that is still there. */
export type Advice = { next: 'delegate' | 'inspect' | 'refer' | 'stop'; target: string; holds: string[] } | 'unknown' | 'denied'

const nextStep = (child: Child): { next: 'delegate' | 'inspect' | 'refer' | 'stop'; target: string } => {
  if (child.attempt === 'running' || child.attempt === 'no answer') return { next: 'inspect', target: 'attempt' }
  if (child.ticket === 'Done' || child.attempt === 'finished') return { next: 'stop', target: 'result' }
  if (child.question === 'replaced') return { next: 'inspect', target: 'question' }
  if (child.question !== 'none') return { next: 'refer', target: child.question === 'human only' ? 'person' : 'question' }
  if (child.blocked) return { next: 'refer', target: 'block' }
  if (child.paused) return { next: 'refer', target: 'pause' }
  if (child.claim === 'other') return { next: 'inspect', target: 'claim' }
  return child.budget ? { next: 'delegate', target: 'child' } : { next: 'refer', target: 'budget' }
}

/** Suggests the next step for one child task, and names every hold with its owner. */
export function advise(child: Child): Advice {
  if (!child.allowed) return 'denied'
  if (!child.complete) return 'unknown'
  const holds = [...(child.blocked ? ['block'] : []), ...(child.paused ? ['pause by ' + child.paused] : [])]
  return { ...nextStep(child), holds }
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
}

export type Responder = 'user' | 'coordinator'

/** What a responder hears. Every reason for a refusal is a different one. */
export type Reply = 'won' | 'already yours' | 'lost' | 'old question' | 'for a person' | 'denied'

export type Event =
  | { type: 'delegate'; key: Key; reply: 'kept' | 'lost' }
  | { type: 'listener starts' | 'worker finishes'; key: Key }
  | {
      type: 'question replaced' | 'question replaced, for a person' | 'resume' | 'clear block' | 'close'
    }
  | { type: 'reopen'; right: Right }
  // `to` is the revision that the responder read, maybe long ago.
  | { type: 'answer'; by: Responder; to: 1 | 2 }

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
  heard: { X: false, Y: false }
}

/** What a returning coordinator finds. The answer to the question needs the full right. */
export const recover = ({
  open,
  right,
  attempts,
  answer
}: World): 'denied' | { attempts: World['attempts']; answer: World['answer'] | 'not shown' } =>
  open && right !== 'none' ? { attempts, answer: right === 'full' ? answer : 'not shown' } : 'denied'

/** What the coordinator may do, judged by the records of the owners. */
export const rules = {
  mayDelegate: ({ open, right, attempts, paused, blocked }: World, key: Key) =>
    open && right === 'full' && attempts[key] === null && !paused && !blocked,
  respond: ({ open, right, revision, human, answer }: World, by: Responder, to: number): Reply => {
    // Without the right nothing is said, not even whether there is an answer.
    if (by === 'coordinator' && !(open && right === 'full')) return 'denied'
    if (to !== revision) return 'old question'
    if (by === 'coordinator' && human) return 'for a person'
    if (answer === null) return 'won'
    return answer === by ? 'already yours' : 'lost'
  },
  mayResume: ({ open, right }: World) => open && right === 'full',
  resumed: { paused: false } as Partial<World>,
  mayClear: ({ answer }: World) => answer !== null,
  reopened: (world: World) => world,
  recover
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
    case 'answer':
      return allow.respond(world, event.by, event.to) === 'won' ? { ...world, answer: event.by } : world
    // The newer question can ask for something that only a person may decide.
    case 'question replaced':
    case 'question replaced, for a person':
      return world.revision === 1 && world.blocked
        ? { ...world, revision: 2, human: event.type !== 'question replaced', answer: null }
        : world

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
