import { diff } from 'node:util'

/** A tracked file at a pinned revision. Omit text when the file is binary or unreadable. */
export type File = { path: string, digest: string, text?: string }
/** Expected digest from an approved regeneration, or null if it has yet to run. */
export type Generated = { path: string, expected: string | null }
/** Added, removed and moved lines, with generated files and uncounted paths reported separately. */
export type Delta = {
  added: number, removed: number, moved: number
  files: string[]
  generated: { path: string, lines: number }[]
  uncounted: string[]
}
type Run = { lines: string[], used: boolean[] }

const lines = (text: string) => text.split('\n').slice(0, text.endsWith('\n') || !text ? -1 : undefined)
const weight = (line: string) => line.replace(/[^\p{L}\p{N}]/gu, '').length

function tree(files: readonly File[]) {
  const byPath = new Map<string, File>()
  for (const file of files) {
    if (!file.path || !file.digest || byPath.has(file.path)) throw new Error('missing or duplicate tree entry')
    byPath.set(file.path, file)
  }
  return byPath
}

// Pair a removed block with an equal added block, using each line once. Like
// Git's moved-block rule, ignore blocks under 20 letters or digits, since a lone
// brace or import appearing elsewhere is not a move.
function countMoved(removed: Run[], added: Run[]) {
  // A diff can slide a block past an equal line, leaving that line at the other end.
  function slid(x: Run, end: number, y: Run, start: number) {
    let size = Math.min(end, y.lines.length - start)
    while (size && !y.lines.slice(start, start + size).every((line, i) =>
      line === x.lines[end - size + i] && !y.used[start + i] && !x.used[end - size + i])) size--
    x.used.fill(true, end - size, end)
    y.used.fill(true, start, start + size)
    return size
  }
  const places = new Map<string, [Run, number][]>()
  for (const run of removed) run.lines.forEach((line, i) => {
    if (weight(line)) places.set(line, [...places.get(line) ?? [], [run, i]])
  })
  let moved = 0
  for (const to of added) for (let i = 0; i < to.lines.length; i++) {
    if (to.used[i]) continue
    let best: { from: Run, a: number, b: number, size: number } | undefined
    for (const [from, at] of places.get(to.lines[i]) ?? []) {
      const same = (a: number, b: number) => a >= 0 && b >= 0 && a < from.lines.length && b < to.lines.length &&
        !from.used[a] && !to.used[b] && from.lines[a] === to.lines[b]
      if (!same(at, i)) continue
      let a = at, b = i, size = 1
      while (same(a - 1, b - 1)) { a--; b--; size++ }
      while (same(a + size, b + size)) size++
      if (!best || size > best.size) best = { from, a, b, size }
    }
    if (!best) continue
    const { from, a, b, size } = best
    if (to.lines.slice(b, b + size).reduce((sum, line) => sum + weight(line), 0) < 20) continue
    from.used.fill(true, a, a + size)
    to.used.fill(true, b, b + size)
    moved += size + slid(from, a, to, b + size) + slid(to, b, from, a + size)
  }
  return moved
}

function compare(base: readonly File[], head: readonly File[], generated: ReadonlySet<string>): Delta {
  const before = tree(base), after = tree(head)
  const delta: Delta = { added: 0, removed: 0, moved: 0, files: [], generated: [], uncounted: [] }
  const removed: Run[] = [], added: Run[] = [], gone = new Map<string, File[]>()
  const changed = [...new Set([...before.keys(), ...after.keys()])].sort()
    .filter(path => before.get(path)?.digest !== after.get(path)?.digest)
  for (const path of changed) {
    const old = before.get(path)
    if (old && !after.has(path) && !generated.has(path)) gone.set(old.digest, [...gone.get(old.digest) ?? [], old])
  }

  // An identical file is a move only when its source disappeared. A copy is growth.
  const renamed = new Set<string>()
  for (const path of changed) {
    const now = after.get(path)
    const source = now && !before.has(path) && !generated.has(path) && gone.get(now.digest)?.shift()
    if (!source) continue
    renamed.add(path).add(source.path)
    delta.moved += lines(now.text ?? '').length
  }

  for (const path of changed) {
    const old = before.get(path), now = after.get(path)
    const unread = (old && old.text === undefined) || (now && now.text === undefined)
    const from = lines(old?.text ?? ''), to = lines(now?.text ?? '')
    if (unread) delta.uncounted.push(path)
    if (generated.has(path)) {
      delta.generated.push({ path, lines: unread ? 0 : to.length - from.length })
      continue
    }
    delta.files.push(path)
    if (unread || renamed.has(path)) continue
    // Unchanged lines separate hunks. Each hunk has one removed and one added run.
    let minus: Run | undefined, plus: Run | undefined
    for (const [op, line] of diff(from, to) as [number, string][]) {
      if (op === 0) { minus = plus = undefined; continue }
      let run = op > 0 ? minus : plus // A positive entry exists only in the first input.
      if (!run) {
        run = { lines: [], used: [] }
        if (op > 0) removed.push(minus = run)
        else added.push(plus = run)
      }
      run.lines.push(line)
      run.used.push(false)
    }
  }
  const total = (runs: Run[]) => runs.reduce((sum, run) => sum + run.lines.length, 0)
  const blocks = countMoved(removed, added)
  delta.moved += blocks
  delta.added = total(added) - blocks
  delta.removed = total(removed) - blocks
  return delta
}

/**
 * Compare head with its parent and last release, separating moves, generated output and unread files.
 * A missing parent stops comparison. A missing release leaves the parent comparison available.
 */
export function compareTrees({ parent, release, head, generated }: {
  parent: readonly File[] | null, release: readonly File[] | null
  head: readonly File[], generated: readonly Generated[]
}) {
  if (!parent) throw new Error('missingBase')
  const paths = new Set(generated.map(file => file.path))
  if (paths.size !== generated.length) throw new Error('duplicate generated path')
  const now = tree(head)
  const drift: { path: string, expected: string, actual: string | null }[] = [], unverified: string[] = []
  for (const { path, expected } of generated) {
    const actual = now.get(path)?.digest ?? null
    if (expected === null) unverified.push(path)
    else if (actual !== expected) drift.push({ path, expected, actual })
  }
  return {
    parent: compare(parent, head, paths),
    release: release ? compare(release, head, paths) : 'missingBase' as const,
    drift, unverified,
  }
}
