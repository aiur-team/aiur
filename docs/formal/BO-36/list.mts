import assert from 'node:assert/strict'

// The origin is the source that owns the case. The source that delivers the row can be another one. Then the row needs proof of its origin.
export type Case = { project: string | null, origin: string, proven: boolean, object: string, revision: number | null, openedMs: number | null, open: boolean }
export type Source = { name: string, cases: readonly Case[] | null }
export type WeakerList = 'one row for each object' | 'one row for each revision number' | 'a silent source is empty' | 'an unknown age is zero' | 'a cut list is complete' | 'show every project' |
  'show closed cases' | 'drop a case without a name' | 'hide a disagreement' | 'one row for each source' | 'trust the claimed origin'

type Row = Case & { by: string }

/** The open cases that the reader may see, oldest first, and the sources that are missing. */
export function inbox(sources: readonly Source[], projects: readonly string[], now: number, limit: number, weaker?: WeakerList) {
  if (!projects.length || !sources.length || !(Number.isSafeInteger(limit) && limit > 0)) return 'denied'
  // Without its whole name a case cannot be shown or counted. It could be a newer revision, so the source is not whole.
  // A copy without proof of its origin could be the case of any source, so it joins no row and says nothing about one.
  const sure = (row: Row) => row.proven || row.origin === row.by || weaker === 'trust the claimed origin'
  const named = (row: Row) => sure(row) && !!row.project && !!row.origin && !!row.object && Number.isSafeInteger(row.revision)
  const cut = (row: Row) => row.open && !named(row) && (!row.project || projects.includes(row.project)) && weaker !== 'drop a case without a name'
  const all = sources.flatMap(source => (source.cases ?? []).map(row => ({ ...row, by: source.name })))
  const rows = new Map<string, Case>(), gaps = sources.map(source => source.name)
    .filter((name, i) => sources[i].cases ? all.some(row => row.by === name && cut(row)) : weaker !== 'a silent source is empty')
  // A start in the future is a wrong clock, so that age is unknown too.
  const since = (row: Case) => row.openedMs !== null && row.openedMs <= now ? row.openedMs : null
  const old = (row: Case) => since(row) ?? (weaker === 'an unknown age is zero' ? now : Infinity)
  for (const row of all) {
    if (!named(row) || (!row.open && weaker !== 'show closed cases') || (!projects.includes(row.project!) && weaker !== 'show every project')) continue
    const key = JSON.stringify([weaker === 'one row for each object' ? '' : row.project, weaker === 'one row for each source' ? '' : row.origin, row.object,
      weaker === 'one row for each revision number' ? '' : row.revision]),
      known = rows.get(key)
    if (!known || old(row) < old(known)) rows.set(key, row)
  }
  // Two copies disagree when one is closed, or when a newer revision of the case exists. The row stays, because only its owner can close it.
  const told = all.filter(row => named(row) && projects.includes(row.project!))
  const doubted = (row: Case) => told.some(other => other.project === row.project && other.origin === row.origin && other.object === row.object &&
    (other.revision! > row.revision! || (other.revision === row.revision && !other.open)))
  const text = (row: Case) => JSON.stringify([row.project, row.origin, row.object, row.revision])
  const sorted = [...rows.values()].sort((a, b) => (old(a) === old(b) ? 0 : old(a) - old(b)) || (text(a) < text(b) ? -1 : 1))
  if (sorted.length > limit && weaker !== 'a cut list is complete') gaps.push('more cases')
  if (weaker !== 'hide a disagreement') gaps.push(...sorted.filter(doubted).map(row => 'disagree ' + text(row)))
  return { rows: sorted.slice(0, limit).map(row => ({ id: text(row), ageMs: since(row) === null ? weaker === 'an unknown age is zero' ? 0 : null : now - since(row)! })), gaps: gaps.sort() }
}

/** Every small case list with every scope and limit. */
export function lists(weaker?: WeakerList) {
  const kinds: Case[] = ['P', 'Q'].flatMap(project => [3, 4].flatMap(revision => (project === 'P' ? [10, null] : [10]).map(openedMs => ({ project, origin: 'requests', proven: true,
    object: 'R', revision, openedMs, open: revision === 4 ||
    project === 'P' }))))
  kinds.push({ ...kinds[0], revision: null }, { ...kinds[2], open: false },
    // Another source with the same object and revision, and a claimed origin without proof.
    { ...kinds[0], origin: 'incidents' }, { ...kinds[0], proven: false, openedMs: 5 })
  const sets: Case[][] = [[], ...kinds.map(a => [a]), ...kinds.flatMap(a => kinds.map(b => [a, b])), ...kinds.flatMap(a => kinds.flatMap(b => kinds.map(c => [a, b, c])))],
    found = new Set<string>()
  let count = 0, shown = 0
  for (const set of sets) for (const requests of [true, false]) for (const incidents of [true, false]) for (const projects of [['P'], ['Q'], ['P', 'Q'], []]) for (const limit of [1, 2, 3]) {
    count++
    // The first row is delivered by the owner of Requests, the others by the owner of incidents.
    const cases = set.map((row, i) => ({ ...row, by: i ? 'incidents' : 'requests' }))
    const real = [cases.slice(0, 1), cases.slice(1)], sources = [{ name: 'requests', cases: requests ? real[0] : null }, { name: 'incidents', cases: incidents ? real[1] : null }]
    const result = inbox(sources, projects, 100, limit, weaker)
    if (result === 'denied') { assert.equal(projects.length, 0); continue }
    const id = (row: Case) => JSON.stringify([row.project, row.origin, row.object, row.revision])
    const mine = (row: Case) => row.open && projects.includes(row.project!), sure = (row: Row) => row.revision !== null && (row.proven || row.origin === row.by)
    const wanted = (row: Row) => mine(row) && sure(row), unknown = (row: Row) => mine(row) && !sure(row)
    shown += result.rows.length
    // Each real open case in scope has exactly one row, or something says that the list is not whole.
    for (const row of cases) if (wanted(row) && result.rows.filter(item => item.id === id(row)).length !== 1 && !result.gaps.length) found.add('case lost')
    const sourceGap = result.gaps.some(gap => gap === 'requests' || gap === 'incidents')
    if (((requests && real[0].some(unknown)) || (incidents && real[1].some(unknown))) && !sourceGap) found.add('unnamed case hidden')
    if (result.rows.some(item => !cases.some(row => wanted(row) && id(row) === item.id))) found.add('case not allowed')
    if ((!requests || !incidents) && !sourceGap) found.add('silence hidden')
    if (result.rows.some(item => item.ageMs !== null && !cases.some(row => sure(row) && id(row) === item.id && row.openedMs === 100 - item.ageMs!))) found.add('invented age')
    const names = new Set(cases.filter((row, i) => wanted(row) && (i ? incidents : requests)).map(id))
    const silent = [...requests && !real[0].some(unknown) ? [] : ['requests'], ...incidents && !real[1].some(unknown) ? [] : ['incidents']]
    // What the sources that answered say about R, by project and origin: an open revision is in doubt when it is not the newest or also closed.
    const told = cases.filter((row, i) => sure(row) && projects.includes(row.project!) && (i ? incidents : requests))
    const doubts = [...names].filter(open => told.some(row => id(row) === open && told.some(other => other.project === row.project && other.origin === row.origin &&
      (other.revision! > row.revision! || (id(other) === open && !other.open))))).map(open => 'disagree ' + open)
    if (doubts.some(doubt => !result.gaps.includes(doubt))) found.add('disagreement hidden')
    if (JSON.stringify(result.gaps) !== JSON.stringify([...silent, ...doubts, ...names.size > limit ? ['more cases'] : []].sort())) found.add('wrong gaps')
    if (result.rows.length !== Math.min(limit, names.size)) found.add('case lost')
    const ages = result.rows.map(item => item.ageMs ?? -1)
    if (ages.some((age, i) => i > 0 && age > ages[i - 1])) found.add('wrong order')
    if (!weaker) assert.deepEqual(inbox([{ name: 'incidents', cases: sources[1].cases && [...sources[1].cases].reverse() }, sources[0]], projects, 100, limit), result)
  }
  return { count, shown, found: [...found].sort() }
}
