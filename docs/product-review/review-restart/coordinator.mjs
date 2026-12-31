// Drop the ready notification. Discover the PR through the mirror, then lose the first
// admission reply. Exit immediately after the provider fixture records the review turn.
import assert from 'node:assert/strict'
import { readProject,folder } from './project.mjs'
const {c,H1}=await readProject()
const signal=c.ready(H1,'late-hook')
assert.deepEqual(await c.catchUp(folder,H1,1),{status:'pending'})
assert.deepEqual(await c.pass(folder,signal,{unavailable:true}),{status:'pending'})
const first=await c.catchUp(folder,H1,1)
assert.equal(first.status,'recovered')
assert.deepEqual(await c.pass(folder,signal),first)
const d=c.desk(folder)
await c.profile(d,first.receipt)
assert.equal(d.get('turns').length,1)
assert.equal(d.get('admissions').length,1)
assert.equal(d.get('provider/'+first.receipt.attempt).disposition,'Started')
process.exit(79)
