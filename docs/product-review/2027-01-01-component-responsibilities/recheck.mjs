// Run with Node 24 from a separate, clean checkout of the pinned V1 base.
// No network calls, live accounts, queue edits, or worker launches.
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { execFileSync } from 'node:child_process'
const base = '2dcb0bf3992227c01002ec486bb5d8c5317b53f8'
const git = (...args) => execFileSync('git', args, {encoding:'utf8'}).trim()
assert.equal(git('rev-parse','HEAD'),base)
assert.equal(git('status','--porcelain','--','components','docs/research'),'')
const root = pathToFileURL(process.cwd() + '/components/')
const load = path => import(new URL(path, root))
const { offers, nextOffer, policy } = await load('donate/plan.mjs')
const { entry } = await load('donate/test-services.mjs')
const { notice } = await load('donate/notice.mjs')
const { planTeam } = await load('group-scheduler/examples/maintainers.mts')
const { readQueueGroups } = await load('group-queue/src/queue.ts')
const [a,b] = offers().filter(t=>!t.needs.length)
assert.deepEqual([a.issue,b.issue],[9061,9176])
// Both callers read the same page. Simulate GitHub and the project job inputs.
async function compare({reverse=false, note=false, held=false, shuffled=false}) {
  const order = (reverse ? [b,a] : [a,b]).map(t=>String(t.issue))
  const page = {project:'aiur', base, mode:'pickup', claims:[], conflicts:[], dependencies:{},
    donations:Object.fromEntries([a,b].map(entry)), priorities:{[a.issue]:1,[b.issue]:reverse?1:2}, queue:'aiur/v1', revision:'fixture', order, holds:held?[order[0]]:[],
    weights:{aiur:1},weeklyBps:{},accounts:[],projects:Object.fromEntries(order.map(k=>[k,'aiur']))}
  const view = readQueueGroups({queue:page.queue,project:'aiur',expected:page.revision},
    {allowed:()=>true,read:()=>page})
  assert.deepEqual(view.order,order)
  const tasks = shuffled ? [b,a] : [a,b]
  const rows = tasks.map(t=>({number:t.issue,title:t.title,state:'open',locked:false,
    updated_at:'2027-01-01T04:00:00Z',comments:Number(note && t===a), assignees:[],labels:[{name:'donate:open'},
      {name:'priority:'+(reverse?1:t===a?1:2)},...(held && t===a?[{name:'hold'}]:[])]}))
  const get = async path => {
    const item = rows.find(r=>path==='issues/'+r.number)
    if (item) return item
    if (path.startsWith('pulls?') || path.includes('/dependencies/blocked_by?')) return []
    if (note && path.startsWith('issues/9061/comments?')) return [
      {id:1,created_at:new Date(Date.now()-5000).toISOString(),body:notice('gpt-6.3-astra')}]
    throw Error('Unexpected request '+path)
  }
  const donor = await nextOffer({id:57},get,policy,page)
  const jobs = tasks.map(t=>({number:t.issue,original:t.issue,id:String(t.issue),
    updated:'v1',operation:'code',scopes:t.files,workers:['A'],needs:[]}))
  const issues = jobs.map(({number,id,updated})=>({number,id,updated,open:true,
    clear:!page.holds.includes(id),pull:null}))
  const catalog = [a,b].map((t,i)=>({original:t.issue,order:i+1,needs:[]}))
  const host = {gateway:'existing',optionId:'A',budget:'A',sampleId:'s',slots:1,
    binding:{service:'peer',tenantRef:'team',projectRef:'aiur',connectionRevision:base},
    observedMs:1,validUntilMs:12,capabilities:['code']}
  const result = planTeam({revision:base,observedMs:1,validUntilMs:12,newWork:1,
    queue:page, offers:[host], jobs, issues, claimed:[], checked:jobs.map(j=>j.number)},catalog,2)
  assert.equal(result.choices.length,1,JSON.stringify(result.held))
  return [Number(view.order.find(id=>!page.holds.includes(id))),result.choices[0].number,donor.task.issue]
}
console.log('case | queue first free | planTeam | nextOffer')
for (const [name,opts,expected] of [
  ['P1 then P2',{},[9061,9061,9061]],
  ['P1 has a courtesy note',{note:true},[9061,9061,9061]],
  ['P1 has a real hold',{held:true},[9176,9176,9176]],
  ['equal priority, live order reversed',{reverse:true},[9176,9176,9176]]
]) {
  const actual = await compare(opts)
  console.log([name,...actual].join(' | '))
  // The assignment catalog stays fixed even when the current queue order changes.
  assert.deepEqual(actual,expected)
  assert.deepEqual(await compare({...opts,shuffled:true}),actual)
}

const { allowance } = await load('donate/allowance.mjs')
const { quota } = await load('group-quota/windows.ts')
const now = Date.parse('2027-01-01T01:00:00Z')
const account = {provider:'sample',alias:'example',accountRef:'fake'}
const iso = ms => new Date(ms).toISOString()
console.log('weekly age ms | short age ms | quota weekly | quota short | Donate preview')
for(const [age, otherAge] of [[299999,299999],[300000,300000],[300001,300001],[1,300000],[300000,1]]) {
  const observedMs = now-age
  const recent = Math.max(age, otherAge)<300000
  const windows = ['weekly','five_hour'].map((kind,i)=>({
    kind, observedMs: i ? now-otherAge : observedMs, usedPercent:20, resetMs:now+(i?2:16)*3600000
  }))
  const meter = quota.windows({provider:account.provider,alias:account.alias,
    nowMs:now,maxAgeMs:300000,snapshot:{...account,windows}},[{...account,permission:'quota:read'}])
  const [weekly,short] = windows.map(w=>({reset:iso(w.resetMs),
    remainingPercent:100-w.usedPercent, donatedPercent:0}))
  const input = {...weekly, observedAt:iso(observedMs),paidFallback:false,otherWindows:[{ ...short, observedAt:iso(now-otherAge) }]}
  let donor
  try {
    const result = allowance(input,now)
    assert.equal(result.advisory,true)
    donor = result.stopAt ? 'positive' : 'no spare'
  } catch(error) {
    assert.match(error.message,/Refresh every provider reading/)
    donor='refused'
  }
  console.log([age, otherAge, ...meter.windows.map(w=>w.freshness), donor].join(' | '))
  assert.equal(meter.remaining_percent,recent?80:null)
  assert.equal(donor,recent?'positive':'refused')
}
