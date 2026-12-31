// Check that the stated transition properties reject deliberately weaker outcomes.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
const src=readFileSync('Review.lean','utf8')
const dir=mkdtempSync(join(tmpdir(),'round-laws-'))
const changes=[
 ['allow-no-notice','r.notice && r.newHead && r.changed then','r.newHead && r.changed then','ready_exact'],
 ['discard-missing','| uncertain | missing => held','| uncertain => held\n    | missing => ready','ready_exact'],
 ['hide-dispute','| disputed => human','| disputed => held','human_exact'],
 ['raise-uncertainty','| uncertain | missing => held','| uncertain => human\n    | missing => held','human_exact'],
 ['ignore-read','if !r.valid then held else','if false then held else','ready_exact'],
 ['discard-prior','join e (fold es)','join e settled','clean']
]
const examples={
 'allow-no-notice':['⟨true,false,true,true⟩ []','held','ready'],
 'discard-missing':['⟨true,true,true,true⟩ [missing]','held','ready'],
 'hide-dispute':['⟨true,true,true,true⟩ [disputed]','human','held'],
 'raise-uncertainty':['⟨true,true,true,true⟩ [uncertain]','held','human'],
 'ignore-read':['⟨false,true,true,true⟩ []','held','ready'],
 'discard-prior':['⟨true,true,true,true⟩ [settled, missing]','held','ready']
}
function witness(name,source,args,expected) {
  const path=join(dir,name+'.lean')
  const prefix=source.slice(0,source.indexOf('theorem clean'))
  writeFileSync(path,prefix+'example : verdict '+args+' = '+expected+' := by decide\nend Review\n',{flag:'wx'})
  const check=spawnSync(process.argv[2],['-DwarningAsError=true',path],{encoding:'utf8',timeout:60000})
  assert.equal(check.status,0,check.stdout+check.stderr)
}
const results=[]
for (const [name,from,to,law] of changes) {
  assert.equal(src.split(from).length,2)
  const copy=src.replace(from,to)
  // Keep recursive use well-formed and all parameters used in the discard control.
  const edited=copy.replace('join e settled','join e (if es.isEmpty then settled else settled)')
  const path=join(dir,name+'.lean')
  writeFileSync(path,edited,{flag:'wx'})
  const test=spawnSync(process.argv[2],['-DwarningAsError=true',path],{encoding:'utf8',timeout:60000})
  assert.equal(test.status,1,name)
  const start=edited.split('theorem '+law+' ')[0].split('\n').length
  const end=start+edited.split('theorem '+law+' ')[1].split('\ntheorem ')[0].split('\n').length
  const failures=[...test.stdout.matchAll(/\.lean:(\d+):\d+: error: ([^\n]+)/g)]
  const match=failures.find(row=>Number(row[1])>=start && Number(row[1])<end &&
    /unsolved goals|grind.*failed|tactic.*failed|type mismatch|contradiction/.test(row[2]))
  assert.ok(match,name+' '+test.stdout.slice(0,650))
  const [args,expected,wrong]=examples[name]
  assert.notEqual(expected,wrong)
  witness(name+'-original',src,args,expected)
  witness(name+'-changed',edited,args,wrong)
  results.push({name,law,args,expected,wrong,line:Number(match[1]),detail:match[2]})
}
console.log(JSON.stringify(results,null,2))
