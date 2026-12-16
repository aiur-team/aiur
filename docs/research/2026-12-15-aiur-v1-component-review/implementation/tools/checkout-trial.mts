// Execute only the preregistered local Git read experiment, entirely in disposable directories.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir, arch, platform } from 'node:os'
import { join } from 'node:path'
import { hrtime } from 'node:process'

const env = {PATH:process.env.PATH,LC_ALL:'C',GIT_CONFIG_GLOBAL:'/dev/null',GIT_CONFIG_NOSYSTEM:'1',GIT_ALLOW_PROTOCOL:'file'}
const rootArgs=['--show-toplevel'], revisionArgs=['--verify','HEAD']
const invoke=(cwd:string,...args:string[])=>{
  const result=spawnSync('git',args,{cwd,env,encoding:'utf8',timeout:10000})
  if(result.error) throw result.error
  assert(result.status!==null)
  return result
}
function setup(dir:string,...args:string[]){
  const r=invoke(dir,...args)
  assert.equal(r.status,0,r.stderr)
  return r.stdout
}
function timeRead(dir:string,combined:boolean){
  const start=hrtime.bigint()
  const calls=combined ? [invoke(dir,'rev-parse',...rootArgs,...revisionArgs)] :
    [invoke(dir,'rev-parse',...rootArgs),invoke(dir,'rev-parse',...revisionArgs)]
  const ok=calls.every(r=>r.status===0)
  const output=ok?calls.map(r=>r.stdout).join(''):null
  return {ns:Number(hrtime.bigint()-start),output,status:calls.at(-1)!.status,count:calls.length}
}
const meta={preregistration:'82c9d40ef7be48237f3adf327749ac61916f1f26',metric:'ns per warm-file checkout read',
  baseline:'two rev-parse processes',candidate:'one rev-parse process',plannedPairs:60,minGain:0.20,maxP95Ratio:1,
  node:process.version,git:setup(tmpdir(),'--version').trim(),platform:platform(),arch:arch()}
console.log(JSON.stringify(meta).slice(0,-1)+',"pairs":[')
for(let i=0;i<meta.plannedPairs;i++){
  const root=mkdtempSync(join(tmpdir(),'checkout trial '))
  try {
    setup(root,'init','--quiet','--template=','--initial-branch=main')
    const dir=join(root,'nested')
    mkdirSync(dir)
    const failures=[timeRead(dir,false),timeRead(dir,true)]
    for(let n=1;n<=2;n++)setup(root,'-c','user.name=Fixture','-c','user.email=fixture@example.invalid',
      'commit','--quiet','--allow-empty','-m',String(n))
    const revision=setup(root,'rev-parse','HEAD^')
    setup(root,'checkout','--quiet','--detach',revision.trim())
    const expected=root+'\n'+revision
    const order=i%2===0?'AB':'BA'
    const [a,b]=order==='AB'?[timeRead(dir,false),timeRead(dir,true)]:[timeRead(dir,true),timeRead(dir,false)].reverse()
    const sameResult=a.output===expected && b.output===expected
    console.log((i?',':'')+JSON.stringify({order,before:a.ns,after:b.ns,sameResult,
      unbornStatus:failures.map(r=>r.status),recoveryPassed:sameResult && failures.every(r=>r.output===null&&r.status===128),
      withinBudget:a.count===2 && b.count===1 && sameResult}))
  } finally {
    rmSync(root,{recursive:true,force:true})
  }
}
console.log(']}')
