import assert from 'node:assert/strict'
import test from 'node:test'

// Sources: docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-23.md, integration/reviews/14-26.md, integration/methods.json (V1-23-B),
// integration/HOST-CAPACITY.md. This owner has no merged code yet.
// Domain of the meters: every list of up to four readings from 15, each seen at five times. They hold two hosts that disagree, a newer revision, a weaker
// source, the next period, a short window before and after its reset, unknown use, unknown reset, one login name at two hosts without an account,
// a real zero, an old window that is not required, and the same account name at
// another provider. Domain of the forecast: 4 amounts left, 5 burn rates, 4 numbers of agents, 4 resets and fresh or old readings.
export const contract = {
  owner: 'BO-23',
  scope: 'What several hosts read from the meters of paid accounts, and how much of each account can be called free now.',
  assumptions: [
    'One host uses one login name for one account at a time.',
    'A provider gives a stable account, the limit, its reset time and a revision that grows inside one period.',
    'A trusted policy ranks the sources. It is not part of a reading.',
    'All observation times and the time of the question come from one clock.',
    'The use of one period never falls. A refill is a new period with a later reset.',
  ],
  invariants: [
    'The order in which hosts report changes nothing.',
    'Two logins of one account are one pool. Equal names, or an equal account name at another provider, prove no shared pool. Without a verified account, each host has its own pool.' +
      ' A login that was seen in two pools shows no amount.',
    'In one window the latest period counts, then the strongest source, then its newest revision. If these are equal and disagree, the use is unknown until a newer reading settles it.',
    'An amount is called free only if every required window has a current and complete reading. It is the smallest rest of the required windows, never an average.' +
      ' Any other window is shown and changes nothing.',
    'A reading is old when it reaches its age limit or its reset. A passed reset is never a proof of a refill.',
    'An old, missing or contradicting reading keeps its time and is shown. It never becomes zero use.',
    'A forecast needs a current reading and a measured burn. Without a reset it does not claim that something is left over. It permits nothing.',
    'An agent sees windows and freshness. It never sees an account, a login name or a raw failure. Nobody sees a pool or a login name without access to that login.',
  ],
  progress: 'One newer reading of the strongest source for each required window makes the amount known again, whatever arrived before.',
  exclusions: [
    'Use that happened after a reading. The amount can be too high by what was used since, so BO-25 reserves before it spends.',
    'Which windows a job needs. The caller names each one, also a window that counts only for one model.',
    'Real meters, their login and their age (live check for each provider). Prepaid credits have no reset and are not in this rule.',
    'Which agent or model starts next (BO-24), and what earlier work used (BO-22).',
    'A weaker source that saw more use later. The stronger source still counts while it is current, because the policy says so.',
    'A refresh that failed. It brings no reading, so the last one keeps its own time and age.',
    'Two clocks. A reading from the future is treated as unknown.',
  ],
  tickets: {
    'V1-23-A': 'decide: 36% of the week and 50% of five hours used leave 50. A missing required window leaves the amount unknown.',
    'V1-23-B': 'decide and combined: two logins of one account are one pool, 20% and 90% of equal rank are a conflict in both orders, and a newer revision settles it.',
    'V1-23-C': 'forecast: 50 points at 5 for each agent and hour with two agents last five hours. Old readings or no burn give no forecast.',
    'V1-23-D': 'view: the operator and the agent see the same numbers. The agent sees no identity and no failure text. An outage shows no amount.',
  },
} as const

export type Reading = {
  provider: string, account: string | undefined, login: string, window: string
  // Who read it. Two hosts can use the same login name for two accounts.
  host: string
  // null: the meter answered, but without this value.
  used: number | null, resetMs: number | null
  observedMs: number, rank: number, revision: number
}
type Freshness = 'fresh' | 'partial' | 'stale' | 'conflict' | 'missing'
export type Window = { window: string, used: number | null, resetMs: number | null, observedMs: number | null, freshness: Freshness }
export type Pool = { provider: string, account: string | undefined, logins: string[], windows: Window[], left: number | null }
export type Weaker = 'the last report wins' | 'the better report wins' |
  'ignore the rank' | 'ignore the revision' | 'an older period may win' | 'ignore the age' | 'ignore the reset' | 'a reset is a refill' |
  'unknown use is zero' | 'unknown reset is fine' | 'skip a missing window' | 'average the windows' | 'each login is a pool' |
  'providers share accounts' | 'an empty account is an account' | 'every window ever seen counts' | 'equal login names are one account' | 'zero use is no reading' | 'an old conflict is settled'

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
    return { provider: rows[0].provider, account: rows[0].account, logins: [...new Set(rows.map(({ login }) => login))].sort(), windows,
      left: !known ? null : weaker === 'average the windows' ? rests.reduce((sum, rest) => sum + rest, 0) / rests.length : Math.max(0, Math.min(...rests)) }
  })
}

/** The points of several pools. Pools that might be the same account are never added. */
export function combined(pools: readonly Pool[]) {
  if (!pools.length || pools.some(({ account, left }) => account === undefined || left === null)) return null
  return pools.reduce((sum, { left }) => sum + left!, 0)
}

export type Load = { left: number | null, burnPerAgentHour: number | null, agents: number, nowMs: number, resetMs: number | null }
const hour = 3_600_000
/** How long the points last for this number of agents, or null without a current reading and a burn. */
export function forecast({ left, burnPerAgentHour, agents, nowMs, resetMs }: Load, weaker?: 'no burn means no use' | 'no reset means enough' | 'one agent only') {
  const burn = burnPerAgentHour ?? (weaker === 'no burn means no use' ? 0 : null)
  if (left === null || burn === null || !(left >= 0) || !(burn >= 0) || !Number.isFinite(burn) ||
    ![nowMs, resetMs ?? 0].every(Number.isFinite) || !Number.isSafeInteger(agents) || agents < 0 || (resetMs !== null && resetMs <= nowMs)) return null
  const perHour = burn * (weaker === 'one agent only' ? Math.min(1, agents) : agents), hours = left === 0 ? 0 : perHour === 0 ? null : left / perHour
  const lasts = resetMs === null ? weaker === 'no reset means enough' ? true : undefined : hours === null || hours * hour >= resetMs - nowMs
  return { hours, lasts, assumes: { burnPerAgentHour: burn, agents } }
}

export type Source = { pools: Pool[] } | { failure: string }
export type Login = { provider: string, login: string }
/** Two providers can both have a login "a", so a login is always named with its provider. */
export const nameOf = ({ provider, login }: Login) => JSON.stringify([provider, login])
/** What one reader may see of the pool behind one login. */
export function view(source: Source, asked: Login, permitted: ReadonlySet<string>, reader: 'operator' | 'agent',
  weaker?: 'agents see everything' | 'an outage is empty use' | 'no access check' | 'the login name is enough' | 'show every login' | 'the first pool of the login') {
  if (!permitted.has(nameOf(asked)) && weaker !== 'no access check') return { is: 'forbidden' as const }
  const all = reader === 'operator' || weaker === 'agents see everything'
  if ('failure' in source) return { is: 'unavailable' as const, ...(all && { failure: source.failure }), ...(weaker === 'an outage is empty use' && { left: 100 }) }
  const found = source.pools.filter(({ provider, logins }) => logins.includes(asked.login) && (provider === asked.provider || weaker === 'the login name is enough'))
  // The login changed its account, or one report did not name it. Nobody knows which pool counts now.
  if (!found.length || (found.length > 1 && weaker !== 'the first pool of the login')) return { is: 'unavailable' as const }
  const pool = found[0]
  const logins = pool.logins.filter(login => permitted.has(nameOf({ provider: pool.provider, login })) || weaker === 'show every login')
  return { is: 'known' as const, left: pool.left, windows: pool.windows, ...(all && { account: pool.account, logins }) }
}

const reading = (more: Partial<Reading> = {}): Reading => ({ provider: 'p1', account: 'Q', login: 'a', window: 'week', used: 36, resetMs: 200, observedMs: 90, rank: 2, revision: 5,
  host: 'm1', ...more })
const short = (more: Partial<Reading> = {}) => reading({ window: 'five hours', used: 50, resetMs: 130, ...more })
const both = ['week', 'five hours'], at = (readings: Reading[], nowMs = 100) => {
  const pools = decide(readings, both, nowMs, 50)
  assert.ok(pools !== 'invalid')
  return pools
}
const a: Login = { provider: 'p1', login: 'a' }, b: Login = { provider: 'p1', login: 'b' }

test('BO-23 allowed: the tightest window counts, two logins are one pool, and two agents need five hours', () => {
  assert.equal(at([reading(), short()])[0].left, 50)
  const pools = at([reading(), short({ login: 'b' })])
  assert.deepEqual([pools.length, pools[0].logins, combined(pools)], [1, ['a', 'b'], 50])
  assert.equal(combined(at([reading(), short(), reading({ account: 'R', used: 70 }), short({ account: 'R' })])), 80)
  assert.deepEqual(forecast({ left: 50, burnPerAgentHour: 5, agents: 2, nowMs: 0, resetMs: 6 * hour }), { hours: 5, lasts: false, assumes: { burnPerAgentHour: 5, agents: 2 } })
  const source = { pools }, may = new Set([nameOf(a)]), operator = view(source, a, may, 'operator'), agent = view(source, a, may, 'agent')
  assert.deepEqual([operator.is, 'left' in operator && operator.left, 'windows' in operator && operator.windows], ['known', 50, 'windows' in agent && agent.windows])
  assert.deepEqual(Object.keys(agent).sort(), ['is', 'left', 'windows'])
})

test('BO-23 refused: a missing window, a conflict, an unknown account, no access and an outage give no amount', () => {
  const [week] = at([reading()])
  assert.deepEqual([week.left, week.windows.map(({ freshness }) => freshness)], [null, ['missing', 'fresh']])
  const twenty = reading({ used: 20 }), ninety = reading({ used: 90, login: 'b' })
  assert.deepEqual(at([twenty, ninety, short()]), at([ninety, twenty, short()]))
  assert.deepEqual([at([twenty, ninety, short()])[0].left, at([twenty, ninety, short()])[0].windows[1].freshness], [null, 'conflict'])
  // Two logins called "main" at two hosts, and no stable account.
  const unnamed = [reading({ account: undefined }), short({ account: undefined }), reading({ account: undefined, login: 'b' }), short({ account: undefined, login: 'b' })]
  assert.deepEqual([at(unnamed).map(({ left }) => left), combined(at(unnamed))], [[50, 50], null])
  // null and an empty text name no account either.
  const noName = (account: unknown) => at(['a', 'b'].flatMap(login => [reading({ account: account as string, login }), short({ account: account as string, login })]))
  for (const account of [null, '']) assert.deepEqual([noName(account).length, combined(noName(account))], [2, null])
  const may = new Set([nameOf(a)]), down: Source = { failure: 'login of Q expired' }
  assert.deepEqual([view({ pools: at([ninety]) }, b, may, 'operator'), view(down, a, may, 'agent'), view(down, a, may, 'operator')],
    [{ is: 'forbidden' }, { is: 'unavailable' }, { is: 'unavailable', failure: 'login of Q expired' }])
  // Both logins use account Q, but this reader has only login "a". Another provider also has a login "a".
  assert.deepEqual(view({ pools: at([reading(), ninety]) }, a, may, 'operator'), { is: 'known', left: null, windows: at([reading(), ninety])[0].windows, account: 'Q', logins: ['a'] })
  assert.deepEqual(view({ pools: at([reading({ provider: 'p2' })]) }, a, may, 'operator'), { is: 'unavailable' })
  // Two hosts use the login name "a", and neither knows its account. One read the week and the other one the five hours.
  const halves = [reading({ account: undefined }), short({ account: undefined, host: 'm2' })], seen = (weaker?: Weaker) => {
    const pools = decide(halves, both, 100, 50, weaker)
    assert.ok(pools !== 'invalid')
    return view({ pools }, a, may, 'agent')
  }
  assert.deepEqual([at(halves).map(({ left }) => left), seen()], [[null, null], { is: 'unavailable' }])
  const joined = seen('equal login names are one account')
  assert.equal('left' in joined && joined.left, 50)
  // A real zero is shown as zero, and everything is free. Without a value nothing is known.
  const fresh = (used: number | null) => { const seen = view({ pools: at([reading({ used }), short({ used: 0 })]) }, a, may, 'agent')
    return 'windows' in seen ? [seen.left, seen.windows.map(item => item.used), seen.windows[1].freshness] : [] }
  assert.deepEqual([fresh(0), fresh(null)], [[100, [0, 0], 'fresh'], [null, [0, null], 'partial']])
  // Absent and impossible numbers are unknown.
  for (const used of [undefined as unknown as number, NaN, -5]) assert.equal(at([reading({ used }), short()])[0].left, null)
  assert.equal(at([reading({ resetMs: undefined as unknown as number }), short()])[0].left, null)
  assert.equal(at([reading(), reading({ used: 80, resetMs: null }), short()])[0].left, null)
  assert.equal(at([reading({ used: 104 }), short()])[0].left, 0)
  assert.equal(at([reading({ used: 0 }), short()])[0].left, 50)
  // Two readings of one time without a reset. The higher use is shown, in both orders.
  const undated = [reading({ used: 20, resetMs: null }), reading({ used: 80, resetMs: null })]
  for (const rows of [undated, [...undated].reverse()]) assert.equal(at(rows)[0].windows[1].used, 80)
  for (const more of [{ observedMs: NaN }, { rank: undefined as unknown as number }, { revision: NaN }]) assert.equal(decide([reading(more)], both, 100, 50), 'invalid')
  assert.deepEqual([decide([reading()], [], 100, 50), decide([reading()], both, NaN, 50), decide([reading()], both, 100, NaN)], ['invalid', 'invalid', 'invalid'])
  for (const more of [{ provider: '' }, { login: '' }, { window: undefined as unknown as string }, { host: '' }]) assert.equal(decide([reading(more)], both, 100, 50), 'invalid')
  for (const more of [{ left: NaN }, { left: -1 }, { burnPerAgentHour: NaN }, { burnPerAgentHour: Infinity }, { nowMs: NaN }, { nowMs: hour }])
    assert.equal(forecast({ left: 50, burnPerAgentHour: 5, agents: 2, nowMs: 0, resetMs: hour, ...more }), null)
  assert.equal(forecast({ left: null, burnPerAgentHour: 5, agents: 2, nowMs: 0, resetMs: hour }), null)
  assert.equal(forecast({ left: 50, burnPerAgentHour: null, agents: 2, nowMs: 0, resetMs: hour }), null)
  assert.equal(forecast({ left: 50, burnPerAgentHour: 1, agents: 1, nowMs: 0, resetMs: null })!.lasts, undefined)
})

test('BO-23 recovery: a failed refresh past the reset stays old, a late old sample changes nothing, a newer revision settles', () => {
  const old = at([reading(), short()], 130)[0]
  assert.deepEqual([old.left, old.windows[0]], [null, { window: 'five hours', used: 50, resetMs: 130, observedMs: 90, freshness: 'stale' }])
  const next = [reading(), short({ used: 5, resetMs: 180, observedMs: 131, revision: 1 })]
  assert.deepEqual([at(next, 132)[0].left, at([...next, short()], 132)[0].left], [64, 64])
  // A window that nobody asked for is shown. Old or full, it changes nothing. If it is required, it counts.
  const extra = [reading(), short({ used: 5 }), reading({ window: 'old model', used: 99, observedMs: 40 })]
  assert.deepEqual([at(extra)[0].left, at(extra)[0].windows.map(({ window }) => window)], [64, ['five hours', 'old model', 'week']])
  const needed = decide(extra, [...both, 'old model'], 100, 50)
  assert.equal(needed !== 'invalid' && needed[0].left, null)
  const conflict = [reading({ used: 20 }), reading({ used: 90 }), short()]
  // The limit of the ranks: the weaker source saw 95% used, and later.
  assert.equal(at([reading({ used: 20 }), reading({ used: 95, rank: 1, observedMs: 99, revision: 9 }), short({ used: 2 })])[0].left, 80)
  assert.deepEqual([at(conflict)[0].left, at([...conflict, reading({ used: 91, revision: 6 })])[0].left], [null, 9])
})

const meters: readonly [name: string, reading: Reading][] = [
  ['20', reading({ used: 20 })], ['20', reading({ used: 20, login: 'b', observedMs: 92 })],
  ['90', reading({ used: 90, login: 'b' })], ['newer 40', reading({ used: 40, revision: 6, observedMs: 95 })],
  ['weak 10', reading({ used: 10, revision: 7, observedMs: 96, rank: 1 })], ['next 5', reading({ used: 5, revision: 1, observedMs: 97, resetMs: 300 })],
  ['no use', reading({ used: null, revision: 8, observedMs: 98 })],
  ['no reset', reading({ used: 30, resetMs: null, revision: 9, observedMs: 99 })], ['short 50', short()], ['short old', short({ used: 1, resetMs: 95 })],
  ['short 0', short({ login: 'b', used: 0, revision: 4, resetMs: 180 })],
  ['empty name', reading({ account: '', login: 'f', used: 61 })],
  ['empty name 2', short({ account: '', login: 'f', used: 62, host: 'm2' })], ['old model', reading({ window: 'old model', used: 99, resetMs: 94 })],
  ['other provider', reading({ provider: 'p2', login: 'e', used: 1 })],
]
const times = [95, 100, 129, 139, 140]
function meterLists(weaker?: Weaker, stopAt?: string) {
  const strangers = ['empty name', 'empty name 2', 'other provider']
  const faults = new Set<string>(), counts: Record<string, number> = { known: 0, unknown: 0 }, shown = new Set<Freshness>()
  function visit(rows: readonly number[]) {
    if (stopAt && faults.has(stopAt)) return
    const had = new Set(rows.map(i => meters[i][0]))
    for (const nowMs of times) {
      const pools = decide(rows.map(i => meters[i][1]), both, nowMs, 50, weaker)
      assert.ok(pools !== 'invalid')
      const own = pools.filter(({ provider, account }) => provider === 'p1' && account === 'Q')
      const others = strangers.filter(name => had.has(name)).length, mine = [...had].some(name => !strangers.includes(name))
      if (pools.length !== others + Number(mine)) faults.add('wrong pools')
      if (strangers.slice(0, 2).some(name => had.has(name)) && combined(pools) !== null) faults.add('added without identity')
      // Each of the two hosts read only one window, and nobody knows that it is one account.
      if (pools.some(({ account, left }) => account !== 'Q' && left !== null)) faults.add('free without proof')
      if (!mine || own.length !== 1) continue
      // What is really known about the week, as [use, time], from the names. The latest and strongest word counts.
      const week = had.has('no reset') ? undefined : had.has('next 5') ? [5, 97, 300] : had.has('no use') ? undefined :
        had.has('newer 40') ? [40, 95, 200] : had.has('20') && had.has('90') ? undefined :
        had.has('20') ? [20, rows.some(i => i === 1) ? 92 : 90, 200] : had.has('90') ? [90, 90, 200] : had.has('weak 10') ? [10, 96, 200] : undefined
      const five = had.has('short 0') ? [0, 90, 180] : had.has('short 50') ? [50, 90, 130] : undefined
      const current = (item: number[] | undefined) => !!item && item[1] <= nowMs && nowMs < item[1] + 50 && nowMs < item[2]
      const left = current(week) && current(five) ? 100 - Math.max(week![0], five![0]) : null, said = own[0].left
      counts[left === null ? 'unknown' : 'known']++
      for (const { freshness } of own[0].windows) shown.add(freshness)
      if (said !== null && left === null) faults.add('free without proof')
      if (said !== null && left !== null && said > left) faults.add('too much')
      if (left !== null && (said === null || said < left)) faults.add('hidden amount')
      // Zero is shown only where a meter really said zero, and there it is never lost.
      const zero = (window: string) => window === 'five hours' && had.has('short 0')
      if (own[0].windows.some(({ window, used }) => (used === 0) !== zero(window) || (window === 'week' && used === null && had.size === 1 && had.has('20')))) faults.add('invented use')
    }
    if (rows.length < 4) for (let i = 0; i < meters.length; i++) visit([...rows, i])
  }
  visit([])
  return { counts, shown: [...shown].sort(), faults }
}

test('BO-23 bounded: every order of up to four readings at five times', () => {
  const { counts, shown, faults } = meterLists()
  assert.deepEqual([...faults], [])
  assert.deepEqual([counts, shown], [{ known: 39_608, unknown: 230_992 }, ['conflict', 'fresh', 'missing', 'partial', 'stale']])
})

function forecasts(weaker?: Parameters<typeof forecast>[1]) {
  const faults = new Set<string>(), counts = { none: 0, lasts: 0, ends: 0, open: 0 }
  for (const left of [null, 0, 10, 50]) for (const burn of [null, -1, 0, 5, 10]) for (const agents of [0, 1, 2, 1.5]) for (const reset of [null, -1, 1, 5]) {
    const result = forecast({ left, burnPerAgentHour: burn, agents, nowMs: 0, resetMs: reset === null ? null : reset * hour }, weaker)
    if (!result) { counts.none++; if (left !== null && burn !== null && burn >= 0 && agents !== 1.5 && reset !== -1) faults.add('no forecast'); continue }
    if (left === null || burn === null || burn < 0 || agents === 1.5 || reset === -1) { faults.add('forecast without input'); continue }
    counts[result.lasts === undefined ? 'open' : result.lasts ? 'lasts' : 'ends']++
    if (reset === null && result.lasts !== undefined) faults.add('surplus without a reset')
    // Use the points one quarter of an hour after the other.
    let rest = left, quarters = 0
    while (rest > 0 && quarters < 400) { rest -= burn * agents / 4; quarters++ }
    if (rest > 0 ? result.hours !== null : result.hours !== quarters / 4) faults.add('wrong hours')
    if (reset !== null && result.lasts !== (rest > 0 || quarters / 4 >= reset)) faults.add('wrong end')
  }
  return { counts, faults }
}

test('BO-23 bounded: every forecast of the domain, and every reader of every source', () => {
  const { counts, faults } = forecasts()
  assert.deepEqual([...faults], [])
  assert.deepEqual(counts, { none: 239, lasts: 30, ends: 24, open: 27 })
  assert.deepEqual(readers(), new Set())
})
// Every set of the three logins that a person may use, every login asked, and every source.
function readers(weaker?: Parameters<typeof view>[4]) {
  const c: Login = { provider: 'p2', login: 'a' }, all = [a, b, c], faults = new Set<string>()
  const rows = [reading(), short({ login: 'b' }), reading({ provider: 'p2', account: 'secret', used: 90 }), short({ provider: 'p2', account: 'secret' })]
  const sources: Source[] = [{ failure: 'login of Q expired' }, { pools: [] }, ...times.map(nowMs => ({ pools: at(rows, nowMs) })), { pools: at(rows.slice(0, 2)) }, { pools: at(rows.slice(2)) },
    { pools: at([...rows.slice(2), reading({ account: undefined }), short({ account: undefined, host: 'm2' })]) },
    ...['R', undefined].map(account => ({ pools: at([...rows, reading({ account, observedMs: 95 }), short({ account, observedMs: 95 })]) }))]
  for (const source of sources) for (const asked of all) for (let mask = 0; mask < 8; mask++) for (const reader of ['operator', 'agent'] as const) {
    const own = all.filter((_, i) => mask & 1 << i), result = view(source, asked, new Set(own.map(nameOf)), reader, weaker), words = JSON.stringify(result)
    // In the last two sources login "a" was also seen with another account, or with none.
    const moved = asked === a && sources.indexOf(source) >= sources.length - 2
    const pool = 'pools' in source && !moved ? source.pools.find(item => item.account === (asked === c ? 'secret' : 'Q')) : undefined
    if (!own.includes(asked)) { if (words !== '{"is":"forbidden"}') faults.add('seen without access'); continue }
    if (reader === 'agent' && /Q|login|account|secret|expired/.test(words)) faults.add('identity shown')
    if (!pool) { if ('left' in result) faults.add('amount of nobody'); continue }
    if (!('windows' in result) || result.left !== pool.left || result.windows !== pool.windows) faults.add('readers disagree')
    if (/"b"/.test(words) && !own.includes(b)) faults.add('login of somebody else')
  }
  return faults
}

test('BO-23 negative control: each weaker rule breaks the promise it was meant to keep', () => {
  const expected: Record<Weaker, string> = {
    'the last report wins': 'free without proof', 'the better report wins': 'free without proof', 'ignore the rank': 'too much', 'ignore the revision': 'hidden amount',
    'an older period may win': 'hidden amount',
    'ignore the age': 'free without proof', 'ignore the reset': 'free without proof', 'a reset is a refill': 'free without proof', 'unknown use is zero': 'free without proof',
    'unknown reset is fine': 'free without proof',
    'skip a missing window': 'free without proof', 'average the windows': 'too much', 'each login is a pool': 'wrong pools', 'providers share accounts': 'wrong pools',
    'an old conflict is settled': 'free without proof', 'an empty account is an account': 'wrong pools', 'every window ever seen counts': 'hidden amount', 'equal login names are one account': 'wrong pools',
    'zero use is no reading': 'hidden amount',
  }
  for (const [weaker, fault] of Object.entries(expected)) assert.ok(meterLists(weaker as Weaker, fault).faults.has(fault), weaker)
  for (const [weaker, fault] of [['no burn means no use', 'forecast without input'], ['no reset means enough', 'surplus without a reset'], ['one agent only', 'wrong hours']] as const)
    assert.ok(forecasts(weaker).faults.has(fault), weaker)
  for (const [weaker, fault] of [['agents see everything', 'identity shown'], ['an outage is empty use', 'amount of nobody'], ['no access check', 'seen without access'],
    ['the login name is enough', 'readers disagree'], ['the first pool of the login', 'amount of nobody'], ['show every login', 'login of somebody else']] as const)
    assert.ok(readers(weaker).has(fault), weaker)
  // The visible harm: 90% is used, but the host that reports last says 20%, so 80 points look free.
  const rows = [reading({ used: 90 }), reading({ used: 20, login: 'b' }), short({ used: 2 })]
  const last = decide(rows, both, 100, 50, 'the last report wins')
  assert.deepEqual([last !== 'invalid' && last[0].left, at(rows)[0].left], [80, null])
})
