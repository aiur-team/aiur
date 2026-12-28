import assert from 'node:assert/strict'
import test from 'node:test'
import { clippedLinks } from './src/build-board.ts'
import { traceLinks } from './src/build-trace.ts'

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
