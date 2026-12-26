/** An immutable event reference scoped by project, origin and topic. */
export type Fact = {
  readonly project: string, readonly origin: string, readonly topic: string
  readonly eventId: string, readonly digest: string, readonly ref: string
}
/** The exact topic, project and origin a listener may receive. */
export type Filter = Pick<Fact, 'project' | 'origin' | 'topic'>
/** Handle a fact synchronously so the publisher can count listener failures. */
export type Listener = (fact: Fact) => undefined
/** Position of an appended event or the original position of a replay. */
export type Stored = { streamGeneration: string, sequence: number, duplicate: boolean }

/** Listener registrations and the optional journal that records each fact before delivery. */
export type Stream = {
  bindings: Set<{ filter: Filter, listener: Listener }>
  /** Commit the fact before returning. Omit this port for a live-only stream. */
  append?: (fact: Fact) => Stored | 'conflict' | 'unavailable'
}

function named<K extends keyof Fact>(from: Pick<Fact, K>, ...keys: K[]) {
  const copy = {} as Pick<Fact, K>
  for (const key of keys) {
    const value = from[key]
    if (typeof value !== 'string' || !value.trim()) throw new TypeError('missing ' + key)
    copy[key] = value
  }
  return Object.freeze(copy)
}

/**
 * Register one caller-authorized watch and return a function that retires only this binding.
 * The exact project, origin and topic filter carries no access grant.
 */
export function subscribe(stream: Stream, filter: Filter, listener: Listener) {
  const binding = { filter: named(filter, 'project', 'origin', 'topic'), listener }
  stream.bindings.add(binding)
  return () => { stream.bindings.delete(binding) }
}

/**
 * Notify matching live listeners and count failures without returning listener errors.
 * Retained facts must commit first. Duplicates skip delivery, and live-only facts have no sequence.
 */
export function publish(stream: Stream, input: Fact & { retain: boolean }) {
  // Read each value once, so the checked value is the one used.
  const fact = named(input, 'project', 'origin', 'topic', 'eventId', 'digest', 'ref'), { retain } = input
  if (typeof retain !== 'boolean') throw new TypeError('missing retain')

  // A live callback keeps no history, so it cannot say whether this is a repeat.
  let position: Stored | { streamGeneration: null, sequence: null, duplicate: null } =
    { streamGeneration: null, sequence: null, duplicate: null }
  if (retain) {
    // Never deliver a fact live when the publisher asked to keep it.
    const stored = stream.append ? stream.append(fact) : 'unavailable'
    if (stored === 'conflict' || stored === 'unavailable') return stored
    position = stored
  }

  // Count failures only. A listener's error can carry private data.
  let failed = 0
  if (!position.duplicate) {
    for (const binding of [...stream.bindings]) {
      const { project, origin, topic } = binding.filter
      if (project !== fact.project || origin !== fact.origin || topic !== fact.topic) continue
      // An earlier listener may have retired this one.
      if (!stream.bindings.has(binding)) continue
      try { binding.listener(fact) } catch { failed++ }
    }
  }
  return { ...position, failed }
}
