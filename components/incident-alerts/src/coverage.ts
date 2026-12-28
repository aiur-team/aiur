import { commitNotice, type Delivery, type NoticeState, type NoticeStore } from './notices.ts'
import type { Monitor, Recovery } from './recovery.ts'
import type { Signal } from './signal.ts'

type Event = Signal | Recovery
type Stream = Pick<Signal, 'project' | 'origin' | 'topic'>
type Position = { streamGeneration: string, sequence: number }
type Range = { from: number, through: number }
type Unplaced<T> = T extends unknown ? Omit<T, keyof Stream | keyof Position | 'eventId'> : never

/**
 * Delivery evidence, saved in the same transaction as the result it belongs to. Sequences count over all
 * resources of a stream, so the ranges are kept per stream and the refused positions per resource.
 */
export type CoverageState = NoticeState & {
  /** Separate ranges of applied positions per project, origin, topic and generation. */
  heard: Map<string, Range[]>
  /** Positions with disputed content, per resource. They stay a hole for that resource only. */
  refused: Map<string, number[]>
  /** The last position that a listener finished, per project, origin and topic. */
  checkpoints: Map<string, Position>
}

/** Serialize decisions, save all changes atomically and roll back on throw. The grant is the one of now. */
export interface CoverageStore {
  transact<T>(decide: (state: CoverageState, allowed: (project: string, resource: string) => boolean) => T): T
}

/** A retained stream. `event-journal` has this shape, with a reference for each event. */
export interface Journal {
  read(request: Stream & { after: Position | null, limit: number }):
    { events: readonly { eventId: string, ref: string }[], streamGeneration: string, through: number } |
    { gap: { streamGeneration: string, oldest: number } } | 'corrupt' | 'liveOnly'
}

const position = (value: number) => Number.isSafeInteger(value) && value > 0
const same = (a: Position | undefined, b: Position | null) => a?.streamGeneration === b?.streamGeneration && a?.sequence === b?.sequence

function including(ranges: readonly Range[], sequence: number) {
  const joined = { from: sequence, through: sequence }, rest: Range[] = []
  for (const range of ranges) {
    if (range.through < sequence - 1 || range.from > sequence + 1) { rest.push(range); continue }
    joined.from = Math.min(joined.from, range.from)
    joined.through = Math.max(joined.through, range.through)
  }
  return { joined, ranges: [...rest, joined] }
}

/** Supply the saved evidence as the monitor of one event, and save the new evidence with its result. */
function covered(event: Event, store: CoverageStore, done?: (state: CoverageState) => void): NoticeStore {
  const { project, resource, origin, topic, streamGeneration, sequence } = event
  const stream = JSON.stringify([project, origin, topic, streamGeneration]), own = JSON.stringify([stream, resource])
  let saved = false
  return { transact<T>(decide: (state: NoticeState, monitor: Monitor) => T) {
    const result = store.transact((state, allowed) => {
      // Later steps only follow the notice, which has its own permission check.
      const scope = { project, resource, origin, topic, streamGeneration }
      if (saved) return decide(state, { ...scope, authorized: false, from: 0, through: 0 })
      const { joined, ranges } = including(state.heard.get(stream) ?? [], position(sequence) ? sequence : 0)
      const holes = (state.refused.get(own) ?? []).filter(hole => hole !== sequence)
      const from = Math.max(joined.from, ...holes.filter(hole => hole < sequence).map(hole => hole + 1))
      const through = Math.min(joined.through, ...holes.filter(hole => hole > sequence).map(hole => hole - 1))
      const answer = decide(state, { ...scope, authorized: allowed(project, resource) === true, from, through })
      // Nothing was applied without access, and the next host with access must still get this event.
      if (answer === 'denied') return answer
      // An event that nobody can read could be about any resource, so it stays a hole for all of them.
      if (answer !== 'invalidSignal') {
        state.heard.set(stream, ranges)
        if (answer === 'conflict') holes.push(sequence)
        if (holes.length) state.refused.set(own, holes)
        else state.refused.delete(own)
      }
      done?.(state)
      return answer
    })
    saved = true
    return result
  } }
}

/**
 * Commit one observation in any order, with the range of positions that the owner really applied around it.
 * A hole, a refused event or a lost grant can only keep an episode open.
 */
export function commitObservation(event: Event, store: CoverageStore, delivery?: Delivery) {
  const copy = { ...event }
  return commitNotice(copy, covered(copy, store), delivery)
}

/**
 * Continue one retained stream after its saved checkpoint and stop at its end. Follow each stream on its own,
 * so a revoked project or a damaged stream holds nobody else. A host can stop anywhere and be replaced.
 * @param resolve - Read the evidence behind a reference. Return null for an event that is no incident. A throw stops here.
 * @returns Why the stream stopped. `gap` tells that retention dropped events in between, and nothing after it clears an older episode.
 */
export async function followStream(stream: Stream, journal: Journal, resolve: (ref: string) => Unplaced<Event> | null, store: CoverageStore,
  delivery?: Delivery, limit = 100): Promise<{ stopped: 'end' | 'denied' | 'unavailable' | 'corrupt' | 'liveOnly', gap: boolean }> {
  const { project, origin, topic } = stream, place = JSON.stringify([project, origin, topic])
  let gap = false
  // Another host can be ahead. Only the one that continues from the saved place moves it.
  const move = (from: Position | null, to: Position) => (state: CoverageState) => {
    if (same(state.checkpoints.get(place), from)) state.checkpoints.set(place, to)
  }
  for (;;) {
    let last = store.transact(state => state.checkpoints.get(place) ?? null), page
    try { page = journal.read({ project, origin, topic, after: last, limit }) } catch { return { stopped: 'unavailable', gap } }
    if (page === 'corrupt' || page === 'liveOnly') return { stopped: page, gap }
    if ('gap' in page) {
      const next = { streamGeneration: page.gap.streamGeneration, sequence: page.gap.oldest - 1 }
      if (same(next, last)) return { stopped: 'unavailable', gap }
      gap = true
      store.transact(move(last, next))
      continue
    }
    if (!page.events.length) return { stopped: 'end', gap }
    for (const { eventId, ref } of page.events) {
      const here: Position = { streamGeneration: page.streamGeneration, sequence: (last?.sequence ?? 0) + 1 }, advance = move(last, here)
      let fact, applied = false
      const done = (state: CoverageState) => { applied = true; advance(state) }
      try { fact = resolve(ref) } catch { return { stopped: 'unavailable', gap } }
      if (fact) {
        const event = { ...fact, project, origin, topic, ...here, eventId } as Event
        await commitNotice(event, covered(event, store, done), delivery)
        // A page that may not be sent is saved and waits. An event that may not be applied is not done.
        if (!applied) return { stopped: 'denied', gap }
      } else {
        store.transact(state => {
          const key = JSON.stringify([project, origin, topic, here.streamGeneration])
          state.heard.set(key, including(state.heard.get(key) ?? [], here.sequence).ranges)
          done(state)
        })
      }
      last = here
    }
  }
}
