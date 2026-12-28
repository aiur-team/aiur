import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { appendFact } from './retained.ts'
import { openWatches, type Claim, type Target, type Position, type WatchHost } from './watches.ts'

const owner = {
  project: 'p', consumer: 'implement', ticket: '7', opening: 'first',
  claim: 1, attempt: 'A', audience: 'team',
}
const ticket = { source: 'repo', topic: 'issues', ref: 'issue/7' }
const branch = { source: 'repo', topic: 'branch', ref: 'refs/heads/library' }
const pull = { source: 'repo', topic: 'pulls', ref: 'pr/27' }
const own = { ...ticket, reason: 'ticket', via: owner.ticket } as const
const upstream = { ...branch, reason: 'upstream', via: '9' } as const
const linked = { ...pull, reason: 'pull', via: '27' } as const
const report = { version: 1, complete: true, required: [own, upstream] }

function journal(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'watches-'))
  const file = join(dir, 'worker.db'), handles: DatabaseSync[] = []
  t.after(() => {
    for (const db of handles) if (db.isOpen) db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  function connect() {
    const db = new DatabaseSync(file)
    handles.push(db)
    return db
  }
  const ingest = connect()
  function fact(target: Target, eventId: string, keep = 50): Position {
    const { topic, source: origin, ref } = target
    const out = appendFact({ project: owner.project, origin, topic, ref, eventId, digest: 'd-' + eventId }, ingest, keep)
    assert(typeof out === 'object')
    return { streamGeneration: out.streamGeneration, sequence: out.sequence }
  }
  const checkpoints = new Map([ticket, branch, pull].map(target => [target.ref, fact(target, 'base')]))
  let current = owner, visible = true
  const host: WatchHost = {
    current: scope => scope.attempt === current.attempt && scope.claim === current.claim,
    allowed: (_,target) => target.ref !== branch.ref || visible,
    initial: (_,target) => checkpoints.get(target.ref) ?? null,
    acknowledged: (_,target,from,through,proof) =>
      proof === JSON.stringify([target.ref,from,through]),
  }
  const open = (db = connect(), claim: Claim = current) => openWatches(db, claim, host)
  function rotate(change: Partial<Claim> = {}) {
    current = { ...current, claim: current.claim + 1, attempt:'attempt-' + (current.claim+1), ...change }
    return open()
  }
  return { connect, open, rotate, host, fact, checkpoints, show: (value:boolean) => { visible = value } }
}

type Watches = ReturnType<typeof openWatches>
function list(w: Watches) {
  const view = w.list()
  assert(typeof view === 'object')
  return view
}

function item(w: Watches, target: Target = branch) {
  const selected = list(w).watches.find(row => row.ref === target.ref)
  assert(selected)
  return selected
}

function page(w: Watches, id: string, limit = 50) {
  const result = w.read(id, limit)
  assert(typeof result === 'object' && 'events' in result)
  return result
}

test('bind before the first turn, retain a racing fact, then resume only the acknowledged prefix', t => {
  const { connect, open, fact, rotate } = journal(t)
  const db = connect(), a = open(db)
  const one = fact(branch, 'one')
  assert.equal(a.bind(report), 'bound')
  const selected = item(a), before = selected.cursor
  const two = fact(branch, 'two')
  const result = page(a, selected.id, 1)
  assert.deepEqual(result.events.map(e => e.eventId), ['one'])
  assert.deepEqual(result.through, one)
  assert.deepEqual(item(a).cursor, before)
  assert.equal(a.confirm(selected.id, before, one, 'read-only'), 'denied')
  const proof = JSON.stringify([branch.ref,before,one])
  assert.equal(a.confirm(selected.id, before, one, proof), 'confirmed')
  db.close()
  const b = open()
  assert.deepEqual(item(b).cursor, one)
  assert.deepEqual(page(b,selected.id).events.map(e => e.eventId), ['two'])
  assert.equal(typeof b.add(branch, 'add7'), 'object')
  const c = rotate()
  assert.equal(c.bind(report), 'bound')
  const changed = item(c)
  assert.equal(changed.optional, false)
  assert.notEqual(changed.id, selected.id)
  assert.deepEqual(changed.cursor, one)
  assert.deepEqual(page(c,changed.id).through, two)
  assert.equal(b.read(selected.id, 1), 'denied')
  assert.equal(b.confirm(selected.id, one, two, JSON.stringify([branch.ref,one,two])), 'denied')
  assert.equal(b.add(ticket, 'late'), 'denied')
})

test('joining reasons and replaying an optional edit preserves the required watch, position and receipt', t => {
  const { open, fact } = journal(t), a = open(), b = open()
  const bind = { ...report, required: [upstream, own, upstream, {...upstream, via:'8'}] }
  assert.equal(a.bind(bind), 'bound')
  const original = item(a), extra = a.add(branch, 'k1')
  assert.equal(typeof extra, 'object')
  assert.deepEqual(b.add(branch, 'k1'), extra)
  assert.equal(b.add(ticket, 'k1'), 'conflict')
  assert.equal(b.bind({ ...bind, required:[...bind.required].reverse() }), 'bound')
  const added = item(b)
  assert.equal(added.optional,true)
  assert.deepEqual(added.required.map(c => c.via),['8','9'])
  assert.equal(a.remove(added.id,original.revision,'no'),'stale')
  fact(branch,'unread')
  const dropped = b.remove(added.id,added.revision,'k2')
  assert.equal(typeof dropped, 'object')
  assert.deepEqual(a.remove(added.id,added.revision,'k2'),dropped)
  assert.deepEqual(a.add(branch,'k1'),extra)
  const required = item(b)
  assert.equal(required.optional,false)
  assert.deepEqual(required.required,original.required)
  assert.deepEqual(required.cursor,original.cursor)
  assert.equal(page(a,required.id).events[0].eventId,'unread')
  assert.equal(a.remove(required.id,required.revision,'k3'),'required')
  assert.equal(a.bind({ ...report,version:2,required:[own,linked] }),'bound')
  assert.equal(list(a).watches.length,2)
  assert.equal(a.read(original.id,10),'stale')
  assert.equal(item(b,pull).required[0].reason,'pull')
  assert.equal(a.bind(report),'stale')
  assert.equal(a.bind({ ...report,version:2 }),'conflict')
})

test('a skipped page or hidden stream is a gap, not a complete empty report', t => {
  const { open, show, rotate, checkpoints } = journal(t), a = open()
  assert.equal(a.bind(report),'bound')
  const first = item(a)
  assert.equal(a.bind({ version:2,complete:false,required:[] }),'bound')
  assert.equal(list(a).complete,false)
  assert.deepEqual(item(a).required,first.required)
  assert.equal(a.read(first.id,1),'gap')
  show(false)
  assert(!JSON.stringify(list(a)).includes(branch.ref))
  assert.equal(a.read(first.id,1),'denied')
  assert.equal(a.add(branch,'blocked'),'denied')
  assert.equal(a.bind({ ...report,version:3 }),'bound')
  assert.equal(list(a).complete,false)
  show(true)
  checkpoints.clear()
  assert.equal(a.bind({ ...report,version:4 }),'bound')
  assert.equal(item(a).cursor,null)
  assert.equal(a.read(item(a).id,1),'gap')
  const next = rotate({ audience:'restricted' })
  assert.equal(next.bind(report),'bound')
  assert(list(next).watches.every(row => row.cursor === null))
})

test('the same stream can carry other objects without returning their facts', t => {
  const { open,fact } = journal(t), a = open()
  assert.equal(a.bind(report),'bound')
  const selected = item(a)
  const skipped = fact({...branch,ref:'refs/heads/unrelated'},'private')
  const match = fact(branch,'public')
  const first = page(a,selected.id,1)
  assert.deepEqual(first,{events:[], through:skipped})
  const both = page(a,selected.id,2)
  assert.deepEqual(both.events.map(e=>e.eventId),['public'])
  assert.deepEqual(both.through,match)
  fact(branch,'next',1)
  assert.equal(a.read(selected.id,10),'gap')
  assert.equal(item(a).gap,true)
  const proof = JSON.stringify([branch.ref,selected.cursor,match])
  assert.equal(a.confirm(selected.id, selected.cursor, match, proof),'confirmed')
  assert.deepEqual(page(a,selected.id).events.map(e=>e.eventId),['next'])
})

test('only a current claim with complete coverage may preserve a checkpoint', t => {
  const j = journal(t), a = j.open()
  const empty = { version:1, complete:true, required:[upstream] }
  assert.equal(a.bind(empty),'bound')
  assert.equal(list(a).complete,false)
  assert.equal(a.bind({...report,version:2}),'bound')
  const old = item(a)
  assert.equal(a.remove(old.id,1,'denied'),'required')
  assert.equal(a.add({...ticket,ref:'bad\u0000'},'k'),'invalid')
  assert.equal(a.bind({ ...report,version:NaN }),'invalid')
  j.checkpoints.clear()
  const other = j.rotate({opening:'reopened'})
  assert.equal(other.bind(report),'bound')
  assert.equal(item(other).cursor,null)
  assert.equal(other.read(old.id,1),'stale')
  const current = item(other), snapshot = j.fact(branch,'recovered')
  const confirm = (p:Position) => other.confirm(current.id,null,p,JSON.stringify([branch.ref,null,p]))
  assert.equal(confirm({...snapshot,sequence:snapshot.sequence+100}),'gap')
  assert.equal(confirm(snapshot),'confirmed')
  assert.equal(confirm(snapshot),'stale')
  const unrelated = j.rotate({audience:'other'})
  assert.equal(unrelated.bind(report),'bound')
  assert.equal(item(unrelated).cursor,null)
  j.host.current = () => true
  assert.equal(a.bind({...report,version:999}),'stale')
  assert.equal(a.list(),'stale')
  assert.equal(a.remove(old.id,1,'old'),'stale')
  assert.equal(a.confirm(old.id,old.cursor,snapshot,'bad'),'stale')
})

test('an optional-only branch retires without affecting a reviewer of the same ticket', t => {
  const j = journal(t), a = j.open(), review = j.open(j.connect(),{...owner,consumer:'review'})
  assert.equal(a.bind({ ...report,required:[own] }),'bound')
  assert.equal(review.bind(report),'bound')
  const add = a.add(branch,'opt')
  assert(typeof add === 'object')
  const r = item(review)
  assert.notEqual(add.id,r.id)
  const drop = a.remove(add.id,add.revision,'rm')
  assert(typeof drop === 'object')
  assert.equal(a.read(add.id,5),'stale')
  assert.deepEqual(item(review),r)
  assert.deepEqual(a.add(branch,'opt'),add)
  assert.equal(list(a).watches.length,1)
  const fresh = a.add(branch,'again')
  assert(typeof fresh === 'object')
  assert.notEqual(add.id,fresh.id)
  assert.deepEqual(a.remove(add.id,add.revision,'rm'),drop)
  assert.equal(item(a).id,fresh.id)
  assert.equal(a.remove(add.id,add.revision,'new'),'stale')
})

test('lost acknowledgement never doubles an edit and revoked authority rolls back', t => {
  const j = journal(t), db = j.connect(), a = j.open(db), other = j.open()
  assert.equal(a.bind(report),'bound')
  const exec = db.exec.bind(db)
  db.exec = query => {
    exec(query)
    if (query === 'COMMIT') throw Error('response lost')
  }
  assert.equal(a.add(branch,'once'),'unavailable')
  db.exec = exec
  const exact = item(other)
  assert(exact.optional)
  assert.deepEqual(other.add(branch,'once'),{id:exact.id,revision:exact.revision})
  let active = 0
  j.host.current = () => ++active !== 2
  assert.equal(a.remove(exact.id,exact.revision,'rollback'),'denied')
  j.host.current = () => true
  assert.deepEqual(item(other),exact)
  db.exec('BEGIN')
  assert.equal(a.add(ticket,'nested'),'unavailable')
  assert.equal(a.list(),'unavailable')
  assert(db.isTransaction)
  db.exec('ROLLBACK')
  db.exec('BEGIN IMMEDIATE')
  assert.equal(other.remove(exact.id,exact.revision,'blocked'),'unavailable')
  db.exec('ROLLBACK')
  assert.deepEqual(item(a),exact)
})

test('denied permission at the last check withholds an edit and a stale receipt', t => {
  const j = journal(t), a = j.open()
  assert.equal(a.bind(report),'bound')
  const selected = item(a), end = j.fact(branch,'race')
  let once = true
  j.host.allowed = (_,target,action) => {
    if (target.ref !== branch.ref || action !== 'add') return true
    if (!once) return false
    once = false
    return true
  }
  assert.equal(a.add(branch,'no'),'denied')
  assert.deepEqual(item(a),selected)
  j.host.acknowledged = () => { j.host.allowed = ()=>false; return true }
  assert.equal(a.confirm(selected.id,selected.cursor,end,'changed'),'denied')
  j.host.allowed = () => true
  assert.deepEqual(item(a),selected)
})

test('a corrupt book is never replaced by an empty assignment', t => {
  const j = journal(t), db = j.connect(), a = j.open(db)
  assert.equal(a.bind(report),'bound')
  db.exec("UPDATE worker_watches SET book='{}'")
  assert.equal(a.list(),'unavailable')
  assert.equal(a.bind({...report, version:2}),'unavailable')
  assert.equal(a.add(ticket,'drop'),'unavailable')
  assert.equal(db.prepare('SELECT book FROM worker_watches').get()?.book,'{}')
})
