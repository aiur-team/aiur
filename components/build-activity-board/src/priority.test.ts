import assert from 'node:assert/strict'
import test from 'node:test'
import { readQueueGroups } from '../../group-queue/src/queue.ts'
import { projectPriority, type PriorityScope } from './priority.ts'

function sample(holds: string[] = []) {
  const queue = 'rank', project = 'shared', revision = 'q2'
  const order = ['k1','k2','k3']
  const projects = Object.fromEntries(order.map(key=>[key,project]))
  const groups = { revision:'groups-1', names:{ together:'Graphics' }, byWork:{ k1:'together', k2:'together' } }
  const head = { queue, revision, order, projects, groups, holds, weights:{ shared:1 }, weeklyBps:{}, accounts:[] }
  const page = readQueueGroups({queue,project,expected:revision},{ allowed:()=>true, read:()=>head })
  assert(typeof page === 'object')
  const bindings = order.map(work=>({ project, work, ref:'ticket-'+work, generation:'g1' }))
  const members = bindings.map((b,index)=>({ ...b, id:'T'+index, completed:index===0 }))
  const pin = { queue, project, revision, members, groups:{ revision:groups.revision, bindings } } satisfies PriorityScope
  return { page, pin }
}

test('project one complete group and an individual ticket for all eight combinations of holds', () => {
  for (let mask=0;mask<8;mask++) {
    const holds = ['k1','k2','k3'].filter((_,i)=>mask & (1<<i))
    const { page,pin } = sample(holds)
    const rows = projectPriority(pin,page,holds)
    assert(rows)
    assert.equal(rows.length,2)
    assert.deepEqual(rows[0],{ id:'together', generation:'groups-1', held:(mask&3)===3,
      group:{ name:'Graphics', members:[
        { id:'T0', generation:'g1', held:!!(mask&1) }, { id:'T1', generation:'g1', held:!!(mask&2) },
      ] }, progress:{ completed:1, total:2 } })
    assert.equal(rows[1].id,'T2')
    assert.equal(rows[1].held,!!(mask&4))
    assert.doesNotMatch(JSON.stringify(rows),/ticket-|k[123]|byWork|weeklyBps/)
  }
})

test('every member must retain the same admission and authorization even if the ticket number is unchanged', () => {
  for (const index of [0,1,2]) {
    for (const key of ['project','ref','generation','work'] as const) {
      const { page,pin } = sample()
      pin.groups.bindings[index][key] = 'elsewhere'
      assert.equal(projectPriority(pin,page,[]),null,key)
    }
    const { page,pin } = sample()
    pin.members.splice(index,1)
    assert.equal(projectPriority(pin,page,[]),null)
  }
})

test('partial, stale, reordered and inconsistent queue projections fail closed', () => {
  const { page,pin } = sample()
  for (const key of ['queue','revision','project','membership'] as const)
    assert.equal(projectPriority(pin,{ ...page,[key]:'older' },[]),null,key)
  assert.equal(projectPriority({ ...pin,groups:undefined },page,[]),null)
  assert.equal(projectPriority(pin,page,['k1']),null)
  assert.equal(projectPriority(pin,{ ...page,order:['k1','k3','k2'] },[]),null)
  assert.equal(projectPriority(pin,{ ...page,order:['k1','k2'] },[]),null)
  assert.equal(projectPriority(pin,{ ...page,groups:[page.groups[0],page.groups[0]] },[]),null)
  assert.equal(projectPriority(pin,{ ...page,groups:[{...page.groups[0],members:['k1','k2','outside']}] },[]),null)
  assert.equal(projectPriority(pin,{ ...page,order:['k1','k1','k2','k3'] },[]),null)
})

test('incomplete completion evidence stays unknown and the display cannot mutate the admission record', () => {
  const { page,pin } = sample(['k2'])
  const members = pin.members.map((m,i)=>i===1 ? {...m,completed:undefined} : m)
  const rows = projectPriority({ ...pin,members },page,['k2'])
  assert(rows)
  assert.equal(rows[0].progress,undefined)
  members[0].id = 'renamed'
  page.groups[0].name = 'changed'
  assert.equal(rows[0].group?.name,'Graphics')
  assert.equal(rows[0].group?.members[0].id,'T0')
})
