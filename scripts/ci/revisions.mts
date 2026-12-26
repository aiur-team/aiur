import { execFileSync } from 'node:child_process'

export type Tree = Map<string, { oid: string, code: string }>
const revision = /^[a-f0-9]{40}$/
const git = (args: string[], input?: string) => execFileSync('git', args, { input, maxBuffer: 64 * 1024 * 1024 })

// Inspect objects, never import a previous revision or check it out over the tree being tested.
export function snapshot(ref: string): Tree {
  if (ref !== 'HEAD' && !revision.test(ref)) throw Error('Invalid Git revision')
  const result: Tree = new Map()
  const sources: string[] = []
  for (const row of git(['ls-tree', '-r', '-z', ref]).toString().split('\0').filter(Boolean)) {
    const match = /^(100644|100755) blob ([0-9a-f]{40})\t([^\u0000-\u001f\u007f]+)$/.exec(row)
    if (!match || row.includes('\uFFFD')) throw Error('Expected ordinary tracked files with UTF-8 names')
    const [, mode, id, path] = match
    result.set(path, { oid: mode + ':' + id, code: '' })
    if (/^components\/.*(?:\.[cm]?[tj]sx?|\/package\.json)$|^scripts\/packages\/cases\/.*\.mjs$|^docs\/formal\/flows\/.*\.mts$/.test(path))
      sources.push(path)
  }
  if (!sources.length) return result
  const ids = sources.map(path => result.get(path)!.oid.slice(7))
  const batch = git(['cat-file', '--batch'], ids.join('\n') + '\n')
  let start = 0
  for (const [i, path] of sources.entries()) {
    const newline = batch.indexOf(10, start)
    const [id, type, size] = batch.toString('utf8', start, newline).split(' ')
    if (id !== ids[i] || type !== 'blob' || !/^\d+$/.test(size)) throw Error('Incomplete source ' + path)
    const end = newline + 1 + Number(size)
    if (batch[end] !== 10) throw Error('Incomplete blob ' + path)
    result.get(path)!.code = batch.toString('utf8', newline + 1, end)
    start = end + 1
  }
  return result
}

/** A move is both a deletion and an addition, even when the bytes match. */
export function compare(before: Tree, after: Tree) {
  return [...new Set([...before.keys(), ...after.keys()])]
    .filter(path => before.get(path)?.oid !== after.get(path)?.oid).sort()
}

export function baseTree(ref: string) {
  if (!revision.test(ref)) throw Error('Expected a full base revision')
  if (!/^0+$/.test(ref)) {
    try {
      return snapshot(ref)
    } catch (error) {
      console.error('Cannot inspect base. Running all checks.', String(error).split('\n')[0])
    }
  }
}
