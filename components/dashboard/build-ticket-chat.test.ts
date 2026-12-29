import assert from 'node:assert/strict'
import test from 'node:test'
import { setImmediate } from 'node:timers/promises'
import type { OutgoingMessage, SavedDraft, SendReply } from '../conversation-widget/src/bind.ts'
import { ticketChat, type TicketChatHost } from './src/build-ticket-chat.ts'
import { simulatedDOM } from './test/simulated-dom.ts'

const key = {project:'P',repository:'game',ticket:'7',generation:'v2'}
const viewer = {actor:'creator',account:'operator',grant:'selected',grantRevision:'v1'}

// Exercise the real BO-60 composer. Only the DOM, ticket selection and host effects are simulated.
function opening(root = document.createElement('div')) {
  const life = new AbortController(), calls: string[] = []
  const sent: OutgoingMessage[] = [], lookups: Parameters<NonNullable<TicketChatHost['lookup']>>[1][] = []
  let current = true, during = () => {}
  let saved: SavedDraft = {draftId:'original',version:2,text:'Saved words'}
  const host: TicketChatHost = {
    thread() { during(); return 'layout' },
    drafts: {
      get() { calls.push('get'); return saved },
      set(_,draft) { calls.push('set'); saved = draft },
    },
    async send(_,message) {
      calls.push('send')
      sent.push(message)
      return {status:'uncertain'}
    },
    async lookup(_,query) {
      calls.push('lookup')
      lookups.push(query)
      return {status:'accepted',messageId:'M',draftId:query.draftId,version:query.version}
    },
  }
  const input = () => root.querySelector('.cv-in')?.children[0] as HTMLTextAreaElement
  const button = () => root.querySelector('.cv-send')!
  return {
    root, life, host, calls, sent, lookups, input, button,
    retire() { current = false },
    onThread(fn:()=>void) { during = fn },
    mount() { ticketChat(host)({root,key,viewer,revision:1,attempt:'one',signal:life.signal,current:()=>current}) },
    type(value:string) { input().value = value; input().dispatchEvent(new Event('input')) },
    async press() { button().dispatchEvent(new Event('click')); await setImmediate() },
  }
}

test('a current reply uses its original key for an explicit check and never resends on acceptance', async t => {
  simulatedDOM(t)
  const h = opening()
  h.mount()
  assert.equal(h.input().value,'Saved words')
  h.type('Ready')
  await h.press()
  const scope = {account:'operator',project:'P',thread:'layout',attempt:'one'}
  const draft = {scope,draftId:'original',version:3}
  assert.deepEqual(h.sent,[{...draft,text:'Ready'}])
  assert.deepEqual(h.lookups,[])
  assert.equal(h.button().textContent,'Check & retry')
  await h.press()
  assert.deepEqual(h.lookups,[draft])
  assert.equal(h.sent.length,1)
  assert.equal(h.input().value,'')
  assert.equal(h.root.querySelector('.cv-feedback')?.textContent,'Sent')
  h.life.abort()
})

const steps = {open:'get',edit:'set',send:'send',retry:'lookup'} as const
for (const [step,effect] of Object.entries(steps)) {
  test('the same thread cannot authorize a retired ticket during '+step,async t => {
    simulatedDOM(t)
    const violations: string[] = []
    for (const loss of ['selection','abort']) {
      // First run the operation uninterrupted, then retire it at each thread read.
      let reads = 0
      for (let nth=0; nth<=reads; nth++) {
        const h = opening()
        if (step!=='open') h.mount()
        if (step==='retry') await h.press()
        h.calls.length = 0
        let count = 0, after = -1
        h.onThread(()=>{
          if (++count!==nth) return
          after = h.calls.length
          if (loss==='abort') h.life.abort()
          else h.retire()
        })
        if (step==='open') h.mount()
        else if (step==='edit') h.type('Changed')
        else await h.press()
        if (!nth) {
          assert(h.calls.includes(effect))
          assert(count>0 && count<30)
          reads = count
        } else {
          const at = loss+' during '+step+' read '+nth
          assert(after>=0,at)
          for (const call of h.calls.slice(after)) violations.push(at+' reached '+call)
          if (h.root.children.length) violations.push(at+' left the old composer')
        }
        h.life.abort()
      }
    }
    assert.deepEqual(violations,[])
  })
}

test('a saved draft cannot appear when its read aborts the opening', t => {
  simulatedDOM(t)
  const h = opening(), { get } = h.host.drafts
  h.host.drafts.get = name => { h.life.abort(); return get(name) }
  h.mount()
  assert.deepEqual(h.calls,['get'])
  assert.equal(h.root.children.length,0)
})

test('a draft read ending the selection cannot refill the cancelled input', t => {
  simulatedDOM(t)
  const h = opening()
  h.mount()
  const input = h.input(), { get } = h.host.drafts
  let edited = false
  h.host.drafts.get = name => {
    const draft = get(name)
    if (edited) h.life.abort()
    edited = true
    return draft
  }
  h.type('Last edit')
  assert(h.life.signal.aborted)
  assert.equal(input.value,'')
  assert.equal(h.root.children.length,0)
})

test('old cancellation and late acceptance cannot replace a new opening in the same root', async t => {
  simulatedDOM(t)
  for (const abortFirst of [true,false]) {
    const old = opening(), reply = Promise.withResolvers<SendReply>()
    old.host.send = async (_,message) => { old.sent.push(message); return reply.promise }
    old.mount()
    const input = old.input(), send = old.button()
    const pending = old.press()
    const [{draftId,version}] = old.sent
    old.retire()
    old.root.replaceChildren()
    const next = opening(old.root)
    next.mount()
    next.type('New opening')
    old.calls.length = 0
    if (abortFirst) old.life.abort()
    reply.resolve({status:'accepted',messageId:'old',draftId,version})
    await pending
    assert.equal(input.value,'')
    if (!abortFirst) old.life.abort()
    send.dispatchEvent(new Event('click'))
    assert.equal(old.sent.length,1)
    assert.deepEqual(old.calls,[])
    assert.equal(next.input().value,'New opening')
    assert.equal(next.root.querySelector('.cv-feedback')?.textContent,'')
    await next.press()
    assert.deepEqual(next.sent.map(m=>m.text),['New opening'])
    next.life.abort()
  }
})
