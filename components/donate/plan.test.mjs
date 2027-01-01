import test from 'node:test'
import assert from 'node:assert/strict'
import { offers, eligible, expiry, nextOffer, policy } from './plan.mjs'
import { entry } from './test-services.mjs'

const user = { id:57 }
const [task] = offers({work:[{issue:9061,caller:'local'}]})
const item = {
  number:9061, title:task.title, state:'open', locked:false, updated_at:'2026-12-21T10:01:23Z',
  assignees:[user], labels:[{name:'donate:open'},{name:'priority:1'}],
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

test('require GitHub and a live offer without requiring assignment', async () => {
  const scope = await eligible(task,user,read())
  assert.equal(await eligible(task,user,read({assignees:[]})),scope)
  await assert.rejects(eligible(task,{},read({assignees:[]})),/GitHub login/)
  assert.equal(await eligible(task,user,read({updated_at:'2026-12-21T10:02:23Z'})),scope)
  assert.notEqual(await eligible(task,user,read({body:'changed'})),scope)
  for (const patch of [{state:'closed'},{title:'changed'},{locked:true},
    {assignees:[user,{id:9}]},{assignees:[{id:9}]},{labels:[]}]) {
    await assert.rejects(eligible(task,user,read(patch)))
  }
  for (const name of ['agent:paused-usage-limit','human:todo','agent:todo','needs-triage','blocked','hold','model:other']) {
    await assert.rejects(eligible(task,user,read({labels:item.labels.concat({name})})), /release/)
  }
  await assert.rejects(eligible(task,user,read({},[{state:'open'}])),/upstream/)
  await assert.rejects(eligible(task,user,read({},[],[{head:{ref:'other'},body:'Refs #9061'}])),/overlapping/)
  await assert.rejects(eligible({...task,needs:[9065]},user,read(),{accepted:{}}),/confirmed/)
})

test('closure alone cannot satisfy a prerequisite', async () => {
  const before = {...task,needs:[9050]}, project = {accepted:{9050:31}}
  const lookup = merged => path => path === 'issues/9050' ? {state:'closed',state_reason:'completed'}
    : path === 'pulls/31' ? {base:{ref:'v1'},merged} : read()(path)
  await assert.rejects(eligible(before,user,lookup(false),project), /delivery/)
  assert.ok(await eligible(before,user,lookup(true),project))
})

test('approval stops at 15 minutes or ten minutes before reset, whichever is sooner', () => {
  const now = Date.parse('2026-12-21T00:00:00Z')
  assert.equal(expiry('2026-12-21T00:14Z',now)-now, 4*60000)
  assert.equal(expiry('2026-12-24T00:00Z',now)-now,15*60000)
  assert.equal(expiry('2026-12-28T00:00Z',now)-now,15*60000)
  for (const text of ['2026-12-21T00:10Z','2026-12-21T00:09','unknown','2026-11-31T23:30Z']) {
    assert.throws(()=>expiry(text,now))
  }
})

function board(rows) {
  const order = rows.map(([task])=>String(task.issue))
  return { project:'aiur',queue:'aiur/v1',revision:'r2',base:'a'.repeat(40),mode:'pickup',
    priorities:Object.fromEntries(rows.map(([task,n])=>[task.issue,n])),order,holds:[],dependencies:{},conflicts:[],claims:[],
    donations:Object.fromEntries(rows.map(([task])=>entry(task))) }
}

const other = ref => ({number:20,head:{ref,sha:'a'.repeat(40)}})

test('live labels match the queue, a recent comment never changes the order and overlapping work is skipped', async () => {
  const [first,second] = offers().filter(t => t.needs.length === 0)
  const open = (t,priority) => ({...item, number:t.issue,title:t.title, assignees:[],
    labels:[{name:'donate:open'},{name:'priority:'+priority}]})
  const a = open(first,3), b = open(second,1)
  const ranked=board([[second,1],[first,3]])
  const query = (page,prs=[],blocked=[],snapshot=ranked) => nextOffer(user,path=>{
    const row = page.find(t=>path==='issues/'+t.number)
    if (row) return row
    if (/^issues\/\d+$/.test(path)) return {...item,number:0,state:'closed',labels:[{name:'priority:'+(path.endsWith('/'+b.number) ? 1 : 3)}]}
    if (path.startsWith('pulls?')) return prs
    if (path.startsWith('pulls/20/files?')) return [{filename:'an/independent/file'}]
    if (path === 'pulls/20') return prs[0]
    if (path.includes('/dependencies/blocked_by?')) return blocked
    throw Error('Unexpected request')
  },policy,snapshot)
  assert.equal((await query([a,b])).task.issue,second.issue)
  assert.equal((await query([b,open(first,1)],[],[],board([[first,1],[second,1]]))).task.issue,first.issue)
  assert.equal((await query([a,b],[other('donate/'+b.number)])).task.issue,first.issue)
  assert.equal(await query([]),undefined)
  assert.equal(await query([a,b],[],[{state:'open'}]),undefined)
  assert.equal(await query([{...a,assignees:[{id:9}]}]),undefined)
  assert.equal(await query([open(first,0)]),undefined)
  await assert.rejects(query([a],Array(100).fill({})), /Incomplete/)
  const current = async page => nextOffer(user,path=>{
    const row = page.find(t=>path==='issues/'+t.number)
    if (row) return row
    if (path==='issues/'+a.number) return {...a,state:'closed'}
    if (path.startsWith('issues/'+b.number+'/comments?')) return [
      {id:143,created_at:new Date(Date.now()-5000).toISOString(),body:'I’m starting this Donate task with `gpt-6.3-astra`.'}]
    return []
  },policy,ranked)
  // The start note is on the first ticket. It informs, in either order of arrival, and the next ticket stays second.
  for (const rows of [[a,b],[b,a]]) {
    const first = await current(rows)
    assert.deepEqual([first.task.issue,first.recent],[b.number,true])
  }
})

test('next skips unaccepted prerequisites locally and still checks live blockers on ready work', async () => {
  const tasks=offers()
  const rows=tasks.map(t=>({...item,number:t.issue,title:t.title,comments:0}))
  const viable=tasks.filter(t=>!t.needs.length)
  const calls=[]
  const result=await nextOffer(user,async path=>{
    const row=rows.find(t=>path==='issues/'+t.number)
    if(row) return row
    if(path.startsWith('pulls?')) return [other('donate/'+viable[0].issue)]
    if(path.startsWith('pulls/20/files?')) return [{filename:'an/independent/file'}]
    if(path==='pulls/20') return other('donate/'+viable[0].issue)
    calls.push(path)
    return calls.length===1 ? [{state:'open'}] : []
  },{...policy,accepted:{}},board(tasks.map(t=>[t,1])))
  assert.equal(result.task.issue,viable[2].issue)
  assert.deepEqual(calls,viable.slice(1,3).map(t=>'issues/'+t.issue+'/dependencies/blocked_by?per_page=100'))
})

test('all prerequisites require an accepted merge on v1 and completed issues', async () => {
  const task=offers().find(t=>t.needs.length===2)
  const [one,two]=task.needs
  const project={accepted:{[one]:1,[two]:2}}
  const get=(patch={})=>async path=>{
    if(path==='issues/'+task.issue) return {...item,number:task.issue,title:task.title}
    if(path==='issues/'+one || path==='issues/'+two)
      return {state:'closed',state_reason:patch.reason ?? 'completed'}
    if(path==='pulls/1' || path==='pulls/2')
      return {base:{ref:patch.base ?? 'v1'},merged:path==='pulls/1' || !patch.draft}
    if(path.includes('blocked_by?')) return patch.blocked ? [{state:'open'}] : []
    if(path.startsWith('pulls?')) return []
    throw Error('Unexpected request')
  }
  for(const patch of [{draft:true},{reason:'not_planned'},{base:'main'},{blocked:true}])
    await assert.rejects(eligible(task,user,get(patch),project),/prerequisite/)
  await assert.rejects(eligible(task,user,get(),{accepted:{[one]:1}}),/prerequisite/)
  assert.ok(await eligible(task,user,get(),project))
})
