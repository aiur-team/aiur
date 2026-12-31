// Verify that each deliberately wrong definition computes a different answer and
// that its corresponding theorem fails. A syntax error or a crashed checker is a failure.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'

const src = readFileSync('Promises.lean','utf8')
const dir = mkdtempSync(join(tmpdir(),'closure-laws-'))
const first = '⟨.yes, some ⟨1,2,3,4,5,true⟩⟩'
const second = '⟨.yes, some ⟨1,3,3,4,5,true⟩⟩'
const audience = '⟨.no, some ⟨1,2,3,4,6,false⟩⟩'
const controls = [
  ['no-agreements','!complete || rows.isEmpty','!complete','all_removed',
   'evaluate true []','.unknown','.yes'],
  ['partial-list','!complete || rows.isEmpty','(!complete && rows.isEmpty) || rows.isEmpty',
   'accepts_exact','evaluate false [⟨.yes,none⟩]','.unknown','.yes'],
  ['one-pass','rows.all (fun x => decide (decision rows x = .yes))',
   'rows.any (fun x => decide (decision rows x = .yes))','accepts_exact',
   'evaluate true [⟨.yes,none⟩, ⟨.unknown,none⟩]','.unknown','.yes'],
  ['discard-revision','u.revision != v.revision','false','conflict_exact',
   'evaluate true ['+first+', '+second+']','.unknown','.yes'],
  ['merge-audiences','u.audience == v.audience && u.enabled','u.enabled','conflict_exact',
   'evaluate true ['+first+', '+audience+']','.no','.unknown'],
  ['accept-dispute','if disputed rows item then .unknown','if disputed rows item then .yes',
   'item_exact','evaluate true ['+first+', '+second+']','.unknown','.yes'],
  ['unchanged-read','time > oldTime then','time ≥ oldTime then','failed_exact',
   'recheck 1 10 1 10 .failed','.unknown','.regressed'],
  ['same-switch','.disabled => if rev > oldRev','.disabled => if rev ≥ oldRev',
   'disabled_exact','recheck 1 10 1 20 .disabled','.unknown','.regressed']
]
function run(name,source) {
  const path = join(dir,name+'.lean')
  writeFileSync(path,source,{flag:'wx'})
  const result = spawnSync(process.argv[2],['-DwarningAsError=true',path],
    {encoding:'utf8',timeout:60000})
  assert.equal(result.error,undefined)
  assert.equal(result.signal,null)
  return result
}
function witness(name,source,term,value) {
  const definitions = source.slice(0,source.indexOf('theorem conflict_exact')) +
    source.slice(source.indexOf('inductive Update'),source.indexOf('theorem failed_exact'))
  const proof = 'example : '+term+' = '+value+' := by decide\nend Promises\n'
  const check = run(name,definitions+proof)
  assert.equal(check.status,0,check.stdout+check.stderr)
}
const results=[]
for (const [name,from,to,law,term,expected,wrong] of controls) {
  assert.equal(src.split(from).length,2,name)
  assert.notEqual(expected,wrong)
  const edited = src.replace(from,to)
  witness(name+'-original',src,term,expected)
  witness(name+'-changed',edited,term,wrong)
  const test = run(name,edited)
  assert.equal(test.status,1,name)
  const [before,body] = edited.split('theorem '+law+' ')
  const start = before.split('\n').length
  const end = start + body.split(/\n(?:theorem|inductive|end) /)[0].split('\n').length
  const failures = [...test.stdout.matchAll(/\.lean:(\d+):\d+: error: ([^\n]+)/g)]
  const match = failures.find(row=>Number(row[1])>=start && Number(row[1])<end &&
    /unsolved goals|grind.*failed|tactic.*failed|type mismatch|contradiction|omega could not prove the goal|definitional|is not a conjunction/i.test(row[2]))
  assert.ok(match,name+' '+failures.map(row => row[1]+' '+row[2]).join('\n').slice(-1100))
  results.push({name,law,term,expected,wrong,line:Number(match[1]),detail:match[2]})
}
console.log(JSON.stringify(results,null,2))
