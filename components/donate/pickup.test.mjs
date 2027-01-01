import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { createDesk, openDesk } from '../work-claims/examples/desk.mts'
import { openLead } from './desk.mts'
import { formatRequest, formatReturn, operationFor, ownPickup, packetFor, prepare, readRequest, readReturn } from './pickup.ts'
import { root } from './plan.mjs'
import { entry, project } from './test-services.mjs'

// Real queued tickets with simulated file names. None of them is an example or has an original packet.
const tasks = [
  {issue:10238,title:'Tickets · recover abandoned work',file:'components/group-tickets/examples/abandoned.test.mts'},
  {issue:10153,title:'V1 verification · compare coverage',file:'components/group-testing/examples/coverage.md'},
  {issue:10376,title:'Dashboard · Build navigation',file:'components/dashboard/examples/build/keyboard.mjs'},
].map(({file,...task})=>({...task,caller:'One bounded result for '+task.issue,files:[file],needs:[]}))
const [first,second,third] = tasks
const hour = 3_600_000
const begin = issue => ['start',issue,'--spare-only']

function setup(t,rows=tasks) {
  const world = project(t,root,rows)
  const location = createDesk(join(world.home,'desk.sqlite'),'1241902373')
  world.write(join(world.lead,'location.json'),JSON.stringify(location))
  const publish = (env={}) => world.publish({claims:world.desk(env,'claims').value})
  /** The requests of one ticket, as comment numbers. */
  const requests = issue => world.comments().filter(row=>row.body.startsWith('Donate pickup') &&
    row.issue_url.endsWith('/'+issue)).map(row=>row.id)
  const branch = (donor,issue) => donor.git('switch','-C','donate/'+issue)
  /** Publish an order in which this ticket comes first. */
  const front = ({issue}) => world.publish({order:[String(issue),...world.page.order.filter(key=>key!==String(issue))]})
  return {...world,location,publish,front,set:world.publish,requests,branch,desk:(...args)=>world.desk({},...args),deskAt:world.desk}
}

test('a line names the exact scope, and only its checkout recognizes the published pickup', () => {
  const base = 'a'.repeat(40), now = 1000
  const saved = prepare(first,base,57,now), other = prepare(first,base,57,now)
  const op = operationFor(57,saved)
  const claim = {issue:first.issue,op,generation:'1',expiresAtMs:2000,files:first.files,packetDigest:packetFor(first,base)}
  const page = {mode:'pickup',base,claims:[claim]}
  assert.equal(ownPickup(page,first,saved,now),claim)
  // The same donor in a second checkout, a copied line under another account, time, pause and every changed field.
  assert.equal(ownPickup(page,first,other,now),undefined)
  assert.notEqual(operationFor(58,saved),op)
  assert.equal(ownPickup(page,first,saved,2000),undefined)
  assert.equal(ownPickup({...page,mode:'planning'},first,saved,now),undefined)
  assert.equal(ownPickup({...page,base:'b'.repeat(40)},first,saved,now),undefined)
  assert.equal(ownPickup(page,first,{...saved,returned:'x'},now),undefined)
  assert.equal(ownPickup(page,first,{...saved,secret:'guess'},now),undefined)
  for (const patch of [{title:'x'},{caller:'x'},{files:['x']},{issue:1}])
    assert.equal(ownPickup(page,{...first,...patch},saved,now),undefined)
  for (const patch of [{files:['x']},{packetDigest:'c'.repeat(64)},{issue:second.issue}])
    assert.equal(ownPickup({...page,claims:[{...claim,...patch}]},first,saved,now),undefined)
  const line = formatRequest(saved)
  assert.deepEqual(operationFor(57,readRequest(line)),op)
  assert(!line.includes(saved.secret))
  for (const wrong of [line+'\n',' '+line,line+' please','> '+line,line.replace('v1','v2'),undefined])
    assert.equal(readRequest(wrong),undefined)
  const back = {issue:7,op,work:{pr:701,head:base}}
  assert.deepEqual(readReturn(formatReturn(back)),back)
  assert.deepEqual(readReturn(formatReturn({issue:7,op})),{issue:7,op})
  assert.equal(readReturn(formatReturn(back)+' '),undefined)
})

test('two fresh checkouts ask for one ticket at once: one starts, the other cannot, other work proceeds', async t => {
  const w = setup(t)
  const a = w.checkout('a',first.issue), b = w.checkout('b',first.issue,58), c = w.checkout('c',second.issue,59)
  for (const [donor,task] of [[a,first],[b,first],[c,second]]) w.branch(donor,task.issue)
  assert.match(a.run('next').text,new RegExp('Candidate #'+first.issue+', P1, queue position 1\\.'))
  const asked = await Promise.all([a.race('request',first.issue,'--post'),b.race('request',first.issue,'--post')])
  w.front(second)
  asked.push(c.run('request',second.issue,'--post'))
  w.front(first)
  for (const reply of asked) assert(reply.ok,reply.text)
  // A request alone starts nothing.
  for (const [donor,task] of [[a,first],[b,first],[c,second]])
    assert.match(donor.run(...begin(task.issue)).text,/No confirmed pickup/)
  const [one,two] = w.requests(first.issue), [three] = w.requests(second.issue)
  const decided = await Promise.all([one,two].map(id=>w.deskRace({},'take',id)))
  decided.push(w.desk('take',three))
  for (const reply of decided) assert(reply.ok,reply.text)
  assert.deepEqual(decided.slice(0,2).map(row=>row.value.result).sort(),['blocked','confirmed'])
  assert.equal(decided[2].value.result,'confirmed')
  w.publish()
  const started = await Promise.all([a.race(...begin(first.issue)),b.race(...begin(first.issue)),c.race(...begin(second.issue))])
  const winner = started[0].ok ? 0 : 1
  assert.equal(started.filter(row=>row.ok).length,2,started.map(row=>row.text).join('\n'))
  assert(started[2].ok)
  const comment = w.comments().find(row=>row.id===[one,two][decided[0].value.result==='confirmed' ? 0 : 1])
  assert.equal(comment.user.id,[57,58][winner])
  const loser = [a,b][1-winner]
  assert.match(started[1-winner].text,/Another pickup holds this ticket or file/)
  for (const args of [['verify',first.issue],['ready',first.issue],['request',first.issue,'--post']]) assert(!loser.run(...args).ok)
  // The losing request says so. The next independent ticket is still open.
  assert.match(loser.run('next').text,/did not win or has ended[^]*\nNext: .* return 10238 --post$/m)
  assert(loser.run('return',first.issue,'--post').ok)
  assert.match(loser.run('next').text,new RegExp('#'+third.issue+','))
})

test('one donor with two checkouts of the same ticket still gets a single writer', t => {
  const w = setup(t), a = w.checkout('a',first.issue), b = w.checkout('b',first.issue)
  for (const donor of [a,b]) { w.branch(donor,first.issue); assert(donor.run('request',first.issue,'--post').ok) }
  const results = w.requests(first.issue).map(id=>w.desk('take',id).value.result)
  assert.deepEqual(results,['confirmed','blocked'])
  w.publish()
  assert.equal([a,b].filter(donor=>donor.run(...begin(first.issue)).ok).length,1)
})

test('internal work on one shared file wins or loses at the same desk', t => {
  const w = setup(t), a = w.checkout('a',first.issue)
  w.branch(a,first.issue)
  const internal = openDesk(w.location)
  const task = {action:'acquire',repoId:w.location.repoId,workKey:'10999',holder:'maintainer',op:'internal-1',
    scopes:[first.files[0],'components/other/file.ts'],base:w.page.base,packetDigest:'d'.repeat(64),expectedGeneration:'0',ttlMs:hour}
  assert(a.run('request',first.issue,'--post').ok)
  const held = internal.reserve(task)
  assert.equal(typeof held,'object')
  const [id] = w.requests(first.issue)
  assert.equal(w.desk('take',id).value.result,'lost')
  // Published, the same hold also steers the next donor to other work.
  assert(w.desk('watch','internal-1').ok)
  w.publish()
  assert.deepEqual(w.page.claims.map(row=>row.issue),[10999])
  assert(!JSON.stringify(w.page.claims).match(/internal-1|maintainer/))
  assert.match(w.checkout('fresh',first.issue).run('next').text,new RegExp('#'+second.issue+','))
  assert.match(a.run(...begin(first.issue)).text,/Another pickup holds/)
  // The other way round: a confirmed donor keeps internal work out.
  const b = w.checkout('b',second.issue,58)
  assert(b.run('request',second.issue,'--post').ok)
  assert.equal(w.desk('take',w.requests(second.issue)[0]).value.result,'confirmed')
  assert.equal(internal.reserve({...task,op:'internal-2',workKey:'10998',scopes:second.files}),'lost')
})

test('a lost comment or desk reply is found again and never repeated', t => {
  const w = setup(t), a = w.checkout('a',first.issue)
  w.branch(a,first.issue)
  assert.match(a.run('request',first.issue).text,/Nothing posted/)
  assert.equal(w.comments().length,0)
  a.env.LOST = 'yes'
  assert.match(a.run('request',first.issue,'--post').text,/unconfirmed/)
  delete a.env.LOST
  assert.match(a.run('request',first.issue,'--post').text,/Comment is on the ticket/)
  a.env.HIDDEN = 'yes'
  const unseen = a.run('request',first.issue,'--post').text
  assert.match(unseen,/never posted twice/)
  assert.doesNotMatch(unseen,/is on its ticket/)
  assert.match(a.run('next').text,/is not on its ticket\. .*post this line by hand: Donate pickup request v1/)
  delete a.env.HIDDEN
  assert.equal(w.comments().length,1)
  const [id] = w.requests(first.issue)
  const answer = w.desk('take',id)
  assert.equal(answer.value.result,'confirmed')
  assert.deepEqual(w.desk('take',id).value,answer.value)
  assert.equal(openDesk(w.location).lookup(answer.value.op).status,'acknowledged')
  w.publish()
  assert(a.run(...begin(first.issue)).ok)
  assert.match(a.run(...begin(first.issue)).text,/existing permission/)
})

test('the lead refuses an edited, copied, moved or changed request and a held ticket', t => {
  const w = setup(t), a = w.checkout('a',first.issue)
  assert(a.run('request',first.issue,'--post').ok)
  const [row] = w.comments(), file = join(w.home,'remote/lines',row.id+'.json')
  const tries = [
    [{updated_at:'2030-01-01T00:00:00Z'},/Cannot confirm/], [{user:{id:57,type:'Bot'}},/Cannot confirm/],
    [{issue_url:row.issue_url.replace(first.issue,second.issue)},/Not a pickup request/],
    [{body:row.body+' thanks'},/Not a pickup request/],
    [{body:row.body.replace(/scope \w{64}/,'scope '+'e'.repeat(64))},/scope differs/],
    [{body:row.body.replace(/base \w{40}/,'base '+'e'.repeat(40))},/V1 moved/],
  ]
  for (const [patch,reason] of tries) {
    w.write(file,JSON.stringify({...row,...patch}))
    assert.match(w.desk('take',row.id).text,reason)
  }
  w.write(file,JSON.stringify(row))
  w.set({holds:[String(first.issue)]})
  assert.match(w.desk('take',row.id).text,/Waiting in the Build Queue/)
  w.set({holds:[],mode:'planning'})
  assert.match(w.desk('take',row.id).text,/Waiting in the Build Queue/)
  assert.deepEqual(w.desk('claims').value,[])
  // Another account that copies the line gets a pickup that the first checkout cannot use.
  w.set({mode:'pickup'})
  w.write(file,JSON.stringify({...row,user:{id:58,type:'User'}}))
  assert.equal(w.desk('take',row.id).value.result,'confirmed')
  w.publish()
  w.branch(a,first.issue)
  assert.match(a.run(...begin(first.issue)).text,/Another pickup holds/)
})

test('expiry stops the donor but frees nothing until a verified return, then the ticket can be picked up again', t => {
  const w = setup(t), a = w.checkout('a',first.issue), b = w.checkout('b',first.issue,58)
  for (const donor of [a,b]) w.branch(donor,first.issue)
  assert(a.run('request',first.issue,'--post').ok)
  const {op} = w.desk('take',w.requests(first.issue)[0],1).value
  w.publish()
  assert(a.run(...begin(first.issue)).ok)
  assert(a.run('verify',first.issue).ok)
  const later = {SHIFT:String(2*hour)}
  for (const donor of [a,b]) Object.assign(donor.env,later)
  w.publish(later)
  assert.match(a.run('verify',first.issue).text,/Do not start|Stop/)
  assert.match(b.run('request',first.issue,'--post').text,/Someone works on it/)
  // Even an unpublished queue cannot hand over the files. The desk itself refuses.
  w.set({claims:[]})
  assert(b.run('request',first.issue,'--post').ok)
  const rival = w.comments().find(row=>row.user.id===58 && row.body.startsWith('Donate pickup')).id
  assert.equal(w.deskAt(later,'take',rival).value.result,'blocked')
  assert.match(w.deskAt(later,'release',op,'--stopped','--checked').text,/No verified return/)
  // The donor ends the session, returns a clean checkout and can never start again on it.
  assert.match(a.run('return',first.issue,'--post').text,/stop first/)
  assert(a.run('stop').ok)
  w.write(join(a.cwd,'note'),'unsaved')
  assert.match(a.run('return',first.issue,'--post').text,/Unsaved/)
  a.git('clean','-fdq')
  assert(a.run('return',first.issue,'--post').ok)
  const back = w.comments().find(row=>row.body.startsWith('Donate return')).id
  assert.deepEqual(w.deskAt(later,'handback',back).value,{op,recorded:false})
  assert.match(w.deskAt(later,'release',op,'--stopped').text,/First confirm/)
  assert.equal(w.deskAt(later,'take',rival).value.result,'blocked')
  assert.equal(w.deskAt(later,'release',op,'--stopped','--checked').value.released,true)
  assert.equal(w.deskAt(later,'release',op,'--stopped','--checked').value.released,true)
  // The earlier refusal was not a decision, so the waiting request can win the next generation.
  assert.deepEqual(w.deskAt(later,'take',rival).value.generation,'2')
  w.publish(later)
  assert(b.run(...begin(first.issue)).ok)
  assert(!a.run(...begin(first.issue)).ok)
  assert.equal(w.deskAt(later,'take',w.requests(first.issue)[0]).value.result,'ended')
})

test('a returned draft keeps its files until the PR closes, and the file list is checked', t => {
  const w = setup(t), a = w.checkout('a',first.issue)
  w.branch(a,first.issue)
  assert(a.run('request',first.issue,'--post').ok)
  const {op} = w.desk('take',w.requests(first.issue)[0]).value
  w.publish()
  assert(a.run(...begin(first.issue)).ok)
  w.write(join(a.cwd,first.files[0]),'// fixture\n')
  a.git('add','.')
  a.git('commit','-m','fixture')
  assert(a.run('ready',first.issue).ok)
  assert(a.run('stop').ok)
  assert.match(a.run('return',first.issue,'--post').text,/Commits without a PR/)
  const published = {ISSUE:String(first.issue),PUBLISHED:a.git('rev-parse','HEAD'),FILES:JSON.stringify(first.files)}
  Object.assign(a.env,published)
  a.git('commit','--allow-empty','-m','not pushed')
  assert.match(a.run('return',first.issue,701,'--post').text,/differs from the PR/)
  a.git('reset','--quiet','--hard','HEAD~1')
  a.env.FILES = '["V1.md"]'
  assert.match(a.run('return',first.issue,701,'--post').text,/must change exactly components\/group-tickets/)
  a.env.FILES = published.FILES
  assert(a.run('return',first.issue,701,'--post').ok)
  const back = w.comments().find(row=>row.body.startsWith('Donate return')).id
  assert.match(w.deskAt({...published,FILES:'["V1.md"]'},'handback',back).text,/exactly the assigned files/)
  assert.match(w.deskAt({...published,PUBLISHED:'f'.repeat(40)},'handback',back).text,/another head/)
  assert.deepEqual(w.deskAt(published,'handback',back).value,{op,recorded:true})
  w.publish()
  assert.equal(w.page.claims.length,1)
  assert.notEqual(w.page.claims[0].op,op)
  assert.match(w.deskAt(published,'release',op,'--stopped','--checked').text,/still open/)
  assert.equal(w.deskAt({...published,PR_STATE:'closed'},'release',op,'--stopped','--checked').value.released,true)
  w.publish()
  assert.deepEqual(w.page.claims,[])
})

test('the author of an open draft can ask again to answer a review, and nobody else can take it', t => {
  const w = setup(t), a = w.checkout('a',first.issue), b = w.checkout('b',first.issue,58)
  for (const donor of [a,b]) w.branch(donor,first.issue)
  assert(a.run('request',first.issue,'--post').ok)
  const {op} = w.desk('take',w.requests(first.issue)[0]).value
  w.write(join(a.cwd,first.files[0]),'// fixture\n')
  a.git('add','.')
  a.git('commit','-m','fixture')
  const published = {ISSUE:String(first.issue),PUBLISHED:a.git('rev-parse','HEAD'),FILES:JSON.stringify(first.files)}
  for (const donor of [a,b]) Object.assign(donor.env,published)
  assert(a.run('return',first.issue,701,'--post').ok)
  const back = w.comments().find(row=>row.body.startsWith('Donate return')).id
  assert(w.deskAt(published,'handback',back).ok)
  assert.equal(w.deskAt(published,'release',op,'--stopped','--checked','--revise').value.released,true)
  w.publish()
  assert.match(b.run('request',first.issue,'--post').text,/overlapping/)
  const revise = ['revise',first.issue,701,'--spare-only']
  assert.match(a.run(...revise).text,/No confirmed pickup/)
  assert(a.run('request',first.issue,701,'--post').ok)
  const again = w.requests(first.issue).at(-1)
  assert.equal(w.deskAt(published,'take',again).value.generation,'2')
  w.publish()
  assert(a.run(...revise).ok)
  // The same line from someone who does not own the PR is refused.
  const other = b.run('request',first.issue,701,'--post')
  assert(!other.ok,other.text)
})

const commit = (w,donor,text='// fixture\n') => {
  w.write(join(donor.cwd,first.files[0]),text)
  donor.git('add','.')
  donor.git('commit','-m','fixture')
  return Object.assign(donor.env,{ISSUE:String(first.issue),PUBLISHED:donor.git('rev-parse','HEAD'),FILES:JSON.stringify(first.files)})
}
const given = w => w.comments().filter(row=>row.body.startsWith('Donate return')).sort((x,y)=>x.id-y.id).at(-1).id
function hold(w,donor) {
  w.branch(donor,first.issue)
  assert(donor.run('request',first.issue,'--post').ok)
  const {op} = w.desk('take',w.requests(first.issue).at(-1)).value
  w.publish()
  return op
}

test('a new V1 commit ends the pickup with a clear way out', t => {
  const w = setup(t), a = w.checkout('a',first.issue), op = hold(w,a)
  assert(a.run(...begin(first.issue)).ok && a.run('stop').ok)
  w.write(join(w.seed,'landed'),'x')
  const git = (...args) => execFileSync('git',args,{cwd:w.seed,env:w.common,encoding:'utf8',stdio:'pipe'}).trim()
  git('add','.')
  git('commit','-m','landed')
  const next = git('rev-parse','HEAD')
  w.common.BASE = a.env.BASE = next
  w.set({base:next})
  a.git('pull','--quiet',w.seed,'v1')
  assert.match(a.run(...begin(first.issue)).text,/earlier V1 commit/)
  assert(a.run('return',first.issue,'--post').ok)
  assert(w.desk('handback',given(w)).ok && w.desk('release',op,'--stopped','--checked').value.released)
  w.publish()
  hold(w,a)
  assert(a.run(...begin(first.issue)).ok)
})

test('a corrected return follows the PR, and an open PR cannot hide behind a return without work', t => {
  const w = setup(t), a = w.checkout('a',first.issue), op = hold(w,a)
  const old = {...commit(w,a)}
  assert(a.run('return',first.issue,701,'--post').ok)
  const before = given(w)
  assert(w.deskAt(old,'handback',before).ok)
  const now = {...commit(w,a,'// later\n')}, closed = {...now,PR_STATE:'closed'}
  assert.match(w.deskAt(closed,'release',op,'--stopped','--checked').text,/changed after the return/)
  assert(a.run('return',first.issue,701,'--post').ok)
  assert.equal(w.deskAt(now,'handback',given(w)).value.recorded,true)
  assert.match(w.deskAt({...old},'handback',before).text,/newer return/)
  a.git('switch','--detach',w.page.base)
  assert(a.run('return',first.issue).ok)
  assert.equal(w.deskAt(closed,'release',op,'--stopped','--checked').value.released,true)

  const v = setup(t), b = v.checkout('b',first.issue), kept = hold(v,b), open = {...commit(v,b)}
  b.git('switch','--detach',v.page.base)
  assert.match(b.run('return',first.issue,'--post').text,/PR is still open/)
  delete b.env.PUBLISHED
  assert(b.run('return',first.issue,'--post').ok)
  assert.match(v.deskAt(open,'handback',given(v)).text,/open PR/)
  assert(v.desk('handback',given(v)).ok)
  assert.match(v.deskAt(open,'release',kept,'--stopped','--checked').text,/open PR/)
})

test('a saved request without a decision is checked again, and half a file stops nobody', t => {
  const w = setup(t), a = w.checkout('a',first.issue), b = w.checkout('b',first.issue,58)
  for (const donor of [a,b]) assert(donor.run('request',first.issue,'--post').ok)
  const mine = id => w.comments().find(row=>row.user.id===id).id
  const {op} = w.desk('take',mine(57),1).value
  const later = {SHIFT:String(2*hour)}
  assert.equal(w.deskAt(later,'take',mine(58)).value.result,'blocked')
  a.env.SHIFT = later.SHIFT
  assert(a.run('return',first.issue,'--post').ok)
  assert(w.deskAt(later,'handback',given(w)).ok && w.deskAt(later,'release',op,'--stopped','--checked').value.released)
  w.set({holds:[String(first.issue)]})
  assert.match(w.deskAt(later,'take',mine(58)).text,/Held in the queue/)
  w.set({holds:[]})
  assert.match(w.deskAt({...later,OWNER:'99'},'take',mine(58)).text,/assigned/)
  w.write(join(w.lead,'interrupted.tmp'),'')
  // A process died after saving this request, before the desk saw it. Then someone else has the ticket in between.
  const {body} = w.comments().find(row=>row.id===mine(58)), stale = operationFor(58,readRequest(body))
  w.write(join(w.lead,stale+'.pickup.json'),JSON.stringify({op:stale,account:58,task:{workKey:String(first.issue),expectedGeneration:'1'}}))
  const c = w.checkout('c',first.issue,59)
  c.env.SHIFT = later.SHIFT
  assert(c.run('request',first.issue,'--post').ok)
  const between = w.deskAt(later,'take',mine(59)).value
  assert.equal(between.generation,'2')
  assert(c.run('return',first.issue,'--post').ok)
  const back = w.comments().find(row=>row.user.id===59 && row.body.startsWith('Donate return')).id
  assert(w.deskAt(later,'handback',back).ok && w.deskAt(later,'release',between.op,'--stopped','--checked').value.released)
  const {result,generation} = w.deskAt(later,'take',mine(58)).value
  assert.deepEqual([result,generation],['confirmed','3'])
  assert.equal(w.deskAt(later,'take',mine(58)).value.generation,'3')
  assert(w.deskAt(later,'claims').ok)
})

test('two commands in one checkout keep one request, and a return must reach the ticket first', async t => {
  const w = setup(t), a = w.checkout('a',first.issue)
  for (let i=0; i<3; i++) await Promise.all([a.race('request',first.issue,'--post'),a.race('request',first.issue,'--post')])
  assert.equal(w.comments().length,1)
  assert.match(a.run('request',second.issue,'--post').text,/already has a pickup/)
  assert(a.run('return',first.issue).ok)
  assert.match(a.run('request',second.issue,'--post').text,/Post it first/)
  assert(a.run('return',first.issue,'--post').ok)
  a.env.ISSUE = String(second.issue)
  assert.match(a.run('request',second.issue,'--post').text,/#10238 comes before #10153 now\. Nothing posted/)
  w.front(second)
  assert(a.run('request',second.issue,'--post').ok)
})

test('the queue shows every reason, takes in a new ticket and returns a released one to its place', t => {
  const w = setup(t), a = w.checkout('a',first.issue), b = w.checkout('b',second.issue,58), c = w.checkout('c',third.issue,59)
  w.set({holds:[String(third.issue)]})
  w.page.donations[third.issue].holds = ['owner · operator']
  w.set()
  const op = hold(w,a), list = b.run('list').text
  assert.match(list,/1\. P1 #10238 .*\n\s+Waits: Someone works on it, or its return waits/)
  assert.match(list,/3\. P1 #10376 .*\n\s+Waits: owner · operator/)
  assert.match(b.run('next').text,/#10153,/)
  // Added to the queue at the top, with no change to code or a saved list.
  const fresh = {issue:10999,title:'Queued a minute ago',caller:'One new example',files:['components/group-goals/examples/new.md'],needs:[]}
  const order = ['10999',...w.page.order]
  w.set({order,priorities:Object.fromEntries(order.map(key=>[key,1])),donations:{...w.page.donations,...Object.fromEntries([entry(fresh)])}})
  for (const donor of [a,b,c]) donor.env.OFFERS = w.common.OFFERS = JSON.stringify([fresh,...tasks].map(task=>[task.issue,task.title]))
  assert.match(b.run('next').text,/#10999, P1, queue position 1\./)
  w.page.donations[10999].holds = ['waiting · review']
  w.set()
  assert(a.run('return',first.issue,'--post').ok)
  assert(w.desk('handback',given(w)).ok && w.desk('release',op,'--stopped','--checked').value.released)
  w.publish()
  assert.match(b.run('next').text,/#10238,/)
  // Mixed work names the owner's step. A hold label stops a ticket before the next queue update.
  w.page.donations[10238].ownerAction = 'Decide on the release'
  w.set()
  assert.match(b.run('next').text,/Left for the owner: Decide on the release/)
  b.env.LABELS = '["donate:open","priority:1","agent:blocked"]'
  assert.match(b.run('next').text,/No queued ticket can start now\. .*On GitHub, #10238 has the label agent:blocked/)
  // check gives the same answer as request, also when only the queue holds the ticket.
  delete b.env.LABELS
  b.env.ISSUE = String(first.issue)
  assert(b.run('check',first.issue).ok)
  w.page.donations[10238].holds = ['owner · operator']
  w.set()
  assert.match(b.run('check',first.issue).text,/owner · operator/)
})

test('tickets that must follow each other are not both confirmed, and only the donor can return a pickup', t => {
  const w = setup(t), a = w.checkout('a',first.issue), b = w.checkout('b',second.issue,58)
  w.set({conflicts:[[String(first.issue),String(second.issue)]]})
  for (const [donor,task] of [[b,second],[a,first]]) { w.front(task); assert(donor.run('request',task.issue,'--post').ok) }
  const {op} = w.desk('take',w.requests(first.issue)[0]).value
  // Not published yet. The desk already knows.
  assert.match(w.desk('take',w.requests(second.issue)[0]).text,/Must follow #10238/)
  const row = w.comments().find(row=>row.user.id===57), id = 99999
  w.publish()
  w.write(join(w.home,'remote/lines',id+'.json'),JSON.stringify({...row,id,user:{id:58,type:'User'},body:formatReturn({issue:first.issue,op})}))
  assert.match(w.desk('handback',id).text,/Not this donor/)
  // The owner of this pickup cannot return somebody else's PR either.
  const c = w.checkout('c',third.issue,59), head = 'f'.repeat(40)
  assert(c.run('request',third.issue,'--post').ok)
  const own = w.desk('take',w.requests(third.issue)[0]).value.op
  w.write(join(w.home,'remote/lines',id+'.json'),JSON.stringify({...row,id,user:{id:59,type:'User'},
    issue_url:row.issue_url.replace(String(first.issue),String(third.issue)),body:formatReturn({issue:third.issue,op:own,work:{pr:701,head}})}))
  assert.match(w.deskAt({ISSUE:String(third.issue),PUBLISHED:head,FILES:JSON.stringify(third.files)},'handback',id).text,/not the donor’s PR/)
})

test('next tells a new contributor one reason and one next step in every case', t => {
  const w = setup(t), a = w.checkout('a',first.issue), b = w.checkout('b',second.issue,58)
  const says = (donor,ok,text) => { const got = donor.run('next'); assert.equal(got.ok,ok,got.text); assert.equal(got.text.trim(),text) }
  says(a,true,['Candidate #10238, P1, queue position 1. It is not yours yet. No assignment needed.',
    'https://github.com/aiur-team/aiur/issues/10238 ',first.title+' ','Result: '+first.caller+' ','Files: '+first.files[0],
    'Next: node components/donate/donate.mjs check 10238'].join('\n'))
  w.set({mode:'planning'})
  says(a,true,'Shared pickup is pending. The queue has work, but you cannot claim it yet. See https://github.com/aiur-team/aiur/issues/10456.')
  w.set({mode:'pickup'})
  hold(w,a)
  for (const task of [second,third]) w.page.donations[task.issue].holds = ['waiting · review']
  w.set()
  says(b,true,'No available Donate task. Every ticket that could start now is taken: #10238. Do not start work. Next: wait for a return, then run next again.')
  w.set({claims:[],holds:w.page.order})
  says(b,true,'No available Donate task. No queued ticket can start now. Do not start work. Next: run list to see why each other one waits.')
  b.env.BASE = 'f'.repeat(40)
  says(b,false,'Donate stopped. This checkout is not the current V1. Next: make a fresh V1 clone beside this one, for example for a second ticket, and keep this one, then run next again.')
  delete b.env.BASE
  b.env.BASE = w.common.BASE
  w.set({base:'e'.repeat(40)})
  says(b,false,'Donate stopped. The queue does not cover the newest V1 commit yet. Your checkout is fine. Next: wait for the queue update, then run next again.')
  w.set({base:w.common.BASE,order:undefined})
  says(b,false,'Donate stopped. A check failed, so no ticket is offered. Incomplete or changed Build Queue. Refresh the published order. Next: resolve this, then run next again.')
})

test('one account holds one ticket at work and at most three in all, and others still get a turn', t => {
  const more = [1,2].map(n=>({issue:11000+n,title:'More '+n,caller:'One result',files:['components/group-goals/examples/more-'+n+'.md'],needs:[]}))
  const w = setup(t,[...tasks,...more]), ops = []
  const ask = (name,task,account=57) => {
    const donor = w.checkout(name,task.issue,account)
    w.front(task)
    assert(donor.run('request',task.issue,'--post').ok)
    return {donor,id:w.requests(task.issue).at(-1)}
  }
  const queue = [first,second,third,more[0]]
  for (const [i,task] of queue.entries()) {
    const {donor,id} = ask('d'+i,task)
    if (i===3) {
      assert.match(w.desk('take',id).text,/3 returned tickets that wait for a check/)
      // Another person is not affected, and room appears only through a checked return.
      assert.equal(w.desk('take',ask('other',more[1],58).id).value.result,'confirmed')
      assert.equal(w.desk('release',ops[0],'--stopped','--checked').value.released,true)
      assert.equal(w.desk('take',id).value.result,'confirmed')
      // Expiry makes no room either.
      assert.match(w.deskAt({SHIFT:String(100*hour)},'take',ask('late',first).id).text,/has not returned #11001/)
      return
    }
    ops.push(w.desk('take',id).value.op)
    if (i===0) {
      const early = ask('early',second)
      assert.match(w.desk('take',early.id).text,/has not returned #10238/)
    }
    assert(donor.run('return',task.issue,'--post').ok)
    const back = w.desk('handback',given(w))
    assert(back.ok,back.text)
  }
})

test('three waiting returns do not stop an author from answering a review', t => {
  const extra = {issue:11001,title:'More',caller:'One result',files:['components/group-goals/examples/more.md'],needs:[]}
  const w = setup(t,[...tasks,extra])
  for (const task of tasks) {
    const donor = w.checkout('d'+task.issue,task.issue)
    w.front(task)
    assert(donor.run('request',task.issue,'--post').ok)
    assert.equal(w.desk('take',w.requests(task.issue)[0]).value.result,'confirmed')
    assert(donor.run('return',task.issue,'--post').ok && w.desk('handback',given(w)).ok)
  }
  const author = w.checkout('author',extra.issue), pr = {ISSUE:'11001',PUBLISHED:w.page.base,FILES:JSON.stringify(extra.files)}
  Object.assign(author.env,pr)
  assert(author.run('request',extra.issue,701,'--post').ok)
  assert.equal(w.deskAt(pr,'take',w.requests(extra.issue)[0]).value.result,'confirmed')
})

test('simultaneous decisions: serialized tickets and one account each get a single confirmation', async t => {
  for (let i=0; i<4; i++) {
    const w = setup(t), a = w.checkout('a',first.issue), b = w.checkout('b',second.issue,58), c = w.checkout('c',third.issue)
    w.set({conflicts:[[String(first.issue),String(second.issue)]]})
    for (const [donor,task] of [[c,third],[b,second],[a,first]]) { w.front(task); assert(donor.run('request',task.issue,'--post').ok) }
    const id = task => w.requests(task.issue)[0]
    // The first and second must follow each other. The first and third belong to one account.
    const got = await Promise.all([first,second,third].map(task=>w.deskRace({},'take',id(task))))
    const won = got.map(row=>row.value?.result==='confirmed')
    assert.deepEqual(won,[true,false,false],got.map(row=>row.text).join())
    for (const row of got.slice(1)) assert.match(row.text,/Must follow|has not returned|refresh queue/)
  }
  // A process that dies while it decides leaves nothing that blocks the next one.
  const w = setup(t)
  const held = spawnSync(process.execPath,['-e',"const {DatabaseSync}=require('node:sqlite');new DatabaseSync(process.argv[1]).exec('BEGIN EXCLUSIVE');process.kill(process.pid,'SIGKILL')",join(w.lead,'lead.lock')])
  assert.equal(held.signal,'SIGKILL')
  const a = w.checkout('a',first.issue)
  assert(a.run('request',first.issue,'--post').ok)
  assert.equal(w.desk('take',w.requests(first.issue)[0]).value.result,'confirmed')
})

test('a return fits only its own ticket and its exact files, also for two tickets of one person', t => {
  const wide = {...second,files:[second.files[0],'components/group-testing/examples/coverage.test.mts']}
  const w = setup(t,[first,wide,third]), ops = {}
  for (const task of [first,wide]) {
    const donor = w.checkout('d'+task.issue,task.issue)
    w.front(task)
    assert(donor.run('request',task.issue,'--post').ok)
    ops[task.issue] = w.desk('take',w.requests(task.issue)[0]).value.op
    if (task===first) assert(donor.run('return',task.issue,'--post').ok && w.desk('handback',given(w)).ok)
  }
  const row = w.comments()[0]
  const say = (id,on,back) => w.write(join(w.home,'remote/lines',id+'.json'),JSON.stringify({...row,id,
    issue_url:row.issue_url.replace(/\d+$/,String(on)),body:formatReturn(back)}))
  // No work for the second pickup, told on the first ticket.
  say(90001,first.issue,{issue:first.issue,op:ops[wide.issue]})
  assert.match(w.desk('handback',90001).text,/belongs to another ticket/)
  const head = 'f'.repeat(40), env = files => ({ISSUE:String(wide.issue),PUBLISHED:head,FILES:JSON.stringify(files)})
  say(90002,wide.issue,{issue:wide.issue,op:ops[wide.issue],work:{pr:701,head}})
  for (const files of [[wide.files[0]],[wide.files[0],wide.files[0]],[...wide.files,'components/x/y.md']])
    assert.match(w.deskAt(env(files),'handback',90002).text,/exactly the assigned files/)
  assert.equal(w.deskAt(env(wide.files),'handback',90002).value.recorded,true)
})

test('a task that changes during a check needs a new look, and an unanswered request says so everywhere', t => {
  const w = setup(t), a = w.checkout('a',first.issue)
  w.branch(a,first.issue)
  assert(a.run('request',first.issue,'--post').ok)
  for (const args of [['next'],begin(first.issue),['request',first.issue,'--post']])
    assert.match(a.run(...args).text,/Your request for #10238 of \d{4}-\d\d-\d\d \d\d:\d\d UTC is on its ticket and has no answer yet\. Do not edit, and do not post again\./)
  assert.equal(w.comments().length,1)
  w.desk('take',w.requests(first.issue)[0])
  w.publish()
  assert.match(a.run('next').text,/is confirmed for this checkout\.[^]*\nNext: .* start 10238 --spare-only < ~\/usage\.json$/m)
  const change = patch => w.write(join(w.home,'remote/later.json'),JSON.stringify({...w.page,donations:{...w.page.donations,
    10238:{...w.page.donations[10238],...patch}}}))
  a.env.SWAP = 'later.json'
  for (const patch of [{outcome:'Something else'},{files:['components/group-tickets/examples/other.md']}]) {
    change(patch)
    assert.match(a.run(...begin(first.issue)).text,/changed this task during the check/)
  }
  delete a.env.SWAP
  assert(a.run(...begin(first.issue)).ok)
})

test('one donor returns two real drafts from two fresh clones, and the first stays held', t => {
  const w = setup(t), drafts = []
  for (const task of [first,second]) {
    // The first clone with its branch stays as it is. Only the published queue links the two.
    const donor = w.checkout('clone-'+task.issue,task.issue), run = (...args) => { const got = donor.run(...args); assert(got.ok,got.text); return got.text }
    assert.match(run('next'),new RegExp('Candidate #'+task.issue+'[^]*Next: .* check '+task.issue))
    assert.match(run('check',task.issue),new RegExp('Next: .* request '+task.issue+' --post'))
    run('request',task.issue,'--post')
    assert.equal(w.desk('take',w.requests(task.issue)[0]).value.result,'confirmed')
    w.publish()
    donor.git('switch','-c','donate/'+task.issue)
    run(...begin(task.issue))
    w.write(join(donor.cwd,task.files[0]),'// result\n')
    run('verify',task.issue)
    donor.git('add','.')
    donor.git('commit','-m','result')
    run('ready',task.issue)
    drafts.push({number:701+drafts.length,issue:task.issue,head:donor.git('rev-parse','HEAD'),files:task.files})
    w.common.PULLS = donor.env.PULLS = JSON.stringify(drafts)
    run('stop')
    assert.match(run('return',task.issue,drafts.at(-1).number,'--post'),/\nNext: in a fresh V1 clone beside this one, .* run: node components\/donate\/donate\.mjs next$/m)
    assert.equal(w.desk('handback',given(w)).value.recorded,true)
    w.publish()
    assert.equal(donor.git('rev-parse','donate/'+task.issue),drafts.at(-1).head)
  }
  assert.deepEqual(w.page.claims.map(row=>row.issue).sort(),[first.issue,second.issue].sort())
  const last = w.checkout('clone-3',third.issue)
  last.env.PULLS = w.common.PULLS
  assert.match(last.run('next').text,/Candidate #10376/)
})

test('the printed commands alone lead through two tickets, and a used-up allowance stops the next one', t => {
  const w = setup(t), drafts = []
  // Simulated project and lead. The donor runs each printed line in a shell and adds only the edit, commit and draft.
  for (const [i,task] of [first,second].entries()) {
    const donor = w.checkout('clone-'+task.issue,task.issue)
    donor.env.GIVEN = String(i*12)
    let last = donor.run('next').text
    const go = expected => {
      const got = donor.follow(last)
      assert.match(got.line,expected)
      assert(got.ok,got.line+'\n'+got.text)
      last = got.text
    }
    go(/ check \d+$/)
    go(/ request \d+ --post < ~\/usage\.json$/)
    assert.match(last,/has no answer yet/)
    // Following the waiting text before the answer is refused and changes nothing.
    assert(!donor.follow(last).ok)
    assert.equal(w.desk('take',w.requests(task.issue)[0]).value.result,'confirmed')
    w.publish()
    go(/ start \d+ --spare-only < ~\/usage\.json$/)
    w.write(join(donor.cwd,task.files[0]),'// result\n')
    donor.git('add','.')
    donor.git('commit','-m','result')
    assert(donor.run('ready',task.issue).ok)
    drafts.push({number:701+i,issue:task.issue,head:donor.git('rev-parse','HEAD'),files:task.files})
    w.common.PULLS = donor.env.PULLS = JSON.stringify(drafts)
    assert(donor.run('stop').ok && donor.run('return',task.issue,701+i,'--post').ok)
    assert(w.desk('handback',given(w)).ok)
    w.publish()
  }
  // 30 of 30 points are given. Discovery is free, but no public request and no session can begin.
  const donor = w.checkout('clone-3',third.issue), before = w.comments().length
  Object.assign(donor.env,{GIVEN:'30',PULLS:w.common.PULLS})
  const check = donor.follow(donor.run('next').text)
  const stopped = donor.follow(check.text)
  assert.match(stopped.line,/ request 10376 --post/)
  assert(!stopped.ok)
  assert.match(stopped.text,/No spare allowance/)
  assert.equal(w.comments().length,before)
})

test('the printed revision and return commands work as they stand', t => {
  const w = setup(t), a = w.checkout('a',first.issue)
  w.branch(a,first.issue)
  const env = {...commit(w,a)}
  assert(a.run('request',first.issue,701).ok)
  w.set({mode:'planning'})
  const unseen = a.follow(a.run('next').text)
  assert.match(unseen.line,/ return 10238 701$/)
  assert.match(unseen.text,/never posted/)
  w.set({mode:'pickup'})
  assert(a.run('request',first.issue,701,'--post').ok)
  assert.equal(w.deskAt(env,'take',w.requests(first.issue)[0]).value.result,'confirmed')
  w.publish()
  const revise = a.follow(a.run('next').text)
  assert.match(revise.line,/ revise 10238 701 --spare-only < ~\/usage\.json$/)
  assert(revise.ok,revise.text)
  assert(a.run('stop').ok)
  w.set({claims:[{...w.page.claims[0],op:'a'.repeat(64)}]})
  const back = a.follow(a.run('next').text)
  assert.match(back.line,/ return 10238 701 --post$/)
  assert(back.ok,back.text)
})

test('each printed next command fits the state of the checkout', t => {
  const w = setup(t), a = w.checkout('a',first.issue), b = w.checkout('b',first.issue,58)
  const line = text => /^Next: (.+)$/m.exec(text)?.[1]
  hold(w,a)
  w.branch(b,first.issue)
  // Nothing of its own to return.
  const lost = b.run(...begin(first.issue)).text
  assert.match(line(lost),/ next$/)
  assert(b.follow(lost).ok)
  assert(a.run(...begin(first.issue)).ok)
  const open = a.follow(a.run('next').text)
  assert.match(open.line,/ verify 10238 < /)
  assert(open.ok,open.text)
  assert(a.run('stop').ok)
  w.write(join(a.cwd,first.files[0]),'// half\n')
  assert.match(a.run('next').text,/this checkout has work\..*After 15 minutes/)
  a.git('add','.')
  a.git('commit','-m','half')
  assert.match(a.run('next').text,/this checkout has work\./)
  a.git('branch','keep')
  a.git('reset','--quiet','--hard',w.page.base)
  assert(a.follow(a.run('next').text).ok)
  // The pickup is lost while a session runs: first stop, then return.
  w.set({claims:[{...w.page.claims[0],op:'a'.repeat(64)}]})
  const stop = a.follow(a.run('verify',first.issue).text)
  assert.match(stop.line,/ stop$/)
  const back = a.follow(a.run('next').text)
  assert.match(back.line,/ return 10238 --post$/)
  assert(back.ok,back.text)
  // A revision without a pickup asks with its PR number.
  const c = w.checkout('c',second.issue,57)
  w.branch(c,second.issue)
  w.write(join(c.cwd,second.files[0]),'// result\n')
  c.git('add','.')
  c.git('commit','-m','result')
  Object.assign(c.env,{PUBLISHED:c.git('rev-parse','HEAD'),FILES:JSON.stringify(second.files)})
  const ask = c.follow(c.run('revise',second.issue,701,'--spare-only').text)
  assert.match(ask.line,/ request 10153 701 --post < /)
  assert(ask.ok,ask.text)
})

test('a pickup held at the limit waits, and after the reset the same checkout resumes it', t => {
  const w = setup(t), a = w.checkout('a',first.issue)
  hold(w,a)
  assert(a.run(...begin(first.issue)).ok)
  a.env.GIVEN = '30'
  assert(!a.run('verify',first.issue).ok)
  assert(a.run('stop').ok)
  assert(!a.follow(a.run('next').text).ok)
  // A fresh clone of the same donor does not know the pickup. It only sees that the ticket is taken.
  assert.match(w.checkout('fresh',second.issue).run('next').text,/Candidate #10153/)
  // The window starts anew. Nothing was released or asked again in between.
  a.env.GIVEN = '0'
  const again = a.follow(a.run('next').text)
  assert.match(again.line,/ start 10238 /)
  assert(again.ok,again.text)
  assert.equal(w.comments().length,1)
})

test('a paused queue still shows a held pickup, and an unposted return is not called finished', t => {
  const w = setup(t), a = w.checkout('a',first.issue), b = w.checkout('b',second.issue,58)
  hold(w,a)
  w.set({mode:'planning'})
  assert.equal(b.run('next').text.trim(),'Shared pickup is pending. The queue has work, but you cannot claim it yet. See https://github.com/aiur-team/aiur/issues/10456.')
  const paused = a.run('next')
  assert(paused.ok)
  assert.match(paused.text,/^The queue is paused, and this checkout still has its request or pickup of #10238\.[^]*Shared pickup is pending\./)
  const start = a.run(...begin(first.issue)).text
  assert.match(start,/The queue is paused, and this checkout still has its request or pickup of #10238/)
  assert.doesNotMatch(start,/no answer yet/)
  // Printed only, then an uncertain reply: neither is finished.
  assert.doesNotMatch(a.run('return',first.issue).text,/checkout is finished/)
  assert.match(a.run('next').text,/Your return of #10238 is not on its ticket yet[^]*\nNext: .* return 10238 --post$/m)
  a.env.LOST = 'yes'
  assert.doesNotMatch(a.run('return',first.issue,'--post').text,/checkout is finished/)
  delete a.env.LOST
  const back = a.follow(paused.text)
  assert(back.ok,back.text)
  assert.match(back.text,/checkout is finished/)
  assert.equal(given(w),w.comments().filter(row=>row.body.startsWith('Donate return'))[0].id)
  assert.doesNotMatch(a.run('next').text,/#10238/)
  // A request that nobody saw ends without a public comment.
  w.set({mode:'pickup'})
  assert(b.run('request',second.issue).ok)
  w.set({mode:'planning'})
  const count = w.comments().length, quiet = b.follow(b.run('next').text)
  assert.match(quiet.line,/ return 10153$/)
  assert(quiet.ok,quiet.text)
  assert.equal(w.comments().length,count)
  // The lead can record it while the queue stays paused.
  assert(w.desk('handback',given(w)).ok)
})

test('known limits: a copied checkout and a second desk each allow two writers', t => {
  const w = setup(t), a = w.checkout('a',first.issue)
  w.branch(a,first.issue)
  assert(a.run('request',first.issue,'--post').ok)
  const [id] = w.requests(first.issue)
  assert.equal(w.desk('take',id).value.result,'confirmed')
  w.publish()
  // Limits that no code here removes. A copied record also copies the secret.
  const b = w.checkout('b2',first.issue)
  cpSync(join(a.cwd,'.git/aiur-donate-pickup.json'),join(b.cwd,'.git/aiur-donate-pickup.json'))
  w.branch(b,first.issue)
  assert(a.run(...begin(first.issue)).ok && b.run(...begin(first.issue)).ok)
  const second = createDesk(join(w.home,'second.sqlite'),'1241902373')
  const rival = {action:'acquire',repoId:second.repoId,workKey:String(first.issue),holder:'x',op:'x',scopes:first.files,
    base:w.page.base,packetDigest:'d'.repeat(64),expectedGeneration:'0',ttlMs:hour}
  assert.equal(typeof openDesk(second).reserve(rival),'object')
  assert.equal(openDesk(w.location).reserve({...rival,expectedGeneration:'1'}),'lost')
})

const claimed = w => w.desk('claims').value.map(row=>row.issue)
/** Post a saved line under another number or account, as GitHub would show it. */
const say = (w,id,account,body,issue=first.issue) => w.write(join(w.home,'remote/lines',id+'.json'),JSON.stringify({...w.comments()[0],id,
  user:{id:account,type:'User'},issue_url:'https://api.github.com/repos/aiur-team/aiur/issues/'+issue,body}))

test('a request returned before the decision reserves nothing, and its donor can ask anew', t => {
  const w = setup(t), a = w.checkout('a',first.issue)
  w.branch(a,first.issue)
  assert(a.run('request',first.issue,'--post').ok)
  // A new process, hours later, still shows one open request. Nothing is posted twice and no other ticket is offered.
  a.env.SHIFT = String(hour)
  for (let i=0; i<2; i++) assert.match(a.run('next').text,/has no answer yet/)
  assert.match(a.run('request',second.issue,'--post').text,/already has a pickup/)
  delete a.env.SHIFT
  assert.equal(w.comments().length,1)
  const [id] = w.requests(first.issue)
  // The reply to the return is lost. The same command finds it.
  a.env.LOST = 'yes'
  assert.match(a.run('return',first.issue,'--post').text,/unconfirmed/)
  delete a.env.LOST
  assert.match(a.run('return',first.issue,'--post').text,/Comment is on the ticket[^]*checkout is finished/)
  assert.equal(w.comments().length,2)
  for (let i=0; i<2; i++) assert.equal(w.desk('take',id).value.result,'withdrawn')
  assert.deepEqual(claimed(w),[])
  assert(!a.run(...begin(first.issue)).ok)
  assert(a.run('request',first.issue,'--post').ok)
  const fresh = w.requests(first.issue).find(row=>row!==id)
  assert.deepEqual([w.desk('take',fresh).value.result,w.desk('take',id).value.result],['confirmed','withdrawn'])
  w.publish()
  assert(a.run(...begin(first.issue)).ok)
})

test('a confirmation that came first keeps its files after the return, until the lead checks it', t => {
  const w = setup(t), a = w.checkout('a',first.issue)
  w.branch(a,first.issue)
  assert(a.run('request',first.issue,'--post').ok)
  const [id] = w.requests(first.issue), decision = w.desk('take',id).value
  assert.equal(decision.result,'confirmed')
  // The donor has not seen it. Later a new order and the return both leave the first answer as it is.
  w.front(second)
  assert(a.run('return',first.issue,'--post').ok)
  assert.deepEqual(w.desk('take',id).value,decision)
  w.publish()
  assert(!a.run(...begin(first.issue)).ok)
  assert.deepEqual(claimed(w),[first.issue])
  a.env.ISSUE = String(second.issue)
  assert(a.run('request',second.issue,'--post').ok)
  const [other] = w.requests(second.issue)
  assert.match(w.desk('take',other).text,/has not returned #10238/)
  assert(w.desk('handback',given(w)).ok)
  assert.equal(w.desk('take',other).value.result,'confirmed')
  assert.deepEqual(claimed(w).sort(),[second.issue,first.issue])
  assert.equal(w.desk('release',decision.op,'--stopped','--checked').value.released,true)
  assert.deepEqual(claimed(w),[second.issue])
})

test('a request that waited behind other work can win after its release, whoever had it', t => {
  const w = setup(t), a = w.checkout('a',first.issue), b = w.checkout('b',first.issue,58)
  for (const donor of [a,b]) { w.branch(donor,first.issue); assert(donor.run('request',first.issue,'--post').ok) }
  const theirs = w.comments().find(row=>row.user.id===58).id, [mine] = w.requests(first.issue).filter(id=>id!==theirs)
  const {op} = w.desk('take',mine).value
  assert.equal(w.desk('take',theirs).value.result,'blocked')
  // The same donor returns and asks again before the lead has released the files.
  assert(a.run('return',first.issue,'--post').ok && w.desk('handback',given(w)).ok)
  assert(a.run('request',first.issue,'--post').ok)
  const again = w.requests(first.issue).find(id=>id!==mine && id!==theirs)
  for (const id of [theirs,again]) assert.equal(w.desk('take',id,12).value.result,'blocked')
  assert.equal(w.desk('release',op,'--stopped','--checked').value.released,true)
  assert.equal(w.desk('take',again).value.result,'confirmed')
  w.publish()
  assert(a.run(...begin(first.issue)).ok)
  assert(!b.run(...begin(first.issue)).ok)
})

test('only the account that asked can withdraw, and an incomplete comment list decides nothing', t => {
  const w = setup(t), a = w.checkout('a',first.issue)
  assert(a.run('request',first.issue,'--post').ok)
  const [{id,body}] = w.comments(), op = operationFor(57,readRequest(body)), line = formatReturn({issue:first.issue,op})
  assert.match(w.deskAt({CROWDED:'yes'},'take',id).text,/Cannot read all comments/)
  say(w,90001,58,line)
  say(w,90002,57,'> '+line)
  say(w,90003,57,formatReturn({issue:first.issue,op:'a'.repeat(64)}))
  assert.equal(w.desk('take',id).value.result,'confirmed')
})

test('the lead confirms only the ticket that comes first at that moment', t => {
  const w = setup(t), a = w.checkout('a',first.issue), b = w.checkout('b',second.issue,58)
  assert(a.run('request',first.issue,'--post').ok)
  const [id] = w.requests(first.issue)
  assert.match(b.run('check',second.issue).text,/#10238 comes before #10153 now\. Nothing posted\.\nNext: .* next$/m)
  // An old page decides nothing.
  w.set({base:'e'.repeat(40)})
  assert.match(w.desk('take',id).text,/Incomplete or changed Build Queue/)
  w.set({base:w.common.BASE})
  w.front(second)
  for (let i=0; i<2; i++) assert.equal(w.desk('take',id).value.result,'refresh queue')
  assert.deepEqual(claimed(w),[])
  const told = a.run('next').text
  w.set({holds:w.page.order.filter(key=>key!==String(first.issue))})
  a.env.LABELS = '["donate:open","priority:1","agent:blocked"]'
  const stuck = a.run('next').text
  assert.match(stuck,/no ticket can start now\. It stays open/)
  delete a.env.LABELS
  w.set({holds:[]})
  assert.match(told,/Your request for #10238 has no answer, and #10153 comes first now\. Do not edit\.[^]*\nNext: .* return 10238 --post$/m)
  // A live hold on the other ticket makes room again. Nothing was decided, so the open request can still win.
  w.page.donations[second.issue].holds = ['waiting · review']
  w.set()
  assert.equal(w.desk('take',id).value.result,'confirmed')
  w.publish()
  // A later change of order takes nothing away from the confirmed writer.
  w.page.donations[second.issue].holds = []
  w.front(second)
  w.branch(a,first.issue)
  assert(a.run(...begin(first.issue)).ok)
  // A ticket without files has no donor and does not stop the next one.
  w.page.donations[second.issue].files = []
  w.front(second)
  b.env.ISSUE = String(third.issue)
  assert(b.run('request',third.issue,'--post').ok)
  assert.equal(w.desk('take',w.requests(third.issue)[0]).value.result,'confirmed')
})

test('a ticket waits while its partner has an open PR, and the PR’s author can still revise it', t => {
  const w = setup(t), a = w.checkout('a',first.issue), c = w.checkout('c',second.issue)
  assert(a.run('request',first.issue,'--post').ok)
  const [id] = w.requests(first.issue)
  // Released for a revision, so the desk holds nothing. Only GitHub still shows the partner's work.
  const pulls = JSON.stringify([{number:701,issue:second.issue,head:w.page.base,files:second.files}])
  w.common.PULLS = a.env.PULLS = c.env.PULLS = pulls
  w.set({conflicts:[[String(first.issue),String(second.issue)]]})
  const fresh = w.checkout('fresh',third.issue,58)
  assert.match(fresh.run('next').text,/Candidate #10376/)
  assert.equal(w.desk('take',id).value.result,'refresh queue')
  w.page.donations[third.issue].holds = ['waiting · review']
  w.set()
  assert.match(fresh.run('next').text,/On GitHub, #10238 must follow #10153, which has an open pull request\./)
  assert.match(fresh.run('check',first.issue).text,/No ticket can start now\. Nothing posted/)
  // The revision does not wait behind new work.
  w.page.donations[third.issue].holds = []
  w.front(third)
  assert(c.run('request',second.issue,701,'--post').ok)
  assert.equal(w.desk('take',w.requests(second.issue)[0]).value.result,'confirmed')
})

test('internal work and a donor take turns on one lock', async t => {
  const w = setup(t), a = w.checkout('a',first.issue)
  assert(a.run('request',first.issue,'--post').ok)
  const lead = openLead(w.lead,{get() { throw Error('unused') },head:() => w.page.base})
  let waiting
  const inside = await lead.exclusive(async () => {
    waiting = w.deskRace({},'take',w.requests(first.issue)[0])
    await delay(1500)
    assert.deepEqual(lead.claims(),[])
    w.front(second)
    return 'internal'
  })
  assert.equal(inside,'internal')
  // The donor's decision began only afterwards, so it used the new order.
  assert.equal((await waiting).value.result,'refresh queue')
})

test('a request that never reached its ticket closes here, without a public line or a claim', t => {
  const w = setup(t), a = w.checkout('a',first.issue)
  for (const flags of [[],['--post']]) {
    assert(a.run('request',first.issue).ok)
    w.front(second)
    assert.match(a.run('next').text,/only saved in this checkout, and #10153 comes first now\. Close it here[^]*\nNext: .* return 10238$/m)
    assert.match(a.run('check',first.issue).text,/comes before #10238 now/)
    w.front(first)
    const closed = a.run('return',first.issue,...flags)
    assert(closed.ok)
    assert.match(closed.text,/^Your request for #10238 was never posted, so it holds no file\./)
    assert.match(a.follow(closed.text).text,/Candidate #10238/)
  }
  assert.equal(w.comments().length,0)
})
