import assert from 'node:assert/strict'
import test from 'node:test'
import { clippedLinks, ticketNeighbors } from './src/build-board.ts'
import { traceAxis, traceLinks } from './src/build-trace.ts'
import { simulatedDOM } from './test/simulated-dom.ts'

const row = (id: number, ...deps: number[]) => ({id:String(id),deps:deps.map(String)})
const keys = (ids:Set<string>) => [...ids].sort()

test('directed paths never turn around at a common prerequisite or a dependent', () => {
  const select = traceLinks([row(1),row(2,1),row(3,1),row(4,2,3),row(5,4),row(6,3)])
  const { up,down } = select('2')
  assert.deepEqual(keys(up),['1'])
  assert.deepEqual(keys(down),['4','5'])
})

test('duplicate, cyclic, self and outside edges cannot fabricate or repeat work', () => {
  const select = traceLinks([row(1,1,2,2,99),row(2,3),row(3,1),row(4,99)])
  const { up,down } = select('1')
  assert.deepEqual(keys(up),['2','3'])
  assert.deepEqual(keys(down),['2','3'])
  assert.equal(select('4').up.size,0)
})

test('filter boundaries name only visible generations and leave dependency evidence intact', () => {
  const chain=[row(1),row(2,1),row(3,2),row(4,3)].map(item=>({...item,identity:{generation:'current'}}))
  const original=structuredClone(chain)
  const {up,down}=clippedLinks(chain,[chain[1],chain[2]])
  assert.deepEqual([...up],['2'])
  assert.deepEqual([...down],['3'])
  const reused=clippedLinks(chain,[{...chain[1],identity:{generation:'new'}}])
  assert.equal(reused.up.size+reused.down.size,0)
  assert.deepEqual(chain,original)
})

test('long and wide traces stay linear and do not use the call stack', () => {
  const size = 20_000
  const long = traceLinks(Array.from({length:size},(_,i)=>row(i+1,i)))
  const wide = traceLinks(Array.from({length:size},(_,i)=>row(i+1,1)))
  assert.equal(long(String(size)).up.size,size-1)
  assert.equal(long('1').down.size,size-1)
  assert.equal(wide('1').down.size,size-1)
  assert.equal(wide('12').up.size,1)
  assert.equal(wide('12').down.size,0)
})

const item = (id: number, ...deps: number[]) => ({
  ...row(id,...deps), identity: {generation:'v'+id}, lane:'build', title:'Work '+id,
})

test('detail links only direct visible tickets and pins the opening it displayed', () => {
  const rows = [item(1),item(2,1),item(3,2,2,3,99),item(4,2),item(5,3),item(6,5)]
  const saved = structuredClone(rows)
  const opened: string[][] = []
  const links = ticketNeighbors(rows,rows[2],lane=>lane==='build'?48:0,(id,revision)=>opened.push([id,revision]))
  assert.deepEqual(links.dependsOn.map(({id,title,hue})=>[id,title,hue]),[['2','Work 2',48]])
  assert.deepEqual(links.unblocks.map(t=>t.id),['5'])
  assert.deepEqual(rows,saved)
  assert.deepEqual(opened,[])
  rows[1].identity.generation='reopened'
  links.dependsOn[0].open()
  links.unblocks[0].open()
  assert.deepEqual(opened,[['2','v2'],['5','v5']])
})

test('no discovery by ticket number when a filtered or ambiguous opening lacks an exact match', () => {
  const rows=[item(1),item(2,1),item(3,2)]
  const read=(visible:typeof rows)=>ticketNeighbors(visible,rows[1],()=>0,()=>assert.fail('unexpected activation'))
  const none={dependsOn:[],unblocks:[]}
  assert.deepEqual(read([rows[1]]),none)
  assert.deepEqual(read([rows[0],rows[2]]),none)
  assert.deepEqual(read([rows[0],{...rows[1],identity:{generation:'new'}},rows[2]]),none)
  const ambiguous=read([...rows,{...rows[0],identity:{generation:'new'}}])
  assert.deepEqual(ambiguous.dependsOn,[])
  assert.deepEqual(ambiguous.unblocks.map(t=>t.id),['3'])
  assert.deepEqual(ticketNeighbors(rows,rows[0],()=>0,()=>{}).unblocks.map(t=>t.id),['2'])
})

// The browser is simulated. The packed check in examples/build/traces.mjs uses real layout and input.
test('a resting pointer cannot replace the trace of the focused ticket', async t => {
  const content=simulatedDOM(t), make=()=>document.createElement('div') as unknown as typeof content
  const page=new EventTarget()
  Object.assign(document,{createElementNS:make,defaultView:page})
  for(const [name,value] of Object.entries({Element:content.constructor,Node:content.constructor,cancelAnimationFrame(){}})) {
    Object.defineProperty(globalThis,name,{value,configurable:true})
    t.after(()=>Reflect.deleteProperty(globalThis,name))
  }
  const cards=['1','2','3'].map(id=>Object.assign(make(),{className:'bd-card',dataset:{id,focus:id+' first'} as Record<string,string>}))
  const band=Object.assign(make(),{className:'bd-now'}), heads=Object.assign(make(),{className:'bd-lanes'})
  band.append(...cards)
  content.append(heads,band)
  Object.assign(content,{closest:()=>null,querySelectorAll:()=>cards})
  for(const card of cards)Object.assign(card,{closest:(name:string)=>name==='.bd-card'?card:band})
  const rows=[row(1),row(2,1),row(3)], left=make()
  let owner=new AbortController(), retired=false
  const view={
    root:make(),toolbar:{left},interactive:true,signal:owner.signal,
    board:{sections:{now:rows}},current:()=>!retired,
  }
  const state={trace:true}, paint=()=>traceAxis(view as never,content as never,state)
  paint()
  const send=(type:string,target=content,more={})=>content.dispatchEvent(
    Object.defineProperties(new Event(type),Object.getOwnPropertyDescriptors({target,pointerType:'mouse',...more})))
  const marked=()=>cards.filter(card=>card.dataset.chain).map(card=>card.dataset.id)
  const [first,second,other]=cards

  send('pointerover',other)
  assert.deepEqual(marked(),['3'],'hover alone still traces')
  send('focusin',second)
  for(const [type,target] of [['pointerover',content],['pointerover',other],['pointerleave',content]] as const) {
    send(type,target)
    assert.deepEqual(marked(),['1','2'],type+' without movement')
  }
  send('pointermove',other)
  assert.deepEqual(marked(),['3'],'a moving pointer takes over')
  send('pointermove')
  assert.deepEqual(marked(),['1','2'],'the focused ticket returns')

  // Build removes the old rows, which reports focusout, before it aborts their view.
  const redraw=(refocus=true)=>{
    retired=true
    send('focusout',second,{relatedTarget:null})
    owner.abort()
    retired=false
    owner=new AbortController()
    view.signal=owner.signal
    for(const card of cards)delete card.dataset.chain
    paint()
    if(refocus)send('focusin',second)
  }
  for(const key of ['Escape','pinned Escape',' ']) {
    if(key!=='Escape')send('keydown',second,{key:' '})
    send('keydown',second,{key:key===' '?key:'Escape'})
    send('pointerleave')
    send('pointerover',other)
    assert.deepEqual(marked(),[],'a pointer at rest cannot undo Escape')
    redraw()
    assert.deepEqual(marked(),[],'restored focus is not a new choice')
    send('pointerover',other)
    assert.deepEqual(marked(),[],'nor is a pointer at rest after the redraw')
    send('pointermove')
    assert.deepEqual(marked(),[])
    send('pointerover',other)
    assert.deepEqual(marked(),['3'],'hover traces again after movement')
    send('pointermove')
    redraw()
    assert.deepEqual(marked(),[],'the ticket stays dismissed until focus moves')
    send('focusout',second,{relatedTarget:null})
    send('focusin',second)
    assert.deepEqual(marked(),['1','2'],'fresh focus traces again')
  }
  for(const returns of [false,true]) {
    send('keydown',second,{key:'Escape'})
    second.dataset.focus='2 replacement'
    redraw(false)
    send('pointerover',other)
    assert.deepEqual(marked(),[],'a replacement does not start hover for a pointer at rest')
    if(returns) {
      second.dataset.focus='2 first'
      redraw(false)
    }
    await Promise.resolve()
    send('focusin',second)
    assert.deepEqual(marked(),['1','2'],returns?'a ticket that left and came back traces':'the replacement traces')
    second.dataset.focus='2 first'
    redraw()
  }
  // Browser Back retires the view while a ticket has focus. The return focuses the view tab instead.
  send('keydown',second,{key:'Escape'})
  Object.assign(document,{activeElement:left})
  redraw(false)
  await Promise.resolve()
  send('focusin',second)
  assert.deepEqual(marked(),['1','2'],'focus after a return is a new choice')
  send('keydown',second,{key:'Escape'})
  Object.assign(document,{activeElement:second})
  send('focusout',second,{relatedTarget:null})
  send('focusin',second)
  assert.deepEqual(marked(),[],'a return to the browser window is not')
  Object.assign(document,{activeElement:null})
  send('focusout',second,{relatedTarget:null})
  send('focusin',second)
  // In a background tab a redraw moves the active element at once. Its focusin waits for the return.
  // Another redraw can also run between the checks of the first two.
  const between=()=>{
    redraw(false)
    queueMicrotask(()=>redraw(false))
    redraw(false)
  }
  for(const work of [()=>redraw(false),()=>{ redraw(false);redraw(false) },between]) {
    send('keydown',second,{key:'Escape'})
    Object.assign(document,{activeElement:second})
    work()
    for(let i=0;i<4;i++)await Promise.resolve()
    send('focusin',second)
    assert.deepEqual(marked(),[],'delayed focus is not a new choice')
    Object.assign(document,{activeElement:null})
    send('focusout',second,{relatedTarget:null})
    send('focusin',second)
    assert.deepEqual(marked(),['1','2'],'a choice after the return is')
  }
  const sibling=Object.assign(make(),{dataset:{...second.dataset}})
  // Focus that moves in a background tab reports nothing to the element it leaves.
  for(const [active,expected,why] of [[second,[],'a return alone is no choice'],[sibling,['1','2'],'a choice after focus moved away is']] as const) {
    send('keydown',second,{key:'Escape'})
    Object.assign(document,{activeElement:second})
    send('focusout',second,{relatedTarget:null})
    Object.assign(document,{activeElement:active})
    page.dispatchEvent(new Event('focus'))
    send('focusin',second)
    assert.deepEqual(marked(),expected,why)
  }
  for(const [elsewhere,why] of [[sibling,'the same ticket in another Build'],[other,'another ticket']] as const) {
    send('keydown',second,{key:'Escape'})
    redraw(false)
    Object.assign(document,{activeElement:elsewhere})
    await Promise.resolve()
    send('focusin',second)
    assert.deepEqual(marked(),['1','2'],why+' holds no dismissal here')
  }
  send('keydown',second,{key:'Escape'})
  second.dataset.focus='2 replacement'
  Object.assign(document,{activeElement:second})
  redraw(false)
  await Promise.resolve()
  send('focusin',second)
  assert.deepEqual(marked(),['1','2'],'a replacement in the background was never dismissed')
  Object.assign(document,{activeElement:null})
  second.dataset.focus='2 first'
  redraw()
  const hoverReturns=(why:string)=>{
    send('focusout',second,{relatedTarget:null})
    send('pointerover',other)
    assert.deepEqual(marked(),['3'],why)
    send('focusin',second)
  }
  send('keydown',second,{key:'Escape'})
  send('focusout',second,{relatedTarget:null})
  send('focusin',second)
  hoverReturns('fresh focus ends the dismissal')
  send('keydown',second,{key:'Escape'})
  for(let i=0;i<2;i++)left.children.at(-1)!.dispatchEvent(new Event('click'))
  hoverReturns('turning Trace on again starts fresh')
  send('focusin',first)
  send('focusout',first,{relatedTarget:null})
  send('pointerleave')
  assert.deepEqual(marked(),[],'focus left the view')
})
