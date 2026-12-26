import { isDeepStrictEqual } from 'node:util'

/** One required operation and environment. Formal checks also bind an approved rule and scope. */
export type CaseId = {
  operation: string
  environment: string
  kind: 'fixture' | 'live' | 'model' | 'bounded' | 'theorem'
  checkRef?: string
}
/** A producer’s report for one attempt. Repeated deliveries retain their observation ID. */
export type Observation = {
  observationId: string
  id: CaseId
  digest: string
  producer: string
  // Unique within a producer and case. Include the job run as well as its retry number.
  attempt: string
  order?: number
  result: 'pass' | 'fail' | 'skipped' | 'unknown'
  evidence: string
}

function key(id: CaseId) {
  return JSON.stringify([id.operation, id.environment, id.kind, id.checkRef])
}

function verdict(rows: Observation[]) {
  if (!rows.length) return 'unverified'
  let current = rows[0]
  if (rows.length > 1) {
    // Only confirmed order can distinguish a rerun from late delivery.
    if (rows.some(row => row.order === undefined)) return 'unverified'
    const attempts = new Set<string>()
    for (const row of rows) {
      // Exact redeliveries were removed by observation ID. A second report
      // for one attempt is disputed even if a later job has finished.
      const identity = JSON.stringify([row.producer, row.attempt])
      if (attempts.has(identity)) return 'unverified'
      attempts.add(identity)
      if (row.order! > current.order!) current = row
    }
    if (rows.some(row => row !== current && row.order === current.order)) return 'unverified'
  }
  if (!current.evidence.trim()) return 'unverified'
  if (current.result === 'fail') return 'failed'
  if (current.result !== 'pass') return 'unverified'
  if (rows.some(row => row.result === 'fail' && row.evidence === current.evidence)) return 'unverified'
  return 'passed'
}

/**
 * Classify the approved cases at one digest using authenticated observations.
 * @returns Case results and history, or `invalid_evidence` for invalid scope, identifiers or conflicting copies.
 */
export function assess({ digest, required, observations }: {
  digest: string, required: readonly CaseId[], observations: readonly Observation[]
}) {
  if (!digest || !required.length) return 'invalid_evidence'
  const cases = new Map(required.map(id => [key(id), id]))
  const seen = new Map<string, Observation>()
  const groups = new Map<string, Observation[]>()
  const history: Observation[] = []
  for (const row of observations) {
    if (!row.observationId || !row.producer || !row.attempt ||
        (row.order !== undefined && (!Number.isSafeInteger(row.order) || row.order < 0))) {
      return 'invalid_evidence'
    }
    const prior = seen.get(row.observationId)
    if (prior) {
      if (!isDeepStrictEqual(prior, row)) return 'invalid_evidence'
      continue
    }
    seen.set(row.observationId, row)
    const name = key(row.id)
    if (row.digest !== digest || !cases.has(name)) continue
    history.push(row)
    const group = groups.get(name) ?? []
    group.push(row)
    groups.set(name, group)
  }

  const passed: CaseId[] = [], failed: CaseId[] = [], unverified: CaseId[] = []
  const report = { passed, failed, unverified, history }
  for (const [name, id] of cases) {
    const formal = id.kind === 'model' || id.kind === 'bounded' || id.kind === 'theorem'
    if (formal && !id.checkRef?.trim()) unverified.push(id)
    else report[verdict(groups.get(name) ?? [])].push(id)
  }
  return report
}
