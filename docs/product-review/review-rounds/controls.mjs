// Create faulty copies of the pinned installed JavaScript only in a new temporary directory.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { input, rows } from './compare.mjs'

const scratch=mkdtempSync(join(tmpdir(),'review-controls-'))
function pinned(entry,digest) {
  const bytes=readFileSync(new URL(import.meta.resolve(entry)))
  assert.equal(createHash('sha256').update(bytes).digest('hex'),digest)
  return bytes.toString('utf8')
}
const code=pinned('@aiur/group-workflow/round','f0e1a55c393d36aaeae250ee495aeb7d7e0b5bdf081b83d9812d7c85edac176f')
writeFileSync(join(scratch,'package.json'),'{"type":"module"}')
writeFileSync(join(scratch,'graph.js'),pinned('@aiur/group-workflow/graph','97745fa4b2bc41d2430cfca00e25c2dcdbad2628cecf2acb51aa0a42c954bd7f'))
const tests=[
  ['baseline'],
  ['ignore-answers','if (incomplete)','if (false)'],
  ['drop-dispute-during-partial-fix','if (disputed)','if (disputed && !incomplete)'],
  ['let-later-answers-mask-dispute','pending ??= reason;', 'pending = reason;'],
  ['escalate-before-reading-all-rounds',"pending = reason;", "return {status:'human',reason};"],
  ['ignore-report-completeness',' || report.complete !== true',''],
  ['allow-unchanged-contribution','if (previous.at(-1)?.change === current.change)','if (false)'],
  ['review-the-same-head-again','if (heads.has(target.pull.head))','if (false)'],
  ['merge-old-and-new-finding-revisions','answer.revision !== finding.revision || ',''],
  ['rerun-on-renewal','id, round, base, head]);', 'id, round, base, head, claimGeneration]);']
]
const subset=rows.filter(([history])=>history.length<=3)
const summaries=[]
for (const [name,from,to] of tests) {
  let src=code
  if (from) {
    assert.equal(src.split(from).length,2,name)
    src=src.replace(from,to)
  }
  const filename=join(scratch,name+'.js')
  writeFileSync(filename,src,{flag:'wx'})
  const {reviewRound}=await import(pathToFileURL(filename).href)
  // Keep the history consistent under a run-key change, including the faulty variant.
  const handoffs=[]
  for (let i=0;i<3;i++) {
    const read=input('s'.repeat(i),'1111',0)
    for (let k=0;k<i;k++) read.previous[k].handoff=handoffs[k]
    const prior=reviewRound(read)
    assert.equal(prior.status,'ready')
    handoffs.push(prior.handoff)
  }
  let different=0,total=0,witness
  for (const [history,bits,want] of subset) {
    for (let sample=0;sample<6;sample++) {
      const read=input(history,bits,sample)
      for (let k=0;k<history.length;k++) read.previous[k].handoff=handoffs[k]
      const got=reviewRound(read)
      let changedKey=false
      if (got.status==='ready' && want==='ready') {
        read.approved.target.claimGeneration='next-grant'
        read.approved.target.notification='replacement-notice'
        read.current=structuredClone(read.approved)
        const next=reviewRound(read)
        changedKey=next.status!=='ready' || next.handoff.key!==got.handoff.key
      }
      total++
      if (got.status!==want || changedKey || (want==='ready')!==Object.hasOwn(got,'handoff')) {
        different++
        witness??={history,bits,sample,want,got:got.status,changedKey}
      }
    }
  }
  summaries.push({name,total,different,witness})
  assert.equal(total,8088)
  assert.equal(different===0,name==='baseline',name)
}
console.log(JSON.stringify(summaries,null,2))
