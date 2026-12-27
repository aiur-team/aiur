import { createHash } from 'node:crypto'

/** A planned unit. Reusing a build across arms is valid, so the arm has its own identity. */
export type PlannedUnit = Readonly<{
  unitId: string, pairId?: string, assigned: string, expectedBuildDigest: string
}>

/** Immutable input references must pin the actual material. specDigest covers the population, instructions,
 * prompt, measurement and analysis plan. Pin the host rubric separately when using human judgment. */
export type StudyPlan = Readonly<{
  question: string, design: 'paired' | 'independent-two-group' | 'multi-arm'
  specDigest: string, metric: string, harnessDigest: string, base: string, rubricDigest?: string
  seed: number, cutoffMs: number, maxFailures: number, budgetMicros: number, stopRule: string
  units: readonly PlannedUnit[]
}>

/** A serializable worksheet. The order lists proposed unit IDs only. No unit has been issued. */
export type FrozenStudy = Readonly<{ plan: StudyPlan, order: readonly string[], studyDigest: string }>

const planFields = ['question', 'design', 'specDigest', 'metric', 'harnessDigest', 'base', 'rubricDigest',
  'seed', 'cutoffMs', 'maxFailures', 'budgetMicros', 'stopRule', 'units']
const unitFields = ['unitId', 'pairId', 'assigned', 'expectedBuildDigest']
const text = (s: unknown) => typeof s === 'string' && s.trim() !== '' && s.isWellFormed()

// Do not silently omit a new study choice or run getters from a supplied worksheet.
function record(value: object, fields: string[]) {
  return value && typeof value === 'object' &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null) &&
    Reflect.ownKeys(value).every(key => typeof key === 'string' && fields.includes(key) &&
      Object.hasOwn(Object.getOwnPropertyDescriptor(value, key)!, 'value'))
}

function item<T>(list: readonly T[], index: number): T | undefined {
  return Object.getOwnPropertyDescriptor(list, index)?.value
}

function canonical(input: StudyPlan) {
  if (!record(input, planFields)) return
  const { question, design, specDigest, metric, harnessDigest, base, rubricDigest,
    seed, cutoffMs, maxFailures, budgetMicros, stopRule } = input
  if (![question, specDigest, metric, harnessDigest, base, stopRule].every(text)) return
  if (rubricDigest !== undefined && !text(rubricDigest)) return
  if (![seed, cutoffMs, maxFailures, budgetMicros].every(n => Number.isSafeInteger(n) && n >= 0)) return
  if (!['paired', 'independent-two-group', 'multi-arm'].includes(design)) return
  if (!Array.isArray(input.units) || !input.units.length) return

  const ids = new Set<string>(), arms = new Set<string>()
  const units: PlannedUnit[] = []
  for (let i = 0; i < input.units.length; i++) {
    const row = item(input.units, i)
    if (!row || !record(row, unitFields)) return
    const { unitId, pairId, assigned, expectedBuildDigest } = row
    if (![unitId, assigned, expectedBuildDigest].every(text) || ids.has(unitId)) return
    if ((design === 'paired' || pairId !== undefined) && !text(pairId)) return
    ids.add(unitId)
    arms.add(assigned)
    units.push(Object.freeze({ unitId, ...(pairId !== undefined && { pairId }), assigned, expectedBuildDigest }))
  }
  if (design !== 'multi-arm' && arms.size !== 2) return
  units.sort((a, b) => a.unitId < b.unitId ? -1 : 1)
  return Object.freeze({ question, design, specDigest, metric, harnessDigest, base,
    ...(rubricDigest !== undefined && { rubricDigest }), seed, cutoffMs, maxFailures, budgetMicros,
    stopRule, units: Object.freeze(units) })
}

// Match the BO-05 worksheet's seeded shuffle and coin toss within each pair.
function arrange({ units, design, seed }: StudyPlan) {
  let state = seed >>> 0
  function draw() {
    state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0
    return state >>> 16
  }
  const grouped = Map.groupBy(units, row => design === 'paired' ? row.pairId! : row.unitId)
  const keys = [...grouped.keys()].sort()
  for (let i = keys.length - 1; i > 0; i--) {
    const j = draw() % (i + 1)
    const item = keys[i]
    keys[i] = keys[j]
    keys[j] = item
  }
  const order: string[] = []
  for (const key of keys) {
    const group = grouped.get(key)!
    if (design === 'paired') {
      if (group.length !== 2 || group[0].assigned === group[1].assigned) return
      if (draw() % 2) group.reverse()
    }
    for (const row of group) order.push(row.unitId)
  }
  return Object.freeze(order)
}

/**
 * Freeze a synthetic study for offline review. This preview never assigns work or grants permission.
 * @param plan - The worksheet and pinned inputs. Seed and limits are nonnegative safe integers.
 * @param rows - Optional prior observations. Check only their study identity, leaving outcomes untouched.
 * @returns A frozen copy with its SHA-256 digest, invalid for a malformed plan or mismatchedSpec for foreign rows.
 */
export function defineStudy(plan: StudyPlan, rows: readonly { studyDigest: string }[] = []):
  FrozenStudy | 'invalid' | 'mismatchedSpec' {
  const canonicalPlan = canonical(plan)
  if (!canonicalPlan) return 'invalid'
  const order = arrange(canonicalPlan)
  if (!order) return 'invalid'
  const encoded = JSON.stringify(['study-v1', canonicalPlan, order])
  const studyDigest = createHash('sha256').update(encoded).digest('hex')
  if (!Array.isArray(rows)) return 'mismatchedSpec'
  for (let i = 0; i < rows.length; i++) {
    const row = item(rows, i)
    if (!row || Object.getOwnPropertyDescriptor(row, 'studyDigest')?.value !== studyDigest) return 'mismatchedSpec'
  }
  return Object.freeze({ plan: canonicalPlan, order, studyDigest })
}
