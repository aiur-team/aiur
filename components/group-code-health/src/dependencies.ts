/** One import as the language tool resolved it. Null means that the tool could not find the file. */
export type Import = { from: string, as: string, to: string | null, language: string }
/** One declared implementation of an operation. */
export type Operation = { id: string, major: number, owner: string, file: string }
/**
 * What the language tools recorded at one pinned revision. Write every path in one form, relative to the
 * repository. Leave out platform and third-party imports. An own package that resolves to another copy must stay.
 */
export type Graph = {
  owners: Readonly<Record<string, string>> // each file with its one owner
  exports: readonly string[] // files that other owners may import
  imports: readonly Import[]
  operations: readonly Operation[]
  unread: readonly string[] // languages that were not read completely
}
/** An import that reaches a private file of another owner. */
export type PrivateImport = { from: string, to: string, consumer: string, owner: string }
/** Every declaration of one operation and major. */
export type Duplicate = { id: string, major: number, declarations: { owner: string, file: string }[] }

const order = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0
const filled = (value: unknown): value is string => typeof value === 'string' && value.trim() !== ''
const key = (...parts: unknown[]) => JSON.stringify(parts)
const byText = <T extends object>(items: readonly T[]) =>
  [...new Map(items.map(item => [JSON.stringify(item), item]))].sort(([a], [b]) => order(a, b)).map(([, item]) => item)

function read({ owners, exports, imports, operations, unread }: Graph) {
  // A blank name is no owner, and neither is what every object inherits under a name such as constructor.
  const ownerOf = (file: string | null) => file !== null && filled(owners[file]) ? owners[file] : undefined
  const open = new Set(exports), gaps = unread.map(language => language + ' was not read completely')
  const links = new Map<string, Set<string>>(), forbidden: PrivateImport[] = []
  for (const { from, as, to, language } of imports) {
    // The tool that read this import is not known, so nobody can say what else it left out. The edge itself still counts.
    if (!filled(language)) gaps.push(from + ' imports ' + as + ', and its language is unknown')
    const consumer = ownerOf(from), owner = ownerOf(to)
    if (to === null || !consumer || !owner) {
      gaps.push(from + ' imports ' + as + (to === null ? ', which was not found' : ' from ' + to + ', and an owner is unknown'))
      continue
    }
    if (consumer === owner) continue
    links.set(consumer, (links.get(consumer) ?? new Set()).add(owner))
    if (!open.has(to)) forbidden.push({ from, to, consumer, owner })
  }

  const claims = new Map<string, Operation[]>()
  for (const row of operations) {
    const { id, major, owner, file } = row
    if (!filled(id) || !filled(owner) || !filled(file) || !Number.isSafeInteger(major) || major < 0) gaps.push('An operation in ' + (filled(file) ? file : 'an unknown file') + ' has no complete name')
    else claims.set(key(id, major), [...claims.get(key(id, major)) ?? [], row])
  }

  // A link lies on a cycle when its end leads back to its start.
  const cycles: { from: string, to: string }[] = []
  for (const [from, ends] of links) for (const to of ends) {
    const reached = new Set([to])
    for (const owner of reached) for (const next of links.get(owner) ?? []) reached.add(next)
    if (reached.has(from)) cycles.push({ from, to })
  }
  return { gaps: [...new Set(gaps)].sort(order), forbidden: byText(forbidden), claims, cycles: byText(cycles) }
}

/**
 * Report private imports, second implementations and cycles between owners that the head adds to the base.
 * It checks every import, because a changed export or owner can break a consumer that did not change.
 * Callers of one operation are not duplicates, and two majors may exist side by side.
 * @returns `blocked` if something is new, also when other parts were not read. `incompleteGraph` if a gap
 * could hide something, and `clean` otherwise. `unsure` holds what a gap in the base may have hidden before.
 * @throws If there is no base.
 */
export function inspectEdges({ base, head }: { base: Graph | null, head: Graph }) {
  if (!base) throw new Error('missingBase')
  const before = read(base), after = read(head), hidden = before.gaps.length > 0

  // The same files under another owner are a new problem.
  const old = new Set(before.forbidden.map(edge => JSON.stringify(edge)))
  const baseline = after.forbidden.filter(edge => old.has(JSON.stringify(edge)))
  const listed = new Set(base.imports.map(({ from, to }) => key(from, to)))
  const lost = new Set(base.imports.filter(({ to }) => to === null).map(({ from }) => from))
  const unreadBefore = new Set(head.imports.filter(({ language }) => filled(language) ? base.unread.includes(language) : base.unread.length > 0).map(({ from, to }) => key(from, to)))
  const mayBeOld = ({ from, to }: PrivateImport) => !listed.has(key(from, to)) && (lost.has(from) || unreadBefore.has(key(from, to)))
  const violations = after.forbidden.filter(edge => !old.has(JSON.stringify(edge)))

  const duplicates: Duplicate[] = [], unsureDuplicates: Duplicate[] = []
  for (const [name, rows] of after.claims) {
    if (rows.length < 2) continue
    const known = before.claims.get(name) ?? []
    const times = (list: Operation[], { owner, file }: Operation) => list.filter(row => row.owner === owner && row.file === file).length
    // Removing one of three adds nothing.
    if (!rows.some(row => times(rows, row) > times(known, row))) continue
    const declarations = rows.map(({ owner, file }) => ({ owner, file })).sort((a, b) => order(key(a.file, a.owner), key(b.file, b.owner)))
    const unseen = hidden && rows.some(({ file }) => !known.some(row => row.file === file))
    ;(unseen ? unsureDuplicates : duplicates).push({ id: rows[0].id, major: rows[0].major, declarations })
  }

  const circled = new Set(before.cycles.map(link => JSON.stringify(link)))
  const cycles = after.cycles.filter(link => !circled.has(JSON.stringify(link)))
  const found = { violations: violations.filter(edge => !mayBeOld(edge)), duplicates: byText(duplicates), cycles: hidden ? [] : cycles }
  const unsure = { violations: violations.filter(mayBeOld), duplicates: byText(unsureDuplicates), cycles: hidden ? cycles : [] }
  const doubt = Object.values(unsure).some(list => list.length > 0)
  const gaps = [...after.gaps, ...(doubt ? before.gaps.map(gap => 'Base: ' + gap) : [])]
  const kind = Object.values(found).some(list => list.length > 0) ? 'blocked' as const : gaps.length > 0 ? 'incompleteGraph' as const : 'clean' as const
  return { kind, ...found, baseline, unsure, gaps }
}
