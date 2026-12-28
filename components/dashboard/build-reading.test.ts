import assert from 'node:assert/strict'
import test from 'node:test'
import { windowFor } from './src/build-ticket-reading.ts'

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
