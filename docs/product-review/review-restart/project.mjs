// One disposable project and a pair of unrelated tickets. Never connect to a remote service.
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname, basename } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { deserialize } from 'node:v8'
import assert from 'node:assert/strict'

export const root=process.argv[2]
assert.equal(dirname(root),tmpdir())
assert.match(basename(root),/^game-check-[a-zA-Z0-9]+$/)
export const folder=join(root,'host')
export const file=join(folder,'host.sqlite')
const config=join(root,'fixture.json')
process.env.LOCAL_REVIEW=root

async function loadPackages(H1,B) {
  process.env.LOCAL_CHANGES=JSON.stringify({H1,B})
  return {c:await import('./review-local.mjs'),p:await import('./publish-joined.mjs')}
}

async function setup(mode) {
  assert(['drop','cold','reverse','sibling','shared-sweep','old-sweep','no-entry','no-link','no-stop','no-page','no-send','no-decision','no-answer'].includes(mode))
  // The scenario selects simulated failures or reverse repair order, never a next phase.
  writeFileSync(config,JSON.stringify({mode}),{flag:'wx'})
  process.env.JOIN_MODE=mode
  const game=await import('./game.mjs')
  const {H1,B}=game.setup()
  const {c}=await loadPackages(H1,B)
  const original=c.create({after(){}})
  renameSync(original,folder)
  const side=c.initial()
  side.writer.ref=side.ticket.ref='43'
  side.ticket.evidence.prs[0].id='9'
  assert.ok(c.prepareReview(side,H1))
  c.reopen(folder,d=>d.save('view/43',side))
}

// Each new reader receives only the project directory. Recover the original review
// from the ticket or its retained history. The Git branch may have advanced.
export async function readProject() {
  assert.equal(process.argv.length,3)
  const {mode}=JSON.parse(readFileSync(config,'utf8'))
  process.env.JOIN_MODE=mode
  const game=await import('./game.mjs')
  using db=new DatabaseSync(file,{readOnly:true})
  const ids=db.prepare("SELECT id FROM journal WHERE id LIKE 'view/%' ORDER BY id").all().map(x=>x.id)
  const views=ids.map(id=>deserialize(db.prepare('SELECT value FROM journal WHERE id=?').get(id).value))
  const main=views.find(v=>v.ticket.ref==='42')
  const first=main.review.previous[0]?.handoff??main.review.approved.target
  const {head:H1,base:B}=first.pull
  const hasReport=!!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='desk'").get()
  const pkg=await loadPackages(H1,B)
  return {mode,game,views,main,H1,B,hasReport,...pkg}
}
if(import.meta.main) await setup(process.argv[3])
