import { validateOperation, type Selection } from './declaration.ts'

/** A completed example and the result it exercised. Omit the error for a success. */
export type Exercised = { id: string, operation: string, major: number, error?: string }
/** A successful result or named error for one major version of an operation. */
export type Outcome = { operation: string, major: number, error?: string }
/** Stale examples and declared outcomes still missing a completed example. */
export type Coverage = {
  // Examples whose operation, major or error code is no longer declared.
  stale: (Exercised & { missing: 'operation' | 'error' })[]
  // Declared outcomes that no example exercised.
  uncovered: Outcome[]
}

const key = (operation: string, major: number, error?: string) => JSON.stringify([operation, major, error])

/** Compare declarations with examples that actually ran, without loading the implementing packages. */
export function checkExamples(declarations: readonly unknown[], exercised: readonly Exercised[]):
  Coverage | { invalid: string } {
  if (!declarations.length) return { invalid: 'declarations' }
  const selected: Selection[] = []
  const declared = new Map<string, Outcome>()
  for (const [i, data] of declarations.entries()) {
    const found = validateOperation(data, selected)
    const at = 'declarations[' + i + ']'
    if (typeof found === 'string') return { invalid: at + ': ' + found }
    if ('invalid' in found) return { invalid: at + '.' + found.invalid }
    selected.push(found)
    const { id: operation, major } = found
    declared.set(key(operation, major), { operation, major })
    for (const error of (data as { errorCodes: string[] }).errorCodes)
      declared.set(key(operation, major, error), { operation, major, error })
  }

  const stale: Coverage['stale'] = [], covered = new Set<string>(), ids = new Set<string>()
  for (const [i, example] of exercised.entries()) {
    const { id, operation, major, error } = example
    // One ID names one example. A reused ID cannot stand for two outcomes.
    if (!id || ids.has(id)) return { invalid: 'exercised[' + i + '].id' }
    ids.add(id)
    if (!declared.has(key(operation, major))) stale.push({ ...example, missing: 'operation' })
    else if (!declared.has(key(operation, major, error))) stale.push({ ...example, missing: 'error' })
    else covered.add(key(operation, major, error))
  }
  return { stale, uncovered: [...declared].filter(([name]) => !covered.has(name)).map(([, outcome]) => outcome) }
}
