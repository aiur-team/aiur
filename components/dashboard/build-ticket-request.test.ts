import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { simulatedDOM } from './test/simulated-dom.ts'
import { ticketRequest, type TicketRequestHost } from './src/build-ticket-request.ts'
import { request as reader, type Authority, type Project } from '../request/request-service/open.ts'
import { request as writer, type ResponseAuthority, type ReviewResponse } from '../request/request-service/respond.ts'

const selection = {
  key: { project:'P', repository:'repo', ticket:'7', generation:'opening-2' }, revision:12, attempt:'run-3',
  viewer: { account:'local', actor:'creator', grantRevision:'v3', grant:'ticket', instance:'editor' },
}
const reference = { request_id:'layout', revision:1, evidenceHash:'mock-1', step:'mock', answerAs:'creator' }
const card = { request_id:'layout', revision:1, evidenceHash:'mock-1', key:'open-1',
  question:'Which layout?', options:['A','B'], responder:{user:'creator'}, blocking:true,
  requiredEffect:{step:'mock',reason:'Choose the design'} }
const evidence = { recommendation:'B', tradeoff:'Size or contrast',
  previews:[{choice:'A',description:'Compact'}, {choice:'B',description:'High contrast'}] }

function setup(t:TestContext) {
  const root=simulatedDOM(t), controller=new AbortController()
  const saved: Project = { history:new Map(), notifications:new Map(), receipts:new Map(), gaps:[] }
  const signer={kind:'user', id:'creator'} as const
  let authorized=true
  const reads: Authority = { transact:(_,apply)=>authorized ? apply(saved,signer.id,100,signer) : 'forbidden' }
  const writes: ResponseAuthority = { transact:(_,apply)=>authorized ? apply(saved,signer) : 'forbidden' }
  assert.equal(typeof reader.open(reads,card),'object')
  const calls={reads:0,writes:0,checks:0}
  const host:TicketRequestHost={
    link(target) {
      assert.deepEqual(target,selection)
      return authorized ? reference : null
    },
    read(target,signal,check) {
      assert(!signal.aborted)
      assert.deepEqual(target.link,reference)
      if(check) calls.checks++
      else calls.reads++
      const result=reader.read(reads,target.link.request_id,check ? target.link.revision : undefined,check)
      return typeof result==='string' ? result : {...result,...evidence}
    },
    submit(target,answer,signal) {
      assert(!signal.aborted)
      assert.deepEqual(target.link,reference)
      calls.writes++
      return writer.respond(writes,answer)
    },
  }
  async function mount(custom:Partial<TicketRequestHost>={}) {
    root.replaceChildren()
    const run=ticketRequest({...host,...custom})({
      ...structuredClone(selection),root:root as unknown as HTMLElement,signal:controller.signal,current:()=>true,
    })
    await run?.ready
  }
  const find=(text:string)=>root.all().find(item=>item.textContent===text)
  async function press(text:string) {
    const button=find(text)
    assert(button?.onclick,text)
    assert.equal(button.disabled,false)
    await button.onclick()
  }
  return { root, mount, saved, calls, host, press, find, reads, controller, revoke(){authorized=false} }
}

test('a lost response checks the signed choice and key once and survives closing the ticket',async t=>{
  const {mount,host,press,saved,calls,find}=setup(t)
  await mount({async submit(...args) {
    await host.submit!(...args)
    throw Error('reply lost')
  }})
  await press('B')
  assert.equal(saved.notifications.size,1)
  await press('Confirm choice')
  assert(find('Recorded choice · B'))
  assert.deepEqual(calls,{reads:2,writes:1,checks:1})
  assert.equal(saved.notifications.size,2)
  await mount()
  assert(find('Recorded choice · B'))
  assert(!find('Confirm choice'))
  assert.equal(calls.writes,1)
})

test('a matching choice under a different key is no receipt for this submission',async t=>{
  const {mount,host,press,saved,calls,find}=setup(t)
  await mount({async submit(target,answer,signal) {
    await host.submit!(target,{...answer,key:'other'},signal)
    return 'unavailable' as const
  }})
  await press('A')
  await press('Confirm choice')
  assert(!find('Recorded choice · A'))
  assert(find('Response unconfirmed · Check the request before retrying'))
  assert.equal(calls.checks,1)
  assert.equal(saved.receipts.size,2)
})

test('a changed question, proof or step cannot borrow the selected ticket',async t=>{
  const {mount,host,find,calls}=setup(t)
  for(const changed of [{request_id:'elsewhere'},{revision:2},{evidenceHash:'other'},
    {requiredEffect:{step:'publish',reason:'Publish'}}]) {
    await mount({async read(...args) {
      const view=await host.read(...args)
      assert(typeof view==='object')
      return {...view,...changed}
    }})
    assert(!find('Which layout?'))
    assert(!find('Confirm choice'))
  }
  assert.equal(calls.writes,0)
})

test('losing the link during final read discards the card before any write',async t=>{
  const {mount,host,press,calls,revoke,root}=setup(t)
  await mount({async read(...args) {
    const data=await host.read(...args)
    if(calls.reads===2) revoke()
    return data
  }})
  await press('A')
  await press('Confirm choice')
  assert.equal(root.children.length,0)
  assert.equal(calls.writes,0)
})

test('an authorized read without an answer grant keeps the choice disabled',async t=>{
  const {mount,find,host,calls}=setup(t)
  await mount({link:()=>({...reference,answerAs:undefined}),async read(_target,signal){
    return host.read({...selection,link:reference},signal)
  }})
  assert(find('Read-only preview'))
  assert(find('B')?.disabled)
  assert(!find('Confirm choice'))
  assert.equal(calls.writes,0)
})

test('after replacement, a delayed submission cannot alter the next panel or check a receipt',async t=>{
  const {mount,root,press,calls,controller}=setup(t)
  const pending=Promise.withResolvers<'unavailable'>(), entered=Promise.withResolvers<void>()
  await mount({submit(){entered.resolve();return pending.promise}})
  await press('A')
  const submitting=press('Confirm choice')
  await entered.promise
  controller.abort()
  assert.equal(root.children.length,0)
  const next=document.createElement('aside')
  next.textContent='Next ticket'
  root.replaceChildren(next as unknown as typeof root)
  pending.resolve('unavailable')
  await submitting
  assert.deepEqual(root.all().map(n=>n.textContent),['','Next ticket'])
  assert.equal(calls.checks,0)
})

test('a delayed old read cannot overwrite a replacement card',async t=>{
  const {root,host,mount,find}=setup(t)
  const latch=Promise.withResolvers<void>()
  const previous=mount({async read(...args) {
    const view=await host.read(...args)
    assert(typeof view==='object')
    await latch.promise
    return {...view,question:'Expired question'}
  }})
  await mount()
  latch.resolve()
  await previous
  assert(!find('Expired question'))
  assert(find('Which layout?'))
  assert.equal(root.children.length,1)
})

test('an answer cannot migrate to a new prompt after its preview was selected',async t=>{
  const {mount,find,reads,press,calls}=setup(t)
  await mount()
  await press('A')
  assert.equal(typeof reader.open(reads,{...card,revision:2,evidenceHash:'mock-2',key:'open-2'}),'object')
  await press('Confirm choice')
  assert(find('Stale or unavailable · Reopen the request'))
  assert.equal(calls.writes,0)
})

test('a changed receipt signer or ticket opening cannot produce a confirmed choice',async t=>{
  const {mount,host,press,find,calls}=setup(t)
  await mount({async submit(...args) {
    const receipt=await host.submit!(...args)
    assert(typeof receipt==='object')
    return {...receipt,responder:'other'}
  }})
  await press('B')
  await press('Confirm choice')
  assert(!find('Recorded choice · B'))
  assert.equal(calls.checks,0)
  assert.equal(calls.writes,1)
  await mount({link:()=>null})
  assert(!find('Which layout?'))
})

const cards=[{id:'a',label:'Compact'},{id:'b',label:'Wide'},{id:'c',label:'Split'}]
const nothing={likes:[],dislikes:[],reviewAgain:false}
const unseen=['Compact','Not rated','Wide','Not rated','Split','Not rated']
type Snapshot=Exclude<Awaited<ReturnType<TicketRequestHost['read']>>,string>

// The Request service and the widget's projection are real. A copy of the saved state stands in for a reload.
function reviewed(t:TestContext, answer?:ReviewResponse['review'], mode:'single'|'multiple'='multiple', deck=cards) {
  const page=setup(t), signer={kind:'user', id:'creator'} as const
  let saved:Project={history:new Map(), notifications:new Map(), receipts:new Map(), gaps:[]}
  const reads={project:'P', transact:((_,apply)=>apply(saved,signer.id,100,signer)) as Authority['transact']}
  const writes={project:'P', transact:((_,apply)=>apply(saved,signer)) as ResponseAuthority['transact']}
  const question={...card,options:[],review:{mode,cards:deck}}
  assert.equal(typeof reader.open(reads,question),'object')
  const held=(revision?:number)=>{
    const view=reader.read(reads,'layout',revision)
    assert(typeof view==='object')
    return view
  }
  if(answer) assert.equal(typeof writer.review(writes,{request_id:'layout',revision:1,optionsHash:held().optionsHash,key:'judge',review:answer}),'object')
  saved=structuredClone(saved)
  const before=structuredClone(saved)
  /** Everything the ticket shows. A review never writes and never offers a control. */
  async function show(custom:Partial<TicketRequestHost>={}) {
    await page.mount({read:()=>held() as Snapshot,...custom})
    const items=page.root.all()
    assert(!items.some(item=>item.onclick))
    assert.equal(page.calls.writes,0)
    assert.deepEqual(saved,before)
    return items.map(item=>item.textContent).filter(Boolean)
  }
  const replace=()=>{
    assert.equal(typeof reader.open(reads,{...question,revision:2,key:'open-2'}),'object')
    Object.assign(before,structuredClone(saved))
  }
  return {...page,show,held,replace}
}
const unavailable=['Request','Request unavailable']

test('a saved review shows each rating and reason after a reload, and only an explicit verdict as a decision',async t=>{
  const liked=[{id:'a',note:'Clear'},{id:'b'}], rest=[{id:'c',reason:'Too crowded'}]
  const shortlist=['Compact','Liked','Note: Clear','Wide','Liked','Split','Disliked','Reason: Too crowded']
  const favorite=shortlist.with(1,'Liked · Favorite'), several='Several options can be chosen'
  for(const [answer,rows,result] of [
    [{...nothing,likes:liked,dislikes:rest},shortlist,'No decision yet'],
    [{...nothing,likes:liked,dislikes:rest,primary:'a'},favorite,'No decision yet'],
    [{...nothing,dislikes:[{id:'a',reason:'Text too small'},{id:'b'},...rest]},
      ['Compact','Disliked','Reason: Text too small','Wide','Disliked','Split','Disliked','Reason: Too crowded'],'No decision yet'],
    [{...nothing,notes:'Keep the map'},[...unseen,'General note: Keep the map'],'No decision yet'],
    [nothing,unseen,'No decision yet'],
    [{...nothing,likes:liked,dislikes:rest,reviewAgain:true},shortlist,'No decision yet · Another review requested'],
    [{...nothing,likes:liked,dislikes:rest,verdict:'revise'},shortlist,'Changes requested'],
  ] as const) {
    assert.deepEqual(await reviewed(t,answer).show(),
      ['Request · '+result,'Revision 1 · Reviewed by creator','Which layout?',several,...rows,result])
  }
  assert.deepEqual(await reviewed(t).show(),
    ['Request','Revision 1 · Review by creator','Which layout?',several,'Compact','Wide','Split','Waiting for a review · Read only'])
})

test('the same approval chooses only the favorite in single mode and every liked option in multiple mode',async t=>{
  const answer={...nothing,likes:[{id:'a'},{id:'b'}],dislikes:[{id:'c'}],primary:'a'}
  const lines=(result:string,rule:string,a:string,b:string)=>['Request · '+result,'Revision 1 · Reviewed by creator','Which layout?',
    rule,'Compact',a,'Wide',b,'Split','Disliked',result]
  const one='One option can be chosen', several='Several options can be chosen'
  const approved={...answer,verdict:'approve'} as const
  assert.deepEqual(await reviewed(t,approved,'single').show(),
    lines('Approved · Compact',one,'Liked · Favorite · Chosen','Liked · Not chosen'))
  assert.deepEqual(await reviewed(t,approved,'multiple').show(),
    lines('Approved · Compact, Wide',several,'Liked · Favorite · Chosen','Liked · Chosen'))
  assert.deepEqual(await reviewed(t,{...approved,primary:undefined}).show(),
    lines('Approved · Compact, Wide',several,'Liked · Chosen','Liked · Chosen'))
  // Without an approval the same ratings choose nothing in either mode.
  for(const [mode,rule] of [['single',one],['multiple',several]] as const) {
    assert.deepEqual(await reviewed(t,answer,mode).show(),lines('No decision yet',rule,'Liked · Favorite','Liked'))
    assert.deepEqual(await reviewed(t,{...answer,verdict:'revise'},mode).show(),lines('Changes requested',rule,'Liked · Favorite','Liked'))
  }
})

test('options with the same label stay apart by their ID',async t=>{
  const deck=['a','b','c','d'].map(id=>({id,label:'Same name'}))
  const answer={...nothing,likes:[{id:'b'},{id:'a'}],dislikes:[{id:'c'}],primary:'b',verdict:'approve'} as const
  for(const [mode,rule,names,first] of [['single','One option can be chosen','Same name','Liked · Not chosen'],
    ['multiple','Several options can be chosen','Same name, Same name','Liked · Chosen']] as const) {
    const result='Approved · '+names
    assert.deepEqual(await reviewed(t,answer,mode,deck).show(),['Request · '+result,'Revision 1 · Reviewed by creator','Which layout?',rule,
      'Same name',first,'Same name','Liked · Favorite · Chosen','Same name','Disliked','Same name','Not rated',result])
  }
})

test('an unknown or damaged review is unavailable and never becomes a choice',async t=>{
  const {show,held}=reviewed(t,{...nothing,likes:[{id:'a'}],primary:'a',verdict:'approve'})
  const view=held(), answer=view.reviewCommand!
  const judged=(change:object)=>({reviewCommand:{...answer,review:{...answer.review,...change}}})
  for(const change of [judged({verdict:'later'}),judged({likes:undefined}),judged({likes:[],primary:undefined}),
    judged({likes:[{id:'z'}],primary:'z'}),{reviewCommand:{...answer,responder:'other'}},{reviewCommand:{...answer,optionsHash:'old'}},
    {review:{mode:'ranked',cards}},{review:null},{review:undefined},{reviewCommand:null},
    // A complete choice card beside the review must not take over.
    {options:card.options,...evidence}, {options:card.options,...evidence,review:undefined},
    {command:{command_id:'c1',choice:'A',responder:'creator'}}]) {
    assert.deepEqual(await show({read:()=>({...view,...change}) as Snapshot}),unavailable,JSON.stringify(change))
  }
})

test('a review of an older revision never replaces the current one',async t=>{
  const {show,held,replace,root,mount,find}=reviewed(t,{...nothing,likes:[{id:'a'}],primary:'a',verdict:'approve'})
  const old=held(1) as Snapshot, latch=Promise.withResolvers<Snapshot>()
  let link=reference
  const delayed=mount({link:()=>link,read:()=>latch.promise})
  const [stale]=root.children
  replace()
  link={...reference,revision:2}
  const current=await show({link:()=>link})
  assert.deepEqual(current.slice(0,2),['Request','Revision 2 · Review by creator'])
  latch.resolve(old)
  await delayed
  assert.deepEqual(root.all().map(item=>item.textContent).filter(Boolean),current)
  assert.deepEqual(stale.all().map(item=>item.textContent).filter(Boolean),['Request'])
  assert.deepEqual(await show({link:()=>link,read:()=>old}),unavailable)
  assert(!root.all().some(item=>item.textContent.includes('Approved')))
})

test('a review leaves with its access or its card, also while it is read',async t=>{
  const {mount,held,host,root,controller,find}=reviewed(t,nothing), view=held() as Snapshot
  let allowed=true
  await mount({link:()=>allowed ? reference : null,read(){allowed=false;return view}})
  assert.equal(root.children.length,0)
  const latch=Promise.withResolvers<Snapshot>()
  const run=ticketRequest({...host,read:()=>latch.promise})({
    ...structuredClone(selection),root:root as unknown as HTMLElement,signal:controller.signal,current:()=>true,
  })
  run?.dispose()
  latch.resolve(view)
  await run?.ready
  assert(!find('No decision yet'))
  await mount({read:()=>view})
  assert(find('No decision yet'))
  controller.abort()
  assert.equal(root.children.length,0)
})
