import assert from 'node:assert/strict'
import { compareOrder, summarizePrerequisites } from '@aiur/group-build-order/compareOrder'
import { rows, expected, open, capturedUTC, game, landed } from './evidence.mjs'

const ids = rows => rows.map(row=>row.id)
const links = pairs => pairs.map(({ticket,on})=>ticket+'/'+on).sort()
const edges = rows => rows.flatMap(row=>row.needs.map(on=>({ticket:row.id,on})))
const groups = result => Object.fromEntries(summarizePrerequisites(result).groups.map(g=>[g.kind,g.items]))
const totals = result => Object.fromEntries(Object.entries(groups(result)).map(([k,v])=>[k,v.length]))
const pin = { project:'aiur',revision:'d2faed5f0f98d0d5e08a2a8dacf3b30e1248255b',grant:'local-replay' }

function read(set, proved, stamp = capturedUTC, scope = pin, age = 0) {
  const observedMs = Date.parse(stamp)
  const viewer = {...scope,readable:ids(set),asOfMs:observedMs+age,maxAgeMs:300000}
  const snapshot = {...scope,observedMs,rows:set}
  if (proved) snapshot.evidence = {...scope,observedMs,landed:proved,live:[]}
  const report = compareOrder(snapshot,viewer)
  assert.equal(report.kind,'compared')
  assert.deepEqual(report.counts,{input:set.length,output:set.length})
  assert.deepEqual(ids(report.rows), ids(set.toSorted((a,b)=>a.rank-b.rank)))
  assert(!report.rows.some(r=>r.delivery==='live'))
  return report
}

const proof = [...landed.keys()]
const bare = read(rows)
const full = read(rows,proof)
const stale = read(rows,proof,capturedUTC,pin,300001)
assert.deepEqual(read(rows.toReversed(),proof.toReversed()),full)
assert.deepEqual(ids(full.rows),expected)
assert.equal(full.conflicts.length,0)
assert.equal(full.rows.filter(r=>r.delivery==='landed').length,261)
assert.deepEqual(links(bare.holds),links(edges(rows)))
const unclosed = edges(rows).filter(({on})=>open.includes(Number(on)))
assert.deepEqual(links(groups(bare).open),links(unclosed))
assert.deepEqual(links(full.holds),links(unclosed))
assert.deepEqual(links(groups(full).open),links(unclosed))
assert.equal(stale.stale,true)
assert.deepEqual(links(groups(stale).stale),links(edges(rows)))
assert(stale.rows.every(row=>row.delivery==='unknown'))
assert.deepEqual(bare.waves,full.waves)
assert.deepEqual(stale.waves,full.waves)
const wave = new Map(full.waves.flatMap((list,i)=>list.map(id=>[id,i+1])))
assert.equal(wave.size,285)
for (const row of rows) assert.equal(wave.get(row.id),1+Math.max(0,...row.needs.map(on=>wave.get(on))))
const misplaced = full.waves.flat().filter((id,i)=>id!==expected[i])
const openOrder = full.rows.filter(row=>!row.closed)
const waiting = new Set(full.holds.map(h=>h.ticket))
const independent = ids(openOrder).filter(id=>!waiting.has(id))
const deferred = expected.slice(278,284)
const active = ids(openOrder).filter(id=>!deferred.includes(id)&&id!==expected.at(-1))
assert.equal(active.length,17)
assert.deepEqual(independent.filter(id=>active.includes(id)),['9064'])
const descendants = new Set(['9064'])
for (const id of ids(openOrder)) {
  if (unclosed.some(e=>e.ticket===id && descendants.has(e.on))) descendants.add(id)
}
assert.equal(descendants.size,20)
assert(active.every(id=>descendants.has(id)))
const after = active.filter(id=>id!=='9064' && unclosed.filter(e=>e.ticket===id).every(e=>e.on==='9064'))
const remaining = rows.filter(row=>!row.closed)
const outside = read(remaining)
assert.equal(outside.waves,null)
assert.deepEqual(links(groups(outside).open),links(unclosed.filter(x=>open.includes(Number(x.ticket)))))
const omitted = new Set(edges(remaining).map(e=>e.on).filter(id=>landed.has(id)))
const clipped = read(remaining.map(r=>({...r,needs:r.needs.filter(id=>!landed.has(id))})))
assert(!groups(clipped).outside)
const runner = read(rows.map(r=>r.id==='9064'?{...r,closed:true}:r),proof)
assert.deepEqual(links(runner.holds),links(full.holds))
assert.deepEqual(links(groups(runner).unconfirmed),links(unclosed.filter(x=>x.on==='9064')))
const examples = [bare,full,stale,runner].map(r=>totals(r))

// Reconstruct two recorded observations of one OGM plan. Only the seven core records are included.
function observe(point, revision, proofMode) {
  const at = Date.parse(point)
  const done = game.events.filter(e=>Date.parse(e.closedAt)<=at)
  for (const e of done) assert(Date.parse(e.mergedAt)<=Date.parse(e.closedAt))
  const list = game.rows.map(row=>({...row,closed:ids(done).includes(row.id)}))
  const delivered = proofMode==='none'?undefined:ids(done).filter(id=>proofMode!=='prior'||id!=='3216')
  const result = read(list,delivered,point,{...pin,project:'ogm-core',revision})
  assert.equal(result.waves,null)
  assert.deepEqual(groups(result).outside.map(q=>q.ticket),['3214','3215','3216'])
  return result
}
const old = observe(game.first,game.before,'then')
const partial = observe(game.last,game.after,'prior')
const now = observe(game.last,game.after,'current')
const alone = observe(game.last,game.after,'none')
assert.deepEqual(links(groups(old).open),['3220/3216'])
assert.deepEqual(links(groups(partial).unconfirmed),['3220/3216'])
assert.deepEqual(Object.keys(groups(now)),['outside'])
assert.deepEqual(ids(now.rows),ids(old.rows))
assert.equal(now.rows.filter(r=>r.delivery==='landed').length,7)

// Use non-numeric ticket keys to expose a tie in the graph without tying the ranks.
const pair = read([{id:'T5',rank:1,needs:[]},{id:'T10',rank:2,needs:[]}])
assert.deepEqual(pair.waves,[['T10','T5']])
assert.deepEqual(ids(pair.rows),['T5','T10'])
console.log(JSON.stringify({
  original: { rows:full.rows.length,links:edges(rows).length,open:open.length,closed:proof.length,prCount:new Set([...landed.values()].map(x=>x.request)).size,
    tracker:examples[0],withLandings:examples[1],expired:examples[2],markRunnerClosedOnly:examples[3],
    waves:full.waves.map(x=>x.length),positionsChangedIfFlattened:misplaced.length,
    firstOpenRanked:openOrder[0].id,firstOpenInWaves:full.waves.flat().find(id=>open.includes(Number(id))),
    independent,active,dependsOnRunner:descendants.size-1,directWithNoOtherOpenNeed:after,
    openOnly:{otherPrerequisites:omitted.size,withEdges:totals(outside),cutEdges:totals(clipped)}
  },
  game: { rows:ids(now.rows),before:totals(old),afterNoProof:totals(alone),afterOldProof:totals(partial),after:totals(now) },
  pair:{rank:ids(pair.rows),wave:pair.waves[0]}
},null,2))
