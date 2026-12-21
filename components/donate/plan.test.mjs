import test from 'node:test'
import assert from 'node:assert/strict'
import { offers, assigned, expiry } from './plan.mjs'

const user = { id:57 }
const [task] = offers({work:[{issue:9061,caller:'local'}]})
const item = {
  number:9061, title:task.title, state:'open', locked:false, updated_at:'2026-12-21T10:01:23Z',
  assignees:[user], labels:[{name:'donate:open'}],
}
const read = (patch={}, blockers=[], pulls=[]) => async path => {
  if (path === 'issues/9061') return {...item,...patch}
  if (path.startsWith('issues/9061/dependencies/blocked_by?')) return blockers
  if (path.startsWith('pulls?state=open&base=v1')) return pulls
  throw Error('Unexpected request')
}

test('project selects a subset, checked-in plan sets order and file bounds', () => {
  const work = [9063,9061,9062].map(issue=>({issue,caller:'local'}))
  const chosen = offers({work})
  assert.deepEqual(chosen.map(t=>t.issue),[9061,9062,9063])
  assert.deepEqual(chosen[0].files,['components/group-runner/src/attempt.ts','components/group-runner/src/attempt.test.ts'])
  assert.deepEqual(chosen[1].needs,[9061])
  assert.throws(()=>offers({work:[work[0],work[0]]}), /Duplicate/)
  assert.throws(()=>offers({work:[{issue:1,caller:'test'}]}), /reviewed/)
})

test('require one named contributor, a live offer and no competing work', async () => {
  assert.equal(await assigned(task,user,read()),item.updated_at)
  for (const patch of [{state:'closed'},{title:'changed'},{locked:true},{assignees:[]},
    {assignees:[user,{id:9}]},{assignees:[{id:9}]},{labels:[]}]) {
    await assert.rejects(assigned(task,user,read(patch)))
  }
  for (const name of ['agent:paused-usage-limit','human:todo','agent:todo','needs-triage','blocked','hold','model:other']) {
    await assert.rejects(assigned(task,user,read({labels:item.labels.concat({name})})), /release/)
  }
  await assert.rejects(assigned(task,user,read({},[{state:'open'}])),/upstream/)
  await assert.rejects(assigned(task,user,read({},[],[{head:{ref:'other'},body:'Refs #9061'}])),/overlapping/)
  await assert.rejects(assigned({...task,needs:[9065]},user,read(),{accepted:{}}),/confirmed/)
})

test('closure alone cannot satisfy a prerequisite', async () => {
  const before = {...task,needs:[9050]}, project = {accepted:{9050:31}}
  const lookup = merged => path => path === 'issues/9050' ? {state:'closed',state_reason:'completed'}
    : path === 'pulls/31' ? {base:{ref:'v1'},merged} : read()(path)
  await assert.rejects(assigned(before,user,lookup(false),project), /delivery/)
  assert.equal(await assigned(before,user,lookup(true),project),item.updated_at)
})

test('approval stops at 15 minutes or ten minutes before reset, whichever is sooner', () => {
  const now = Date.parse('2026-12-21T00:00:00Z')
  assert.equal(expiry('2026-12-21T00:14Z',now)-now, 4*60000)
  assert.equal(expiry('2026-12-23T00:00Z',now)-now,15*60000)
  for (const text of ['2026-12-23T00:01Z','2026-12-21T00:10Z','2026-12-21T00:09','unknown','2026-11-31T23:30Z']) {
    assert.throws(()=>expiry(text,now))
  }
})
