// Offline comparison. Change only a disposable export of the reviewed directory.
import assert from 'node:assert/strict'
import {execFileSync,spawnSync} from 'node:child_process'
import {copyFileSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'

const root = resolve(import.meta.dirname,'../../../../../..')
const base = '7cba87c6212c12c2ce9411cb39c53484bc263700'
const study = 'docs/research/2026-12-15-aiur-v1-component-review'
const git = (...args:string[])=>execFileSync('git',args,{cwd:root,maxBuffer:64*1024*1024})
const tmp = mkdtempSync(join(tmpdir(),'aiur-learning-'))
const cwd = join(tmp,study,'implementation/integration')
const file = join(cwd,'skill-links.json')
type Row = {id:string,task:string,when:[string,string][]}
type Get = (id:string)=>Row
const cases: [string,(get:Get)=>void,boolean,boolean][] = [
  ['unchanged',()=>{},true,true],
  ['dangling',get=>get('BO-48').when[1][1]='BO-00',false,false],
  ['cycle',get=>get('BO-48').when[1][1]='BO-48',false,false],
  ['extra read',get=>get('BO-23').when=[['Before any quota lookup','BO-41']],false,false],
  ['wrong destination',get=>get('BO-48').when[1][1]='BO-21',true,false],
  ['swapped cues',get=>get('BO-48').when.reverse().forEach((w,i)=>w[1]=['BO-32','BO-02'][i]),true,false],
  ['conflicting prose',get=>get('BO-15').task='Respond to a Request whenever it is read',true,true]
]
try {
  const archive = git('archive',base,study,'website/src/home/trials.js','website/package.json','.claude/skills/aiur-improve')
  execFileSync('tar',['-x','-C',tmp],{input:archive})
  const initial = readFileSync(file,'utf8')
  for (const variant of ['baseline','candidate']) {
    if (variant==='candidate') copyFileSync(join(import.meta.dirname,'../skills.mts'),join(cwd,'skills.mts'))
    for (const [name,edit,was,now] of cases) {
      const data: Row[]=JSON.parse(initial)
      edit(id=>data.find(x=>x.id===id)!)
      writeFileSync(file,JSON.stringify(data))
      // Regenerate first. Detecting stale generated Markdown alone proves little.
      const run = (...args:string[])=>spawnSync(process.execPath,['skills.mts',...args],{cwd,encoding:'utf8'})
      let result=run('--write')
      if(result.status===0) result=run()
      if(result.error) throw result.error
      if(result.status!==0) assert.match(result.stderr,/AssertionError/,result.stderr)
      assert.equal(result.status===0,variant==='baseline'?was:now,variant+' '+name+' '+result.stderr)
      console.log(variant,name,result.status===0?'accepted':'rejected')
    }
  }
} finally {
  rmSync(tmp,{recursive:true,force:true})
}

// A small diff and a large release delta can describe the same change.
for(const rev of ['357f772','92b66c7','2bfdd74','fea2bf6','e34f2d6','12da5ca','8f55941',base]){
  const files = git('ls-tree','-rl',rev,'--','.claude/skills').toString().split('\n')
    .filter(l=>/\t\.claude\/skills\/aiur-.*\.md$/.test(l))
  const bytes = (rows:string[])=>rows.reduce((n,l)=>n+Number(l.split(/\s+/)[3]),0)
  console.log(rev.slice(0,7),files.length,bytes(files),bytes(files.filter(l=>l.endsWith('/SKILL.md'))))
}
