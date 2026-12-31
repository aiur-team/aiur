// One bounded host pass. The test harness can run this file again with exactly the same
// argument after a failure. Only the project stores and the local Git remote survive.
import assert from 'node:assert/strict'
import { existsSync,writeFileSync,readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { readProject,root,folder,file } from './project.mjs'

const {mode,game,views,main,H1,B,hasReport,c,p}=await readProject()
using d=c.desk(folder)
const journal=()=>d.get('admissions',[])
const active=(ref,revision)=>journal().find(a=>a.ref===ref && a.kind==='review' && a.head===revision)
const worker=a=>d.get('provider/'+a.attempt)
const donePath=join(root,'landing.json')
const record=(id,fields={})=>console.log(JSON.stringify({id,...fields}))

// A caller losing its own result never consumes the unrelated item's eligibility.
async function scanOthers() {
  for (const view of views) {
    const {ticket,review}=view
    if (ticket.ref===main.ticket.ref || !review?.ready || !view.enabled) continue
    const {ref,pull,round}=review.approved.target
    const earlier=active(ref,pull.head)
    if (earlier && (await c.reviewerStop(folder,earlier))?.confirmed) continue
    const s={...c.ready(pull.head,'eligible-'+ref,round),ref,pull}
    if (!earlier && mode==='sibling') {
      assert.deepEqual(await c.pass(folder,s,{drop:true}),{status:'pending'})
      process.exit(89)
    }
    const a=await c.pass(folder,s)
    assert.equal(a.status,earlier?'recovered':'accepted')
    if (earlier) assert.equal(a.receipt.attempt,earlier.attempt)
    if (!worker(a.receipt)) await c.profile(d,a.receipt)
    c.finish(d,a.receipt.attempt)
    assert((await c.reviewerStop(folder,a.receipt))?.confirmed)
    record('unrelated',{ref,priorReviews:journal().filter(row=>row.ref==='42').length})
  }
}

// Lost admission replies are recovered from Runner. A known provider record is observed
// again without asking the fake reviewer for another turn.
async function startReview(head,round) {
  let prior=active('42',head)
  if (!prior) {
    const first=await c.catchUp(folder,head,round)
    assert.deepEqual(first,{status:'pending'})
    process.exit(80)
  }
  // A recovered hook alone does not complete the mirror's own delivery.
  // Drain any pending sweep under this same head before accepting another head.
  if (mode!=='old-sweep') {
    const retry=await c.catchUp(folder,head,round)
    if (retry) {
      assert.equal(retry.status,'recovered')
      assert.equal(retry.receipt.attempt,prior.attempt)
    }
  }
  const repeat=c.ready(head,'retry-'+head,round)
  const seen=await c.pass(folder,repeat)
  assert.equal(seen.status,'recovered')
  assert.equal(seen.receipt.attempt,prior.attempt)
  assert.deepEqual(await c.pass(folder,repeat),seen)
  if (!worker(prior)) {
    await c.profile(d,seen.receipt)
    assert.equal(worker(prior)?.disposition,'Started')
    process.exit(79)
  }
  return prior
}

// The gate records a real test execution on a fresh clone. The provider and its stop are fakes.
async function initialReport() {
  assert.equal(game.head(),H1)
  const first=await startReview(H1,1)
  const offer=ready=>d.change('view/42',null,s=>{
    s.review.ready=ready
    s.ticket.evidence.prs[0].state=ready?'readyForReview':'checks'
  })
  offer(false)
  assert.deepEqual(await c.pass(folder,c.ready(H1,'checks')),{status:'held'})
  offer(true)
  assert.equal((await c.pass(folder,c.ready(H1,'available'))).receipt.attempt,first.attempt)
  const tested=game.readTests(H1)
  assert.deepEqual(tested.failed,[p.F1.id,p.F2.id])
  if (mode!=='no-stop' && worker(first).disposition==='Started') c.finish(d,first.attempt)
  const stop=await c.reviewerStop(folder,first)
  if (!stop?.confirmed) return record('held',{reason:'unconfirmed stop'})
  p.prepare(file)
  assert.equal(p.issue(file,p.F1),'draft')
  p.lock(file,s=>{s.mode='publish'})
  record('reviewed',{head:H1,failures:tested.failed})
}

// Recover the original publisher's own observations. Re-delivery is not an acknowledgement.
function observe() {
  return p.lock(file,s=>{
    const posts=s.posts.flatMap(({op,payload,comment,thread})=>{
      const link=s.linked.get(op)
      if (!link) return []
      assert.equal(link.comment,comment)
      assert.equal(link.thread,thread)
      const {id,revision}=payload.finding
      return [{id,revision,comment,thread,publication:'posted'}]
    })
    return {findings:s.report.findings,origin:s.report.origin,posts,complete:s.complete,manual:s.manual.size}
  })
}

function notice(observation,origin) {
  return d.change('view/42',null,state=>{
    const target=state.review.current.target
    assert.equal(target.notification,origin.notification)
    assert.equal(target.round,origin.number)
    assert.deepEqual(target.pull,origin.pull)
    const before=structuredClone(state.ticket.notifications)
    const signal=c.finding(state,observation)
    assert.deepEqual(state.ticket.notifications,before)
    const signalId=createHash('sha256').update(JSON.stringify([origin,observation])).digest('hex')
    return {...signal,signalId}
  })
}

async function publishAndDeliver() {
  const {origin,findings}=observe()
  assert.equal(origin.pull.head,H1)
  const order=mode==='reverse'?[...findings].reverse():findings
  for (const item of order) {
    // Each accepted publication kills the calling process. A replay must inspect it.
    const result=p.issue(file,item,{disconnect:true})
    assert.equal(result,'inspect')
  }
  if (mode==='no-page') p.lock(file,s=>{s.complete=false})
  for (const item of order) {
    if (c.outstanding(d).some(([f,status])=>f===item.revision && status==='consumed')) continue
    const recovered=p.recover(file,item)
    if (recovered==='unresolved') return record('held',{reason:'incomplete publication'})
    assert.equal(recovered.observed.publication,'posted')
    assert(['applied','recovered'].includes(recovered.repair))
    const signal=notice(recovered.observed,origin)
    const admitted=journal().some(a=>a.kind==='repair' && a.ref==='42')
    if (!admitted) {
      const result=await c.deliverRepair(folder,signal,{lose:'admission'})
      assert.equal(result.status,'accepted')
      process.exit(84)
    }
    const before=c.inbox(folder)
    const current=c.outstanding(d).find(([f])=>f===item.revision)
    const lose=mode==='no-send' && current?.[1]!=='unknown'
    // The fixture's fixed sweep ID is suitable only for one observation.
    const sweep=mode==='shared-sweep'?c.sweep(signal):{...signal,origin:'sweep'}
    const result=await c.deliverRepair(folder,sweep,lose?{lose:'reservation'}:{})
    if (result.status==='held' && mode==='shared-sweep') {
      assert.deepEqual(c.inbox(folder),before)
      return record('held',{reason:'same sweep ID for two findings'})
    }
    assert.equal(result.status,'recovered')
    if (lose) process.exit(85)
    const inbox=c.inbox(folder)
    if (inbox.length>before.length) process.exit(87)
    if (!inbox.some(([f])=>f===item.revision)) {
      assert(c.outstanding(d).some(([f,r])=>f===item.revision && r==='unknown'))
      return record('held',{reason:'unconfirmed delivery'})
    }
    assert.deepEqual(inbox,before)
    assert.equal(inbox.at(-1)[0],item.revision)
    c.receive(folder)
    const again=await c.deliverRepair(folder,signal)
    assert.deepEqual(again.receipt,result.receipt)
    assert.deepEqual(c.inbox(folder),before)
    return record('consumed',{idRead:item.id})
  }
  assert.deepEqual(c.outstanding(d),order.map(item=>[item.revision,'consumed']))
  assert.deepEqual(c.inbox(folder),order.map((f,i)=>[f.revision,i?'nextTurn':'wake','W1','session-W1']))
  assert.equal(journal().filter(row=>row.kind==='repair').length,1)
  return 'complete'
}

function previous() {
  return main.review.previous[0]?.handoff??main.reviewer?.handoff
}

async function observeChanges() {
  const first=active('42',H1)
  const stop=await c.reviewerStop(folder,first)
  if (!stop?.confirmed) return record('held',{reason:'unconfirmed stop'})
  const pub=observe()
  if (!pub.complete||pub.manual||pub.posts.length!==pub.findings.length)
    return record('held',{reason:'incomplete publication'})
  const published=main.ticket.publishedHead
  const remote=game.head()
  if (remote===H1) {
    assert.equal(published,H1)
    game.saveChange(2)
    process.exit(86)
  }
  const tested={...game.readTests(remote),posts:pub.posts}
  if (published!==remote) {
    const updated=structuredClone(main)
    const ready=c.changeHead(updated,remote,stop,previous(),tested)
    d.save('view/42',updated)
    if (tested.failed.length) {
      assert.equal(ready,null)
      assert.equal((await c.pass(folder,c.ready(remote,'partial',2))).status,'held')
      return record('partial',{head:remote,failed:tested.failed})
    }
    assert(ready)
    return record('found-new-head',{head:remote})
  }
  if (tested.failed.length) {
    assert.equal(tested.failed.length,1)
    assert.equal(journal().filter(a=>a.ref==='42').length,2)
    if (mode==='no-answer') return record('held',{reason:'one finding left'})
    game.loseReply()
    process.exit(88)
  }
  return await finalReview(remote,tested)
}

async function finalReview(head,result) {
  if (mode==='old-sweep') {
    // Control: an H1 event still waiting in the mirror is delivered before the H3 read.
    const stale=await c.catchUp(folder,H1,1)
    assert.equal(stale.status,'held')
    return record('held',{reason:'older sweep still pending'})
  }
  const fresh=await startReview(head,2)
  assert.notEqual(fresh.attempt,active('42',H1).attempt)
  const checked=game.readTests(game.head())
  assert.deepEqual(checked.outcomes,result.outcomes)
  if (worker(fresh).disposition==='Started') c.finish(d,fresh.attempt)
  assert.equal((await c.reviewerStop(folder,fresh))?.confirmed,true)
  assert.equal((await c.pass(folder,c.ready(H1,'late-hook'))).status,'held')
  assert.equal(c.approval(head,H1).approvedBy,undefined)
  if (mode==='no-decision') return record('held',{reason:'owner decision missing'})
  assert.equal(c.approval(head,head).approvedBy,'owner')
  const accepted=journal().filter(row=>row.ref==='42').map(a=>[a.kind,a.head])
  const H2=game.git(game.paths.origin,'rev-parse',head+'^')
  assert.equal(game.git(game.paths.origin,'rev-parse',H2+'^'),H1)
  const evidence={root,B,H1,H2,H3:head,result,posts:result.posts,accepted,
    report:p.counts(file),status:c.outstanding(d),inbox:c.inbox(folder)}
  writeFileSync(join(root,'evidence.json'),JSON.stringify(evidence))
  // This existing local-only check simulates the owner's decision and the hosted queue.
  await import('./landing.mjs')
}

async function run() {
  await scanOthers()
  if (existsSync(donePath)) {
    const result=JSON.parse(readFileSync(donePath,'utf8'))
    assert.equal(game.head('main'),result.commit)
    assert.equal(result.realDeployment,false)
    return record('already landed',{commit:result.commit})
  }
  if (game.head('main')!==B) {
    assert(existsSync(join(root,'evidence.json')))
    return await import('./landing.mjs')
  }
  if (!hasReport) return await initialReport()
  if (main.ticket.publishedHead===H1 && game.head()===H1) {
    if ((await publishAndDeliver())!=='complete') return
  }
  await observeChanges()
}
await run()
