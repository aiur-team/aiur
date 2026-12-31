// Host reading of BO-57's procedure for this two-route fixture. No change requests or rollout calls.
import { isDeepStrictEqual as same } from 'node:util'

export const requiredStates = [4, 5, 5, 6].map(x => ({ x, pressed: false }))

function readController(intent, snapshot) {
  if (!snapshot?.complete || !snapshot.pages?.length || !snapshot.routesComplete) return 'incomplete history'
  if (!snapshot.authorized) return 'no current decision'
  const rows = snapshot.pages.flat().filter(r => r.project === intent.project &&
    r.environment === intent.environment && r.host === intent.host && r.instance === intent.instance && r.key === intent.key)
  if (rows.length !== 1) return rows.length ? 'ambiguous operation' : 'missing operation'
  const row = rows[0]
  if (intent.id && intent.id !== row.id) return 'different operation'
  if (!row.id || !row.current || !row.healthy || !row.complete) return 'status incomplete'
  if (!same(row.target, intent.target) || !same(row.prior, intent.prior)) return 'different controller build'
  if (!same(snapshot.routes, intent.routes)) return 'different exposure'
  return row
}

export function assess(intent, start, end, probe) {
  const before = readController(intent, start)
  if (typeof before === 'string') return before
  const after = readController(intent, end)
  if (typeof after === 'string') return after
  if (!same(before, after) || start.serial !== end.serial ||
      start.shared !== end.shared || end.serial !== end.through || !end.continuous) return 'changed or missing history'
  if (!probe || probe.status !== 200 || !probe.receipt) return 'no player read'
  if (!(start.at <= probe.began && probe.began <= probe.ended && probe.ended <= end.at)) return 'outside interval'
  const row = probe.receipt
  if (!probe.id || row.id !== probe.id || row.path !== intent.routes[0].path ||
      row.instance !== intent.instance) return 'different route or instance'
  if (row.source !== intent.target.source || row.digest !== intent.target.digest) return 'different build'
  if (!same(row.states, requiredStates)) return 'wrong behavior'
  return 'matched locally'
}
