import assert from 'node:assert/strict'
import test from 'node:test'
import { priorityFixture } from './priority-fixture.mts'

test('Priority sends one order edit, keeps holds and both allocations, and refreshes the actual planned ranks', async () => {
  const { frame, stamp, access, source, client, receipts } = await priorityFixture()
  const before = structuredClone(source.head)
  const input = { stamp:stamp(), key:'move-1', id:'4', generation:'created', to:0 }
  assert.deepEqual(frame().priority?.rows.map(row=>row.id),['3','2','4'])
  assert.deepEqual(client.move(input),{ key:'move-1', revision:'queue-2' })
  assert.deepEqual(source.head,{ ...before, order:['admitted-4','admitted-3','admitted-2'], revision:'queue-2' })
  const after = frame()
  assert.deepEqual(after.priority?.rows.map(row=>row.id),['4','3','2'])
  assert.deepEqual(after.answers[0].result.sections.plan.map(row=>[row.id,row.qpos]),[['4',1],['3',2],['2',3]])
  assert.equal(client.move(input),'conflict')
  assert.equal(access.attempts,1)
  assert.equal(receipts.size,1)
})

test('a read grant cannot edit, and a grant lost inside the transaction prevents the save', async () => {
  const { stamp, access, source, client, receipts } = await priorityFixture()
  const input = { stamp:stamp(), key:'move', id:'3', generation:'created', to:2 }
  access.edit = false
  assert.equal(client.read()?.editable,false)
  assert.equal(client.move(input),'denied')
  assert.equal(access.attempts,0)
  access.edit = true
  access.writer = false
  assert.equal(client.move(input),'denied')
  access.writer = true
  access.revokeDuringSave = true
  assert.equal(client.move(input),'denied')
  assert.equal(access.attempts,2)
  assert.equal(receipts.size,0)
  assert.equal(source.head.revision,'queue-1')
  access.read = false
  assert.equal(client.read(),null)
})

test('moved sessions, stale views, other generations and partial queues never reach the writer', async () => {
  const { stamp, access, client, source } = await priorityFixture()
  const input = { stamp:stamp(), key:'move', id:'3', generation:'created', to:2 }
  for (const key of Object.keys(input.stamp)) {
    assert.equal(client.move({ ...input, stamp:{ ...input.stamp,[key]:'other' } }),'conflict',key)
  }
  for (const to of [-1,0,1.5,3]) assert.equal(client.move({ ...input,to }),'invalid')
  assert.equal(client.move({ ...input,generation:'reopened' }),'invalid')
  source.head = { ...source.head,order:[...source.head.order,'outside'] }
  assert.equal(client.read(),null)
  assert.equal(client.move(input),'denied')
  access.now = input.stamp.expiresAtMs
  assert.equal(client.move(input),'denied')
  assert.equal(access.attempts,0)
})

test('a lost reply is unconfirmed even if the move landed, then a fresh read shows the stored order', async () => {
  const { stamp, access, client, receipts } = await priorityFixture()
  access.loseReply = true
  const input = { stamp:stamp(), key:'move', id:'3', generation:'created', to:2 }
  assert.equal(client.move(input),'unavailable')
  assert.deepEqual(client.read()?.rows.map(row=>row.id),['2','4','3'])
  assert.equal(client.move(input),'conflict')
  assert.equal(receipts.size,1)
})


test('a concurrent edit wins between the owner read and the locked commit', async () => {
  const { stamp, access, source, client, receipts } = await priorityFixture()
  const prior = structuredClone(source.head)
  access.conflict = true
  const input = { stamp:stamp(), key:'move', id:'3', generation:'created', to:1 }
  assert.equal(client.move(input),'conflict')
  assert.deepEqual(source.head,{ ...prior, revision:'concurrent', order:[...prior.order].reverse() })
  assert.equal(receipts.size,0)
  assert.equal(access.attempts,1)
  assert.equal(client.read(),null)
})

test('a hold outside the approved membership prevents reading or editing the queue', async () => {
  const { stamp, access, source, client } = await priorityFixture()
  source.head = { ...source.head, holds:[...source.head.holds,'outside'] }
  assert.equal(client.read(),null)
  assert.equal(client.move({ stamp:stamp(), key:'move', id:'3', generation:'created', to:1 }),'denied')
  assert.equal(access.attempts,0)
})

test('move a complete group of five before two groups without splitting their work or exposing Queue data', async () => {
  const { frame, stamp, access, source, client, receipts } = await priorityFixture(undefined,undefined,true)
  const prior = structuredClone(source.head)
  const rows = frame().priority?.rows
  assert.deepEqual(rows?.map(row=>row.group?.name),['Design','Editor','Tools'])
  assert.deepEqual(rows?.map(row=>row.group?.members.length),[2,5,5])
  const move = { stamp:stamp(), key:'tools-first', id:'g3', generation:'sets-1', group:true as const, to:0 }
  assert.deepEqual(client.move(move),{key:'tools-first',revision:'queue-2'})
  assert.deepEqual(source.head,{...prior,revision:'queue-2',order:prior.order.slice(7).concat(prior.order.slice(0,7))})
  assert.deepEqual(frame().priority?.rows.map(row=>row.group?.name),['Tools','Design','Editor'])
  assert.equal(client.move(move),'conflict')
  assert.equal(receipts.size,1)
  assert.equal(access.attempts,1)
})

test('a reopened member invalidates the entire named group before a second write', async () => {
  const { stamp, access, source, members, client } = await priorityFixture(undefined,undefined,true)
  const prior = structuredClone(source.head)
  const move = { stamp:stamp(), key:'reopen', id:'g3', generation:'sets-1', group:true as const, to:0 }
  members.find(member=>member.id==='103')!.generation = 'reopened'
  assert.equal(client.read(),null)
  assert.equal(client.move(move),'denied')
  assert.equal(access.attempts,0)
  assert.deepEqual(source.head,prior)
})

test('group moves recheck membership and permission inside the owner transaction', async () => {
  for (const mode of ['regroup','reopen','revokeDuringSave','loseReply'] as const) {
    const { stamp, access, source, client, receipts } = await priorityFixture(undefined,undefined,true)
    const before = structuredClone(source.head)
    const move = { stamp:stamp(), key:'one', id:'g3', generation:'sets-1', group:true as const, to:0 }
    assert.equal(client.move({ ...move,generation:'old' }),'invalid')
    assert.equal(client.move({ ...move,group:undefined }),'invalid')
    assert.equal(access.attempts,0)
    access[mode] = true
    if (mode==='loseReply') {
      assert.equal(client.move(move),'unavailable')
      assert.equal(client.move(move),'conflict')
      assert.equal(receipts.size,1)
      assert.equal(client.read()?.rows[0].id,'g3')
    } else {
      assert.equal(client.move(move),mode==='regroup' ? 'conflict' : 'denied')
      assert.equal(receipts.size,0)
      assert.deepEqual(source.head.order,before.order)
    }
    assert.equal(access.attempts,1)
  }
})

test('a foreign project stays outside scoped reads and prevents a whole-queue edit', async () => {
  const { stamp, access, projects, source, client } = await priorityFixture(undefined,undefined,true)
  projects.privateWork = 'privateProject'
  const head = source.head, groups = head.groups!
  source.head = { ...head, order:[...head.order,'privateWork'], weights:{...head.weights,privateProject:1},
    groups:{ ...groups, names:{...groups.names,private:'privateGroup'}, byWork:{...groups.byWork,privateWork:'private'} } }
  const result = client.read()
  assert.equal(result?.editable,false)
  assert.deepEqual(result?.rows.map(row=>row.group?.name),['Design','Editor','Tools'])
  assert.doesNotMatch(JSON.stringify(result),/private/)
  assert.equal(client.move({ stamp:stamp(), key:'wrong',id:'g3',generation:'sets-1',group:true,to:0 }),'denied')
  assert.equal(access.attempts,0)
})

test('a singleton moves around whole groups in both directions without splitting either', async () => {
  const { stamp, source, client } = await priorityFixture(undefined,undefined,true)
  const head = source.head, byWork = { ...head.groups!.byWork }
  delete byWork['admitted-2']
  source.head = { ...head,groups:{ ...head.groups!,byWork } }
  const move = { id:'2',generation:'created' }
  for (const [to,ids] of [[3,['g1','g2','g3','2']],[0,['2','g1','g2','g3']],[1,['g1','2','g2','g3']]] as const) {
    assert.equal(typeof client.move({ ...move,stamp:stamp(), key:'rank-'+to, to }),'object')
    assert.deepEqual(client.read()?.rows.map(row=>row.id),ids)
  }
  assert.deepEqual(source.head.order,head.order)
  assert.equal(typeof client.move({ stamp:stamp(),key:'group',id:'g3',generation:'sets-1',group:true,to:1 }),'object')
  assert.deepEqual(client.read()?.rows.map(row=>row.id),['g1','g3','2','g2'])
})
