// One row per inspected file, including an empty match list for unowned files.
// The caller supplies the matcher’s specificity (V0 uses literal prefix length).
export type Ownership = {
  path: string
  matches: readonly { owner: string, specificity: number }[]
}

type Finding = { path: string, kind: 'unowned' | 'ambiguous', owners: string[] }

function findings(rows: readonly Ownership[]) {
  const paths = new Set<string>()
  const problems = new Map<string, Finding>()
  for (const { path, matches } of rows) {
    if (!path || paths.has(path)) throw new Error('missing or duplicate ownership path')
    paths.add(path)
    const winners = new Set<string>()
    let best = -1
    for (const { owner, specificity } of matches) {
      if (!owner || !Number.isSafeInteger(specificity) || specificity < 0) {
        throw new Error('invalid ownership match for ' + path)
      }
      if (specificity > best) {
        winners.clear()
        best = specificity
      }
      if (specificity === best) winners.add(owner)
    }
    if (winners.size !== 1) {
      problems.set(path, {
        path, kind: winners.size === 0 ? 'unowned' : 'ambiguous', owners: [...winners].sort(),
      })
    }
  }
  return problems
}

// Only findings still present at the head can be inherited. A changed set
// of tied owners needs review even when the path and violation kind match.
export function inspectOwners({ base, head }: {
  base: readonly Ownership[] | null, head: readonly Ownership[]
}) {
  if (!base) throw new Error('missingBase')
  const previous = findings(base)
  const current = findings(head)
  const baseline: Finding[] = []
  const violations: Finding[] = []
  for (const path of [...current.keys()].sort()) {
    const before = previous.get(path)
    const after = current.get(path)!
    if (before?.kind === after.kind && before.owners.length === after.owners.length &&
        before.owners.every((owner, index) => owner === after.owners[index])) {
      baseline.push(after)
    } else {
      violations.push(after)
    }
  }
  return { baseline, violations, blocked: violations.length > 0 }
}
