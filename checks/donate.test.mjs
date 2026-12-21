import assert from 'node:assert/strict'
import test from 'node:test'
import '../components/donate/models.test.mjs'
import '../components/donate/plan.test.mjs'
import '../components/donate/session.test.mjs'
import '../components/donate/cli.test.mjs'

test('only the first Runner issue is released, preserving every other filing and graph edge', async () => {
  const { linked, beforeDonate } = await import('../docs/research/2026-12-15-aiur-v1-component-review/implementation/tools/receipt.mts')
  const changes = linked.filter((row,i) => row !== beforeDonate[i])
  assert.deepEqual(changes.map(row => row.number), [9061])
  const [offer] = changes
  const old = beforeDonate.find(row => row.number === offer.number)
  assert.deepEqual({...offer, body:old.body, labels:old.labels}, old)
  assert.equal(offer.body.replace(/^> \[Donate\].+$/m, '> Parked for research. Requires V1 activation and a named caller.'), old.body)
  assert.match(offer.body, /One assigned donor.+reviewed PR.+No launches/)
  assert.deepEqual(offer.labels, old.labels.filter(l => !['human:todo','needs-triage'].includes(l)).concat('donate:open').sort())
})
