import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { bindOperation } from '../aiur-sdk/bind.ts'
import { runCli } from '../cli/process.ts'
import { validateOperation } from '../shared-contracts/src/declaration.ts'
import { appendFact } from './retained.ts'
import { openWatches, type Target } from './watches.ts'
import { subscriptions, bindSubscriptions } from './subscriptions.ts'

const branch = { source: 'repo', topic: 'branch', ref: 'refs/heads/library' }
const reason = { reason: 'upstream', via: '12' } as const
const ticket = { source:'repo',topic:'issues',ref:'issue/7',reason:'ticket',via:'7' } as const
const required = [{ ...branch, ...reason },ticket]
const report = { version:1, complete:true, required }
const extra = { ...branch, key: '001' }
const args = ['--source', branch.source, '--topic', branch.topic, '--ref', branch.ref, '--key', extra.key]
const denied = { ok: false, code: 'denied' }

function clients(t: TestContext) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const subject = { project: 'p', actor: {}, grant: 'g', run: 'r', attempt: 'a' }
  const worker = { project: 'p', ticket: '7', consumer: 'owner', claim: 1, opening: '1', audience: 'team', attempt: 'a' }
  const host = {
    journal: db as DatabaseSync | 'liveOnly' | undefined, worker,
    current(caller: typeof subject, claim: typeof worker) { return caller === subject && claim.claim === 1 },
    allowed(_worker: typeof worker, _target: Target, _action: string) { return true },
    initial: () => null,
  }
  const store = openWatches(db,worker,{ ...host, current: () => true, acknowledged: () => true })
  const bindings = bindSubscriptions(subject,host)
  let loads = 0
  async function cli(...argv: string[]) {
    const replies: string[] = []
    const status = await runCli({
      argv: ['subscription', ...argv, '--json'], selected: Object.values(subscriptions), validateOperation,
      scope: subject,
      lookup(ref) {
        loads++
        return Object.values(bindings).find(b => b.entryRef === ref)
      },
      stdout: { write: line => replies.push(line) }, stderr: { write: assert.fail },
    })
    assert.equal(replies.length,1)
    return [status, JSON.parse(replies[0])] as const
  }
  return { db, subject, host, store, bindings, cli, count: () => loads }
}

function select(command: keyof typeof subscriptions) {
  const selection = validateOperation(subscriptions[command])
  assert.ok(typeof selection === 'object' && 'id' in selection)
  return selection
}

test('a branch with required and optional attention keeps its reason, cursor and queued event', async t => {
  const { store, bindings, cli, count, subject, db } = clients(t)
  for (const op of ['list','add','remove'] as const) {
    assert.equal(select(op).id, 'subscription.' + op)
    assert.equal((await cli(op,'--help'))[0],0)
  }
  assert.equal(count(),0)
  assert.equal(store.bind(report), 'bound')
  const first = await cli('list')
  const [row,issue] = first[1].value.watches
  assert.equal(row.ref,branch.ref)
  assert.deepEqual(issue.required,[{reason:'ticket',via:'7'}])
  assert.equal(row.gap,true)
  assert.equal('cursor' in row,false)
  const source = { project:'p', origin:branch.source, topic:branch.topic, ref:branch.ref, digest:'d' }
  const start = appendFact({ ...source,eventId:'first' },db,10)
  assert.ok(typeof start === 'object')
  const cursor = { sequence:start.sequence,streamGeneration:start.streamGeneration }
  assert.equal(store.confirm(row.id,null,cursor,true),'confirmed')
  appendFact({ ...source,eventId:'next' },db,10)
  const revision = row.revision + 1
  const receipt = { ok:true,value:{ id:row.id,revision } }
  assert.deepEqual(await cli('add',...args),[0,receipt])
  const add = bindOperation(select('add'),await bindings.add.load())
  assert.deepEqual(await add(extra,subject),receipt)
  assert.deepEqual(await add({...extra,ref:'other'},subject),{ ok:false,code:'conflict' })
  const remove = bindOperation(select('remove'),await bindings.remove.load())
  const undo = { id:row.id,'expected-revision':revision,key:'002' }
  assert.deepEqual(await remove({ ...undo,'expected-revision':1 },subject),{ ok:false,code:'stale' })
  const removed = { ok:true,value:{ id:row.id,revision:revision+1 } }
  assert.deepEqual(await remove(undo,subject),removed)
  assert.deepEqual(await cli('remove','--id',row.id,'--expected-revision',String(revision),'--key','002'),[0,removed])
  assert.deepEqual(await add(extra,subject),receipt)
  assert.deepEqual(await remove({ ...undo,'expected-revision':revision+1,key:'003' },subject),
    { ok:false,code:'required' })
  const list = bindOperation(select('list'),await bindings.list.load())
  const result = { ok:true,value:{ claim:1,version:1,complete:true,watches:[
    { ...branch,optional:false,required:[reason],id:row.id,revision:revision+1,gap:false,cursor },issue,
  ] } }
  assert.deepEqual(await list({},subject),result)
  assert.deepEqual(await cli('list'),[0,result])
  const page = store.read(row.id,10)
  assert.ok(typeof page === 'object')
  assert.deepEqual(page.events.map(e=>e.eventId),['next'])
})

test('authorization covers caller, attempt, claim and the exact permitted target right through commit', async t => {
  const { store, bindings, subject, host, cli } = clients(t)
  assert.equal(store.bind(report), 'bound')
  const add = bindOperation(select('add'),await bindings.add.load())
  const list = bindOperation(select('list'),await bindings.list.load())
  assert.deepEqual(await add(extra,{ ...subject }),denied)
  subject.run='replacement'
  assert.deepEqual(await add(extra,subject),denied)
  subject.run='r'
  host.worker.claim++
  assert.deepEqual(await list({},subject),denied)
  host.worker.claim--
  let edits=0
  host.allowed=(_worker,_target,action)=> action !== 'add' || ++edits===1
  assert.deepEqual(await cli('add',...args),[1,denied])
  const state=store.list()
  assert.ok(typeof state === 'object')
  assert.equal(state.watches[0].optional,false)
  host.allowed=()=>false
  assert.deepEqual(await list({},subject),{ok:true,value:{claim:1,version:1,complete:false,watches:[]}})
  host.current=()=>false
  assert.deepEqual(await list({},subject),denied)
})

for (const command of ['add','list'] as const)
test('subscription ' + command + ' stops when the claim ends during target authorization', async t => {
  const { cli, db, host, store } = clients(t)
  assert.equal(store.bind(report), 'bound')
  const before = store.list()
  assert.ok(typeof before === 'object')
  const current = host.current
  let active = true
  host.current = (caller, worker) => active && current(caller, worker)
  host.allowed = (_worker, target, action) => {
    if (target.ref === branch.ref && action === (command === 'add' ? 'add' : 'read')) active = false
    return true
  }
  const reply = command === 'add' ? await cli('add', ...args) : await cli('list')
  assert.equal(active, false)
  assert.deepEqual(reply, [1,denied])
  assert.equal(db.isTransaction, false)
  assert.deepEqual(store.list(), before)
  assert.equal(db.prepare('SELECT 1 FROM watch_receipts').get(), undefined)
})

test('a list cannot disclose a watch after losing read access or replacing the journal', async t => {
  const { cli, host, store } = clients(t)
  assert.equal(store.bind(report), 'bound')
  let visible = true
  host.allowed = () => {
    const granted = visible
    visible = false
    return granted
  }
  assert.deepEqual(await cli('list'), [1,denied])
  assert.equal(visible, false)
  const replacement = new DatabaseSync(':memory:')
  t.after(() => replacement.close())
  host.allowed = () => {
    host.journal = replacement
    return true
  }
  assert.deepEqual(await cli('list'), [1,denied])
  assert.equal(host.journal, replacement)
})

test('transfer keeps required watches but a repeated edit key belongs to the new claim', async t => {
  const { cli, db, host, store, subject } = clients(t)
  assert.equal(store.bind(report), 'bound')
  const [status, first] = await cli('add', ...args)
  assert.equal(status, 0)
  assert.deepEqual(await cli('add', ...args), [0,first])

  const worker = { ...host.worker, claim:2, attempt:'b' }
  const owner = { ...subject, run:'next', attempt:worker.attempt }
  const current = (scope: typeof worker) => scope.claim === worker.claim && scope.attempt === worker.attempt
  const next = openWatches(db, worker, { ...host, current, acknowledged:()=>false })
  assert.equal(next.bind(report), 'bound')
  const before = next.list()
  assert.ok(typeof before === 'object')
  assert.equal(before.claim, 2)
  const [row,issue] = before.watches
  assert.deepEqual(row.required, [reason])
  assert.deepEqual(issue.required, [{ reason:'ticket', via:'7' }])
  assert.equal(row.optional, false)
  assert.notEqual(row.id, first.value.id)
  // The old client still believes it owns claim 1. SQLite has already recorded claim 2.
  const stale = [1,{ ok:false, code:'stale' }]
  assert.deepEqual(await cli('add', ...args), stale)
  assert.deepEqual(next.list(), before)

  const bindings = bindSubscriptions(owner, { ...host, worker, current:(caller,scope)=>caller === owner && current(scope) })
  const add = bindOperation(select('add'), await bindings.add.load())
  const revision = row.revision + 1
  const receipt = { ok:true, value:{ id:row.id, revision } }
  assert.deepEqual(await add(extra, owner), receipt)
  assert.deepEqual(await add(extra, owner), receipt)
  assert.deepEqual(await cli('add', ...args), stale)
  assert.deepEqual(next.list(), { ...before, watches:[{ ...row, optional:true, revision },issue] })

  const remove = bindOperation(select('remove'), await bindings.remove.load())
  const undo = { id:row.id, 'expected-revision':revision, key:'002' }
  assert.deepEqual(await remove(undo, owner), { ok:true, value:{ id:row.id, revision:revision+1 } })
  const removed = { ...before, watches:[{ ...row, revision:revision+1 },issue] }
  assert.deepEqual(next.list(), removed)
  assert.deepEqual(await add(extra, owner), receipt)
  assert.deepEqual(next.list(), removed)
})

test('an absent or incomplete binding never becomes complete empty coverage', async t => {
  const { cli, subject, host, store } = clients(t)
  assert.deepEqual(await cli('list'),[1,{ok:false,code:'unavailable'}])
  assert.equal(store.bind({ version:1,complete:false,required:[] }), 'bound')
  assert.deepEqual(await cli('list'),[0,{ok:true,value:{claim:1,version:1,complete:false,watches:[]}}])
  for (const journal of ['liveOnly',undefined] as const) {
    const { list } = bindSubscriptions(subject,{ ...host,journal })
    const sdk = bindOperation(select('list'),await list.load())
    assert.deepEqual(await sdk({},subject),{ok:false,code:journal ?? 'unavailable'})
  }
})

test('wire input cannot supply authority and malformed replies cannot erase a known gap',async t=>{
  const { cli,bindings,subject }=clients(t)
  const owner=await bindings.add.load()
  const add=bindOperation(select('add'),owner)
  assert.equal(await add({ ...extra, project:'other' } as typeof extra,subject),'invalidInput')
  assert.equal(await add({ ...extra,key:' ' },subject),'invalidInput')
  assert.equal((await cli('add',...args,'--project','other'))[0],2)
  const list=await bindings.list.load()
  const row={ ...branch, optional:false,required:[reason],id:'w',revision:1,gap:true }
  for (const bad of [{...row,gap:false},{...row,required:[]},{...row,secret:true},{...row,cursor:null}]) {
    assert.throws(()=>list.parseOut({ ok:true,value:{claim:1,version:1,complete:true,watches:[bad]} }))
  }
  for (const watches of [[],[row],[row,{...row,id:'other'}]]) {
    assert.throws(()=>list.parseOut({ok:true,value:{claim:1,version:1,complete:true,watches}}))
  }
  assert.throws(()=>owner.parseOut({ok:true,value:{id:'w',revision:0}}))
  assert.throws(()=>owner.parseOut({ok:false,code:'denied',secret:true}))
})
