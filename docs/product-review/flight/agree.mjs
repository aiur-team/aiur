// A proposed next version, held entirely in a disposable test host.
// Save this contract before obtaining new browser evidence.
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { inspect, withCorrection, titleOpen } from './proof.mjs'
import { pins } from './identity.mjs'
import { bytes, save, sha } from './shared.mjs'
const out=process.argv[2]
mkdirSync(out)
const state=withCorrection()
titleOpen(state)
const before=inspect(state,'healthy')
assert.equal(before.decision.accepted,true)
const set=structuredClone(before.set)
const when=Date.now()
set.version='local-browser-check-2'
for(const a of set.agreements) {
  if(a.end.kind!=='live') continue
  const row=set.steps.find(s=>s.outcome===a.outcome)
  assert.equal(row.version,a.version)
  assert.equal(a.end.check,'frame-and-blur-v1')
  a.version++
  row.version=a.version
  a.end.check='hold-move-release-v2'
  a.agreedMs=when
}
const selected=before.evidence.filter(e=>e.facts.kind==='live').map(e=>e.facts.serving)
assert.equal(selected.length,2)
assert.equal(selected[0].build,selected[1].build)
assert.deepEqual(selected[0].changes,selected[1].changes)
assert.equal(selected[0].changes.length,1)
const modules=selected[0].build
const commit=selected[0].changes[0]
const config={
  inputs:[['keyboard',1440,900],['touch',390,844],['touch',844,390]],
  paths:['/play','/practice'],
  ready:[4,false],
  down:[4,true],
  moves:[[5,true],[6,true]],
  duplicate:[[[5,true],[5,true]],[[6,true],[6,true]]],
  lost:[6,false]
}
const host=sha(JSON.stringify(['flight.html','input.mjs'].map(name=>sha(bytes(name)))))
save(join(out,'agreement.json'),{when,set,config,host,modules,commit,ticket:pins.ticket})
