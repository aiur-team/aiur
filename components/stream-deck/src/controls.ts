import { resolvePress, type Binding, type Target } from './binding.ts'

/** Increasing id on one physical key within a connection, retained across replays. */
export type Press = Readonly<{ id: number, shown: Binding }>
type Intent = Extract<ReturnType<typeof resolvePress>, { intent: string }>
type Receipt = { press: Press, authorized: boolean, outcome: 'confirmed' | 'refused' | 'pending' }
type Feedback = 'ready' | 'confirmed' | 'unavailable' | 'review'
type Key = { shown: Binding, held?: number, feedback: Feedback }

/** The host resolves the installed operation and checks its policy on each release. */
export type Sidecar = {
  current(shown: Binding): Target | null
  /** Bind an operation key to this press. Recheck actor, target, permission and expected revision at execution. */
  send(press: Press, intent: Intent): void | Promise<void>
  /** Query the owner with current read authority. The receipt must identify the original press. */
  readBack(press: Press): Receipt | null | Promise<Receipt | null>
}

function sameDecision(a: Binding, b: Binding) {
  return a.actor === b.actor && a.instance === b.instance && a.project === b.project &&
    a.owner === b.owner && a.operation === b.operation && a.major === b.major && a.effect === b.effect
}

function same(a: Binding, b: Binding) {
  return a.key === b.key && a.frame === b.frame && a.generation === b.generation &&
    a.revision === b.revision && sameDecision(a, b)
}

/**
 * Keep one panel across connections. Feed confirmed redraws and original press IDs from the sidecar.
 * Read status after each event. Refresh pending keys through the owner, never by sending again.
 */
export function connectControls(sidecar: Sidecar) {
  const keys = new Map<number, Key>()
  const last = new Map<number, number>()
  const pending = new Set<Press>()
  let generation = 0
  let connected = false

  function unresolved(shown: Binding) {
    for (const sent of pending) if (sameDecision(shown, sent.shown)) return sent
  }

  function disconnect(id: number) {
    if (id !== generation) return
    connected = false
    keys.clear()
    last.clear()
  }

  return {
    disconnect,
    /** Keep generations unique across restarts or include a unique frame in every owner operation key. */
    reconnect(id: number) {
      if (!Number.isSafeInteger(id) || id <= generation) return
      disconnect(generation)
      generation = id
      connected = true
    },
    paint(shown: Binding) {
      if (connected && shown.generation === generation) {
        keys.set(shown.key, { shown: Object.freeze({ ...shown }), feedback: 'ready' })
      }
    },
    remove(shown: Binding) {
      const key = keys.get(shown.key)
      if (key && same(shown, key.shown)) keys.delete(shown.key)
    },
    down({ id, shown }: Press) {
      const key = keys.get(shown.key)
      if (!key || !same(shown, key.shown) || !Number.isSafeInteger(id) || id <= (last.get(shown.key) ?? 0)) return
      last.set(shown.key, id)
      if (!key.held && !unresolved(shown)) key.held = id
    },
    async release({ id, shown }: Press) {
      const key = keys.get(shown.key)
      if (!key?.held || !same(shown, key.shown) || key.held !== id) return 'stale'
      delete key.held
      let current
      try { current = sidecar.current(key.shown) } catch { current = null }
      if (keys.get(shown.key) !== key || unresolved(key.shown)) return 'stale'
      const result = resolvePress(key.shown, key.shown, current)
      if (typeof result === 'string') {
        key.feedback = 'unavailable'
        return result
      }
      if ('reviewRequired' in result) {
        key.feedback = 'review'
        return result
      }
      const press = Object.freeze({ id, shown: key.shown })
      // Consume other held copies before a fast receipt can make them eligible again.
      for (const other of keys.values()) if (sameDecision(other.shown, key.shown)) delete other.held
      pending.add(press)
      try { await sidecar.send(press, result) } catch { /* The owner may have committed. */ }
      return keys.get(key.shown.key) === key && pending.has(press) ? 'pending' : 'stale'
    },
    async refresh(index: number) {
      const key = keys.get(index)
      const sent = key && unresolved(key.shown)
      if (!sent) return
      let receipt
      try { receipt = await sidecar.readBack(sent) } catch { return }
      if (receipt?.authorized !== true || !receipt.press?.shown || receipt.press.id !== sent.id ||
          !same(receipt.press.shown, sent.shown) || !['confirmed', 'refused'].includes(receipt.outcome)) return
      if (!pending.delete(sent)) return
      const original = keys.get(sent.shown.key)
      if (original && same(original.shown, sent.shown)) {
        original.feedback = receipt.outcome === 'confirmed' ? 'confirmed' : 'unavailable'
      }
    },
    status(index: number) {
      const key = keys.get(index)
      if (!key) return 'blank'
      return unresolved(key.shown) ? 'pending' : key.feedback
    },
  }
}
