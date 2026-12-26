// Planning in BO-19: the first steps of a graph, and one owner for each finding.
export type Step = { id: string, by: string, needs: readonly string[], reviews?: string }
/** The first steps that may start, or why nothing starts. Finished steps are not offered again. */
export function plan(steps: readonly Step[], done: ReadonlySet<string>) {
  const byId = new Map(steps.map(item => [item.id, item]))
  const incomplete = ({ id, by, needs, reviews }: Step) => !id || !by || (reviews !== undefined && !needs.includes(reviews)) || needs.some(need => !byId.has(need))
  if (byId.size !== steps.length || steps.some(incomplete)) return 'invalid'
  if (steps.some(({ by, reviews }) => reviews !== undefined && byId.get(reviews)!.by === by)) return 'self review'
  const placed = new Set<string>()
  for (let size = -1; size !== placed.size;) {
    size = placed.size
    for (const { id, needs } of steps) if (needs.every(need => placed.has(need))) placed.add(id)
  }
  if (placed.size !== steps.length) return 'cycle'
  // A step that finished before its needs is no proof.
  if ([...done].some(id => !byId.has(id) || byId.get(id)!.needs.some(need => !done.has(need)))) return 'invalid'
  return steps.filter(({ id, needs }) => !done.has(id) && needs.every(need => done.has(need))).map(({ id }) => id).sort()
}
/** The text that names one graph. The written order does not change it. */
export const definition = (steps: readonly Step[]) => JSON.stringify(steps.map(({ id, by, needs, reviews }) => [id, by, [...new Set(needs)].sort(), reviews ?? null])
  .sort((a, b) => a[0]! < b[0]! ? -1 : 1))

export type Finding = { project: string, finding: string, owner: string, nextWindow: 'gone' | 'still there' | 'not measured' | undefined }
/** One owner and one check for each finding of a project. */
export function checkpoint(rows: readonly Finding[]) {
  if (rows.some(row => !row.project || !row.finding || !row.owner)) return 'invalid'
  const same = Map.groupBy(rows, ({ project, finding }) => JSON.stringify([project, finding]))
  return [...same].sort(([a], [b]) => a < b ? -1 : 1).map(([key, copies]) => {
    const owners = new Set(copies.map(({ owner }) => owner))
    const seen = new Set(copies.map(({ nextWindow }) => nextWindow).filter(value => value === 'gone' || value === 'still there'))
    return { key, owner: owners.size === 1 ? [...owners][0] : 'conflict', check: seen.size !== 1 ? 'open' : seen.has('gone') ? 'verified' : 'failed' }
  })
}
