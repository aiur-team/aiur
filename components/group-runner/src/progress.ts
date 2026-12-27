import { sameBinding } from './identity.ts'
import type { Binding, Store } from './session.ts'

type Estimate = { attempt: string, percent: number | null, step: string }
/** Reply to the most recent request delivered on this handle. */
export type Progress = Estimate & { request: string }
/** A voluntary update. Reuse the same key only to retry the same estimate. */
export type Milestone = Estimate & { key: string }
/** One source observation, ordered and timestamped by the local attempt owner. */
export type ProgressEvent = Estimate & {
  cursor: number, eventId: string, requestId?: string, observedMs: number
}

const named = (s: unknown) => typeof s === 'string' && s.trim().length > 0

/** @internal Validate and commit against the current handle in the same transaction. */
export function progressPort(store: Store, binding: Binding, handle: string,
  admit: () => number | string, requested: () => string | undefined) {
  const { attempt } = binding

  function save({ attempt: id, percent, step }: Estimate, key: string, requestId?: string) {
    if (id !== attempt || !named(key) || !named(step) ||
      (percent !== null && (!Number.isSafeInteger(percent) || percent < 0 || percent > 100))) return false
    const eventId = (requestId ? 'reply/' : 'milestone/') + key
    return store.transact(attempt, saved => {
      if (saved?.handle !== handle || saved.retired || !sameBinding(saved.binding, binding) ||
          (requestId && requested() !== requestId)) return { result: false }
      const observedMs = admit()
      if (typeof observedMs !== 'number' || !Number.isSafeInteger(observedMs) || observedMs < 0) return { result: false }
      const events = saved.progress ?? []
      const prior = events.find(event => event.eventId === eventId)
      if (prior) return { result: prior.step === step && prior.percent === percent }
      const event = { attempt, cursor: events.length + 1, eventId, ...(requestId && { requestId }), step, percent, observedMs }
      return { result: true, save: { ...saved, progress: [...events, event] } }
    })
  }

  return {
    report(reply: Progress) {
      const request = reply?.request
      return !!request && !('key' in reply) && save(reply, request, request)
    },
    milestone(update: Milestone) {
      return !!update && typeof update === 'object' && !('request' in update) &&
        !('requestId' in update) && save(update, update.key)
    },
    progress() {
      return store.transact(attempt, saved => {
        if (saved?.handle !== handle || saved.retired || !sameBinding(saved.binding, binding) ||
          typeof admit() !== 'number') return { result: undefined }
        const event = saved.progress?.at(-1)
        if (!event) return { result: undefined }
        const { requestId, eventId, percent, step, observedMs: atMs } = event
        const id = requestId ? { request: requestId } : { key: eventId.slice('milestone/'.length) }
        return { result: { attempt, ...id, percent, step, atMs } }
      })
    },
  }
}
