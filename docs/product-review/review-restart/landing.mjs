// Local queues and a temporary bare Git repository only. No hosted approval or deployment.
import { DatabaseSync } from 'node:sqlite'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {readFileSync,writeFileSync} from 'node:fs'
import {deserialize,serialize} from 'node:v8'
import {reviewForLanding} from '@aiur/review-policy/findings'
import {enqueueReviewed,allowsProtectedWrite} from '@aiur/merge-queue/enqueue'
import {confirmLanding} from '@aiur/merge-queue/observe-landing'
import {paths,git,head,readTests} from './game.mjs'

const {root,B,H1,H2,H3,result,accepted,posts,report,status}=JSON.parse(readFileSync(join(process.env.LOCAL_REVIEW,'evidence.json')))
assert.equal(root,process.env.LOCAL_REVIEW)
assert.equal(head(),H3)
const {mode}=JSON.parse(readFileSync(join(root,'fixture.json'),'utf8'))
assert.deepEqual(accepted,[['review',H1],['repair',H1],['review',H3]])
assert.deepEqual(status,posts.map(p=>[p.revision,'consumed']))
assert.deepEqual(posts.map(p=>p.revision).sort(),['F1-r1','F2-r1'])
assert.equal(posts.length,2)
assert.equal(report.linked,report.issued)
assert.equal(report.posts,2)
assert.equal(report.manual,0,'Unresolved publication investigation. Keep this fixture on hold.')
assert.equal(result.head,H3)
assert.deepEqual(result.failed,[])
const check={name:'controls',producer:'local-tests'}
const member={pr:8,head:H3}
const target={repo:'game',branch:'main',base:B,policyRev:'policy'}
const scope={...target,queued:true,dropsOldApprovals:true,objections:[]}
const author='writer'
const owner='owner'
const evidence=Object.values(result.outcomes).map(o=>o.digest)
const policy={repository:target.repo,revision:target.policyRev,mode:'required',humanOnly:true,
  humans:[owner],owner,tickets:[],threshold:2}
function current(approved=H3,run=result) {
  const review=reviewForLanding({repository:target.repo,...member,author,provenance:'internal',
    policyRev:target.policyRev,policy,ticket:'42',findings:[],linked:[],approvals:[{by:owner,head:approved}],
    coverage:{reviews:true,threads:true,findings:true}},scope)
  assert.equal(review.kind,'resolved')
  return {key:'local-42',provider:'native',generation:1,mode:'after_approval',method:'squash',
    authorityRef:'simulated-owner-decision',proofRefs:evidence,authorized:true,paused:false,
    admission:{...target,protected:true,current:true,enforced:true,writers:['native'],actor:'local-integrator',
      principals:[],allowAuthorMerge:false,required:[check],members:[{...member,draft:false,internal:true,author,carried:[],
        review:review.receipt,checks:[{...target,...member,...check,head:run.head,result:run.failed.length?'failure':'success'}]}]}}
}
function open(f,fn){
  using db=new DatabaseSync(join(root,f))
  db.exec('CREATE TABLE IF NOT EXISTS journal (id INTEGER PRIMARY KEY, data BLOB NOT NULL); BEGIN IMMEDIATE')
  const row=db.prepare('SELECT data FROM journal WHERE id=1').get()
  const map=row?deserialize(row.data):new Map()
  const reply=fn(map)
  db.prepare('REPLACE INTO journal VALUES (1,?)').run(serialize(map))
  db.exec('COMMIT')
  return reply
}

const requestFor=(intent,entry)=>({...target,action:intent.action,key:intent.key,provider:intent.provider,entry,generation:intent.generation,
  authorityRef:intent.authorityRef,proofRefs:intent.proofRefs,method:intent.method,members:intent.members})

const host={provider:'native',atomic:true,transact:decide=>open('merge.sqlite',decide),
  async enqueue(intent,allowed) {
    assert.ok(allowed(current()))
    assert.equal(head(),H3)
    assert.equal(head('main'),B)
    if (mode==='no-entry') process.exit(90)
    open('target.sqlite',q=>{
      assert(!q.has(intent.key))
      q.set(intent.key,{answer:{intent,entry:'entry-42',complete:true,kind:'queued'},readbacks:0})
    })
    // Exit just after the host accepted the request. The caller never saved the answer.
    process.exit(90)
  },
  async lookup(intent) {
    return open('target.sqlite',q=>{
      const row=q.get(intent.key)
      if (!row) return
      row.readbacks++
      return row.answer
    })
  }
}
function hold(reason) {
  console.log(JSON.stringify({id:'held',reason}))
}

async function submitOnce() {
  for (const stale of [current(H1),current(H3,{...result,head:H2})]){
    const stop=await enqueueReviewed(stale,host)
    assert.equal(stop.kind,'blocked',JSON.stringify(stop))
  }
  const queued=await enqueueReviewed(current(),host)
  if (queued.kind==='uncertain') return hold('no queue confirmation')
  assert.equal(queued.kind,'queued',JSON.stringify(queued))
  assert.equal((await enqueueReviewed(current(),{...host})).kind,'queued')
  const {intent,entry}=queued
  const stored=open('target.sqlite',q=>q.get(intent.key))
  assert.equal(stored.readbacks,1)
  assert.deepEqual(stored.answer.intent,intent)
  assert.equal(allowsProtectedWrite(intent,current(H1)),false)
  assert.equal(allowsProtectedWrite(intent,current(H3,{...result,failed:['F2']})),false)
  const gitLocal=(...args)=>git(paths.integration,...args)
  git(root,'clone','--quiet',paths.origin,paths.integration)
  gitLocal('merge','--squash','--quiet',H3)
  gitLocal('commit','-qm','Ship controls verified by local example')
  const commit=gitLocal('rev-parse','HEAD'),tree=gitLocal('rev-parse','HEAD^{tree}')
  assert.equal(tree,result.tree)
  assert.equal(gitLocal('rev-parse','HEAD^'),B)
  assert.equal(head(),H3)
  assert.equal(head('main'),B)
  assert.ok(allowsProtectedWrite(intent,current(H3,readTests(head()))))
  // Save the association before pushing. Recovery must read it independently of main.
  const route={kind:'group',sha:commit,entries:[entry]}
  const association={...target,commit,members:[member],route}
  open('target.sqlite',q=>{
    const saved=q.get(intent.key)
    assert.equal(saved.candidate,undefined)
    saved.candidate={association,tree}
  })
  gitLocal('push','--quiet','origin','HEAD:refs/heads/main')
  process.exit(91)
}

function observeLanding() {
  const queued=open('merge.sqlite',q=>q.get('local-42'))
  assert.equal(queued?.kind,'queued')
  const {intent,entry}=queued
  const request=requestFor(intent,entry)
  const saved=open('target.sqlite',q=>q.get(intent.key))
  assert.equal(saved.readbacks,1)
  assert.equal(saved.answer.entry,entry)
  assert.deepEqual(saved.answer.intent,intent)
  const commit=head('main')
  const tree=git(paths.origin,'rev-parse','main^{tree}')
  const history={repo:target.repo,branch:target.branch,tip:commit,
    path:[{parent:git(paths.origin,'rev-parse','main^'),commit,tree}]}
  const landed=readTests(commit,paths.verify)
  assert.equal(landed.tree,tree)
  assert.deepEqual(landed.failed,[])
  const missing=confirmLanding(request,{history,mappings:[]})
  assert.equal(missing.kind,'uncertain')
  if (mode==='no-link') return hold('landing association unavailable')
  const {association,tree:expected}=saved.candidate
  assert.equal(expected,landed.tree)
  const test={request,members:association.members,tree:landed.tree,route:association.route,result:'success',authorized:true}
  const reads={history,mappings:[{test,association}]}
  assert.equal(confirmLanding(request,{...reads,mappings:[{test:{...test,tree:'prior-tree'},association}]}).kind,'uncertain')
  const final=confirmLanding(request,reads)
  assert.equal(final.kind,'landed',JSON.stringify(final))
  assert.deepEqual(final.verifiedMembers,[member])
  const out={kind:final.kind,submitted:1,readbacks:saved.readbacks,commit,tree,tests:landed.outcomes,approvedBy:'simulated owner',realDeployment:false}
  writeFileSync(join(root,'landing.json'),JSON.stringify(out,null,2))
  console.log(JSON.stringify(out))
}

// An advanced local branch is an observation. Only the saved association and a new test
// of that exact tree can turn it into a confirmed landing.
if (head('main')===B) await submitOnce()
else observeLanding()
