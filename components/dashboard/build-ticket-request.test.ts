import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { simulatedDOM } from './test/simulated-dom.ts'
import { ticketRequest, type TicketRequestHost } from './src/build-ticket-request.ts'
import { request as reader, type Authority, type Project } from '../request/request-service/open.ts'
import { request as writer, type ResponseAuthority } from '../request/request-service/respond.ts'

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
