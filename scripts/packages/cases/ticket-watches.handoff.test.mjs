import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { observe } from '@aiur/repository-mirror/observe'
import { appendFact } from '@aiur/event-journal/retained'
import { openWatches } from '@aiur/event-journal/watches'

test('a replacement catches an upstream push and a comment made during pickup', t => {
  const path = mkdtempSync(join(tmpdir(), 'pickup-')), journal = join(path,'journal.db')
  const ingest = new DatabaseSync(journal)
  let worker = new DatabaseSync(journal)
  t.after(() => {
    for (const db of [ingest,worker]) if (db.isOpen) db.close()
    rmSync(path,{recursive:true,force:true})
  })
  const ticket = {source:'repo/8',topic:'ticket',ref:'issue/7',reason:'ticket',via:'7'}
  const lib = {source:'repo/8',topic:'push',ref:'refs/heads/lib',reason:'upstream',via:'9'}
  const pull = {source:'repo/8',topic:'review',ref:'pr/4',reason:'pull',via:'4'}
  const owner = {project:'demo',consumer:'implement',ticket:'7',opening:'1',claim:1,attempt:'A',audience:'team'}
  const current = new Map(), checkpoints = new Map()
  function observeAt(target, second, source = 'hook') {
    const kind = target === lib ? 'branch' : target === pull ? 'review' : 'comment'
    const sample = {
      repoId:'8', scope:'project', visibility:'team', kind, objectId:target.ref, source,
      head:'head-'+second, version:'2026-12-25T11:00:0'+second+'Z', normalizedHash:'change-'+second,
    }
    let object
    const result = observe(sample, key => { object = key; return current.get(key) ?? null })
    if (result.action === 'duplicate') return result.action
    assert.equal(result.action,'emit')
    const event = {project:owner.project, origin:target.source, topic:target.topic, ref:target.ref,
      digest:sample.normalizedHash, eventId:result.eventId }
    const placed = appendFact(event,ingest,10)
    assert.equal(placed.duplicate,false)
    current.set(object,sample)
    return {streamGeneration:placed.streamGeneration,sequence:placed.sequence}
  }
  for (const target of [ticket,lib,pull]) checkpoints.set(target.ref,observeAt(target,1))
  let active = 1, applied
  // The source and grant are local fixtures. The normalized IDs, binding and SQLite cursors are real.
  const host = {
    current: scope => scope.claim === active,
    allowed: (_,address) => checkpoints.has(address.ref),
    initial: (_,address) => checkpoints.get(address.ref),
    acknowledged: (scope,address,from,through,receipt) => receipt === applied &&
      receipt.claim === scope.claim && receipt.ref === address.ref &&
      receipt.from === from.sequence && receipt.through === through.sequence,
  }
  const bind = claim => openWatches(worker,claim,host)
  const a = bind(owner)
  observeAt(ticket,2)
  assert.equal(a.bind({version:1,complete:true,required:[ticket,lib]}),'bound')
  const temporary = a.add(lib,'follow')
  observeAt(lib,2)
  assert.equal(observeAt(lib,2,'sweep'),'duplicate')
  observeAt(pull,2)
  assert.equal(a.bind({version:2,complete:true,required:[ticket,pull,lib]}),'bound')
  assert.equal(a.remove(temporary.id,temporary.revision,'done').id,temporary.id)
  const report = a.list()
  assert(report.complete && report.watches.length === 3)
  for (const row of report.watches) {
    const read = a.read(row.id,5)
    assert.equal(read.events.length,1)
    if (row.ref !== lib.ref) continue
    applied = {claim:1,ref:row.ref,from:row.cursor.sequence,through:read.through.sequence}
    assert.equal(a.confirm(row.id,row.cursor,read.through,applied),'confirmed')
  }
  observeAt(lib,3)
  worker.close()
  worker = new DatabaseSync(journal)
  active++
  const next = bind({...owner,claim:active,attempt:'B'})
  assert.equal(next.bind({version:1,complete:true,required:[lib,ticket,pull]}),'bound')
  for (const row of next.list().watches) {
    assert(!row.optional && !row.gap)
    const expected = row.ref === lib.ref ? 'change-3' : 'change-2'
    assert.deepEqual(next.read(row.id,5).events.map(event=>event.digest),[expected])
  }
  assert.equal(bind(owner).list(),'denied')
})
