export type Reading = {
  provider: string, account: string | undefined, login: string, window: string
  // Who read it. Two hosts can use the same login name for two accounts.
  host: string
  // null: the meter answered, but without this value.
  used: number | null, resetMs: number | null
  observedMs: number, rank: number, revision: number
}
export type Freshness = 'fresh' | 'partial' | 'stale' | 'conflict' | 'missing'
export type Window = { window: string, used: number | null, resetMs: number | null, observedMs: number | null, freshness: Freshness }
export type Pool = { provider: string, account: string | undefined, logins: string[], windows: Window[], left: number | null }
export type Weaker = 'the last report wins' | 'the better report wins' |
  'ignore the rank' | 'ignore the revision' | 'an older period may win' | 'ignore the age' | 'ignore the reset' | 'a reset is a refill' |
  'unknown use is zero' | 'unknown reset is fine' | 'skip a missing window' | 'average the windows' | 'each login is a pool' |
  'providers share accounts' | 'an empty account is an account' | 'every window ever seen counts' | 'equal login names are one account' | 'zero use is no reading' | 'an old conflict is settled' | 'an unknown account has an amount'

/** One pool for each account, with every window and the points that are proven free now. */
export function decide(given: readonly Reading[], required: readonly string[], nowMs: number, maxAgeMs: number, weaker?: Weaker): Pool[] | 'invalid' {
  // A number that is absent or impossible is unknown. Then the amount is unknown too.
  const real = (value: number | null | undefined) => typeof value === 'number' && Number.isFinite(value)
  const readings = given.map(row => ({ ...row, account: weaker === 'an empty account is an account' ? row.account : row.account || undefined,
    used: real(row.used) && row.used! >= 0 && !(row.used === 0 && weaker === 'zero use is no reading') ? row.used : null, resetMs: real(row.resetMs) ? row.resetMs : null }))
  if (readings.some(row => ![row.provider, row.login, row.window, row.host].every(text => typeof text === 'string' && text))) return 'invalid'
  if (!readings.every(({ observedMs, rank, revision }) => [observedMs, rank, revision, nowMs, maxAgeMs].every(real)) || !required.length) return 'invalid'
  // A login without a stable account is a pool of its own at each host, and nobody may add it to another one.
  const name = ({ provider, account, login, host }: Reading) => JSON.stringify([weaker === 'providers share accounts' ? '' : provider,
    ...(account === undefined || weaker === 'each login is a pool' ? ['login', login, weaker === 'equal login names are one account' ? '' : host] : ['account', account])])
  function read(window: string, all: readonly Reading[]): Window {
    const nothing: Window = { window, used: null, resetMs: null, observedMs: null, freshness: 'missing' }
    if (!all.length) return nothing
    const top = (rows: readonly Reading[], value: (row: Reading) => number) => rows.filter(row => value(row) === Math.max(...rows.map(value)))
    const dated = all.filter(({ resetMs }) => resetMs !== null)
    let best = weaker === 'an older period may win' ? dated : top(dated, ({ resetMs }) => resetMs!)
    if (weaker !== 'ignore the rank') best = top(best, ({ rank }) => rank)
    if (weaker !== 'ignore the revision') best = top(best, ({ revision }) => revision)
    if (weaker === 'the last report wins') best = best.slice(-1)
    const seen = Math.max(...best.map(({ observedMs }) => observedMs))
    // Without its reset nobody knows which period a later reading belongs to.
    const undated = all.filter(({ resetMs, observedMs }) => resetMs === null && observedMs >= seen).sort((a, b) => b.observedMs - a.observedMs || Number(b.used) - Number(a.used))[0]
    if (undated && weaker !== 'unknown reset is fine') return { window, used: undated.used, resetMs: null, observedMs: undated.observedMs, freshness: 'partial' }
    if (undated) best = [undated]
    const { resetMs } = best[0], observedMs = Math.max(...best.map(row => row.observedMs)), values = new Set(best.map(({ used }) => used))
    if (values.size > 1 && weaker !== 'the better report wins' && !(weaker === 'an old conflict is settled' && nowMs - observedMs > 20))
      return { window, used: null, resetMs, observedMs, freshness: 'conflict' }
    const used = values.size > 1 ? Math.min(...[...values].map(Number)) : best[0].used
    const over = resetMs !== null && nowMs >= resetMs && weaker !== 'ignore the reset', old = nowMs - observedMs >= maxAgeMs && weaker !== 'ignore the age'
    if (over && weaker === 'a reset is a refill') return { window, used: 0, resetMs, observedMs, freshness: 'fresh' }
    if (used === null && weaker === 'unknown use is zero') return { window, used: 0, resetMs, observedMs, freshness: 'fresh' }
    return { window, used, resetMs, observedMs, freshness: observedMs > nowMs || used === null ? 'partial' : over || old ? 'stale' : 'fresh' }
  }
  return [...Map.groupBy(readings, name)].sort(([a], [b]) => a < b ? -1 : 1).map(([, rows]) => {
    const names = [...new Set([...required, ...rows.map(({ window }) => window)])].sort(), windows = names.map(window => read(window, rows.filter(row => row.window === window)))
    const needed = windows.filter(({ window }) => required.includes(window) || weaker === 'every window ever seen counts')
    const counted = weaker === 'skip a missing window' ? needed.filter(({ freshness }) => freshness !== 'missing') : needed
    const rests = counted.map(({ used }) => 100 - used!), known = counted.every(({ freshness }) => freshness === 'fresh')
    // Without a verified account the same use can be behind another login too. So its readings are withheld and its rest is unknown. A newer reading proves no account.
    const verified = rows[0].account !== undefined
    return { provider: rows[0].provider, account: rows[0].account, logins: [...new Set(rows.map(({ login }) => login))].sort(),
      windows: verified ? windows : names.filter(window => required.includes(window)).map(window => read(window, [])),
      left: !known || (!verified && weaker !== 'an unknown account has an amount') ? null : weaker === 'average the windows' ? rests.reduce((sum, rest) => sum + rest, 0) / rests.length : Math.max(0, Math.min(...rests)) }
  })
}

/** The points of several pools. Pools that might be the same account are never added. */
export function combined(pools: readonly Pool[]) {
  if (!pools.length || pools.some(({ account, left }) => account === undefined || left === null)) return null
  return pools.reduce((sum, { left }) => sum + left!, 0)
}
