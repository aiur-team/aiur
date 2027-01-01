import { test } from 'node:test'
import assert from 'node:assert/strict'
import { eligible, nextOffer, offers, policy, units } from './plan.mjs'
import { entry } from './test-services.mjs'
import { planTeam } from '../group-scheduler/examples/maintainers.mts'

const [a,b,c] = offers().filter(t => !t.needs.length)
const user = {id:57}
const base = 'c'.repeat(40)
const key = t => String(t.issue)
const page = [a,b,c].map(({issue:number,title}) => ({
  number, title, state:'open', locked:false, updated_at:'2027-01-01T04:00:00Z',
  labels:[{name:'donate:open'},{name:'priority:2'}], comments:0, assignees:[]
}))
const menu = { project:'aiur',queue:'aiur/v1',revision:'v5',base,mode:'pickup',
  priorities:Object.fromEntries(page.map(t=>[t.number,2])), order:[b,a,c].map(key), holds:[],
  dependencies:{},conflicts:[],claims:[], donations:Object.fromEntries([a,b,c].map(entry)) }
const host = (pulls=[],changes=[]) => path => {
  if (path.startsWith('pulls?')) return pulls
  if (path.includes('blocked_by')) return []
  if (path === 'pulls/20/files?per_page=100') return changes
  if (path === 'pulls/20') return pulls[0]
  const row = page.find(r => path==='issues/'+r.number)
  if (row) return row
  throw Error('Unexpected request '+path)
}
const choose = (patch={}, get=host()) => nextOffer(user,get,policy,{...menu,...patch})

test('read actual queue rank, skip open prerequisites and holds, preserve an independent pick', async () => {
  assert.equal((await choose()).task.issue,b.issue)
  assert.equal((await choose({dependencies:{[key(b)]:[c.issue]}})).task.issue,a.issue)
  assert.equal((await choose({holds:[key(b),key(a)]})).task.issue,c.issue)
  assert.equal(await choose({mode:'planning'}),undefined)
  assert.equal(await choose({holds:menu.order}),undefined)
})

test('an old, partial, ambiguous or cyclic queue cannot authorize another choice', async () => {
  for(const change of [
    {order:[key(a),key(a)]}, {queue:'different'}, {holds:['900000']},
    {dependencies:{[key(a)]:[999]}},
    {dependencies:{[key(a)]:[b.issue],[key(b)]:[a.issue]}},
    {claims:null}, {revision:''}, {donations:undefined}, {priorities:[]},
  ]) await assert.rejects(choose(change))
  // A priority that differs from the live label holds that ticket only.
  const skipped = []
  const page = {...menu,priorities:{...menu.priorities,[key(b)]:1}}
  assert.equal((await nextOffer(user,host(),policy,page,skipped)).task.issue,a.issue)
  assert.deepEqual(skipped,[{issue:b.issue,reason:'has another priority there than in the queue'}])
})

test('the only existing pull changes a listed file without mentioning the issue',async ()=>{
  const pulls=[{number:20,title:'Fix one test',head:{ref:'another-fix',sha:base}}]
  for(const changes of [[{filename:b.files[0]}],[{filename:'renamed',previous_filename:b.files[0]}]]){
    const get=host(pulls,changes)
    assert.equal((await choose({},get)).task.issue,a.issue)
    await assert.rejects(eligible(b,user,get),/overlap/)
    await eligible(b,user,get,policy,20)
  }
  await assert.rejects(choose({},host(pulls,Array(100).fill({filename:'unrelated'}))))
})

test('each missing or unreadable field holds its own ticket and leaves the next one free', async () => {
  const task = {issue:10238,title:'A follow-up that no packet knows',caller:'One bounded result',files:['components/group-tickets/examples/result.md']}
  const [key,good] = entry(task)
  const page = {...menu,order:[key,...menu.order],priorities:{...menu.priorities,[key]:2},donations:{...menu.donations,[key]:good}}
  const waits = (patch,more={}) => units({...page,...more,donations:{...page.donations,[key]:patch===undefined ? undefined : {...good,...patch}}}).find(10238).waits
  assert.deepEqual(waits({}),[])
  for (const [patch,reason] of [
    [undefined,/No contribution/],[{offered:undefined},/Not offered/],[{offered:'yes'},/Not offered/],[{holds:undefined},/Holds unreadable/],
    [{holds:'none'},/Holds unreadable/],[{holds:['owner · operator']},/^owner · operator$/],[{title:''},/title/],[{outcome:undefined},/outcome/],
    [{outcome:'two\nlines'},/outcome/],[{files:undefined},/No exact files/],[{files:[]},/No exact files/],[{needs:undefined},/Prerequisites/],
    [{needs:[9092]},/Prerequisites/],[{needs:{9092:null}},/Prerequisites/],[{needs:{x:1}},/Prerequisites/],[{ownerAction:7},/Owner action/],
  ]) {
    const found = waits(patch)
    assert.equal(found.length,1,JSON.stringify([patch,found]))
    assert.match(found[0],reason)
  }
  // A scope name, a folder, or anything that steers agents, CI, claims or this helper never becomes a donor's file.
  for (const name of ['Runner pilot','components/group-tickets','components/group-tickets/','../x.ts','components/a/../donate/plan.mjs','SECURITY.md',
    'AGENTS.md','.github/workflows/ci.yml','.agents/skills/x/SKILL.md','scripts/ci/run.mts','components/donate/plan.mjs','components/work-claims/src/claim.ts',
    'components/x/.env','components/x/a b.ts',
    'components/donate/SKILL.md','components/x/AGENTS.md','components/x/CLAUDE.md','components/x/package.json','components/x/package-lock.json','components/x/npm-shrinkwrap.json','components/donate/examples/x.mjs','components/work-claims/examples/README.md','components/work-claims/examples/desk.mts'])
    assert.deepEqual(waits({files:[name]}),['A file needs the owner'],name)
  assert.deepEqual(waits({files:['components/work-claims/examples/CONTENTION.md']}),[])
  assert.deepEqual(waits({files:['components/verify/SKILL.md']}),['A skill file needs the owner'])
  assert.deepEqual(waits({ownerAction:'Merge it'}),[])
  assert.match(waits({},{holds:[key]})[0],/Held/)
  assert.match(waits({},{dependencies:{[key]:[b.issue]}})[0],new RegExp('Needs #'+b.issue))
  assert.match(waits({needs:{[b.issue]:1}})[0],/prerequisite/)
  assert.match(waits({},{mode:'planning'})[0],/not open/)
  const live = {...page[0],number:10238,title:task.title,state:'open',locked:false,updated_at:'2027-01-01T04:00:00Z',labels:[{name:'donate:open'},{name:'priority:2'}],comments:0,assignees:[]}
  const get = path => path==='issues/10238' ? live : host()(path)
  // A newly queued ticket needs no invitation or list entry. Removing its files sends the next caller on.
  assert.equal((await nextOffer(user,get,policy,page)).task.issue,10238)
  // A prerequisite counts only with the merged V1 PR that the entry names.
  const after = {...page,donations:{...page.donations,[key]:{...good,needs:{10413:10448}}}}
  const landed = merged => path => path==='issues/10413' ? {state:'closed',state_reason:'completed'}
    : path==='pulls/10448' ? {merged,base:{ref:'v1'}} : get(path)
  assert.equal((await nextOffer(user,landed(true),policy,after)).task.issue,10238)
  assert.equal((await nextOffer(user,landed(false),policy,after)).task.issue,b.issue)
  assert.equal((await nextOffer(user,get,policy,{...page,donations:{...page.donations,[key]:{...good,files:[]}}})).task.issue,b.issue)
})

test('an original ticket keeps its reviewed files, and the live Runner pilot stays with its operator', () => {
  const find = (issue,patch,more={}) => units({...menu,...more,donations:{...menu.donations,[issue]:{...menu.donations[issue],...patch}}}).find(issue)
  assert.deepEqual(find(a.issue,{}).waits,[])
  const skill = offers().find(t=>t.files[0].endsWith('/SKILL.md')), own = String(skill.issue)
  assert.deepEqual(units({...menu,order:[own],priorities:{[own]:2},donations:Object.fromEntries([entry({...skill,needs:[]})])}).find(skill.issue).waits,[])
  assert.deepEqual(find(a.issue,{files:['components/group-tickets/examples/other.md']}).waits,['Files outside its reviewed packet'])
  // Values of #9064 in queue 2027-01-01.5, with the details that it still lacks filled in. No GitHub label is involved.
  const order = ['9064','10417'], pilot = {offered:true,title:'Runner pilot',outcome:'One supervised attempt',files:['components/group-runner/PILOT.md'],needs:{},
    holds:['Waiting for #10417','owner · operator']}
  const more = {order,priorities:{9064:1,10417:1},holds:order,dependencies:{9064:[10417]},donations:{9064:pilot}}
  const waits = patch => units({...menu,...more,donations:{9064:{...pilot,...patch}}}).find(9064).waits
  assert(waits({}).includes('owner · operator'))
  assert(waits({holds:[]}).length)
  assert(waits({holds:undefined}).length)
})

test('the internal planner and a donor name the same next ticket from one queue', async () => {
  const comment = {id:143,created_at:new Date(Date.now()-5000).toISOString(),body:'I’m starting this Donate task with `gpt-6.3-astra`.'}
  /** Ask both for one free worker with the same queue page. Nothing else tells the planner about order, holds or claims. */
  async function both(patch = {}, { noted, reversed = false, pull } = {}) {
    const queue = {...menu,...patch}, rows = reversed ? page.toReversed() : page
    const get = path => noted && path.startsWith('issues/'+noted+'/comments?') ? [comment]
      : path==='issues/'+noted ? {...page.find(row=>row.number===noted),comments:1}
      : host(pull ? [{number:20,title:'Draft',head:{ref:'donate/'+pull,sha:base}}] : [],[{filename:'an/independent/file'}])(path)
    const donor = (await nextOffer(user,get,policy,queue))?.task.issue
    const files = issue => queue.donations[issue].files
    const batch = {
      revision:base,observedMs:1,validUntilMs:9,newWork:1,checked:[],claimed:[],queue,
      offers:[{gateway:'existing',optionId:'A',budget:'A',sampleId:'s',slots:1,observedMs:1,validUntilMs:9,capabilities:['code'],
        binding:{service:'peer',tenantRef:'team',projectRef:'aiur',connectionRevision:base}}],
      jobs:rows.map(({number})=>({number,original:null,id:String(number),updated:'v1',operation:'code',workers:['A'],scopes:files(number),needs:[]})),
      issues:rows.map(({number})=>({number,id:String(number),updated:'v1',open:true,clear:true,
        pull:number===pull ? {number:20,head:base,action:null,writer:'B'} : null})),
    }
    const plan = planTeam(batch,[],2)
    assert.equal(plan.problem,undefined)
    return [donor,plan.choices[0]?.number]
  }
  const claim = {issue:b.issue,op:'1'.repeat(64),generation:'1',expiresAtMs:9e12,files:b.files,packetDigest:'2'.repeat(64)}
  assert.deepEqual(await both(),[b.issue,b.issue])
  assert.deepEqual(await both({},{noted:b.issue}),[b.issue,b.issue])
  assert.deepEqual(await both({},{noted:b.issue,reversed:true}),[b.issue,b.issue])
  assert.deepEqual(await both({claims:[claim]}),[a.issue,a.issue])
  // The first ticket may not run beside the one that is already claimed.
  assert.deepEqual(await both({claims:[{...claim,issue:c.issue,files:c.files}],conflicts:[[key(b),key(c)]]}),[a.issue,a.issue])
  assert.deepEqual(await both({dependencies:{[key(b)]:[c.issue]}}),[a.issue,a.issue])
  assert.deepEqual(await both({holds:[key(b)]}),[a.issue,a.issue])
  assert.deepEqual(await both({holds:menu.order}),[undefined,undefined])
  // An open pull request is work in progress, also for the ticket that may not run beside it.
  assert.deepEqual(await both({},{pull:b.issue}),[a.issue,a.issue])
  assert.deepEqual(await both({conflicts:[[key(b),key(c)]]},{pull:c.issue}),[a.issue,a.issue])
  // A failed read names nobody.
  await assert.rejects(choose({},path => { if (path==='issues/'+b.issue) throw Error('offline'); return host()(path) }),/offline/)
})
