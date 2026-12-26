// A read-only child of verify-models.mjs. Only reviewed models run here.
import assert from 'node:assert/strict'
import { checkSelection } from '../components/verify/tools/check.mts'
import { catalog, validate, validateFlow } from '../docs/formal/catalog.mts'

const requested = process.argv.slice(2)
if (!requested.length) throw Error('Expected model IDs')
const report = await checkSelection(requested, (id, model) => {
  const { contract } = model
  const changed = fields => ({ ...model, contract: { ...contract, ...fields } })
  const row = catalog.find(entry => entry.id === id)
  if (row) {
    assert.throws(() => validate(row, changed({ tickets: {} })), /obligations/)
    assert.throws(() => validate(row, changed({ invariants: [] })), /invariants/)
    assert.throws(() => validate(row, changed({ assumptions: Array(1) })), /assumptions/)
    assert.throws(() => validate(row, changed({ owner: 'wrong' })), /owner/)
  } else {
    assert.throws(() => validateFlow(id, changed({ flow: 'other' })), /flow mismatch/)
    assert.throws(() => validateFlow(id, changed({ owners: {} })), /handoff/)
    assert.throws(() => validateFlow(id, changed({ owners: { unknown: 'unused' } })), /unknown/)
  }
})
for (const error of report.errors) console.error(error)
if (report.status === 0) console.log(JSON.stringify(report.results))
process.exitCode = report.status
