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
test('a resting pointer cannot replace the trace of the focused ticket', t => {
  const content=simulatedDOM(t), make=()=>document.createElement('div') as unknown as typeof content
  Object.assign(document,{createElementNS:make})
  for(const [name,value] of Object.entries({Element:content.constructor,Node:content.constructor,cancelAnimationFrame(){}})) {
    Object.defineProperty(globalThis,name,{value,configurable:true})
    t.after(()=>Reflect.deleteProperty(globalThis,name))
  }
  const cards=['1','2','3'].map(id=>Object.assign(make(),{className:'bd-card',dataset:{id} as Record<string,string>}))
  const band=Object.assign(make(),{className:'bd-now'}), heads=Object.assign(make(),{className:'bd-lanes'})
  band.append(...cards)
  content.append(heads,band)
  Object.assign(content,{closest:()=>null,querySelectorAll:()=>cards})
  for(const card of cards)Object.assign(card,{closest:(name:string)=>name==='.bd-card'?card:band})
  const rows=[row(1),row(2,1),row(3)], left=make()
  const view={
    root:make(),toolbar:{left},interactive:true,signal:new AbortController().signal,
    board:{sections:{now:rows}},current:()=>true,
  }
  traceAxis(view as never,content as never,{trace:true})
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
  send('keydown',second,{key:'Escape'})
  send('pointermove')
  send('pointerleave')
  assert.deepEqual(marked(),[],'Escape stays cleared')
  send('focusin',first)
  send('focusout',first,{relatedTarget:null})
  send('pointerleave')
  assert.deepEqual(marked(),[],'focus left the view')
})
