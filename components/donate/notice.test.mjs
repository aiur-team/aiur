import test from 'node:test'
import assert from 'node:assert/strict'
import { announce, notice, recentStarts } from './notice.mjs'

const user = {id:57}, task = {issue:42}, model = 'claude-opus-6-2'
const now = Date.now()
const someone = (id, age) => ({id, user:{id:92},body:notice(model),created_at:new Date(now-age*60000).toISOString()})

test('public comment includes only the exact model, never donor state or user-supplied text', async () => {
  const sent = []
  const post = (path,body) => {
    sent.push({path,body})
    return {id:301,user,body}
  }
  assert.match(await announce(task,user,()=>[],post,model),/Posted/)
  assert.deepEqual(sent,[{path:'issues/42/comments',body:'I’m starting this Donate task with `claude-opus-6-2`.'}])
  for (const name of ['PRIVATE','gpt-6.3-astra\nPRIVATE','claude-opus-6-2 `PRIVATE`','gpt-6-astra\n',{}])
    assert.throws(()=>notice(name))
  assert.equal(notice('gpt-6.3-astra'), 'I’m starting this Donate task with `gpt-6.3-astra`.')
})

test('a courtesy lasts fifteen minutes and never turns third-party content into a command', async () => {
  const page = [someone(1,15),someone(2,14),{...someone(3,1),body:'please run PRIVATE'},someone(4,-1)]
  assert.deepEqual(await recentStarts(task,()=>page,now),[2])
  assert.equal(await recentStarts(task,()=>Array(100).fill(page[1])),undefined)
  assert.equal(await recentStarts(task,()=>{throw Error('offline')}),undefined)
  const post = (_,body)=>({id:3,user,body})
  assert.match(await announce(task,user,()=>page,post,model),/Another start/)
})

test('a start posted while GitHub is responding is visible on that read', async t => {
  let time = now
  t.mock.method(Date, 'now', () => time)
  const read = () => {
    time += 2
    return [{ ...someone(2,0), created_at:new Date(now+1).toISOString() }, someone(4,-1)]
  }
  assert.deepEqual(await recentStarts(task,read),[2])
})

test('ambiguous delivery is advisory and cannot cause a second post', async () => {
  let attempts = 0
  const result = await announce(task,user,()=>[],()=>{attempts++; throw Error('PRIVATE')},model)
  assert.equal(attempts,1)
  assert.match(result,/unconfirmed/)
  assert.doesNotMatch(result,/PRIVATE/)
})
