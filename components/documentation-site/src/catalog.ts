type Release = { package: string, operation: string, major: number, version: string, digest: string }
type Declaration = Release & { group: string, component: string, claim: 'live' | 'proposed' }
type Example = { input: string, result: string }
type Proof = Release & { example?: Example }
type Walkthrough = { group: string, steps: readonly Release[] }

/**
 * One build's public declarations, verified artifacts and ordered walkthroughs.
 * The release owner attests the operation and the public example on that exact artifact.
 * Major identifies the operation contract. Version identifies the package.
 */
export type CatalogInput = {
  declarations: readonly Declaration[]
  evidence: readonly Proof[]
  walkthroughs: readonly Walkthrough[]
}

type Row = Readonly<Omit<Declaration, 'claim'> & (
  { state: 'installable', example: Readonly<Example> } | { state: 'proposed', example?: never }
)>
type Problem = { code: 'unsupported_claim' | 'missing_example' | 'duplicate', target: string }

const text = (s: unknown): s is string => typeof s === 'string' && s.trim() !== '' && s.isWellFormed()
const operation = (r: Release) => JSON.stringify([r.package, r.operation, r.major])
const artifact = (r: Release) => JSON.stringify([r.package, r.operation, r.major, r.version, r.digest])
const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0

// Read only the public fields, even when the input is a larger research or registry record.
function identity(value: Release) {
  if (!value) return
  const { package: name, operation, major, version, digest } = value
  if (![name, operation, version, digest].every(text) || !Number.isSafeInteger(major) || major < 1) return
  return { package: name, operation, major, version, digest }
}

function examples(evidence: readonly Proof[]) {
  const result = new Map<string, Example | null>()
  for (const item of evidence) {
    const release = identity(item)
    if (!release) continue
    const key = artifact(release)
    const { input, result: output } = item.example ?? {}
    const value = text(input) && text(output) ? Object.freeze({ input, result: output }) : null
    const prior = result.get(key)
    // Conflicting examples must not depend on which proof arrived first.
    result.set(key, prior === undefined || (prior?.input === value?.input && prior?.result === value?.result) ? value : null)
  }
  return result
}

function resolveSteps(guides: readonly Walkthrough[], groups: Set<string>, rows: readonly Row[],
  rejected: Set<string>, problems: Problem[]) {
  const byRelease = new Map(rows.map(row => [artifact(row), row]))
  const indexed = new Map<string, readonly Release[] | null>()
  for (const guide of guides) {
    const { group, steps } = guide ?? {}
    if (!text(group)) {
      problems.push({ code: 'missing_example', target: 'walkthrough' })
      continue
    }
    indexed.set(group, indexed.has(group) ? null : steps ?? [])
  }
  const result = []
  for (const group of [...new Set([...groups, ...indexed.keys()])].sort()) {
    const refs = indexed.get(group)
    if (!refs || !Array.isArray(refs) || !refs.length || !groups.has(group)) {
      problems.push({ code: refs === null ? 'duplicate' : 'missing_example', target: group })
      continue
    }
    const steps = []
    for (const ref of refs) {
      const release = identity(ref), key = release ? artifact(release) : ''
      const row = byRelease.get(key)
      if (!row) {
        if (!rejected.has(key)) problems.push({ code: 'missing_example', target: group })
        break
      }
      steps.push(row)
    }
    if (steps.length !== refs.length) continue
    if (!steps.some(row => row.group === group)) problems.push({ code: 'missing_example', target: group })
    else result.push(Object.freeze({ group, steps: Object.freeze(steps) }))
  }
  return Object.freeze(result)
}

/**
 * Project one release snapshot into immutable page, search and agent records for a static build.
 * @param input - Public identities and checked example text. Other research fields stay private.
 * @returns Reject publication on any problem. Unrelated records remain discoverable, while
 * unverified live claims and incomplete walkthroughs are absent. A proposal's version and
 * digest are unverified declaration fields. Proposals have no runnable example.
 */
export function publicCatalog(input: CatalogInput) {
  const declarations = [...input.declarations], evidence = [...input.evidence], guides = [...input.walkthroughs ?? []]
  const proofs = examples(evidence)
  const entries = new Map<string, Declaration[]>()
  const problems: Problem[] = [], groups = new Set<string>()
  if (!declarations.length) problems.push({ code: 'missing_example', target: 'catalog' })
  for (const entry of declarations) {
    const release = identity(entry)
    const { group, component, claim } = entry ?? {}
    if (!release || !text(group) || !text(component)) {
      problems.push({ code: 'unsupported_claim', target: 'declaration' })
      continue
    }
    const key = operation(release), claims = entries.get(key) ?? []
    claims.push({ ...release, group, component, claim })
    entries.set(key, claims)
    groups.add(group)
  }

  const rejected = new Set<string>(), rows: Row[] = []
  for (const [, claims] of [...entries].sort(([a], [b]) => compare(a, b))) {
    const { claim, ...entry } = claims[0]
    const key = artifact(entry), example = proofs.get(key)
    const target = entry.package + ' ' + entry.operation + '@' + entry.major
    if (claims.length > 1) {
      problems.push({ code: 'duplicate', target })
      for (const duplicate of claims) rejected.add(artifact(duplicate))
      continue
    } else if (claim === 'proposed') {
      rows.push(Object.freeze({ ...entry, state: 'proposed' }))
      continue
    } else if (claim !== 'live' || example === undefined) problems.push({ code: 'unsupported_claim', target })
    else if (!example) problems.push({ code: 'missing_example', target })
    else {
      rows.push(Object.freeze({ ...entry, state: 'installable', example }))
      continue
    }
    rejected.add(key)
  }
  const components = new Map<string, Row[]>()
  for (const row of rows) {
    const key = JSON.stringify([row.group, row.component])
    const operations = components.get(key) ?? []
    operations.push(row)
    components.set(key, operations)
  }
  const pages = Object.freeze([...components.values()].map(operations => Object.freeze({
    group: operations[0].group, component: operations[0].component, operations: Object.freeze(operations),
  })))
  const walkthroughs = resolveSteps(guides, groups, rows, rejected, problems)
  return Object.freeze({
    pages, searchRows: Object.freeze(rows), agentIndex: Object.freeze({ scope: 'public', components: pages }),
    walkthroughs, problems: Object.freeze(problems.map(problem => Object.freeze(problem))),
  })
}
