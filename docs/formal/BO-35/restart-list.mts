import assert from 'node:assert/strict'

export type Listed = { id: string, project: 'P' | 'Q' | null, active: boolean }
// Each page is one read with the projects that were permitted at that moment. null is a page that could not be read.
// The last read decides what may be shown. An empty scope is refused, because it could look like an empty list.
export type Page = { scope: readonly string[], rows: readonly Listed[] | null }

/** The open outages that the reader may see now, and the pages that are missing. */
export function openOutages(pages: readonly Page[], weaker?: 'a missing page is empty' | 'show all projects' | 'show closed outages' | 'keep what the first page allowed' | 'ignore a wider scope' |
  'drop a row without a name') {
  const last = pages.at(-1)?.scope
  if (!last?.length) return 'denied'
  const may = (page: Page, row: Listed) => weaker === 'show all projects' || (page.scope.includes(row.project!) && (last.includes(row.project!) || weaker === 'keep what the first page allowed'))
  const rows = pages.flatMap(page => (page.rows ?? []).filter(row => row.id && (row.active || weaker === 'show closed outages') && may(page, row)))
  // A row without a project or an ID could be an open outage that he may see.
  const named = (page: Page) => weaker === 'drop a row without a name' || page.rows!.every(row => row.project && (row.id || !last.includes(row.project)))
  // A project that was permitted only later is missing on the earlier page.
  const whole = (page: Page) => page.rows ? named(page) && (weaker === 'ignore a wider scope' || last.every(project => page.scope.includes(project))) : weaker === 'a missing page is empty'
  return { open: [...new Set(rows.map(row => row.project + '/' + row.id))].sort(), gaps: pages.flatMap((page, i) => whole(page) ? [] : ['page ' + (i + 1)]) }
}

/** Every set of four outages over two pages. */
export function lists(weaker?: Parameters<typeof openOutages>[1]) {
  const kinds = [null, ...(['P', 'Q'] as const).flatMap(project => [true, false].map(active => ({ project, active }))), { project: null, active: true }]
  const scopes = [['P'], ['Q'], ['P', 'Q']], found = new Set<string>()
  let count = 0, whole = 0
  // One row without a project on each page is enough.
  const known = kinds.slice(0, 5), rows = kinds.flatMap(a => known.flatMap(b => kinds.flatMap(c => known.map(d => [a, b, c, d].map((kind, i) => kind && { id: 'i' + i, ...kind })))))
  for (const row of rows) for (const first of [true, false]) for (const second of [true, false]) for (const early of scopes) for (const late of scopes) {
    const real = [row.slice(0, 2), row.slice(2)].map(page => page.filter(item => item !== null))
    const result = openOutages([{ scope: early, rows: first ? real[0] : null }, { scope: late, rows: second ? real[1] : null }], weaker)
    assert.ok(result !== 'denied')
    count++
    if (!result.gaps.length) whole++
    // Every real open outage that he may see now is listed, or its page is a gap. Nothing else is listed.
    for (const [i, page] of real.entries()) for (const item of page) {
      if (!item.project) { if (!result.gaps.includes('page ' + (i + 1))) found.add('unknown outage hidden'); continue }
      const shown = result.open.includes(item.project + '/' + item.id), wanted = item.active && late.includes(item.project)
      if (shown && !wanted) found.add(item.active ? 'private outage shown' : 'closed outage shown')
      if (!shown && wanted && !result.gaps.includes('page ' + (i + 1))) found.add('open outage lost')
    }
    if (first && second && early.length === 2 && row.every(item => item?.project !== null) && result.gaps.length) found.add('invented gap')
  }
  return { count, whole, found: [...found] }
}
