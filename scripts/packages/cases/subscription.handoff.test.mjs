import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { runCli } from '@aiur/cli/process'
import { validateOperation } from '@aiur/shared-contracts/declaration'
import { bindOperation } from '@aiur/aiur-sdk/bind'
import { subscriptions, bindSubscriptions } from '@aiur/event-journal/subscriptions'
import { openWatches } from '@aiur/event-journal/watches'

test('a CLI edit survives a cold SDK reader and cannot change a replacement worker', async t => {
  const dir = mkdtempSync(join(tmpdir(),'subscription-'))
  const file = join(dir,'events.db')
  const scope = { project:'p',actor:'user',grant:'g',run:'run',attempt:'A' }
  const worker = { project:'p',ticket:'7',opening:'o',claim:1,consumer:'owner',attempt:'A',audience:'team' }
  const required = [{ source:'repo',topic:'issues',ref:'issue/7',reason:'ticket',via:'7' }]
  const extra = { source:'repo',topic:'branch',ref:'refs/heads/shared',key:'001' }
  const grants = { current:()=>true, allowed:()=>true, initial:()=>null, acknowledged:()=>false }
  const before = new DatabaseSync(file)
  t.after(()=>{
    if (before.isOpen) before.close()
    rmSync(dir,{ recursive:true,force:true })
  })
  assert.equal(openWatches(before,worker,grants).bind({version:1,complete:true,required}),'bound')

  const selected = Object.values(subscriptions)
  const commands = bindSubscriptions(scope,{ ...grants,journal:before,worker })
  const reply = []
  const status = await runCli({
    argv:['subscription','add','--source',extra.source,'--topic',extra.topic,'--ref',extra.ref,'--key',extra.key,'--json'],
    selected, validateOperation, scope, lookup:ref=>Object.values(commands).find(c=>c.entryRef===ref),
    stdout:{write:line=>reply.push(JSON.parse(line))}, stderr:{write:assert.fail},
  })
  assert.equal(status,0)
  assert.equal(reply.length,1)
  before.close()

  const after = new DatabaseSync(file)
  try {
    const resumed = bindSubscriptions(scope,{ ...grants,journal:after,worker })
    const sdk = async op => bindOperation(validateOperation(subscriptions[op]),await resumed[op].load())
    const add = await sdk('add'), list = await sdk('list')
    assert.deepEqual(await add(extra,scope),reply[0])
    const view = await list({},scope)
    assert.equal(view.value.complete,true)
    assert.equal(view.value.watches.length,2)
    const row = view.value.watches.find(w=>w.id===reply[0].value.id)
    assert.equal(row.ref,extra.ref)
    assert.equal(row.optional,true)
    assert.equal(row.gap,true)

    const replacement = openWatches(after,{...worker,claim:2,attempt:'B'},grants)
    assert.equal(replacement.bind({version:1,complete:true,required}),'bound')
    assert.deepEqual(await add(extra,scope),{ok:false,code:'stale'})
    assert.deepEqual(await list({},scope),{ok:false,code:'stale'})
    assert.equal(replacement.list().watches.length,1)
  } finally {
    after.close()
  }
})
