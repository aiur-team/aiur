import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { planningInput, projectPlanning } from '../build-activity-board/src/planning.ts'
import { request, type Authority, type Project } from '../request/request-service/open.ts'
import { request as answers } from '../request/request-service/respond.ts'
import { simulatedDOM } from './test/simulated-dom.ts'
import { snapshot } from './examples/build/owner.mts'
import { commandNotice } from './examples/build/commands.mts'
import { mountBuild, type BuildHost, type BuildStamp } from './src/build.ts'

const user = { kind:'user',id:'operator' } as const

function records() {
  const project: Project = { history:new Map(),receipts:new Map(),notifications:new Map(),gaps:[] }
  const status: { reads:number, granted:boolean, verified:boolean, now:number, project?:string } = { reads:0, granted:true, verified:true, now:10 }
  const authority: Authority = {
    get project() { return status.project },
    transact(permission, read) {
      if (permission==='request:read') status.reads++
      if (!status.granted) return 'forbidden'
      return read(project,user.id,status.now,status.verified ? user : undefined)
    },
  }
  function ask(id:string, responder: {user:string,executor?:string}, revision=1) {
    const receipt = request.open(authority,{
      request_id:id,revision,key:id+revision,responder,blocking:true,
      question:'private question', options:['Yes','No'],evidenceHash:'private proof',
      requiredEffect:{step:'Build',reason:'Approval'},
    })
    assert.equal(typeof receipt,'object')
  }
  function answer(id:string, revision:number) {
    const command = answers.respond({transact:(_,write)=>write(project,user)},
      {request_id:id,revision,key:'resolve-'+id+revision,choice:'Yes'})
    assert.equal(typeof command,'object')
  }
  /** A whole review. Its saved hash includes the project of the owner. */
  function askReview(id:string, responder: {user:string,executor?:string}={user:user.id}) {
    const receipt = request.open(authority,{
      request_id:id,revision:1,key:id,responder,blocking:true,question:'private review',options:[],evidenceHash:'private mock',
      review:{mode:'single',cards:[{id:'one',label:'Option A'},{id:'two',label:'Option B'}]},requiredEffect:{step:'Build',reason:'Review'},
    })
    assert.equal(typeof receipt,'object')
  }
  function answerReview(id:string) {
    const shown = request.read(authority,id)
    assert.ok(typeof shown==='object')
    const command = answers.review({project:status.project,transact:(_,write)=>write(project,user)},
      {request_id:id,revision:1,key:'resolve-'+id,optionsHash:shown.optionsHash,review:{likes:[{id:'one'}],primary:'one',dislikes:[],reviewAgain:false}})
    assert.equal(typeof command,'object')
  }
  return { ask,answer,askReview,answerReview,status,project,authority }
}

test('one authorized transaction counts current human requests without exposing the questions or taking a case',async()=>{
  const {stamp} = await snapshot({planningInput,projectPlanning})
  const { authority,ask,answer,project,status } = records()
  const read = (limit=12)=>commandNotice({authority,stamp,limit})
  assert.equal(commandNotice(),null)
  assert.equal(status.reads,0)
  assert.equal(read()?.count,0)
  status.reads=0
  ask('private-id',{user:user.id})
  ask('private-id',{user:user.id},2)
  ask('somebody-else',{user:'other'})
  ask('resolved',{user:user.id})
  answer('resolved',1)
  const before = structuredClone(project)
  assert.deepEqual(read(),{stamp,complete:true,recipient:user.id,count:1})
  assert.equal(status.reads,1)
  assert.deepEqual(project,before)
  assert.equal(read(1),null,'A truncated list cannot establish a total')
  project.gaps.push('unknown')
  assert.equal(read(),null)
  project.gaps.length=0
  answer('private-id',2)
  assert.equal(read()?.count,0)
  status.now=stamp.expiresAtMs
  assert.equal(read(),null)
  status.now=10
  status.verified=false
  assert.equal(read(),null)
  status.verified=true
  assert.equal(commandNotice({authority,stamp:{...stamp,actor:'other'},limit:12}),null)
  status.granted=false
  assert.equal(read(),null)
  status.granted=true
  ask('uncertain-route',{user:user.id,executor:'executor'})
  assert.equal(read(),null,'Delegation does not prove that this decision is routed to the human')
})

test('a whole review and a scalar question count together in one transaction, and only the missing project hides them',async()=>{
  const {stamp} = await snapshot({planningInput,projectPlanning})
  const { authority,ask,answer,askReview,answerReview,status,project } = records()
  status.project=stamp.project
  // The same owner without its project, as a reader that knows scalar questions only.
  const scalar: Authority = { transact:(permission,read)=>authority.transact(permission,read) }
  const count = (owner:Authority)=>{
    status.reads=0
    const before = structuredClone(project), found = commandNotice({authority:owner,stamp,limit:12})
    assert.equal(status.reads,1)
    assert.deepEqual(project,before)
    if (found) assert.deepEqual(found,{stamp,recipient:user.id,complete:true,count:found.count})
    return found && found.count
  }
  const seen = [()=>ask('question',{user:user.id}),()=>askReview('review'),()=>answerReview('review'),()=>answer('question',1)]
    .map(step=>{ step(); return [count(authority),count(scalar)] })
  // An answered review cannot be checked without its project either, so the control stays unknown.
  assert.deepEqual(seen,[[1,1],[2,null],[1,null],[0,null]])
})

test('a review that cannot be counted for sure leaves the count unknown, and one for somebody else does not',async()=>{
  const {stamp} = await snapshot({planningInput,projectPlanning})
  type Owner = ReturnType<typeof records>
  const cases: [string,number|null,(owner:Owner)=>{limit?:number,stamp?:BuildStamp}|void][] = [
    ['nothing else',2,()=>{}],
    ['for somebody else',2,owner=>owner.askReview('other',{user:'other'})],
    ['the owner lost its project',null,({status})=>{ delete status.project }],
    ['the owner names another project',null,({status})=>{ status.project='another' }],
    ['the owner names an empty project',null,({status})=>{ status.project='' }],
    ['the frame is for another project',null,()=>({stamp:{...stamp,project:'another'}})],
    ['a list that is cut off',null,()=>({limit:1})],
    ['a list with a gap',null,({project})=>{ project.gaps.push('unknown') }],
    ['an executor can answer too',null,owner=>owner.askReview('delegated',{user:user.id,executor:'executor'})],
    ['no responder',null,({project})=>{ project.history.get('question')![0].input.responder.user=' ' }],
    ['a changed review',null,({project})=>{ project.history.get('review')![0].input.evidenceHash='other' }],
    ['a damaged answer',null,owner=>{ owner.answerReview('review'); owner.project.history.get('review')![0].reviewCommand!.optionsHash='other' }],
  ]
  for (const [name,expected,change] of cases) {
    const owner = records()
    owner.status.project=stamp.project
    owner.ask('question',{user:user.id})
    owner.askReview('review')
    const notice = commandNotice({authority:owner.authority,stamp,limit:12,...change(owner)})
    assert.equal(notice && notice.count,expected,name)
  }
  // A wrong project is refused even if only scalar questions are open. No project is fine there.
  const owner = records(), read = ()=>commandNotice({authority:owner.authority,stamp,limit:12})
  owner.project.gaps.push('unknown')
  assert.equal(read(),null,'An empty list with a gap is not zero')
  owner.project.gaps.length=0
  owner.ask('question',{user:user.id})
  assert.equal(read()?.count,1)
  for (const project of ['another','']) {
    owner.status.project=project
    assert.equal(read(),null)
  }
  // The project changes while the transaction waits. What counts is the one that it then reads.
  owner.status.project=stamp.project
  assert.equal(commandNotice({stamp,limit:12,authority:{ get project(){ return owner.status.project },
    transact(permission,decide) { owner.status.project='another'; return owner.authority.transact(permission,decide) } }}),null)
})

async function open(t:TestContext,route=true) {
  const root = simulatedDOM(t)
  const first = await snapshot({planningInput,projectPlanning})
  const second = await snapshot({planningInput,projectPlanning},true)
  let frame=first, grant:BuildStamp|null=first.stamp, visits=0
  const life=new AbortController(), owner=records()
  owner.ask('private-id',{user:user.id})
  const notice = ()=>commandNotice({authority:owner.authority,stamp:frame.stamp,limit:10})
  const host: BuildHost = {
    binding:frame.binding, path:'/build', signal:life.signal, now:()=>frame.now,
    current:()=>grant,read:()=>frame.answers[0],
    links:route?{Commands(){visits++}}:undefined,
    commands:notice(),
  }
  const view=mountBuild(root as unknown as HTMLElement,host)
  assert.notEqual(view,'invalidRoute')
  if(view==='invalidRoute')throw Error('invalid route')
  t.after(view.dispose)
  const item=root.all().find(row=>row.title.startsWith('Commands'))!
  const dots=()=>item.children.filter(child=>child.className.includes('attn'))
  return {host,owner,dots,item,view,visits:()=>visits,lose(){grant=null},revoke(){life.abort()},
    advance(){ frame=second;grant=second.stamp;return view.refresh() },notice}
}

test('refresh removes old notices, never spends a receipt and rechecks navigation at click time',async t=>{
  const {owner,dots,host,item,view,visits,lose,advance,notice}=await open(t)
  assert.deepEqual(dots().map(dot=>dot.textContent),['1'])
  assert.equal(item.attrs.get('aria-description'),'1 open request for you')
  item.onclick!()
  assert.equal(visits(),1)
  assert(view.refresh())
  assert.equal(dots().length,1)
  assert.equal(owner.status.reads,1,'Repainting uses held evidence')
  owner.answer('private-id',1)
  assert(advance())
  assert.equal(dots().length,0,'Never reuse the previous generation')
  host.commands=notice()
  assert(view.refresh())
  assert.equal(dots().length,0)
  assert.equal(item.attrs.get('aria-description'),'0 open requests for you')
  lose()
  item.onclick!()
  assert.equal(visits(),1)
  assert.equal(item.attrs.has('aria-description'),false)
})

test('a count cannot grant a route',async t=>{
  const {item,dots,host,view}=await open(t,false)
  assert.equal(item.disabled,true)
  assert.equal(dots().length,0)
  let reads=0
  Object.defineProperty(host,'commands',{get(){reads++;return null}})
  assert(view.refresh())
  assert.equal(reads,0)
})

test('wrong-scope, missing or retired counts disappear without exposing the request',async t=>{
  const {host,item,dots,view,revoke,visits}=await open(t)
  const saved=host.commands!
  for(const key of ['actor','account','repository','instance','project','grant','grantRevision','executor','epoch','orderRevision']){
    host.commands={...saved,stamp:{...saved.stamp,[key]:'other'}}
    assert(view.refresh())
    assert.equal(dots().length,0,key)
  }
  for(const invalid of [null,undefined,{...saved,complete:false},{...saved,count:-1},{...saved,count:0.5},
    {...saved,recipient:'other'},{...saved,stamp:{...saved.stamp,expiresAtMs:saved.stamp.expiresAtMs-1}}]){
    host.commands=invalid
    assert(view.refresh())
    assert.equal(item.attrs.has('aria-description'),false)
  }
  host.commands=saved
  assert(view.refresh())
  assert.equal(dots().length,1)
  revoke()
  item.onclick!()
  assert.equal(visits(),0)
  assert.equal(dots().length,0)
  assert.equal(item.attrs.has('aria-description'),false)
})

test('removing Commands retires its navigation callback even if Build remains authorized',async t=>{
  const {host,item,dots,view,visits}=await open(t)
  const click=item.onclick!
  delete host.links!.Commands
  click()
  assert.equal(visits(),0)
  assert(view.refresh())
  assert.equal(dots().length,0)
  assert.equal(item.disabled,true)
  assert.equal(item.attrs.has('aria-description'),false)
  click()
  assert.equal(visits(),0)
  let other=0
  host.links!.Commands=()=>{other++}
  assert(view.refresh())
  assert.equal(item.disabled,false)
  item.onclick!()
  click()
  assert.deepEqual([visits(),other],[0,1])
})

test('a failed optional notice cannot disable a valid route or the board',async t=>{
  const {host,item,dots,view,visits}=await open(t)
  Object.defineProperty(host,'commands',{get(){throw Error('Badge unavailable')}})
  assert(view.refresh())
  assert.equal(dots().length,0)
  item.onclick!()
  assert.equal(visits(),1)
})
