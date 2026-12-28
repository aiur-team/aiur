import { isDeepStrictEqual } from 'node:util'
import { previewAccess, type AccessHost } from '../src/access.ts'

type Route = NonNullable<ReturnType<typeof previewAccess>['route']>

/**
 * View the slot with the port and expiry of a saved private link, to review and apply its removal.
 * Every inspection first checks the untouched live reading. It throws when that no longer asks for exactly the reviewed repair, so nothing is edited.
 * @param intendedRoute - The new route that the owner reviewed. Only its port and expiry may differ from the saved one.
 */
export function savedSlot(host: AccessHost, savedRoute: Route, intendedRoute: Route): AccessHost {
  // The caller can edit its own objects while an approval is pending.
  const saved = structuredClone(savedRoute), intended = structuredClone(intendedRoute)
  const port = Number(new URL(saved.target).port || 80)
  const sameService = saved.edge === 'serve' && isDeepStrictEqual({ ...intended, target: saved.target, expiresAtMs: saved.expiresAtMs }, saved)
  return {
    change: step => host.change(step),
    inspect(edge) {
      const live = host.inspect(edge)
      // An empty slot is the readback after the removal.
      if (live.mapping === null) return live
      const { route, gaps } = previewAccess(edge, { inspect: () => live, change() {} })
      if (!sameService || !isDeepStrictEqual(route, intended) || gaps.join() !== 'occupied slot') throw Error('the reviewed repair changed')
      return { ...live, port, expiresAtMs: saved.expiresAtMs }
    },
  }
}
