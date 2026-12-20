// Compare the V0 trash report and sweep on an in-memory directory.
// Use the real selection code with a recording substitute for every removal.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { posix as path } from 'node:path'
import { runInNewContext } from 'node:vm'

const program = readFileSync(new URL('../../../../../src/priv/workspace_retention/storage.cts',import.meta.url),'utf8')
const now = Date.UTC(2026,11,16)
const root = '/fixture/trash/project'
function plan(action,age,cap) {
  const entry = root+'/42-'+(now-age*86_400_000)+'-00000000-0000-4000-8000-000000000000'
  const workspace = entry+'/workspace'
  const output = workspace+'/render'
  const tree = new Map([['/fixture',[]],['/fixture/trash',[]],[root,[path.basename(entry)]],
    [entry,['workspace']],[workspace,['render']],[output,null]])
  const removed = []
  const fs = {
    lstatSync(file) {
      if (!tree.has(file)) throw Object.assign(new Error('Absent'),{code:'ENOENT'})
      return {uid:1n, mode:0o700n, isDirectory:()=>tree.get(file)!==null, isFile:()=>file===output,
        nlink:1n, blocks:file===output?16n:0n,dev:1n,ino:1n,mtimeMs:0n}
    },
    realpathSync: name => name,
    readdirSync: name => [...tree.get(name)],
    promises: {rm:async target => { assert.equal(target,entry); removed.push(target) }}
  }
  const policy = {home:'/fixture',repo:['project'],days:7,cap:String(cap)}
  const modules = {'node:path':path,'node:fs':fs,'node:crypto':{},'node:os':{},'node:child_process':{}}
  let result
  return runInNewContext(program,{
    process:{argv:['node',action,JSON.stringify(policy),'','/absent'],getuid:()=>1,exit:()=>assert.fail('Storage error')},
    Date:{now:()=>now}, console:{log:line=>{result=JSON.parse(line)},error:()=>{}},
    require: id => {assert(Object.hasOwn(modules,id)); return modules[id]}
  }).then(()=>action==='report'?result.candidates.length:removed.length)
}
for(const [days,bytes,expected] of [[1,8192,[0,0]], [1,4096,[0,1]], [7,8192,[1,1]]]){
  const observed = await Promise.all(['report','sweep'].map(op=>plan(op,days,bytes)))
  assert.deepEqual(observed,expected)
  console.log({days,cap:bytes,reported:observed[0],selected:observed[1]})
}
