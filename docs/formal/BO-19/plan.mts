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

// version: 1 is the first digest of the window, and a correction has a higher one. exposed: how many attempts really used the change.
export type Finding = { project: string, finding: string, owner: string, nextWindow: 'gone' | 'still there' | 'not measured' | undefined
  version: number, exposed: number | undefined }
export type WeakerCheck = 'one clean copy is enough' | 'zero attempts prove a fix' | 'the first digest still counts' | 'a correction asks again'

/** One owner and one check for each finding of a project. ask: a person needs a Request, because this finding never had one. */
export function checkpoint(rows: readonly Finding[], asked: ReadonlySet<string> = new Set(), weaker?: WeakerCheck) {
  if (rows.some(row => !row.project || !row.finding || !row.owner || !Number.isSafeInteger(row.version) || row.version < 1)) return 'invalid'
  const same = Map.groupBy(rows, ({ project, finding }) => JSON.stringify([project, finding]))
  return [...same].sort(([a], [b]) => a < b ? -1 : 1).map(([key, all]) => {
    const owners = new Set(all.map(({ owner }) => owner)), newest = Math.max(...all.map(({ version }) => version))
    const copies = weaker === 'the first digest still counts' ? all.filter(({ version }) => version === 1) : all.filter(({ version }) => version === newest)
    // A window in which nobody used the change says nothing about it.
    const seen = copies.map(({ nextWindow, exposed }) => Number(exposed) > 0 || weaker === 'zero attempts prove a fix' ? nextWindow : undefined)
    // A copy that was not measured leaves the check open. A reader who still saw the problem is proof enough that it is not fixed.
    const clean = weaker === 'one clean copy is enough' ? seen.includes('gone') : seen.every(value => value === 'gone')
    const check = clean && !seen.includes('still there') ? 'verified' : seen.includes('still there') && !seen.includes('gone') ? 'failed' : 'open'
    const ask = !asked.has(key) || (weaker === 'a correction asks again' && newest > 1 && check === 'open')
    return { key, owner: owners.size === 1 ? [...owners][0] : 'conflict', check, ask }
  })
}
