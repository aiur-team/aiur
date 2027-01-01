import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deliveryMap } from './deliveries.mjs'
const ids = [9093,9094,9064,9072,9087]
const completed = {9072:9887,9087:9909,9093:9897,9094:9897}
const fixture = pr => ({pr, sha:'a'.repeat(40)})
const merged = new Map(Object.entries(completed).map(([n,pr])=>[Number(n),fixture(pr)]))
test('a waiting ticket retains the four delivered inputs, including a shared PR',()=>{
  assert.deepEqual(deliveryMap(ids,new Set([9064]),merged),completed)
})
test('closing the last input without delivery evidence cannot activate work',()=>{
  assert.throws(()=>deliveryMap(ids,new Set(),merged),/Missing delivery for #9064/)
})
test('a verified final input is picked up without editing the helper list',()=>{
  const synthetic = new Map(merged).set(9064,fixture(999999))
  assert.deepEqual(deliveryMap(ids,new Set(),synthetic),{...completed,9064:999999})
  assert.deepEqual(deliveryMap(ids,new Set([9064]),synthetic),completed)
})
test('a mismatched PR, reopened input and legacy list are refused',()=>{
  assert.throws(()=>deliveryMap([],new Set(),merged,{}, {9072:9909}),/Changed/)
  assert.throws(()=>deliveryMap([],new Set([9072]),merged,{}, {9072:9887}),/open/)
  assert.throws(()=>deliveryMap([],new Set(),merged,{}, [9072]),/Expected/)
})
