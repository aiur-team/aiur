import assert from 'node:assert/strict'
import test from 'node:test'
import { createHash } from 'node:crypto'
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

test('the first six scopes are independent and only change the contribution gate', async () => {
  const { beforePlacement:linked, beforeDonate } = await import('../docs/research/2026-12-15-aiur-v1-component-review/implementation/tools/receipt.mts')
  const changes = linked.filter((row,i) => row !== beforeDonate[i])
  const tasks = offers().filter(task=>changes.some(row=>row.number===task.issue))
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

test('first-quarter scope preserves history, callers, gates and all prerequisites', async () => {
  const plan = '../docs/research/2026-12-15-aiur-v1-component-review/implementation/'
  const {beforeQuarter,beforeSingleFile,beforeLanguages:linked} = await import(plan+'tools/receipt.mts')
  const {graph,read} = await import(plan+'tools/graph.mts')
  const tasks = offers()
  const ids = read('launch/order.json').flatMap(block=>block.tickets)
  // Pin the release. Reordering the backlog alone must never expand authorization.
  const prior = beforeQuarter.filter(row=>row.labels.includes('donate:open')).map(row=>row.number)
  const limit = Math.ceil(ids.length/4)
  assert.equal(limit,72)
  // First 72 issue numbers (numeric sort, JSON) at b1f2d7f2 before the
  // early Analytics decision. Previously approved exceptions remain explicit.
  const exceptions = [9140,9176,9324]
  const approved = tasks.map(t=>t.issue).filter(n=>!exceptions.includes(n)).sort((a,b)=>a-b)
  assert.equal(approved.length,limit)
  assert.equal(createHash('sha256').update(JSON.stringify(approved)).digest('hex'),
    'b9ee6907cefeaddbac71097ac0c99eee697999c5a9dcb3bbd15f6ec0e9fbb6f6')
  assert.deepEqual(tasks.map(t=>t.id),ids.filter(id=>tasks.some(t=>t.id===id)))
  assert(!tasks.some(t=>t.issue===9184))
  assert.deepEqual(prior,[9065,9140,9156,9176,9219,9324])
  assert.equal(tasks.length,75)
  assert.equal(tasks.filter(t=>t.files.length===1).length,14)
  assert.equal(tasks.filter(t=>!t.needs.length).length,26)
  const paths = new Set()
  for(const [i,row] of linked.entries()){
    const old=beforeQuarter[i], task=tasks.find(t=>t.issue===row.number)
    if(!task || prior.includes(row.number)) assert.deepEqual(row,old)
    if(!task) continue
    assert.deepEqual(task.needs.toSorted(),row.blockers)
    assert.equal(task.title,row.title)
    const [file]=graph.tickets[i].owner_paths
    const single=/\.(md|json)$|\.test\.ts$/.test(file)
    assert.deepEqual(task.files,single?[file]:[file,file.replace(/\.(m?ts)$/,'.test.$1')])
    for(const path of task.files){
      assert.ok(!paths.has(path))
      paths.add(path)
    }
    assert.deepEqual({...row,body:old.body,labels:old.labels},old)
    assert.ok(row.labels.includes('donate:open') && row.labels.filter(l=>l.startsWith('priority:')).length===1)
    if(prior.includes(row.number)) continue
    assert.deepEqual(row.labels,old.labels.filter(l=>!['human:todo','needs-triage'].includes(l)).concat('donate:open').sort())
    const approved=beforeSingleFile[i]
    assert.deepEqual(row,single ? {...approved,body:approved.body.replace(' and its colocated test.','. No additional files.')} : approved)
    if(single) assert.doesNotMatch(row.body,/and its colocated test/)
    assert.equal(approved.body.replace('> [Donate](https://github.com/aiur-team/aiur/blob/v1/components/donate/SKILL.md) only. Check prerequisites. Draft fork PR. Human owner decides.',
      '> Parked for research. Requires V1 activation and a named caller.'),old.body)
  }
})
