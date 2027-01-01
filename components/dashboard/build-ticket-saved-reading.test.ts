import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import type { DetailReader, Entry, Notice, Snapshot } from '../ticket-details/src/controller.ts'
import { ticketPanel, type Selection, type TicketOptions } from './src/build-ticket.ts'
import { simulatedDOM } from './test/simulated-dom.ts'

const key = { project:'P',repository:'game',ticket:'7',generation:'one' }
const viewer = { actor:'Ada',account:'operator',grant:'selected',grantRevision:'v1',instance:'west' }
const rowHeight = 60, page = 600
const messages = (count:number, attempt='run'): Entry[] =>
  Array.from({length:count},(_,i)=>({ id:String(i),attempt,atMs:null,text:'Message '+i }))

type El = HTMLElement & { all():El[], parent?:El }

/** Give the simulated page a dialog and rows of one height. This shows state, not pixels on a real device. */
function browser(t:TestContext) {
  const root = simulatedDOM(t) as unknown as El
  const proto = HTMLElement.prototype as unknown as El
  const find = proto.querySelectorAll
  const rows = (log:El) => Array.from(log.children).filter(item=>/cv-(say|op)/.test(item.className)) as El[]
  const up = (item:El): El[] => item.parent ? [item,...up(item.parent)] : [item]
  const define = (name:string, get:(this:El)=>unknown) => Object.defineProperty(proto,name,{get,configurable:true})
  define('isConnected',function() { return up(this).includes(root) })
  define('childElementCount',function() { return this.children.length })
  define('clientHeight',function() { return up(this).some(item=>item.hidden) || !this.isConnected ? 0 : page })
  define('scrollHeight',function() { return rows(this).length*rowHeight })
  Object.assign(proto,{
    getRootNode:()=>document,
    showModal(this:HTMLDialogElement) { this.open = true },
    close(this:HTMLDialogElement) { this.open = false },
    querySelectorAll(this:El, selector:string) {
      const part = /^\[part=(.+)\]$/.exec(selector)?.[1]
      return part ? this.all().filter(item=>item.getAttribute('part')===part) : find.call(this,selector)
    },
    getBoundingClientRect(this:El) {
      const index = this.parent ? rows(this.parent).indexOf(this) : -1
      const top = index<0 ? 0 : index*rowHeight-this.parent!.scrollTop
      return { top,bottom:top+(index<0 ? page : rowHeight) }
    },
  })
  Object.assign(document,{ defaultView:{ setInterval:()=>1,clearInterval() {} } })
  return root
}

/** The real panel and controller over synthetic evidence. The reader has no stream unless a test installs one. */
function ticket(t:TestContext, stream?:DetailReader['subscribe']) {
  const root = browser(t), mounts:string[] = [], continuity = {}
  const evidence = { revision:1,attempt:'run',rows:messages(60),status:'read' as 'read'|'unavailable'|'denied'|'missing'|'stale' }
  const reader: DetailReader = {
    async read(asked) {
      if (evidence.status !== 'read') return { status:evidence.status }
      const field = <T,>(value:T) => ({ status:'read' as const,key:asked,observedMs:0,value })
      const history = (entries:Entry[]) => ({ entries,cursor:null,gap:false })
      return { status:'read',key:asked,revision:evidence.revision,sources:{
        lifecycle:field({ state:'Active',revision:'r' }),
        attempt:field({ id:evidence.attempt,worker:'Robin',outcome:'running' }),
      },history:{ chat:history(evidence.rows),timeline:history([]) } } satisfies Snapshot
    },
    async earlier() { return { status:'unavailable' } },
    ...stream && { subscribe:stream },
  }
  const mount = (name:string) => () => { mounts.push(name); return undefined }
  const options: TicketOptions = { chat:mount('chat'),request:mount('request'),workflow:mount('workflow') }
  const show = ticketPanel(reader,()=>0,options)
  let life = new AbortController()
  const part = (name:string) => root.querySelector<HTMLElement>('[part='+name+']')!
  const log = () => root.querySelectorAll<HTMLElement>('.cv-log')[0]
  return {
    evidence, reader, mounts, log,
    /** Build mounts the ticket again with the same continuity when the board refreshes. */
    async open(change:Partial<Selection>={}) {
      life.abort()
      life = new AbortController()
      const area = document.createElement('div')
      root.append(area)
      life.signal.addEventListener('abort',()=>area.remove())
      show({ root:area,continuity,key,viewer,title:'Map',signal:life.signal,current:()=>true,close() {},...change })
      await setImmediate()
    },
    async refresh() { part('refresh').dispatchEvent(new Event('click')); await setImmediate() },
    async choose(name:string) {
      const tab = Array.from(root.querySelectorAll('.bm-tab')).find(item=>item.textContent===name)
      assert(tab,name)
      tab.dispatchEvent(new Event('click'))
      await setImmediate()
    },
    scroll(row:number, within=0) { log().scrollTop = row*rowHeight+within; log().dispatchEvent(new Event('scroll')) },
    tab: () => Array.from(root.querySelectorAll('.bm-tab')).find(item=>item.getAttribute('aria-selected')==='true')?.textContent,
    /** The first visible message and how much of it is above the edge. */
    place() {
      const rows = log().querySelectorAll<HTMLElement>('.cv-say'), top = Math.min(log().scrollTop,log().scrollHeight-page)
      return [rows[Math.floor(top/rowHeight)]?.children[1].textContent,top%rowHeight]
    },
    text: () => (log() as El).all().map(item=>item.textContent),
    latest() { root.querySelector('.cv-jump')!.dispatchEvent(new Event('click')) },
    newer: () => !root.querySelector<HTMLElement>('.cv-jump')!.hidden,
  }
}

const tail = ['Message 50',0], marked = ['Message 10',7]

test('an unchanged saved refresh keeps the open tab and the first visible message', async t => {
  const h = ticket(t)
  await h.open()
  assert.deepEqual([h.tab(),h.place()],['Conversation',tail])
  h.scroll(10,7)
  for (let i=0;i<2;i++) {
    await h.refresh()
    assert.deepEqual([h.tab(),h.place(),h.newer()],['Conversation',marked,false])
  }
  await h.choose('Timeline')
  for (let i=0;i<2;i++) {
    await h.refresh()
    assert.equal(h.tab(),'Timeline')
  }
  await h.choose('Conversation')
  assert.deepEqual(h.place(),marked)
  // The board can also mount the same opening again.
  await h.open()
  assert.deepEqual([h.tab(),h.place()],['Conversation',marked])
  assert.deepEqual(h.mounts,[],'a saved ticket never receives a write control')
})

test('a saved append keeps the reader in place, or follows at the tail', async t => {
  const h = ticket(t)
  await h.open()
  h.scroll(10,7)
  h.evidence.rows = messages(62)
  h.evidence.revision++
  await h.refresh()
  assert.deepEqual([h.place(),h.newer()],[marked,true])
  h.latest()
  h.evidence.rows = messages(64)
  h.evidence.revision++
  await h.refresh()
  assert.deepEqual([h.place(),h.newer()],[['Message 54',0],false])
  assert.deepEqual(h.mounts,[])
})

test('a withdrawn message never returns, and its place is not used again', async t => {
  const h = ticket(t)
  await h.open()
  h.scroll(10,7)
  const all = h.evidence.rows
  h.evidence.rows = all.filter(row=>row.id!=='10')
  h.evidence.revision++
  await h.refresh()
  assert(h.text().includes('Earlier position unavailable'))
  assert(!h.text().includes('Message 10'))
  assert.deepEqual(h.place(),['Message 0',0])
  h.evidence.rows = all
  h.evidence.revision++
  await h.refresh()
  assert.deepEqual(h.place(),tail)
})

test('another attempt, viewer, ticket or opening starts fresh', async t => {
  const h = ticket(t)
  const away = async () => {
    await h.open()
    await h.choose('Conversation')
    h.scroll(10,7)
    await h.choose('Timeline')
  }
  const fresh = (name:string) => {
    assert.equal(h.tab(),'Conversation',name)
    assert.deepEqual(h.place(),tail,name)
  }
  await away()
  h.evidence.attempt = 'next'
  h.evidence.revision++
  await h.refresh()
  fresh('attempt')
  const others: [string,Partial<Selection>][] = [
    ...Object.keys(viewer).map(name=>[name,{ viewer:{ ...viewer,[name]:'other' } }] as [string,Partial<Selection>]),
    ...Object.keys(key).map(name=>[name,{ key:{ ...key,[name]:'other' } }] as [string,Partial<Selection>]),
    ['opening',{ continuity:{} }],
  ]
  for (const [name,change] of others) {
    await away()
    await h.open(change)
    fresh(name)
  }
})

test('unavailable saved evidence ends the place', async t => {
  const h = ticket(t)
  for (const status of ['unavailable','stale','missing','denied'] as const) {
    await h.open()
    h.scroll(10,7)
    await h.choose('Timeline')
    h.evidence.status = status
    await h.refresh()
    assert.equal(h.tab(),undefined,status)
    h.evidence.status = 'read'
    await h.refresh()
    assert.deepEqual([h.tab(),h.place()],['Conversation',tail],status)
  }
})

test('a live refresh keeps the place, and a lost stream is not a saved ticket', async t => {
  for (const later of [false,true]) {
    let notice = (_:Notice) => {}
    const stream: DetailReader['subscribe'] = (_,listen) => { notice = listen; return () => {} }
    const h = ticket(t,later ? undefined : stream)
    await h.open()
    h.scroll(10,7)
    // The host can also add the stream to a saved ticket.
    h.reader.subscribe = stream
    await h.refresh()
    assert.deepEqual(h.place(),marked)
    assert(h.mounts.includes('chat'),'the live ticket has its controls')
    await h.choose('Timeline')
    await h.refresh()
    assert.equal(h.tab(),'Timeline')
    notice({ status:'lost' })
    await setImmediate()
    assert.deepEqual([h.tab(),h.place()],['Conversation',tail])
    h.scroll(10,7)
    h.mounts.length = 0
    // Taking the lost stream away does not make this opening a saved one.
    delete h.reader.subscribe
    await h.refresh()
    assert.deepEqual([h.place(),h.mounts],[tail,[]])
  }
})

test('a stream that fails or ends at once is not a saved ticket', async t => {
  const failed: DetailReader['subscribe'] = () => { throw Error('Subscription unavailable') }
  const ended: DetailReader['subscribe'] = (_,listen) => { listen({ status:'lost' }); return () => {} }
  for (const stream of [failed,ended]) {
    const h = ticket(t,stream)
    await h.open()
    h.scroll(10,7)
    await h.refresh()
    assert.deepEqual([h.place(),h.mounts],[tail,[]])
    // The same holds when the host adds the stream to a saved ticket later.
    delete h.reader.subscribe
    await h.open()
    h.scroll(10,7)
    await h.refresh()
    assert.deepEqual(h.place(),marked)
    h.reader.subscribe = stream
    await h.refresh()
    assert.deepEqual([h.place(),h.mounts],[tail,[]])
  }
})
