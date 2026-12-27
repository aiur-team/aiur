import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync, existsSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { cleanup, type Action, type Host, type Request, type RecordView, type Snapshot } from './cleanup.ts'

const day = 86_400_000
const GiB = 1024 ** 3
function id(path: string) {
  const s = statSync(path, {bigint:true})
  return s.dev + ':' + s.ino
}

// Real worktrees in a private temporary repository. Simulate the host's
// rejection, durable intent, external evidence and loss of an acknowledgement.
function fixture(t: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'cleanup check ')))
  t.after(() => rmSync(root,{recursive:true,force:true}))
  const repo = join(root,'repo'), workRoot = join(root,'jobs'), trashRoot = join(root,'trash')
  mkdirSync(workRoot)
  mkdirSync(trashRoot)
  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git',['-c','user.name=Fixture','-c','user.email=test@example.invalid',...args],{
      cwd, encoding:'utf8', stdio:['ignore','pipe','pipe'],
      env:{PATH:process.env.PATH,HOME:root,GIT_CONFIG_NOSYSTEM:'1'}
    }).trim()
  git(root,'init','-q',repo)
  writeFileSync(join(repo,'.gitignore'),'*.wav\n')
  writeFileSync(join(repo,'subject'),'base')
  git(repo,'add','.')
  git(repo,'commit','-qm','base')
  const head = git(repo,'rev-parse','HEAD')
  const items: RecordView[] = []
  const snapshot: Snapshot = {
    repo, workRoot, trashRoot, mode:'apply', now:30*day, revision:'retention-1', records:items
  }
  const req = (r: RecordView, mode: Request['mode']='apply'): Request => ({
    ownershipRef:r.ownershipRef, attempt:r.attempt, outputReceipt:r.outputReceipt,
    revision:snapshot.revision, mode
  })
  function add(name: string, stagedAt: number|null=null): RecordView {
    const path = join(stagedAt===null?workRoot:trashRoot,name)
    git(repo,'worktree','add','--detach',path,head)
    const record: RecordView = {
      path, head, registration:realpathSync(git(path,'rev-parse','--absolute-git-dir')), identity:id(path),
      mode:'managed', ownershipRef:'receipt-'+name, attempt:'run-'+name, outputReceipt:'save-'+name,
      ticket:'closed', endedAt:day, lastActive:day, stagedAt, bytes:GiB,
      treeExited:true, holdsClear:true, safeLocation:true,
      outputsVerified:true, recovered:{}, durableHead:head
    }
    writeFileSync(join(record.registration, 'aiur-owner'), record.ownershipRef)
    items.push(record)
    return record
  }
  const intent: Action[] = [], finished: Action[] = []
  const lock = {
    observe:()=>snapshot,
    begin:(action:Action)=>{ intent.push(action); return true },
    finish:(action:Action)=>{ finished.push(action) }
  }
  const host: Host = { exclusive: run => run(lock) }
  const run = (item: RecordView, mode:Request['mode']='apply') => cleanup(req(item,mode),host)
  return {root,repo,git,head,workRoot,trashRoot,snapshot,items,add,host,lock,req,run,intent,finished}
}

test('only the verified sibling is staged, then ordinary Git removal waits for expiry', t => {
  const f=fixture(t)
  const borrowed=f.add('borrowed'), jobs=f.add('job 1'), good=f.add('job 2')
  borrowed.mode='borrowed'
  jobs.treeExited=false
  assert.equal(f.run(borrowed).kind,'preserved')
  assert.equal(f.run(jobs).kind,'preserved')
  jobs.treeExited=true
  const clip=join(jobs.path,'last.wav')
  writeFileSync(clip,'unedited mix')
  assert.equal(f.git(jobs.path,'status','--porcelain'),'')
  assert.equal(f.run(jobs).kind,'preserved')
  const preview=f.run(good,'report')
  assert.equal(preview.kind,'proposed')
  assert.equal(preview.plan.action,'stage')
  assert.equal(f.intent.length,0)
  assert.equal(existsSync(good.path),true)
  const stage=f.run(good)
  assert.equal(stage.kind,'staged')
  assert.deepEqual(stage.plan,preview.plan)
  assert.deepEqual(f.intent,[stage.plan])
  assert.deepEqual(f.finished,f.intent)
  assert.equal(existsSync(good.path),false)
  good.path=stage.plan.destination!
  good.stagedAt=f.snapshot.now
  assert.equal(id(good.path),good.identity)
  assert.equal(f.git(good.path,'rev-parse','HEAD'),good.head)
  assert.equal(f.run(good).kind,'preserved')
  f.snapshot.now+=7*day
  assert.equal(f.run(good).kind,'purged')
  assert.equal(existsSync(good.path),false)
  assert(!f.git(f.repo,'worktree','list','--porcelain').includes(good.path))
  assert.equal(readFileSync(clip,'utf8'),'unedited mix')
  assert.equal(f.git(borrowed.path,'rev-parse','HEAD'),f.head)
})

test('a reused path, changed attempt or ambiguous registration invalidates the old request', t => {
  const f=fixture(t), a=f.add('job')
  const old=f.req(a)
  for (const patch of [{attempt:'retry'}, {outputReceipt:'other'}, {ownershipRef:'other'}, {revision:a.head}]) {
    assert.equal(cleanup({...old,...patch},f.host).kind,'preserved')
  }
  f.items.push({...a,ownershipRef:'ambiguous'})
  assert.equal(f.run(a).kind,'preserved')
  f.items.pop()
  f.git(f.repo,'worktree','move',a.path,join(f.workRoot,'retired'))
  const b=f.add('job')
  b.ownershipRef='next'
  writeFileSync(join(b.registration, 'aiur-owner'), b.ownershipRef)
  b.attempt='next'
  assert.equal(f.run(a).kind,'preserved')
  f.items.shift()
  assert.equal(cleanup(old,f.host).kind,'preserved')
  assert.equal(f.run(b,'report').kind,'proposed')
  assert.equal(f.intent.length,0)
  assert.equal(id(b.path),b.identity)
})

test('checkout identity, lock and registered paths must agree even on a matching commit', t => {
  const f=fixture(t), a=f.add('owned')
  f.git(f.repo,'worktree','lock',a.path)
  assert.equal(f.run(a).kind,'preserved')
  f.git(f.repo,'worktree','unlock',a.path)
  const linked=join(f.workRoot,'shortcut')
  symlinkSync(a.path,linked,'dir')
  const base={...a}
  for (const patch of [{path:linked}, {identity:'bad'}, {registration:f.repo},
    {path:f.repo,identity:id(f.repo)}, {head:'0'.repeat(40)}, {durableHead:'f'.repeat(40)}]) {
    Object.assign(a,base,patch)
    assert.equal(f.run(a).kind,'preserved')
  }
  Object.assign(a,base)
  const dest=join(f.trashRoot,basename(a.registration))
  symlinkSync(join(f.root,'missing'),dest,'dir')
  assert.equal(f.run(a).kind,'preserved')
  assert.equal(f.intent.length,0)
  assert.equal(f.git(a.path,'rev-parse','HEAD'),f.head)
})

test('untracked logs, edits, hidden index changes and unpublished detached history survive', t => {
  const f=fixture(t), a=f.add('detached',2*day)
  const log=join(a.path,'local.log'), file=join(a.path,'subject')
  writeFileSync(log,'retain')
  assert.equal(f.run(a).kind,'preserved')
  assert.equal(readFileSync(log,'utf8'),'retain')
  rmSync(log)
  writeFileSync(file,'edits')
  assert.equal(f.run(a).kind,'preserved')
  f.git(a.path,'update-index','--assume-unchanged','subject')
  assert.equal(f.git(a.path,'status','--porcelain'),'')
  assert.equal(f.run(a).kind,'preserved')
  f.git(a.path,'update-index','--no-assume-unchanged','subject')
  f.git(a.path,'commit','-am','unpublished')
  a.head=f.git(a.path,'rev-parse','HEAD')
  assert.equal(f.run(a).kind,'preserved')
  f.git(a.path,'switch','--detach',f.head)
  a.head=f.head
  assert.equal(f.git(a.path,'status','--porcelain'),'')
  assert.equal(f.run(a).kind,'preserved')
  assert.equal(f.intent.length,0)
  assert.equal(existsSync(a.path),true)
})

test('a saved output must match the bytes on disk and the attempt', t => {
  const f=fixture(t), a=f.add('render',2*day)
  const render=join(a.path,'last.wav')
  const copy=join(f.root,'external')
  writeFileSync(copy,'mix')
  writeFileSync(render,'mix revision')
  a.recovered={'last.wav':createHash('sha256').update(readFileSync(copy)).digest('hex')}
  assert.equal(f.run(a).kind,'preserved')
  writeFileSync(render,'mix')
  assert.equal(f.run(a,'report').kind,'proposed')
  a.outputsVerified=false
  assert.equal(f.run(a).kind,'preserved')
  a.outputsVerified=true
  assert.equal(f.run(a).kind,'purged')
  assert.equal(readFileSync(copy,'utf8'),'mix')
})

test('unknown or conflicting evidence never authorizes cleanup', t => {
  const f=fixture(t), a=f.add('job'), initial={...a}, settings={...f.snapshot}
  for (const patch of [{holdsClear:false}, {safeLocation:false}, {ticket:'waiting'}, {ticket:'unknown'},
    {endedAt:NaN}, {lastActive:f.snapshot.now+1}, {lastActive:f.snapshot.now-day+1},
    {stagedAt:f.snapshot.now+1}, {bytes:-1}, {attempt:''}, {outputReceipt:''}]) {
    Object.assign(a,initial,patch)
    assert.equal(f.run(a).kind,'preserved')
  }
  Object.assign(a,initial)
  for (const patch of [{mode:'off'}, {mode:'report'}, {trashBytes:0}, {trashDays:1.5}, {idleHours:0},
    {idleHours:Infinity}, {idleHours:30*24}, {revision:''}]) {
    Object.assign(f.snapshot,settings,patch)
    assert.equal(f.run(a).kind,'preserved')
  }
  Object.assign(f.snapshot,settings)
  assert.equal(cleanup(f.req(a),{exclusive(){}}).kind,'preserved')
  f.lock.begin=()=>false
  assert.equal(f.run(a).kind,'preserved')
  assert.equal(f.intent.length,0)
  assert.equal(existsSync(a.path),true)
})

test('expiry precedes size pressure, selecting only the oldest eligible bytes and respecting grace', t => {
  const f=fixture(t), expired=f.add('expired',10*day), a=f.add('oldest',27*day)
  const b=f.add('later',28*day), recent=f.add('new',29*day+1)
  expired.bytes=8*GiB
  a.bytes=8*GiB
  b.bytes=0
  recent.bytes=97*GiB
  // Expiring eight of 113 GiB still leaves 105. Only the oldest eight can go.
  assert.equal(f.run(expired,'report').kind,'proposed')
  const plan=f.run(a,'report')
  assert.equal(plan.kind,'proposed')
  assert.equal(f.run(recent).kind,'preserved')
  f.snapshot.trashBytes=105*GiB
  assert.equal(f.run(a).kind,'preserved')
  f.snapshot.trashBytes=100*GiB
  a.holdsClear=false
  assert.equal(f.run(a).kind,'preserved')
  assert.equal(f.run(recent).kind,'preserved')
  a.holdsClear=true
  b.bytes=GiB
  assert.equal(f.run(b).kind,'preserved')
  assert.equal(f.intent.length,0)
  const result=f.run(a)
  assert.equal(result.kind,'purged')
  assert.deepEqual(result.plan,plan.plan)
  assert.equal(existsSync(recent.path),true)
})

test('intent is followed by a fresh check before both staging and removal', t => {
  const f=fixture(t), a=f.add('move'), b=f.add('purge',2*day)
  const events:string[]=[]
  const lock={...f.lock,finish:(_plan:Action,outcome:string)=>events.push(outcome)}
  const host: Host={exclusive:visit=>visit(lock)}
  for (const r of [a,b]) {
    for (const change of [()=>{r.ticket='waiting'}, ()=>{r.attempt='retry'}, ()=>{r.outputsVerified=false},
      ()=>{f.snapshot.mode='report'}, ()=>{writeFileSync(join(r.path,'fresh.log'),'late output')}]) {
      const receipt={...r}
      lock.begin=()=>{change(); return true}
      assert.equal(cleanup(f.req(r),host).kind,'preserved')
      assert.equal(events.pop(),'cancelled')
      assert.equal(id(r.path),r.identity)
      Object.assign(r,receipt)
      f.snapshot.mode='apply'
    }
  }
})

test('lost acknowledgement returns unknown after one move and leaves durable recovery evidence', t => {
  const f=fixture(t), a=f.add('job')
  f.lock.finish=()=>{throw Error('lost acknowledgement')}
  assert.equal(f.run(a).kind,'unknown')
  assert.equal(f.intent.length,1)
  const destination=f.intent[0]!.destination!
  assert.equal(id(destination),a.identity)
  assert.equal(existsSync(a.path),false)
  assert.equal(f.run(a).kind,'preserved')
  assert.equal(f.intent.length,1)
  assert.equal(f.git(destination,'rev-parse','HEAD'),f.head)
})

test('a saved wait remains protected without workers, through host loss and recovery', t => {
  const f=fixture(t), a=f.add('parked')
  const clip=join(a.path,'take.wav')
  writeFileSync(clip,'capture')
  const digest=createHash('sha256').update(readFileSync(clip)).digest('hex')
  a.recovered={'take.wav':digest}
  a.ticket='waiting'
  assert.equal(f.run(a).kind,'preserved')
  a.ticket='closed'
  a.outputsVerified=false // The old local reference is all the restored host has.
  assert.equal(f.run(a).kind,'preserved')
  const external=join(f.root,'backup')
  writeFileSync(external,readFileSync(clip))
  a.outputsVerified=createHash('sha256').update(readFileSync(external)).digest('hex')===digest
  assert.equal(f.run(a).kind,'staged')
  assert.equal(readFileSync(external,'utf8'),'capture')
})

test('paused rebase hides a real autostash from status and the shared stash list', t => {
  const f=fixture(t)
  f.git(f.repo,'commit','--allow-empty','-m','published')
  const a=f.add('paused',2*day)
  a.head=a.durableHead=f.git(f.repo,'rev-parse','HEAD')
  f.git(a.path,'switch','--detach',a.head)
  writeFileSync(join(a.path,'subject'),'draft')
  f.git(a.path,'-c',"sequence.editor=printf 'break\\n' >>",'rebase','-i','--autostash','HEAD~')
  assert.equal(f.git(a.path,'status','--porcelain'),'')
  assert.equal(f.git(a.path,'stash','list'),'')
  const saved=join(a.registration,'rebase-merge','autostash')
  assert.equal(f.git(a.path,'show',readFileSync(saved,'utf8').trim()+':subject'),'draft')
  assert.deepEqual(f.run(a,'report'),{kind:'preserved',reason:'unfinished Git operation'})
  assert.equal(f.run(a).kind,'preserved')
  assert.equal(f.intent.length,0)
  f.git(a.path,'rebase','--abort')
  assert.equal(readFileSync(join(a.path,'subject'),'utf8'),'draft')
})

test('private worktree refs must survive even if HEAD was never changed', t => {
  const f=fixture(t), a=f.add('private',2*day)
  const commit=f.git(a.path,'commit-tree','HEAD^{tree}','-p','HEAD','-m','private')
  f.git(a.path,'update-ref','refs/worktree/draft',commit)
  assert.deepEqual(f.run(a,'report'),{kind:'preserved',reason:'unpublished checkout history'})
  assert.equal(f.run(a).kind,'preserved')
  assert.equal(f.intent.length,0)
  assert.equal(f.git(a.path,'rev-parse','refs/worktree/draft'),commit)
})

test('name the scope of an unresolved stash and held work', t => {
  const f=fixture(t), a=f.add('stashed')
  writeFileSync(join(f.repo,'subject'),'new idea')
  f.git(f.repo,'stash','push')
  assert.deepEqual(f.run(a),{kind:'preserved',reason:'repository stash'})
  a.ticket='waiting'
  assert.deepEqual(f.run(a),{kind:'preserved',reason:'work pending'})
  assert.equal(f.intent.length,0)
})

test('a replaced or missing owner cannot stage or purge a clean registered checkout', t => {
  const f = fixture(t)
  for (const [name, staged] of [['live', null], ['staged', day]] as const) {
    const item = f.add(name, staged)
    const file = join(item.registration, 'aiur-owner')
    writeFileSync(file, 'other-owner')
    assert.equal(f.run(item, 'report').kind, 'preserved')
    assert.equal(f.run(item).kind, 'preserved')
    rmSync(file)
    assert.equal(f.run(item).kind, 'preserved')
    const other = join(f.root, name + '-substitute')
    writeFileSync(other, item.ownershipRef)
    symlinkSync(other, file)
    assert.equal(f.run(item).kind, 'preserved')
    assert.ok(existsSync(item.path))
  }
  assert.equal(f.intent.length, 0)
})
