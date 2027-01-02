import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import type { Entry } from '../ticket-details/src/controller.ts'
import { projectDetail } from '../ticket-details/src/detail.ts'
import { windowFor, type Reading } from './src/build-ticket-reading.ts'
import { transcript } from './src/build-ticket-views.ts'
import { simulatedDOM } from './test/simulated-dom.ts'

const entry = (n:number) => ({ id:String(n),attempt:'current',atMs:null,text:'Body '+n })

test('the selected message stays in a bounded page across inserts, appended messages and trims',()=>{
  const rows = Array.from({length:152},(_,i)=>entry(i))
  for (const first of [0,10,52]) for (const last of [80,139,152]) {
    const page = rows.slice(first,last)
    for (let index=first;index<last;index++) for (const within of [0,15,58,59]) {
      const {id,attempt}=rows[index]
      const initial = windowFor(page,{id,attempt,tail:entry(138),within,offset:-7,unseen:false})
      const visible = page.slice(Math.max(0,initial.end-60),initial.end)
      assert.notEqual(initial.anchor,undefined)
      assert.equal(visible[initial.anchor!],rows[index])
      assert.equal(initial.offset,-7)
      assert.equal(initial.unseen,last!==139)
      if(index-first>=within && last-index>=60-within)assert.equal(initial.anchor,within)
    }
  }
})

test('a replacement attempt cannot inherit a message with the same ID',()=>{
  const rows = [entry(1),entry(2)]
  const mark = {id:'1',attempt:'prior',tail:entry(2),within:0,offset:-5,unseen:true}
  assert.deepEqual(windowFor(rows,mark),{end:2,missing:true})
  assert.deepEqual(windowFor([],mark),{end:0,missing:true})
  assert.deepEqual(windowFor(rows),{end:2})
  assert.equal(windowFor(rows,{...mark,attempt:'current'}).unseen,true)
})

const all = Array.from({length:60},(_,i)=>entry(i)), without = all.filter(({id})=>id!=='10')
const marked = ():Reading => ({ scope:'ticket',mark:{ id:'10',attempt:'current',tail:{id:'59',attempt:'current'},within:10,offset:-7,unseen:false } })

/** Each call draws the real transcript again. Only the log and its rows of 60 px are simulated. Height 0 is a hidden log. */
function redraws(t:TestContext, reading:Reading) {
  simulatedDOM(t)
  const detail = projectDetail({ project:'game',repository:'app',ticket:'1',generation:'first' },0,{})
  assert(detail!=='invalid')
  return (entries:readonly Entry[], height:number) => {
    const { log:view,position } = transcript('chat',{ entries,cursor:null,gap:false },detail,async()=>null,reading)
    const log = view.querySelector<HTMLElement>('.cv-log')!
    const rows = Array.from(log.querySelectorAll<HTMLElement>('.cv-say'))
    const measure = (top:()=>number, size:number) => () => {
      assert(height,'a hidden log is never measured')
      return { top:top(),bottom:top()+size } as DOMRect
    }
    Object.assign(log,{ isConnected:true,clientHeight:height,scrollHeight:rows.length*60,getBoundingClientRect:measure(()=>0,height) })
    rows.forEach((row,i)=>{ row.getBoundingClientRect = measure(()=>i*60-log.scrollTop,60) })
    position!.reveal()
    return {
      top:log.scrollTop,
      notice:Array.from(log.children).some(item=>item.textContent==='Earlier position unavailable'),
      newer:!position!.jump.hidden,
    }
  }
}
const tail = { top:3600,notice:false,newer:false }, lost = { top:0,notice:true,newer:false }

test('a withdrawn message loses its place, also while another tab hides the log',t=>{
  const other = all.map(row=>row.id==='10' ? {...row,attempt:'prior'} : row)
  for (const gone of [without,other]) {
    const seen = redraws(t,marked())
    assert.deepEqual(seen(gone,600),lost)
    assert.deepEqual(seen(all,600),tail)

    const hidden = redraws(t,marked())
    hidden(gone,0)
    hidden(all,0)
    // The reader has not seen the notice yet, so it is still there.
    assert.deepEqual(hidden(all,600),lost)
    assert.deepEqual(hidden(all,600),tail)
  }
})

test('a retained message keeps its place while hidden, and a reader at the tail still follows',t=>{
  const draw = redraws(t,marked())
  for (let i=0;i<3;i++) draw(all,0)
  assert.deepEqual(draw(all,600),{ top:607,notice:false,newer:false })
  // An absent history arrives as no entries. It does not show that the message was withdrawn.
  draw([],0)
  assert.deepEqual(draw(all,600),{ top:607,notice:false,newer:false })
  const more = [...all,entry(60),entry(61)]
  draw(more,0)
  assert.deepEqual(draw(more,600),{ top:607,notice:false,newer:true })
  const follow = redraws(t,{ scope:'ticket' })
  for (const rows of [all,without,more]) follow(rows,0)
  assert.deepEqual(follow(more,600),tail)
})
