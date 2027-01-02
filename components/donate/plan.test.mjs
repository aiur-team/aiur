import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { planTeam } from '../group-scheduler/examples/maintainers.mts'
import { projectHost } from '../group-scheduler/examples/project-queue.mts'
import { createDesk, openDesk } from '../work-claims/examples/desk.mts'
import { offers, eligible, expiry, nextOffer, policy, worksOn } from './plan.mjs'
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

// Real: the project reader, the Scheduler, this choice and a temporary desk. Simulated: the page, GitHub and the lead's approval.
const x = 'components/demo/x.ts', y = 'components/demo/y.ts', z = 'components/demo/z.ts', free = 'components/demo/free.ts'
const A = 11, B = 12, C = 13, D = 14, head = 'c'.repeat(40)
const pull = (body, files = [{filename:y,status:'modified'}]) => ({number:20,head:{ref:'work',sha:head},title:'',body,files})

/** Ask both readers about the same page, pull requests and desk. */
async function both(t, { order=[A,B,C,D], files={}, page:more={}, prs=[pull('Refs #12')], paused=[], claim }={}) {
  const home = mkdtempSync(join(tmpdir(),'later-')), base = 'a'.repeat(40)
  t.after(()=>rmSync(home,{recursive:true,force:true}))
  const desk = openDesk(createDesk(join(home,'desk.sqlite'),'repo'),()=>1)
  if (claim) assert.equal(typeof desk.reserve({repoId:'repo',workKey:String(claim),holder:'other',op:'c'.repeat(64),expectedGeneration:'0',action:'acquire',
    scopes:[free],ttlMs:1000,base,packetDigest:'d'.repeat(64)}),'object')
  const before = desk.snapshot().outstanding, scopes = {[A]:[x],[B]:[x,y],[C]:[free],[D]:['components/demo/last.ts'],...files}
  const tasks = order.map(issue=>({issue,title:'T'+issue,caller:'local',files:scopes[issue],needs:[]}))
  const claims = before.map(row=>({issue:Number(row.workKey),op:row.op,generation:row.generation,expiresAtMs:1000,files:row.scopes,packetDigest:row.packetDigest}))
  const page = {...board(tasks.map(task=>[task,1])),claims,...more}, reads = []
  const donor = () => nextOffer(user,async path => {
    const issue = /^issues\/(\d+)$/.exec(path)
    if (path.startsWith('issues/')) reads.push(path)
    if (issue) return {...item,number:Number(issue[1]),title:'T'+issue[1],assignees:[],comments:0,
      labels:[{name:'priority:1'},{name:'donate:open'},...paused.includes(Number(issue[1])) ? [{name:'hold'}] : []]}
    if (path.startsWith('pulls?')) return prs
    if (path.startsWith('pulls/20/files?')) return prs[0].files
    if (path==='pulls/20') return prs[0]
    if (path.includes('/dependencies/blocked_by?')) return []
    throw Error('Unexpected request '+path)
  },policy,page)
  const key = number => ({number,id:'i'+number,updated:'1'})
  const published = async()=>({page,pulls:prs.map(pr=>({number:pr.number,tickets:[...worksOn(pr)],files:pr.files.flatMap(f=>f.status==='renamed' ? [f.filename,f.previous_filename] : [f.filename])}))})
  const reader = projectHost([],{desk,now:()=>1,published,
    approved:async()=>({receipts:{},steps:new Map(),batch:{revision:base,observedMs:1,validUntilMs:2,newWork:1,
      issues:order.map(n=>{
        const pr = prs.find(pr=>worksOn(pr).has(n))
        return {...key(n),open:true,clear:!paused.includes(n) && !page.holds.includes(String(n)),pull:pr ? {number:pr.number,head,action:null,writer:'other'} : null}
      }),
      jobs:order.map(n=>({...key(n),original:null,operation:'code',workers:['w'],needs:[],scopes:scopes[n]})),
      offers:[{gateway:'local',optionId:'w',budget:'w',sampleId:'s',slots:1,observedMs:1,validUntilMs:2,capabilities:['code'],
        binding:{service:'peer',tenantRef:'t',projectRef:'aiur',connectionRevision:base}}]}})})
  return { page, donor, reads, published, project:async()=>(await reader.batch()).batch, next:batch=>planTeam(batch,[],1).choices[0]?.number,
    async same() {
      const chosen = [(await donor())?.task.issue,this.next(await this.project())]
      assert.deepEqual(desk.snapshot().outstanding,before)
      return chosen
    } }
}

test('a later ticket with an open pull request keeps its files, as for the project', async t => {
  const same = async setting => (await both(t,setting)).same()
  for (const order of [[A,B,C,D],[B,A,C,D],[A,C,D,B]]) {
    assert.deepEqual(await same({order}),[C,C])
    assert.deepEqual(await same({order,page:{holds:['12']}}),[C,C])
    // Only the owner may edit one of its files, so no donor sees it as a task.
    assert.deepEqual(await same({order,files:{[B]:[x,'components/donate/plan.mjs']}}),[C,C])
    // No link, no pull request, no shared file.
    for (const setting of [{prs:[pull('Background: #12')]},{files:{[B]:[z,y]}}]) assert.deepEqual(await same({order,...setting}),[A,A])
    assert.deepEqual(await same({order,prs:[]}),[order.find(n=>n!==C),order.find(n=>n!==C)])
    assert.deepEqual(await same({order,prs:[],page:{holds:['12']}}),[A,A])
  }
  // A renamed file also keeps its old name, without any link.
  const renamed = previous_filename => [pull('',[{filename:z,status:'renamed',previous_filename}])]
  assert.deepEqual([await same({prs:renamed(x)}),await same({prs:renamed(y)})],[[C,C],[A,A]])
  // C is not clear, or somebody has it already.
  assert.deepEqual([await same({paused:[C]}),await same({claim:C})],[[D,D],[D,D]])
})

test('control: the tickets up to the first one alone would choose it', async t => {
  const world = await both(t), batch = await world.project()
  assert.equal(world.next({...batch,jobs:batch.jobs.slice(0,1)}),A)
  assert.equal(world.next(batch),C)
})

test('an uncertain file list stops both readers', async t => {
  for (const files of [[],[{filename:y,status:'renamed'}]]) {
    const world = await both(t,{prs:[pull('Refs #12',files)]})
    await assert.rejects(world.donor(),/Incomplete pull request files/)
    await assert.rejects(world.project(),/incomplete pull requests/)
  }
})

test('tickets after the choice cost no read, and an unusable file name holds only its own ticket', async t => {
  const world = await both(t,{prs:[]})
  assert.equal((await world.donor()).task.issue,A)
  assert.deepEqual(world.reads,['issues/11','issues/11/dependencies/blocked_by?per_page=100'])
  const held = await both(t,{page:{holds:['12']}})
  assert.equal((await held.donor()).task.issue,C)
  assert.deepEqual(held.reads,['issues/11','issues/13','issues/13/dependencies/blocked_by?per_page=100'])
  for (const files of [undefined,'x',[],[7,'','a//b','../a','a\\b']]) {
    const world = await both(t)
    world.page.donations[B].files = files
    assert.equal((await world.donor()).task.issue,A)
  }
  // A usable name next to a broken one still counts.
  const mixed = await both(t)
  mixed.page.donations[B].files = [x,'../a']
  assert.equal((await mixed.donor()).task.issue,C)
})

test('a branch without a ticket number links nothing itself and keeps every other link', async t => {
  const links = (ref,title,body) => [...worksOn({head:{ref},title,body})]
  // The branch of a real pull request that stopped the project reader. Its ticket numbers are replaced.
  const real = pull('Advances #12, which stays open. Follows #14.')
  Object.assign(real,{title:'Attention Inbox · one more source (#12)',head:{ref:'claude/project-thread-83kfoi',sha:head}})
  assert.deepEqual(links(real.head.ref,real.title,real.body),[12])
  const world = await both(t,{prs:[real]}), { pulls } = await world.published()
  assert.deepEqual(pulls,[{number:20,tickets:[12],files:[y]}])
  assert.deepEqual(await world.same(),[C,C])
  for (const ref of ['fix/menu','aiur/menu','aiur/12x','work/aiur/12']) {
    assert.deepEqual(links(ref,'',null),[])
    assert.deepEqual(links(ref,'Part (#12)','Refs #13 and #14'),[12,13,14])
  }
  assert.deepEqual(links('aiur/11-menu','Part (#12)','Refs #11'),[11,12])
  // An unusable number stays in the list, so the project reader still stops. A missing branch stops here.
  for (const ref of ['aiur/0-menu','donate/'+'9'.repeat(17)]) await assert.rejects((await both(t,{prs:[{...real,head:{ref,sha:head}}]})).project(),/incomplete pull requests/)
  assert.throws(()=>links(undefined,'Part (#12)',null))
})
