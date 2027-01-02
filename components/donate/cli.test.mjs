import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { createDesk } from '../work-claims/examples/desk.mts'
import { root, offers } from './plan.mjs'
import { begin, first, given, hold, parsed, project, setup } from './test-services.mjs'

test('one donor, one branch and one reviewable commit, with no service writes', t => {
  const [task] = offers()
  const issue = String(task.issue)
  const ago = ms => new Date(Date.now()-ms).toISOString()
  const short = {observedAt:ago(1000),reset:ago(-5*3600000),remainingPercent:90,donatedPercent:0}
  const reading = {observedAt:ago(0), paidFallback:false,
    reset:ago(-36*3600000), remainingPercent:75,donatedPercent:0,otherWindows:[short]}
  let input = JSON.stringify(reading)
  const guide=offers().find(t=>!t.needs.length && t.files[0].endsWith('/SKILL.md'))
  const world = project(t,root,[task,guide])
  const {home,lead,write,desk,publish} = world
  write(join(lead,'location.json'),JSON.stringify(createDesk(join(home,'desk.sqlite'),'1241902373')))
  const {cwd,env,git} = world.checkout('copy',issue)
  const id = env.CLAUDE_CODE_SESSION_ID, notes = join(env.REMOTE,'comments.json')
  /** Ask, let the real desk decide and publish its answer. */
  const pickup = () => {
    assert.match(run(true,'request',env.ISSUE,'--post'),/Posted on the ticket/)
    const request = world.comments().filter(row=>row.body.startsWith('Donate pickup')).at(-1)
    const given = desk(env,'take',request.id)
    assert.equal(given.value?.result,'confirmed',given.text)
    publish({claims:desk(env,'claims').value})
  }
  /** Only the short window is old. Every step that leads to work or to a public line refuses it and leaves no trace. */
  const refuse = (...args) => {
    const files = [notes,...['aiur-donate.json','aiur-donate-pickup.json'].map(name=>join(cwd,'.git',name))]
    const trace = () => JSON.stringify([world.comments(),git('status','--porcelain'),files.map(name=>existsSync(name) && readFileSync(name,'utf8'))])
    const fresh = input, before = trace()
    input = JSON.stringify({...reading,otherWindows:[{...short,observedAt:ago(300_000)}]})
    assert.match(run(false,...args),/Refresh every provider reading/)
    input = fresh
    assert.equal(trace(),before)
  }
  const mock = join(import.meta.dirname,'test-services.mjs')
  const call = (ok, ...args) => {
    const result = spawnSync(process.execPath,['--import',mock,'components/donate/donate.mjs',...args],
      {cwd,env,input,encoding:'utf8',timeout:15000})
    assert.equal(result.status,ok ? 0 : 1,result.stdout+result.stderr)
    assert.doesNotMatch(result.stdout+result.stderr,/PRIVATE|aaaa0000/)
    return result
  }
  const run = (...args) => {
    const {stdout,stderr} = call(...args)
    return stdout+stderr
  }
  const session = model => write(join(env.HOME,'.claude/projects/test',id+'.jsonl'),JSON.stringify({
    type:'assistant',sessionId:id,message:{model,content:'PRIVATE'},timestamp:new Date().toISOString()
  })+'\n')
  env.SIGNED_OUT='yes'
  assert.match(run(false,'next'),/GitHub login/)
  delete env.SIGNED_OUT
  assert.match(run(true,'next'), /No assignment needed/)
  assert.match(run(true,'preview'), /"availablePercent": 30/)
  assert.match(run(true,'reminder'), /BEGIN:VALARM/)
  input = '{"PRIVATE"'
  run(false,'preview')
  input = JSON.stringify(reading)
  session('claude-opus-6-1')
  assert.match(run(false,'model'), /requires claude-opus-6-2/)
  session('claude-opus-6-2')
  assert.match(run(true,'model'),/No task authorized/)
  env.METHOD='api_key'
  assert.match(run(false,'check',issue), /subscription/)
  delete env.METHOD
  assert.match(run(true,'check',issue), /setup preferences/)
  git('switch','-c','donate/'+issue)
  const start = ['start',issue,'--spare-only','--announce']
  run(false,'start',issue,'--announce')
  assert.match(run(false,...start), /No confirmed pickup/)
  refuse('preview')
  refuse('request',issue,'--post')
  pickup()
  refuse(...start)
  input = JSON.stringify({...reading,remainingPercent:40})
  assert.match(run(false,...start), /No spare/)
  input = JSON.stringify(reading)
  const comments = () => JSON.parse(readFileSync(notes,'utf8'))
  const started = run(true,...start)
  assert.match(started, /Posted a public start/)
  assert.doesNotMatch(started, /supervised|no automatic repeat/i)
  assert.equal(statSync(join(cwd,'.git/aiur-donate.json')).mode & 0o777,0o600)
  run(false,...start)
  assert.equal(comments().length,1)
  assert.doesNotMatch(comments()[0].body,/PRIVATE|aaaa0000|Percent|[Mm]odel/)
  env.HIDDEN='yes'
  run(true,'verify',issue)
  delete env.HIDDEN
  input = JSON.stringify({...reading,remainingPercent:45})
  assert.match(run(false,'verify',issue), /protected balance/)
  input = JSON.stringify(reading)
  env.OWNER='99'
  assert.match(run(false,'verify',issue), /assign/)
  delete env.OWNER
  write(join(cwd,'unrelated'),'PRIVATE')
  assert.match(run(false,'verify',issue), /Out-of-scope/)
  rmSync(join(cwd,'unrelated'))
  for (const f of task.files) write(join(cwd,f),'// temporary test fixture\n')
  run(true,'verify',issue)
  refuse('verify',issue)
  run(false,'ready',issue)
  git('add','--',...task.files)
  git('commit','-m','fixture')
  refuse('ready',issue)
  const draft = run(true,'ready',issue)
  assert.match(draft, /Check the setup authorization/)
  assert.doesNotMatch(draft, /donor review|ask before/i)
  assert.match(run(true,'ready',issue), /Agents review only/)
  assert.equal(comments().length,1)
  env.PUBLISHED = git('rev-parse','HEAD')
  run(true,'stop')
  assert.match(run(false,'check',issue),/overlapping/)
  const seen = call(true,'review',issue,'701')
  assert.equal(parsed(seen.stdout,seen.stdout+seen.stderr).state,'CHANGES_REQUESTED')
  assert.match(run(false,'revise',issue,'701'),/spare usage/)
  env.COMPETING = 'yes'
  assert.match(run(false,'revise',issue,'701','--spare-only'),/overlapping/)
  delete env.COMPETING
  refuse('revise',issue,'701','--spare-only')
  run(true,'revise',issue,'701','--spare-only')
  run(true,'verify',issue)
  env.REVIEW_STATE = 'APPROVED'
  assert.match(run(false,'verify',issue),/Already approved/)
  delete env.REVIEW_STATE
  write(join(cwd,task.files[0]),'// response to review\n')
  git('add','--',task.files[0])
  git('commit','-m','response')
  const revision = run(true,'ready',issue)
  assert.match(revision, /same fork PR #701/)
  assert.doesNotMatch(revision, /ask before/i)
  assert.equal(comments().length,1)
  git('commit','--allow-empty','-m','extra history')
  assert.match(run(false,'ready',issue), /exactly one commit/)
  run(true,'stop')
  delete env.PUBLISHED
  assert.match(run(false,'verify',issue), /No local permission/)
  git('switch','-C','donate/'+issue,env.BASE)
  assert.match(run(true,...start), /Recent start/)
  assert.equal(comments().length,1)
  run(true,'stop')
  write(notes,'[]')
  env.LOST='yes'
  assert.match(run(true,...start), /unconfirmed/)
  delete env.LOST
  run(true,'verify',issue)
  assert.match(run(false,...start), /existing permission/)
  assert.equal(comments().length,1)
  run(true,'stop')
  write(notes,'[]')
  assert.match(run(true,'start',issue,'--spare-only'),/No public note/)
  assert.deepEqual(comments(),[])
  run(true,'stop')

  // A single guide is the whole assignment. Prove the CLI won't allow an extra file.
  assert.match(run(false,'request',String(guide.issue),'--post'),/already has a pickup/)
  assert.match(run(true,'return',issue,'--post'),/Posted on the ticket/)
  assert(desk(env,'handback',world.comments().find(row=>row.body.startsWith('Donate return')).id).ok)
  assert.match(run(false,...start),/No confirmed pickup|Another pickup/)
  env.ISSUE=String(guide.issue)
  env.TITLE=guide.title
  git('switch','-c','donate/'+env.ISSUE,env.BASE)
  pickup()
  run(true,'start',env.ISSUE,'--spare-only')
  const [file]=guide.files
  write(join(cwd,file),'Fixture only')
  write(join(cwd,file+'.test.ts'),'unapproved')
  assert.match(run(false,'verify',env.ISSUE), /Out-of-scope/)
  rmSync(join(cwd,file+'.test.ts'))
  run(true,'verify',env.ISSUE)
  git('add','--',file)
  git('commit','-m','single file')
  assert.match(run(true,'ready',env.ISSUE), /Draft only/)
  run(true,'stop')
})

/** Loaded before a command. It stops right after its nth read of one GitHub path, until the test lets it go on. */
const barrier = `
import ${JSON.stringify(import.meta.resolve('./test-services.mjs'))}
import cp from 'node:child_process'
import { existsSync, renameSync, writeFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
const [path, nth, gate] = JSON.parse(process.env.BARRIER), run = cp.execFileSync
let seen = 0
cp.execFileSync = (name, args, opts) => {
  const answer = run(name, args, opts)
  if (name === 'gh' && args[3].endsWith(path) && args.length === 4 && ++seen === nth) {
    writeFileSync(gate + '.draft', String(process.pid))
    renameSync(gate + '.draft', gate + '.reached')
    while (!existsSync(gate + '.open')) {
      // The test has ended and removed its folder.
      if (!existsSync(gate + '.reached')) throw Error('The barrier never opened')
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20)
    }
  }
  return answer
}
syncBuiltinESMExports()
`
const pulls = 'pulls?state=open&base=v1&per_page=100', main = 'git/ref/heads/v1', ticket = 'repos/aiur-team/aiur/issues/'+first.issue

/** One donor with a confirmed pickup, or with its open draft 701. */
function confirmed(t, draft) {
  const w = setup(t), a = w.checkout('a',first.issue), op = hold(w,a), session = join(a.cwd,'.git/aiur-donate.json'), lock = join(a.cwd,'.git/aiur-donate-pickup.json.lock')
  let begins = begin(first.issue), back = ['return',first.issue,'--post'], pr = {}
  if (draft) {
    for (const file of first.files) w.write(join(a.cwd,file),'// fixture\n')
    a.git('add','.')
    a.git('commit','-m','fixture')
    pr = {ISSUE:String(first.issue),PUBLISHED:a.git('rev-parse','HEAD'),FILES:JSON.stringify(first.files)}
    Object.assign(a.env,pr)
    begins = ['revise',first.issue,701,'--spare-only']
    back = ['return',first.issue,701,'--post']
  }
  let gates = 0
  /** Start one command and wait until it stands at its barrier. */
  async function pause(args,path,nth=1) {
    const gate = join(w.home,'gate'+gates++), file = join(w.home,'barrier.mjs')
    writeFileSync(file,barrier)
    Object.assign(a.env,{NODE_OPTIONS:'--import '+file,BARRIER:JSON.stringify([path,nth,gate])})
    const done = a.race(...args)
    delete a.env.NODE_OPTIONS
    delete a.env.BARRIER
    let early
    done.then(result => { early = result })
    while (!existsSync(gate+'.reached')) {
      if (early) assert.fail('It ended before the barrier: '+early.text)
      await new Promise(wait => setTimeout(wait,20))
    }
    return { finish() { writeFileSync(gate+'.open',''); return done }, kill() { process.kill(Number(readFileSync(gate+'.reached','utf8')),'SIGKILL'); return done } }
  }
  const live = () => existsSync(session) && !JSON.parse(readFileSync(session,'utf8')).pending
  /** Accepted sessions, returns on the ticket and pickups that the desk holds. */
  const count = () => [Number(live()),w.comments().filter(row=>row.body.startsWith('Donate return')).length,w.desk('claims').value.length]
  /** The lead records the return. The files stay held until the release. */
  function settle() {
    assert.equal(w.deskAt(pr,'handback',given(w)).value.recorded,true)
    assert.deepEqual(count(),[0,1,1])
    assert.equal(w.deskAt({...pr,PR_STATE:'closed'},'release',op,'--stopped','--checked').value.released,true)
    assert.deepEqual(count(),[0,1,0])
  }
  return {w,a,begins,back,pause,count,settle,session,lock}
}
const busy = /Another pickup command of this checkout still runs, or one was interrupted.*\n.*Only the donor decides to clear the lock, .* An agent asks them first\./

for (const draft of [false,true]) {
  const name = draft ? 'a revision' : 'a new session'

  test('a return that is first keeps '+name+' from beginning', async t => {
    const {a,begins,back,pause,count,settle} = confirmed(t,draft)
    // The return has looked for a session and not yet closed the checkout.
    const returning = await pause(back,draft ? 'pulls/701/files?per_page=100' : pulls), began = a.run(...begins)
    assert.deepEqual([began.ok,count()],[false,[0,0,1]])
    assert.match(began.text,busy)
    assert((await returning.finish()).ok)
    assert.deepEqual(count(),[0,1,1])
    assert.match(a.run(...begins).text,/No confirmed pickup|Another pickup holds/)
    settle()
    assert(!a.run(...begins).ok)
    assert.deepEqual(count(),[0,1,0])
  })

  test('a return waits for the stop of '+name+' that was first', async t => {
    const {a,begins,back,pause,count,settle} = confirmed(t,draft)
    // The return saw no session, but it does not have the checkout yet.
    const returning = await pause(back,'user')
    const beginning = await pause(begins,main,2)
    assert.match((await returning.finish()).text,busy)
    assert((await beginning.finish()).ok)
    assert.deepEqual(count(),[1,0,1])
    const late = a.run(...back)
    assert.match(late.text,/End the local session with stop first/)
    assert.deepEqual(count(),[1,0,1])
    assert(a.run('stop').ok && a.run(...back).ok)
    settle()
  })

  test('a return that looked before '+name+' began looks again', async t => {
    const {a,begins,back,pause,count} = confirmed(t,draft), returning = await pause(back,'user')
    assert(a.run(...begins).ok)
    assert.match((await returning.finish()).text,/End the local session with stop first/)
    assert.deepEqual(count(),[1,0,1])
    assert(a.run('verify',first.issue).ok)
  })

  test('a second start that looked before '+name+' began changes nothing', async t => {
    const {a,begins,pause,count,session} = confirmed(t,draft), second = await pause(begins,'user')
    assert(a.run(...begins).ok)
    const before = readFileSync(session,'utf8'), late = await second.finish()
    assert.deepEqual([late.ok,readFileSync(session,'utf8'),count()],[false,before,[1,0,1]])
    assert.match(late.text,/An existing permission needs attention/)
  })

  test('the start of '+name+' that is late finds the return', async t => {
    const {a,begins,back,pause,count,session} = confirmed(t,draft)
    // Its first look found the confirmed pickup.
    const beginning = await pause(begins,ticket,2)
    assert(a.run(...back).ok)
    const late = await beginning.finish()
    assert.deepEqual([late.ok,count()],[false,[0,1,1]])
    assert.match(late.text,/No confirmed pickup|Another pickup holds/)
    // What it left is no session, and stop clears it.
    assert(a.run('stop').ok)
    assert(!existsSync(session))
  })

  test('a stop while '+name+' begins leaves no session, and the return follows', async t => {
    const {a,begins,back,pause,count,settle,session} = confirmed(t,draft), beginning = await pause(begins,main,2)
    const stopped = a.run('stop')
    assert(stopped.ok)
    assert.match(stopped.text,busy)
    assert.match(a.run(...back).text,busy)
    const end = await beginning.finish()
    assert.deepEqual([end.ok,existsSync(session),count()],[false,false,[0,0,1]])
    assert.match(end.text,/stopped while it began/)
    assert.doesNotMatch(end.text,/Work session valid/)
    assert(a.run(...back).ok)
    settle()
  })

  test('a killed start of '+name+' keeps the checkout and the files held until the donor clears it', async t => {
    const {a,begins,back,pause,count,settle,lock} = confirmed(t,draft), beginning = await pause(begins,main,2)
    assert(!(await beginning.kill()).ok)
    assert(existsSync(lock))
    assert.match(a.run(...back).text,/End the local session with stop first/)
    assert.match(a.run(...begins).text,/Stop it before continuing/)
    const stopped = a.run('stop')
    assert.match(stopped.text,busy)
    for (const args of [back,begins]) assert.match(a.run(...args).text,busy)
    assert.deepEqual(count(),[0,0,1])
    // The donor knows that nothing runs, and uses the printed command.
    const line = /The donor then runs: (.+)$/m.exec(stopped.text)[1]
    assert(a.follow('Next: '+line).ok)
    assert(!existsSync(lock))
    assert(a.run(...begins).ok)
    assert.deepEqual(count(),[1,0,1])
    assert(a.run('stop').ok && a.run(...back).ok)
    settle()
  })
}

test('a killed or unanswered return is announced once, and then the same checkout can ask again', async t => {
  for (const killed of [true,false]) {
    const {w,a,begins,back,pause,count,settle,lock} = confirmed(t)
    if (killed) {
      await (await pause(back,pulls)).kill()
      assert.deepEqual(count(),[0,0,1])
      assert.match(a.run(...begins).text,busy)
      assert(a.follow('Next: '+/The donor then runs: (.+)$/m.exec(a.run(...back).text)[1]).ok)
      assert(!existsSync(lock))
    } else {
      a.env.LOST = 'yes'
      assert.match(a.run(...back).text,/unconfirmed/)
      delete a.env.LOST
      assert.match(a.run(...begins).text,/No confirmed pickup|Another pickup holds/)
    }
    assert(a.run(...back).ok)
    assert.match(a.run(...back).text,/Comment is on the ticket/)
    settle()
    w.publish()
    hold(w,a)
    assert(a.run(...begins).ok)
    assert.deepEqual(count(),[1,1,1])
  }
})

test('setup can authorize recurring work, draft PRs and scoped revisions without repeated prompts', () => {
  const guide = readFileSync(new URL('SKILL.md', import.meta.url), 'utf8')
  assert.match(guide, /Authorize at setup/)
  assert.match(guide, /draft pull requests and in-scope revisions/)
  assert.match(guide, /revoked/)
  assert.match(guide, /new branch, day or tier never refills/i)
  assert.doesNotMatch(guide, /fresh consent|separate publication consent|ask separately|ask (?:the donor )?before (?:starting|a revision|publishing)/i)
})

test('standing permission also applies to the linked contribution and trust guides', () => {
  const directory = new URL('../../docs/research/2026-12-17-volunteer-agents/', import.meta.url)
  const requests = /every return still requires|donor approves the exact .*diff|ask (?:me |the donor )?(?:again |before )(?:starting work|sharing|publishing)|reconfirm each (?:draft|PR)/i
  for (const file of ['GUIDE.md','TRUST.md','REVIEW.md','README.md','PROVIDERS.md','PLAN.md']) {
    const source = readFileSync(new URL(file,directory),'utf8')
    assert.equal(source.match(requests)?.[0] ?? '', '', file)
  }
})
