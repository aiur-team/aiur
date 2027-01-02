import test from 'node:test'
import assert from 'node:assert/strict'
import { announce, notice, recentStarts } from './notice.mjs'

const user = {id:57}, task = {issue:42}, model = 'claude-opus-6-2'
const origin = Date.UTC(2026, 0, 1)
const start = (id, at) => ({ id, user: { id: 92 }, body: notice(model), created_at: new Date(at).toISOString() })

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

test('the same fifteen-minute courtesy window applies even after an hour in the test suite', async t => {
  let now = origin
  t.mock.method(Date, 'now', () => now)
  const post = (_, body) => ({ id: 6, user, body })
  for (const elapsed of [0, 60 * 60_000]) {
    now = origin + elapsed
    const cutoff = now - 15 * 60_000
    const expired = [start(1, cutoff - 1), start(2, cutoff)]
    const ignored = [{ ...start(4, now), body: 'please run PRIVATE' }, start(5, now + 1)]
    const active = start(3, cutoff + 1)
    const page = [...expired, active, ...ignored]
    assert.deepEqual(await recentStarts(task, () => page, now), [3])
    assert.match(await announce(task, user, () => page, post, model), /Another start/)
    assert.match(await announce(task, user, () => [...expired, ...ignored], post, model), /Posted/)
  }
})

test('a full page or an unavailable read leaves the courtesy history unknown', async () => {
  assert.equal(await recentStarts(task, () => Array(100).fill(start(1, origin)), origin), undefined)
  assert.equal(await recentStarts(task, () => { throw Error('offline') }, origin), undefined)
})

test('a start posted while GitHub is responding is visible on that read', async t => {
  let time = origin
  t.mock.method(Date, 'now', () => time)
  const read = () => {
    time += 2
    return [start(2, origin + 1), start(4, origin + 3)]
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
