const text = value => typeof value === 'string'
const path = value => Array.isArray(value) && value.length === 3 && value.every(text)

function record(required, optional = {}) {
  return value => value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.entries(required).every(([key, accepts]) => accepts(value[key]))
    && Object.keys(value).every(key =>
      Object.hasOwn(required, key) || (Object.hasOwn(optional, key) && optional[key](value[key])))
}

// Only reviewed labels and comparisons can ship. Raw failure inputs stay in the source project.
const publishable = record({
  view: value => value === 'history',
  id: text, subject: text, rule: text, method: text, kind: text, checker: text,
  digest: text, status: text, reason: text, assumptions: text, bounds: text, outside: text,
}, {
  checked: Number.isSafeInteger, advisory: text, warning: text,
  change: record({ previous: text, current: text, summary: text }),
  trace: record({ start: text, decision: text, checked: path, challenge: path }),
})

/** Refuse the whole publication before bundling. Verify owns the meaning of each result. */
export function publicHistory(proofs) {
  if (!Array.isArray(proofs) || !proofs.length) throw new Error('Missing public Verify history')
  const index = proofs.findIndex(proof => !publishable(proof))
  if (index !== -1) throw new Error('Unexpected public Verify history record at index ' + index)
  return proofs
}
