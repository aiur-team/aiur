import assert from 'node:assert/strict'
import test from 'node:test'
import '../components/donate/models.test.mjs'
import '../components/donate/plan.test.mjs'
import '../components/donate/session.test.mjs'
import '../components/donate/cli.test.mjs'
import '../components/donate/allowance.test.mjs'
import '../components/donate/notice.test.mjs'
import '../components/donate/feedback.test.mjs'
import { offers } from '../components/donate/plan.mjs'

test('the previous Runner-only release remains reproducible', async () => {
  const { firstDonate:linked, beforeDonate } = await import('../docs/research/2026-12-15-aiur-v1-component-review/implementation/tools/receipt.mts')
  const changes = linked.filter((row,i) => row !== beforeDonate[i])
  assert.deepEqual(changes.map(row => row.number), [9061])
  const [offer] = changes
  const old = beforeDonate.find(row => row.number === offer.number)
  assert.deepEqual({...offer, body:old.body, labels:old.labels}, old)
  assert.equal(offer.body.replace(/^> \[Donate\].+$/m, '> Parked for research. Requires V1 activation and a named caller.'), old.body)
  assert.match(offer.body, /One assigned donor.+reviewed PR.+No launches/)
  assert.deepEqual(offer.labels, old.labels.filter(l => !['human:todo','needs-triage'].includes(l)).concat('donate:open').sort())
})

test('current scopes are independent and only change the contribution gate', async () => {
  const { beforePlacement:linked, beforeDonate } = await import('../docs/research/2026-12-15-aiur-v1-component-review/implementation/tools/receipt.mts')
  const changes = linked.filter((row,i) => row !== beforeDonate[i])
  const tasks = offers()
  assert.deepEqual(changes.map(row=>row.number), [9065,9140,9156,9176,9219,9324])
  assert.deepEqual(tasks.map(t=>t.issue).sort(), changes.map(row=>row.number))
  assert.equal(new Set(tasks.flatMap(t=>t.files)).size,2*tasks.length)
  for (const row of changes) {
    const old = beforeDonate.find(t=>t.number===row.number)
    assert.deepEqual({...row, body:old.body, labels:old.labels}, old)
    assert.deepEqual(row.blockers,[])
    assert.equal(row.body.replace(/^> \[Donate\].+$/m, '> Parked for research. Requires V1 activation and a named caller.'), old.body)
    assert.match(row.body,/Announce model before editing.+Draft fork PR.+Agents review only.+Human owner/)
    assert.deepEqual(row.labels, old.labels.filter(l => !['human:todo','needs-triage'].includes(l)).concat('donate:open').sort())
  }
})
