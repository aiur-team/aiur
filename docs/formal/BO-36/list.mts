import assert from 'node:assert/strict'

export type Case = { project: string | null, origin: string, object: string, revision: number | null, openedMs: number | null, open: boolean }
export type Source = { name: string, cases: readonly Case[] | null }
export type WeakerList = 'one row for each object' | 'one row for each revision number' | 'a silent source is empty' | 'an unknown age is zero' | 'a cut list is complete' | 'show every project' |
  'show closed cases' | 'drop a case without a name'

/** The open cases that the reader may see, oldest first, and the sources that are missing. */
export function inbox(sources: readonly Source[], projects: readonly string[], now: number, limit: number, weaker?: WeakerList) {
  if (!projects.length || !sources.length || !(Number.isSafeInteger(limit) && limit > 0)) return 'denied'
  // Without its whole name a case cannot be shown or counted. It could be a newer revision, so the source is not whole.
  const named = (row: Case) => !!row.project && !!row.origin && !!row.object && Number.isSafeInteger(row.revision)
  const cut = (row: Case) => row.open && !named(row) && (!row.project || projects.includes(row.project)) && weaker !== 'drop a case without a name'
  const rows = new Map<string, Case>(), gaps = sources.filter(source => source.cases ? source.cases.some(cut) : weaker !== 'a silent source is empty').map(source => source.name)
  // A start in the future is a wrong clock, so that age is unknown too.
  const since = (row: Case) => row.openedMs !== null && row.openedMs <= now ? row.openedMs : null
  const old = (row: Case) => since(row) ?? (weaker === 'an unknown age is zero' ? now : Infinity)
  for (const row of sources.flatMap(source => source.cases ?? [])) {
    if (!named(row) || (!row.open && weaker !== 'show closed cases') || (!projects.includes(row.project!) && weaker !== 'show every project')) continue
    const key = JSON.stringify([weaker === 'one row for each object' ? '' : row.project, row.origin, row.object, weaker === 'one row for each revision number' ? '' : row.revision]),
      known = rows.get(key)
    if (!known || old(row) < old(known)) rows.set(key, row)
  }
  const text = (row: Case) => JSON.stringify([row.project, row.origin, row.object, row.revision])
  const sorted = [...rows.values()].sort((a, b) => (old(a) === old(b) ? 0 : old(a) - old(b)) || (text(a) < text(b) ? -1 : 1))
  if (sorted.length > limit && weaker !== 'a cut list is complete') gaps.push('more cases')
  return { rows: sorted.slice(0, limit).map(row => ({ id: text(row), ageMs: since(row) === null ? weaker === 'an unknown age is zero' ? 0 : null : now - since(row)! })), gaps: gaps.sort() }
}

/** Every small case list with every scope and limit. */
export function lists(weaker?: WeakerList) {
  const kinds: Case[] = ['P', 'Q'].flatMap(project => [3, 4].flatMap(revision => [10, null].map(openedMs => ({ project, origin: 'owner', object: 'R', revision, openedMs, open: revision === 4 ||
    project === 'P' }))))
  kinds.push({ ...kinds[0], revision: null })
  const sets: Case[][] = [[], ...kinds.map(a => [a]), ...kinds.flatMap(a => kinds.map(b => [a, b])), ...kinds.flatMap(a => kinds.flatMap(b => kinds.map(c => [a, b, c])))],
    found = new Set<string>()
  let count = 0, shown = 0
  for (const cases of sets) for (const requests of [true, false]) for (const incidents of [true, false]) for (const projects of [['P'], ['Q'], ['P', 'Q'], []]) for (const limit of [1, 2, 3]) {
    count++
    const real = [cases.slice(0, 1), cases.slice(1)], sources = [{ name: 'requests', cases: requests ? real[0] : null }, { name: 'incidents', cases: incidents ? real[1] : null }]
    const result = inbox(sources, projects, 100, limit, weaker)
    if (result === 'denied') { assert.equal(projects.length, 0); continue }
    const id = (row: Case) => JSON.stringify([row.project, row.origin, row.object, row.revision])
    const mine = (row: Case) => row.open && projects.includes(row.project!), wanted = (row: Case) => mine(row) && row.revision !== null
    const unknown = (row: Case) => mine(row) && row.revision === null
    shown += result.rows.length
    // Each real open case in scope has exactly one row, or something says that the list is not whole.
    for (const row of cases) if (wanted(row) && result.rows.filter(item => item.id === id(row)).length !== 1 && !result.gaps.length) found.add('case lost')
    if (((requests && real[0].some(unknown)) || (incidents && real[1].some(unknown))) && !result.gaps.some(gap => gap !== 'more cases')) found.add('unnamed case hidden')
    if (result.rows.some(item => !cases.some(row => wanted(row) && id(row) === item.id))) found.add('case not allowed')
    if ((!requests || !incidents) && !result.gaps.some(gap => gap !== 'more cases')) found.add('silence hidden')
    if (result.rows.some(item => item.ageMs !== null && !cases.some(row => id(row) === item.id && row.openedMs === 100 - item.ageMs!))) found.add('invented age')
    const names = new Set(cases.filter((row, i) => wanted(row) && (i ? incidents : requests)).map(id))
    const silent = [...requests && !real[0].some(unknown) ? [] : ['requests'], ...incidents && !real[1].some(unknown) ? [] : ['incidents']]
    if (JSON.stringify(result.gaps) !== JSON.stringify([...silent, ...names.size > limit ? ['more cases'] : []].sort())) found.add('wrong gaps')
    if (result.rows.length !== Math.min(limit, names.size)) found.add('case lost')
    const ages = result.rows.map(item => item.ageMs ?? -1)
    if (ages.some((age, i) => i > 0 && age > ages[i - 1])) found.add('wrong order')
    if (!weaker) assert.deepEqual(inbox([{ name: 'incidents', cases: sources[1].cases && [...sources[1].cases].reverse() }, sources[0]], projects, 100, limit), result)
  }
  return { count, shown, found: [...found].sort() }
}
