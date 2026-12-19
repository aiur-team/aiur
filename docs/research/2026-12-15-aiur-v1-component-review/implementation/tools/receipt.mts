// Read-only comparison with the filing snapshot and its acceptance supplement. Later operator edits are expected drift.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {reviewed, revision} from '../integration/acceptance.mts'
import {graph, read, root, visualGate} from './graph.mts'

const receipt=read('tracker.json')
const repo='aiur-team/aiur'
assert.equal(receipt.repository,repo)
assert.match(receipt.source_commit,/^[a-f0-9]{40}$/)
const base=`https://github.com/${repo}/blob/${receipt.source_commit}/docs/research/2026-12-15-aiur-v1-component-review/implementation/`
const expected=graph.tickets.map(t=>{
  const path='tickets/'+t.id+'.md'
  const body=readFileSync(join(root,path),'utf8').trim()
    .replace(/\]\(([^)]+)\)/g,(_,url)=>']('+new URL(url,base+path).href+')')
  assert(Number.isSafeInteger(t.tracker) && t.tracker>0,t.id)
  return {number:t.tracker,title:t.title,body,state:'OPEN',assignees:0,
    labels:['human:todo','needs-triage','lane:'+t.lane.toLowerCase(),'feature:'+t.feature,
      'complexity:'+t.complexity,'priority:'+t.priority].sort(),
    blockers:t.depends_on.map(d=>receipt.issues[d]).sort((a,b)=>a-b)}
})
// Reconstruct the original filing for the 50 visual packets. Verify its
// unchanged digest independently of the current rendered tickets below.
const filed=expected.map(t=>({...t,body:t.body.replace(visualGate,
  'Visual changes need a revision-bound design Command.')}))
assert.equal(filed.filter((t,i)=>t.body!==expected[i].body).length,50)
const digest=createHash('sha256').update(JSON.stringify(filed)).digest('hex')
const total=expected.reduce((sum,t)=>sum+t.blockers.length,0)
assert.equal(receipt.verified_edges,total)
assert.equal(digest,receipt.sha256,'Published scope changed. Compare with the immutable filing commit.')
const current=expected.map((t,i)=>({...t,body:reviewed(graph.tickets[i].id,t.body)}))
const revised=current.filter((t,i)=>t.body!==filed[i].body)
const reviewHash=createHash('sha256').update(JSON.stringify(current)).digest('hex')
const supplement=read('integration/publication.json')
assert.equal(revision,supplement.review)
assert.equal(revised.length,supplement.updated)
assert.equal(reviewHash,supplement.sha256,'Review scope changed. Compare with the published supplement.')
console.log('Acceptance supplement',revision,revised.length,'updated bodies, SHA-256',reviewHash)
if(process.argv.includes('--live')){
  for(let start=0;start<expected.length;start+=30){
    const group=current.slice(start,start+30)
    const fields=group.map(t=>`i${t.number}:issue(number:${t.number}){number title body state
      assignees(first:1){totalCount} labels(first:20){totalCount nodes{name}}
      blockedBy(first:50){totalCount nodes{number repository{nameWithOwner}}}}`)
    const query='{repository(owner:"aiur-team",name:"aiur"){'+fields.join('\n')+'}}'
    const result=JSON.parse(execFileSync('gh',['api','graphql','-f','query='+query],{encoding:'utf8'}))
    assert(!result.errors)
    for(const t of group){
      const item=result.data.repository['i'+t.number]
      assert(item && item.labels.nodes.length===item.labels.totalCount && item.blockedBy.nodes.length===item.blockedBy.totalCount)
      const actual={number:item.number,title:item.title,body:item.body.replaceAll('\r\n','\n').trim(),
        state:item.state,assignees:item.assignees.totalCount,labels:item.labels.nodes.map(l=>l.name).sort(),
        blockers:item.blockedBy.nodes.map(n=>{assert.equal(n.repository.nameWithOwner,repo);return n.number}).sort((a,b)=>a-b)}
      // Avoid printing potentially private changes when reporting a mismatch.
      for(const key of Object.keys(t)) assert(JSON.stringify(actual[key])===JSON.stringify(t[key]),'Drift on #'+t.number+' '+key)
    }
  }
  console.log('Current GitHub issues match the filing snapshot plus the acceptance supplement.')
}
console.log('Filing snapshot',expected.length,'issues,',total,'prerequisites, SHA-256',digest)
