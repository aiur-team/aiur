// This file only prepares local copies of the two installed examples on a reviewed V1 base.
// Tie both host adapters to the same ticket, grant, wait, contributor, finding body and Git hashes.
import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const source=name=>readFileSync(name+'.handoff.test.mjs','utf8')
function replace(s,a,b){assert(s.includes(a),String(a));return s.replaceAll(a,b)}
const cycle=source('review-cycle')
let c=cycle.slice(0,cycle.indexOf("test('a lost ready event"))+
  cycle.slice(cycle.indexOf('// The approved writer is parked'),cycle.indexOf('async function checkRepairs'))
c=replace(c,"const hash = text", "const {H1,B}=JSON.parse(process.env.LOCAL_CHANGES)\nconst hash = text")
c=replace(c,"base: 'B'","base: B")
c=replace(c,"'H1'",'H1')
c=replace(c,"'patch-H1'","'patch-'+H1")
c=replace(c,"function changeHead(state, head, stop, handoff)", "function changeHead(state, head, stop, handoff, record)")
c=replace(c,"if (head === 'H2')","if (record.failed.length)")
c=replace(c,"revision: F2.revision","revision: record.failed[0]+'-r1'")
c=replace(c,"answers = (head === 'H2' ? [F1] : [F1, F2]).map(f => ({","answers = [F1, F2].filter(f=>!record.failed.includes(f.id)).map(f => ({")
c=replace(c,"commit: 'fix-' + f.id, test: 'green-' + f.id + head","commit: head, test: record.outcomes[f.id].digest")
c=replace(c,"observed: [F1, F2].map(f => ({ ...f, publication: 'posted', comment: 'comment-' + f.id, thread: 'thread-' + f.id }))","observed: record.posts")
c=replace(c,"report: { attempt, complete: true, findings: [F1, F2] }","report: { attempt, complete: true, findings: record.posts.map(({id,revision})=>({id,revision})) }")
c+="\nfunction reopen(root, callback) { using d=desk(root); return callback(d) }\nexport { create, pass, ready, catchUp, reopen, desk, initial, prepareReview, profile, finish, reviewerStop, finding, deliverRepair, inbox, outstanding, receive, sweep, approval, changeHead, F1, F2, pull }\n"
writeFileSync('review-local.mjs',c)
let p=source('review-post').split('function exact(file)')[0]
p=replace(p,"const ticket = { scope: 'studio', ref: '42', generation: 'T1' }","const {H1,B}=JSON.parse(process.env.LOCAL_CHANGES)\nconst ticket = { scope: 'game', ref: '42', generation: 'one' }")
p=replace(p,"base: 'B', head: 'H1'","base: B, head: H1")
p=replace(p,"repoId: 'game'", "repoId: '7'")
p=replace(p,"claimGeneration: '7'", "claimGeneration: '5'")
p=replace(p,"step: 'build'", "step: 'make'")
p=replace(p,"contribution: 'patch'", "contribution: 'work-1'")
p=replace(p,"'wait-1'", "'park'")
p=replace(p,"'ship.ts'","'ship.mjs'")
p=replace(p,"line: 9","line: 2")
p=replace(p,"line: 20","line: 5")
p=replace(p,"function prepare(file)","function prepare(file,saved)")
p=p.slice(0,p.indexOf('    writerGrant:'))+'    writerGrant: saved.writer, journal: saved.ticket,\n  }\n'+p.slice(p.indexOf('  const approved = notify(state)'))
p=replace(p,"assert.equal(approved.status, 'applied')","assert.equal(approved.status, 'recovered')\n  assert.equal(approved.notification, saved.review.approved.target.notification)")
p=p.slice(0,p.indexOf('function interrupt(file)'))
p+="\nexport {prepare,issue,lock,recover,counts,F1,F2,disconnected}\n"
writeFileSync('publish-local.mjs',p)
