import { test } from 'node:test'
import assert from 'node:assert/strict'
import { eligible, free, nextOffer, offers, policy, units, worksOn } from './plan.mjs'
import { openLead } from './desk.mts'
import { readOrderPage } from './queue.ts'
import { formatReturn, operationFor, readRequest } from './pickup.ts'
import { begin, entry, first, given, hold, hour, second, setup, tasks, third } from './test-services.mjs'
import { planTeam } from '../group-scheduler/examples/maintainers.mts'
import { reserveSelected } from '../group-scheduler/examples/team.mts'
import { openDesk } from '../work-claims/examples/desk.mts'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const [a,b,c] = offers().filter(t => !t.needs.length)
const user = {id:57}
const base = 'c'.repeat(40)
const behind = 'The queue does not cover the newest V1 commit yet. Run next in this checkout and follow that answer.'
const broken = 'Incomplete or changed Build Queue. Refresh the published order.'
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

test('the shared order keeps each local check and every reason of a contributor', () => {
  const claim = (issue,digit,files) => ({issue,op:digit.repeat(64),generation:'1',expiresAtMs:1,files,packetDigest:'d'.repeat(64)})
  // All claims are expired, and nobody released them. The last one belongs to a closed ticket.
  const mine = claim(a.issue,'1',a.files), partner = claim(c.issue,'2',c.files), closed = claim(900000,'3',b.files)
  const held = {...menu,conflicts:[[key(a),key(c)]],claims:[mine,partner,closed]}
  const queue = units(held), waits = (t,own) => queue.find(t.issue,own).waits
  assert.deepEqual(queue.issues.map(n=>[n,queue.find(n).position]),[[b.issue,1],[a.issue,2],[c.issue,3]])
  assert.deepEqual(waits(a),['Someone works on it, or its return waits for a check','Must follow #'+c.issue])
  // Their own confirmed work never blocks itself, but its partner still does.
  assert.deepEqual(waits(a,mine.op),['Must follow #'+c.issue])
  assert.deepEqual(waits(a,partner.op),waits(a))
  assert.deepEqual(waits(b),['Shares a file with #900000'])
  const twice = units({...menu,dependencies:{[key(c)]:[b.issue,a.issue,b.issue]}})
  assert.deepEqual(twice.find(c.issue).waits,['Needs '+[key(a),key(b)].sort().map(n=>'#'+n).join(', ')])
  for (const change of [{mode:'open'},{queue:'different'},{project:'other'},{donations:undefined},{donations:[]},{claims:undefined},
    {claims:[mine,{...partner,op:mine.op}]},{claims:[mine,{...partner,files:a.files}]},{claims:[mine,{...mine,op:partner.op,files:c.files}]},{claims:[{...mine,op:'x'}]}])
    assert.throws(()=>units({...held,...change}),{message:broken},JSON.stringify(change))
})

test('tickets with numbers of different lengths keep the written order, and a held or missing one says why', async () => {
  // Written by hand. The order follows neither the numbers nor the text.
  const order = ['10457','9179','10238','10300','10301'], good = {title:'T',outcome:'O',files:['components/group-tickets/examples/result.md'],needs:{},offered:true,holds:[]}
  const queue = units({...menu,order,holds:['10300'],priorities:{10457:1,9179:1,10238:1,10300:1,10301:1},dependencies:{10238:[9179,10457,9179]},
    donations:{10457:good,9179:good,10238:good,10300:good}})
  assert.deepEqual(queue.issues,[10457,9179,10238,10300,10301])
  assert.deepEqual(queue.issues.map(n=>queue.find(n).position),[1,2,3,4,5])
  // A donor always saw prerequisites sorted as text, so 10457 comes before 9179.
  const reasons = {10238:'Waiting in the Build Queue. Needs #10457, #9179.',10300:'Waiting in the Build Queue. Held in the queue.',
    10301:'Waiting in the Build Queue. No contribution is described.',10999:'This ticket is not in the Build Queue.'}
  for (const [issue,message] of Object.entries(reasons)) await assert.rejects(free(queue,Number(issue),host()),{message})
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

test('only a pull request that works on a ticket holds it, not one that mentions it', async () => {
  const first = b.issue, url = 'https://github.com/aiur-team/aiur/issues/'+first
  const pick = async patch => (await choose({},host([{number:20,title:'Other work',body:null,...patch,head:{ref:'aiur/900-other',sha:base,...patch.head}}],
    [{filename:'an/independent/file'}]))).task.issue
  for (const patch of [{body:'Advances #900. Related: #'+first+', see '+url},{body:'#'+first+' stays open'},{body:'Refs #900.\n#'+first+' stays open'},{body:'Advances #'+first+'0'},{body:'Advances #900, a follow-up to #'+first+' under #'+first},
    {head:{ref:'aiur/'+first+'0-more'}},{}])
    assert.equal(await pick(patch),first,JSON.stringify(patch))
  for (const patch of [{title:'Part one (#'+first+')'},{head:{ref:'aiur/'+first+'-part'}},{head:{ref:'donate/'+first}},{body:'Text.\n\nRefs #'+first},
    {body:'Advances [#'+first+']('+url+')'},{body:'Closes: '+url},{body:'Part 1 of #'+first},{body:'Work for **#'+first+'**'},
    {body:'Refs #900 and #'+first},{body:'Refs #900, #901, and #'+first+'.'},{body:'Parts A and B of #'+first},{body:'Closes:\n\n- #900\n- #'+first},
    {body:'Refs [the ticket]('+url+')'},{body:'Refs <'+url+'>'},{body:'Addresses #'+first},{head:{ref:'aiur/'+first}},
    {body:'Closes:\r\n\r\n- #900 One\r\n- [ ] #'+first+' Two'},{body:'Closes:\n1. #900 One\n2. #'+first+' Two'},{body:'* Refs #900; #'+first},
    {body:'[Closes #'+first+']('+url+')'},{body:'Refs issue #'+first},{body:'Refs #900 (first part), #'+first},
    {body:'This change closes\n#'+first},{body:'## Refs\n\n#'+first},{body:'Refs #900,\n#'+first+' too'}])
    assert.equal(await pick(patch),a.issue,JSON.stringify(patch))
})

test('hostile pull request text is read quickly', () => {
  const at = performance.now()
  for (const part of ['\n','\u2028',' ','\t','*\n',' ,','[','(',' and','()','refs ','parts a ','#1 ','Refs #1, ','- ','\n- #1','*','closes:\n','[](','https://github.com/aiur-team/aiur/issues/'])
    for (const start of ['','refs #1','Closes:\n- #1'])
      worksOn({head:{ref:'x'},title:part.repeat(100),body:start+part.repeat(65_000/part.length)+' #2'})
  assert(performance.now()-at < 4000)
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

const claimed = w => w.desk('claims').value.map(row=>row.issue)
/** Post a saved line under another number or account, as GitHub would show it. */
const say = (w,id,account,body,issue=first.issue) => w.write(join(w.home,'remote/lines',id+'.json'),JSON.stringify({...w.comments()[0],id,
  user:{id:account,type:'User'},issue_url:'https://api.github.com/repos/aiur-team/aiur/issues/'+issue,body}))

test('a request returned before the decision reserves nothing, and its donor can ask anew', t => {
  const w = setup(t), a = w.checkout('a',first.issue)
  w.branch(a,first.issue)
  assert(a.run('request',first.issue,'--post').ok)
  // A new process, hours later, still shows one open request. Nothing is posted twice and no other ticket is offered.
  a.env.SHIFT = String(hour)
  for (let i=0; i<2; i++) assert.match(a.run('next').text,/has no answer yet/)
  assert.match(a.run('request',second.issue,'--post').text,/already has a pickup/)
  delete a.env.SHIFT
  assert.equal(w.comments().length,1)
  const [id] = w.requests(first.issue)
  // The reply to the return is lost. The same command finds it.
  a.env.LOST = 'yes'
  assert.match(a.run('return',first.issue,'--post').text,/unconfirmed/)
  delete a.env.LOST
  assert.match(a.run('return',first.issue,'--post').text,/Comment is on the ticket[^]*checkout is finished/)
  assert.equal(w.comments().length,2)
  for (let i=0; i<2; i++) assert.equal(w.desk('take',id).value.result,'withdrawn')
  assert.deepEqual(claimed(w),[])
  assert(!a.run(...begin(first.issue)).ok)
  assert(a.run('request',first.issue,'--post').ok)
  const fresh = w.requests(first.issue).find(row=>row!==id)
  assert.deepEqual([w.desk('take',fresh).value.result,w.desk('take',id).value.result],['confirmed','withdrawn'])
  w.publish()
  assert(a.run(...begin(first.issue)).ok)
})

test('a confirmation that came first keeps its files after the return, until the lead checks it', t => {
  const w = setup(t), a = w.checkout('a',first.issue)
  w.branch(a,first.issue)
  assert(a.run('request',first.issue,'--post').ok)
  const [id] = w.requests(first.issue), decision = w.desk('take',id).value
  assert.equal(decision.result,'confirmed')
  // The donor has not seen it. Later a new order and the return both leave the first answer as it is.
  w.front(second)
  assert(a.run('return',first.issue,'--post').ok)
  assert.deepEqual(w.desk('take',id).value,decision)
  w.publish()
  assert(!a.run(...begin(first.issue)).ok)
  assert.deepEqual(claimed(w),[first.issue])
  a.env.ISSUE = String(second.issue)
  assert(a.run('request',second.issue,'--post').ok)
  const [other] = w.requests(second.issue)
  assert.match(w.desk('take',other).text,/has not returned #10238/)
  assert(w.desk('handback',given(w)).ok)
  assert.equal(w.desk('take',other).value.result,'confirmed')
  assert.deepEqual(claimed(w).sort(),[second.issue,first.issue])
  assert.equal(w.desk('release',decision.op,'--stopped','--checked').value.released,true)
  assert.deepEqual(claimed(w),[second.issue])
})

test('a request that waited behind other work can win after its release, whoever had it', t => {
  const w = setup(t), a = w.checkout('a',first.issue), b = w.checkout('b',first.issue,58)
  for (const donor of [a,b]) { w.branch(donor,first.issue); assert(donor.run('request',first.issue,'--post').ok) }
  const theirs = w.comments().find(row=>row.user.id===58).id, [mine] = w.requests(first.issue).filter(id=>id!==theirs)
  const {op} = w.desk('take',mine).value
  assert.equal(w.desk('take',theirs).value.result,'blocked')
  // The same donor returns and asks again before the lead has released the files.
  assert(a.run('return',first.issue,'--post').ok && w.desk('handback',given(w)).ok)
  assert(a.run('request',first.issue,'--post').ok)
  const again = w.requests(first.issue).find(id=>id!==mine && id!==theirs)
  for (const id of [theirs,again]) assert.equal(w.desk('take',id,12).value.result,'blocked')
  assert.equal(w.desk('release',op,'--stopped','--checked').value.released,true)
  assert.equal(w.desk('take',again).value.result,'confirmed')
  w.publish()
  assert(a.run(...begin(first.issue)).ok)
  assert(!b.run(...begin(first.issue)).ok)
})

test('only the account that asked can withdraw, and an incomplete comment list decides nothing', t => {
  const w = setup(t), a = w.checkout('a',first.issue)
  assert(a.run('request',first.issue,'--post').ok)
  const [{id,body}] = w.comments(), op = operationFor(57,readRequest(body)), line = formatReturn({issue:first.issue,op})
  assert.match(w.deskAt({CROWDED:'yes'},'take',id).text,/Cannot read all comments/)
  say(w,90001,58,line)
  say(w,90002,57,'> '+line)
  say(w,90003,57,formatReturn({issue:first.issue,op:'a'.repeat(64)}))
  assert.equal(w.desk('take',id).value.result,'confirmed')
})

test('the lead confirms only the ticket that comes first at that moment', t => {
  const w = setup(t), a = w.checkout('a',first.issue), b = w.checkout('b',second.issue,58)
  assert(a.run('request',first.issue,'--post').ok)
  const [id] = w.requests(first.issue)
  assert.match(b.run('check',second.issue).text,/#10238 comes before #10153 now\. Nothing posted\.\nNext: .* next$/m)
  // An old page decides nothing.
  w.set({base:'e'.repeat(40)})
  assert.match(w.desk('take',id).text,RegExp(behind))
  w.set({base:w.common.BASE})
  w.front(second)
  for (let i=0; i<2; i++) assert.equal(w.desk('take',id).value.result,'refresh queue')
  assert.deepEqual(claimed(w),[])
  const told = a.run('next').text
  w.set({holds:w.page.order.filter(key=>key!==String(first.issue))})
  a.env.LABELS = '["donate:open","priority:1","agent:blocked"]'
  const stuck = a.run('next').text
  assert.match(stuck,/no ticket can start now\. It stays open/)
  delete a.env.LABELS
  w.set({holds:[]})
  assert.match(told,/#10153 comes first on the page now, but that does not end your request\.[^]*\nNext: wait a few minutes, then run: .* next$/m)
  // A live hold on the other ticket makes room again. Nothing was decided, so the open request can still win.
  w.page.donations[second.issue].holds = ['waiting · review']
  w.set()
  assert.equal(w.desk('take',id).value.result,'confirmed')
  w.publish()
  // A later change of order takes nothing away from the confirmed writer.
  w.page.donations[second.issue].holds = []
  w.front(second)
  w.branch(a,first.issue)
  assert(a.run(...begin(first.issue)).ok)
  // A ticket without files has no donor and does not stop the next one.
  w.page.donations[second.issue].files = []
  w.front(second)
  b.env.ISSUE = String(third.issue)
  assert(b.run('request',third.issue,'--post').ok)
  assert.equal(w.desk('take',w.requests(third.issue)[0]).value.result,'confirmed')
})

test('another order on the page never ends a posted request, whether the lead has answered or not', t => {
  for (const answered of [false,true]) {
    const w = setup(t), a = w.checkout('a',first.issue), b = w.checkout('b',first.issue)
    w.branch(a,first.issue)
    assert(a.run('request',first.issue,'--post').ok)
    const [id] = w.requests(first.issue), file = join(a.cwd,'.git/aiur-donate-pickup.json'), saved = readFileSync(file,'utf8')
    if (answered) assert.equal(w.desk('take',id).value.result,'confirmed')
    // The page gets a new order. It does not show the lead's answer.
    w.front(second)
    assert.deepEqual(w.page.claims,[])
    const told = []
    // Every read is a new process, and the last ones come 15 minutes later.
    for (const shift of [0,0,hour/4,hour/4]) {
      a.env.SHIFT = String(shift)
      const got = a.run('next')
      assert(got.ok,got.text)
      told.push(got.text)
    }
    delete a.env.SHIFT
    assert.equal(new Set(told).size,1)
    assert.match(told[0],/#10153 comes first on the page now, but that does not end your request\. It may already be confirmed/)
    assert.match(told[0],/After an hour without an answer[^]* return 10238 --post\. That also gives up a pickup that was confirmed but never shown\./)
    assert.deepEqual(told[0].match(/^Next: .*$/gm),['Next: wait a few minutes, then run: node components/donate/donate.mjs next'])
    // The printed step, a second request and an early start leave the request as it is.
    assert.equal(a.follow(told[0]).text,told[0])
    assert.equal(a.run('request',first.issue,'--post').text.split('\n').slice(2).join('\n'),told[0])
    for (const args of [begin(first.issue),['verify',first.issue]]) assert(!a.run(...args).ok)
    assert(a.run(...begin(first.issue)).text.includes(told[0].trim()))
    assert.equal(w.comments().length,1)
    assert.equal(readFileSync(file,'utf8'),saved)
    if (!answered) {
      assert.equal(w.desk('take',id).value.result,'refresh queue')
      w.front(first)
      assert.equal(w.desk('take',id).value.result,'confirmed')
      w.front(second)
    }
    // Only the published pickup opens a start, and only in its own checkout.
    assert(!a.run(...begin(first.issue)).ok)
    w.publish()
    w.branch(b,first.issue)
    assert(!b.run(...begin(first.issue)).ok)
    assert(a.follow(a.run('next').text).ok)
  }
})

test('a hold on the requested ticket alone is a wait, and another pickup of it or its file still ends the request', t => {
  const w = setup(t), a = w.checkout('a',first.issue)
  assert(a.run('request',first.issue,'--post').ok)
  w.page.donations[first.issue].holds = ['waiting · review']
  const claim = {op:'1'.repeat(64),generation:'1',expiresAtMs:Date.now()+hour,packetDigest:'2'.repeat(64)}
  for (const [claims,expected] of [
    [[],/#10153 comes first on the page now, but that does not end your request\.[^]*\nNext: wait a few minutes, then run: .* next$/m],
    [[{...claim,issue:first.issue,files:first.files}],/did not win or has ended\.[^]*\nNext: .* return 10238 --post$/m],
    [[{...claim,issue:third.issue,files:first.files}],/did not win or has ended\.[^]*\nNext: .* return 10238 --post$/m],
  ]) {
    w.set({claims})
    assert.match(a.run('next').text,expected)
  }
  assert.equal(w.comments().length,1)
})

test('a ticket waits while its partner has an open PR, and the PR’s author can still revise it', t => {
  const w = setup(t), a = w.checkout('a',first.issue), c = w.checkout('c',second.issue)
  assert(a.run('request',first.issue,'--post').ok)
  const [id] = w.requests(first.issue)
  // Released for a revision, so the desk holds nothing. Only GitHub still shows the partner's work.
  const pulls = JSON.stringify([{number:701,issue:second.issue,head:w.page.base,files:second.files}])
  w.common.PULLS = a.env.PULLS = c.env.PULLS = pulls
  w.set({conflicts:[[String(first.issue),String(second.issue)]]})
  const fresh = w.checkout('fresh',third.issue,58)
  assert.match(fresh.run('next').text,/Candidate #10376/)
  assert.equal(w.desk('take',id).value.result,'refresh queue')
  w.page.donations[third.issue].holds = ['waiting · review']
  w.set()
  assert.match(fresh.run('next').text,/On GitHub, #10238 must follow #10153, which has an open pull request\./)
  assert.match(fresh.run('check',first.issue).text,/No ticket can start now\. Nothing posted/)
  // The revision does not wait behind new work.
  w.page.donations[third.issue].holds = []
  w.front(third)
  assert(c.run('request',second.issue,701,'--post').ok)
  assert.equal(w.desk('take',w.requests(second.issue)[0]).value.result,'confirmed')
})

test('a return during the decision: the lead’s last look at the ticket says which came first', t => {
  for (const [late,result] of [['before','withdrawn'],['after','confirmed']]) {
    const w = setup(t), a = w.checkout('a',first.issue)
    assert(a.run('request',first.issue,'--post').ok)
    const [{id,body}] = w.comments(), op = operationFor(57,readRequest(body))
    const row = {...w.comments()[0],id:90001,body:formatReturn({issue:first.issue,op})}
    w.write(join(w.home,'remote/late.json'),JSON.stringify(row))
    assert.equal(w.deskAt({LATE:late},'take',id).value.result,result)
    assert.deepEqual(claimed(w),late==='before' ? [] : [first.issue])
    // Either way the next person gets the ticket. A confirmed pickup first needs the recorded return and its release.
    if (late==='after') {
      assert(w.desk('handback',90001).ok)
      assert.equal(w.desk('release',op,'--stopped','--checked').value.released,true)
    }
    const b = w.checkout('b',first.issue,58)
    assert(b.run('request',first.issue,'--post').ok)
    const next = w.desk('take',w.comments().find(row=>row.user.id===58).id).value
    assert.deepEqual([next.result,next.generation],['confirmed',late==='before' ? '1' : '2'])
  }
})

const assignment = (w,workKey,op,scopes,expectedGeneration='0') => ({action:'acquire',repoId:w.location.repoId,workKey,holder:'maintainer',op,scopes,
  base:w.common.BASE,packetDigest:'d'.repeat(64),expectedGeneration,ttlMs:hour})
const end = (desk,row) => {
  desk.acknowledge(row)
  assert(desk.returnEvidence(row,'e'.repeat(64)) && desk.release(row,'e'.repeat(64)))
}
/** One free internal worker plans and reserves with the Scheduler, from the same desk, page and lock as the donor. */
function internal(w, { clock = Date.now, pull } = {}) {
  const desk = openDesk(w.location,clock)
  const lead = openLead(w.lead,{get() { throw Error('unused') },head:() => w.common.BASE,clock})
  const choose = page => {
    const now = clock(), revision = w.common.BASE
    const offer = {gateway:'x',optionId:'A',budget:'A',sampleId:'s',slots:1,observedMs:now,validUntilMs:now+9999,capabilities:['code'],
      binding:{service:'peer',tenantRef:'team',projectRef:'aiur',connectionRevision:revision}}
    return planTeam({revision,observedMs:now,validUntilMs:now+9999,newWork:1,checked:[],claimed:lead.unlisted(),queue:page,offers:[offer],
      jobs:tasks.map(({issue,files})=>({number:issue,original:null,id:String(issue),updated:'1',operation:'code',workers:['A'],scopes:files,needs:[]})),
      issues:tasks.map(({issue})=>({number:issue,id:String(issue),updated:'1',open:true,clear:true,
        pull:issue===pull ? {number:701,head:revision,action:null,writer:'B'} : null}))},[],now).choices[0]?.number
  }
  const queue = async () => ({...w.page,claims:lead.claims()})
  return {desk,lead,plan:async () => choose(await queue()),
    reserve:(op,{issue,files}) => reserveSelected(assignment(w,String(issue),op,files,desk.snapshot().generation(String(issue))),
      {desk,queue,exclusive:lead.exclusive},page => choose(page)===issue ? undefined : 'refresh queue')}
}

test('internal work that nobody announced steers donors and the internal planner alike', async t => {
  const w = setup(t), a = w.checkout('a',first.issue), b = w.checkout('b',first.issue,58), {desk,lead,plan,reserve} = internal(w)
  assert(a.run('request',first.issue,'--post').ok)
  const [id] = w.requests(first.issue)
  // A review holds no file. Other work without a ticket can, and the page cannot show it. The lead is told.
  desk.reserve(assignment(w,'review-42','r1',['review-42']))
  const loose = desk.reserve(assignment(w,'cleanup','r2',first.files))
  assert.equal(w.desk('take',id).value.result,'blocked')
  assert.deepEqual(lead.claims(),[])
  assert.match(w.deskText('claims'),/^Work without a ticket holds these files\. .*: components\/group-tickets\/examples\/abandoned\.test\.mts$/m)
  assert.equal(await plan(),second.issue)
  end(desk,loose)
  // Neither an old page nor a later order lets the internal worker take a ticket out of turn.
  w.set({base:'e'.repeat(40)})
  assert.equal(await reserve('i0',first),'refresh queue')
  w.set({base:w.common.BASE})
  w.front(third)
  assert.equal(await reserve('i0',first),'refresh queue')
  w.front(second)
  w.front(first)
  // Both name the first ticket. The internal one is faster.
  assert.equal(await plan(),first.issue)
  const won = await reserve('i1',first)
  assert.equal(won.generation,'1')
  assert.equal(w.desk('take',id).value.result,'blocked')
  w.publish()
  assert.match(b.run('next').text,/Candidate #10153/)
  assert.equal(await plan(),second.issue)
  // The donor wins the next one, and the same internal choice reserves nothing.
  b.env.ISSUE = String(second.issue)
  assert(b.run('request',second.issue,'--post').ok)
  assert.equal(w.desk('take',w.requests(second.issue)[0]).value.result,'confirmed')
  assert.equal(await reserve('i2',second),'refresh queue')
  // After the internal release, the waiting request continues from the desk's own last generation.
  end(desk,won)
  const after = w.desk('take',id).value
  assert.deepEqual([after.result,after.generation],['confirmed','2'])
})

test('work without a ticket that holds the first ticket does not stop the second', t => {
  const w = setup(t), a = w.checkout('a',second.issue)
  w.front(second)
  assert(a.run('request',second.issue,'--post').ok)
  w.front(first)
  const desk = openDesk(w.location), op = '9'.repeat(64)
  desk.reserve(assignment(w,'cleanup','r1',first.files))
  assert.equal(w.desk('take',w.requests(second.issue)[0]).value.result,'confirmed')
  // An internal operation never appears under its own name, whatever it looks like.
  assert(desk.acknowledge(desk.reserve(assignment(w,String(third.issue),op,third.files))))
  const text = w.deskText('claims')
  assert(text.includes('"issue":'+third.issue) && !text.includes(op))
})

test('an expired internal writer and a partner’s open PR stop both kinds of worker on one desk', async t => {
  const w = setup(t), a = w.checkout('a',first.issue), late = Date.now()+2*hour
  assert(a.run('request',first.issue,'--post').ok)
  const [id] = w.requests(first.issue), gone = openDesk(w.location).reserve(assignment(w,String(first.issue),'gone',first.files))
  const shift = {SHIFT:String(2*hour)}, {desk,plan,reserve} = internal(w,{clock:() => late})
  assert.equal(await plan(),second.issue)
  assert.equal(await reserve('i1',first),'refresh queue')
  assert.equal(w.deskAt(shift,'take',id).value.result,'blocked')
  assert(openDesk(w.location,() => late+60_000).reconcile(gone,{workerStopped:true,checkoutChecked:true,digest:'e'.repeat(64)}))
  // The first and second may not run side by side, and the second has an open PR.
  w.set({conflicts:[[String(first.issue),String(second.issue)]]})
  const paired = internal(w,{clock:() => late+90_000,pull:second.issue})
  assert.equal(await paired.plan(),third.issue)
  assert.equal(await paired.reserve('i2',first),'refresh queue')
  const pulls = JSON.stringify([{number:701,issue:second.issue,head:w.common.BASE,files:second.files}]), soon = {SHIFT:String(2*hour+120_000)}
  assert.equal(w.deskAt({...soon,PULLS:pulls},'take',id).value.result,'refresh queue')
  const {result,generation} = w.deskAt({SHIFT:String(2*hour+180_000)},'take',id).value
  assert.deepEqual([result,generation],['confirmed','2'])
})

test('internal work that skips the lock changes the answer, but never uses up the donor’s request', t => {
  const w = setup(t), a = w.checkout('a',first.issue), {location} = w
  assert(a.run('request',first.issue,'--post').ok)
  const [id] = w.requests(first.issue), desk = openDesk(location)
  const during = (op,task,release) => w.deskAt({LATE:'rival',RIVAL:JSON.stringify({location,release,
    task:assignment(w,String(task.issue),op,task.files)})},'take',id).value
  assert.equal(during('r1',second).result,'refresh queue')
  end(desk,desk.lookup('r1').assignment)
  assert.equal(during('r2',first).result,'blocked')
  end(desk,desk.lookup('r2').assignment)
  // The rival came and went. Only the desk's newest generation can win now.
  const won = w.deskAt({LATE:'rival',RIVAL:JSON.stringify({location,release:'e'.repeat(64),
    task:assignment(w,String(first.issue),'r3',first.files,'1')})},'take',id).value
  assert.deepEqual([won.result,won.generation],['confirmed','3'])
})

test('a page that changes during the decision reserves nothing, and the request stays usable', t => {
  const w = setup(t), a = w.checkout('a',first.issue)
  assert(a.run('request',first.issue,'--post').ok)
  const [id] = w.requests(first.issue), {order} = w.page
  const later = patch => w.write(join(w.home,'remote/later.json'),JSON.stringify({...w.page,...patch}))
  for (const patch of [{order:[order[1],order[0],order[2]]},{holds:[order[0]]},{mode:'planning'},
    {donations:{...w.page.donations,[order[0]]:{...w.page.donations[order[0]],outcome:'Something else'}}}]) {
    later(patch)
    assert.equal(w.deskAt({SWAP:'later.json'},'take',id).value?.result,'refresh queue',JSON.stringify(patch))
  }
  later({base:'e'.repeat(40)})
  assert.match(w.deskAt({SWAP:'later.json'},'take',id).text,RegExp(behind))
  // V1 can also move before anybody updates the page.
  assert.match(w.deskAt({LANDED:'e'.repeat(40)},'take',id).text,/V1 moved/)
  assert.deepEqual(claimed(w),[])
  // Published claims are only a copy of the desk.
  later({claims:[{issue:10999,op:'1'.repeat(64),generation:'1',expiresAtMs:9e12,files:['components/x/y.md'],packetDigest:'2'.repeat(64)}]})
  assert.equal(w.deskAt({SWAP:'later.json'},'take',id).value.result,'confirmed')
})

test('a crash while a return is recorded is completed before the same account gets another ticket', t => {
  const w = setup(t), a = w.checkout('a',first.issue), desk = openDesk(w.location)
  assert(a.run('request',first.issue,'--post').ok)
  const {op} = w.desk('take',w.requests(first.issue)[0]).value
  w.publish()
  assert(a.run('return',first.issue,'--post').ok)
  a.env.ISSUE = String(second.issue)
  assert(a.run('request',second.issue,'--post').ok)
  const [next] = w.requests(second.issue), file = op+'.return.json'
  assert(!w.deskAt({DIE:file},'handback',given(w)).ok)
  assert.equal(desk.lookup(op).status,'acknowledged')
  // A receipt that the desk does not accept is no return.
  const saved = readFileSync(join(w.lead,file),'utf8')
  w.write(join(w.lead,file),JSON.stringify({...JSON.parse(saved),evidence:'broken'}))
  assert.match(w.desk('take',next).text,/has not returned #10238/)
  w.write(join(w.lead,file),saved)
  assert.equal(w.desk('take',next).value.result,'confirmed')
  assert.equal(desk.lookup(op).status,'returned')
  assert.deepEqual(claimed(w).sort(),[second.issue,first.issue])
  assert.deepEqual(w.desk('handback',given(w)).value,{op,recorded:true})
  assert.equal(w.desk('release',op,'--stopped','--checked').value.released,true)
})

test('a return is recorded even if the desk’s acknowledgement was lost', t => {
  const w = setup(t), a = w.checkout('a',first.issue), desk = openDesk(w.location)
  assert(a.run('request',first.issue,'--post').ok)
  const [{id,body}] = w.comments(), op = operationFor(57,readRequest(body))
  // As after a crash between the reservation and its acknowledgement.
  const task = {...assignment(w,String(first.issue),op,first.files),holder:'github-57',packetDigest:readRequest(body).packet}
  assert.equal(typeof desk.reserve(task),'object')
  w.write(join(w.lead,op+'.pickup.json'),JSON.stringify({op,account:57,task}))
  say(w,90001,57,formatReturn({issue:first.issue,op}))
  assert.deepEqual(w.desk('handback',90001).value,{op,recorded:true})
  assert.equal(w.desk('release',op,'--stopped','--checked').value.released,true)
  assert.equal(w.desk('take',id).value.result,'ended')
})

test('a draft that changes while it is checked gives no return', t => {
  const w = setup(t), a = w.checkout('a',first.issue), head = '1'.repeat(40)
  assert(a.run('request',first.issue,'--post').ok)
  const {op} = w.desk('take',w.requests(first.issue)[0]).value
  say(w,90001,57,formatReturn({issue:first.issue,op,work:{pr:701,head}}))
  const pr = {ISSUE:String(first.issue),PUBLISHED:head,FILES:JSON.stringify(first.files)}
  const moved = w.deskAt({...pr,MOVED:'2'.repeat(40)},'handback',90001)
  assert(!moved.ok,moved.text)
  assert.match(moved.text,/changed during the check/)
  assert(!existsSync(join(w.lead,op+'.return.json')))
  assert.equal(openDesk(w.location).lookup(op).status,'acknowledged')
  assert.deepEqual(claimed(w),[first.issue])
  // The lead can also release directly after a crash in this step.
  assert(!w.deskAt({...pr,DIE:op+'.return.json'},'handback',90001).ok)
  assert.equal(w.deskAt({...pr,PR_STATE:'closed'},'release',op,'--stopped','--checked').value.released,true)
})

test('internal work and a donor take turns on one lock', async t => {
  const w = setup(t), a = w.checkout('a',first.issue)
  assert(a.run('request',first.issue,'--post').ok)
  const lead = openLead(w.lead,{get() { throw Error('unused') },head:() => w.page.base})
  let waiting
  const inside = await lead.exclusive(async () => {
    waiting = w.deskRace({},'take',w.requests(first.issue)[0])
    await delay(1500)
    assert.deepEqual(lead.claims(),[])
    w.front(second)
    return 'internal'
  })
  assert.equal(inside,'internal')
  // The donor's decision began only afterwards, so it used the new order.
  assert.equal((await waiting).value.result,'refresh queue')
})

test('a request that never reached its ticket closes here, without a public line or a claim', t => {
  const w = setup(t), a = w.checkout('a',first.issue)
  for (const flags of [[],['--post']]) {
    assert(a.run('request',first.issue).ok)
    w.front(second)
    assert.match(a.run('next').text,/only saved in this checkout, and #10153 comes first now\. Close it here[^]*\nNext: .* return 10238$/m)
    assert.match(a.run('check',first.issue).text,/comes before #10238 now/)
    w.front(first)
    const closed = a.run('return',first.issue,...flags)
    assert(closed.ok)
    assert.match(closed.text,/^Your request for #10238 was never posted, so it holds no file\./)
    assert.match(a.follow(closed.text).text,/Candidate #10238/)
  }
  assert.equal(w.comments().length,0)
})

test('a retry finds its own confirmed pickup, and a new V1 commit that the page lacks stops before any start', t => {
  const w = setup(t), a = w.checkout('a',first.issue)
  w.branch(a,first.issue)
  a.env.LOST = 'yes'
  assert.match(a.run('request',first.issue,'--post').text,/unconfirmed/)
  delete a.env.LOST
  const {op} = w.desk('take',w.requests(first.issue)[0]).value
  w.publish()
  const again = a.run('request',first.issue,'--post')
  assert(again.ok)
  assert.match(again.text,/Your pickup of #10238 is confirmed for this checkout/)
  assert.doesNotMatch(again.text,/Return your request/)
  assert.equal(w.comments().length,1)
  assert(a.follow(again.text).ok && a.run('stop').ok)
  // Only V1 moves. Checkout and page still agree with each other.
  a.env.BASE = 'f'.repeat(40)
  const old = a.run('next').text
  assert.match(old,/V1 has a new commit[^]*Do not start or edit\.[^]*\nNext: .* return 10238 --post$/m)
  assert.doesNotMatch(old,/is confirmed|Candidate/)
  assert.equal(w.comments().length,1)
  const back = a.follow(old)
  assert(back.ok,back.text)
  assert.deepEqual(w.desk('handback',given(w)).value,{op,recorded:true})
})

test('only a complete page for another V1 commit is a delay', async () => {
  const read = (value,...base) => readOrderPage(() => ({type:'file',encoding:'base64',
    content:Buffer.from(JSON.stringify(value)).toString('base64')}),...base)
  const other = 'e'.repeat(40)
  const claim = {issue:a.issue,op:'1'.repeat(64),generation:'1',expiresAtMs:1,files:a.files,packetDigest:'2'.repeat(64)}
  const planning = {...menu,mode:'planning',claims:undefined}
  for (const page of [menu,{...menu,claims:[claim]},planning]) {
    assert.deepEqual(await read(page,base),JSON.parse(JSON.stringify(page)))
    await assert.rejects(read(page,other),{message:behind})
  }
  const cycle = {[key(a)]:[b.issue],[key(b)]:[a.issue]}
  const damaged = [null,{...menu,order:undefined},{...menu,dependencies:cycle},{...planning,dependencies:cycle},
    {...menu,claims:undefined},{...menu,claims:[null]},{...menu,claims:[{...claim,files:undefined}]},
    ...[undefined,'','later','e'.repeat(39)].map(base=>({...menu,base}))]
  for (const page of damaged) {
    await assert.rejects(read(page,other),{message:broken},JSON.stringify(page))
    // A reader that names no commit still gets the page as it is.
    assert.deepEqual(await read(page),JSON.parse(JSON.stringify(page)))
  }
})

test('a page for another V1 commit stops every command, and the same request goes on after the refresh', t => {
  const w = setup(t), a = w.checkout('a',first.issue), b = w.checkout('b',second.issue,58)
  hold(w,a)
  assert(a.run(...begin(first.issue)).ok)
  w.branch(b,second.issue)
  const ask = () => b.run('request',second.issue,'--post')
  assert(ask().ok)
  const posted = w.requests(second.issue), {claims} = w.page
  assert.equal(posted.length,1)
  const all = text => {
    for (const [donor,...args] of [[b,'check',second.issue],[b,'request',second.issue,'--post'],[b,...begin(second.issue)],[a,'verify',first.issue],[a,'ready',first.issue]])
      assert.equal(donor.run(...args).said.trim(),'Donate stopped. '+text,args[0])
  }
  w.set({base:'e'.repeat(40)})
  all(behind)
  w.set({mode:'planning'})
  all(behind)
  w.set({mode:'pickup',claims:[null]})
  all(broken)
  w.set({claims,base:'later'})
  all(broken)
  w.set({base:w.common.BASE})
  assert(a.run('verify',first.issue).ok)
  assert(ask().ok)
  assert.deepEqual(w.requests(second.issue),posted)
  assert.equal(w.desk('take',posted[0]).value.result,'confirmed')
  w.publish()
  assert.match(ask().text,/Your pickup of #10153 is confirmed for this checkout/)
  assert.deepEqual(w.requests(second.issue),posted)
})
