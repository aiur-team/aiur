// Offline planning control. Reads a Git path list and never executes a ticket.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { extname } from 'node:path'
import { graph } from './graph.mts'

function scope(id:string, paths:string[]) {
  const t=graph.tickets.find(row=>row.id===id)
  assert(t,'Unknown V1 ticket')
  const [owner]=t.owner_paths
  const suffix=extname(owner)
  const allowed=new Set([owner])
  if (/^\.(?:[mc]?ts|tsx|rs|js|mjs)$/.test(suffix) && !/\.(test|spec)\./.test(owner))
    allowed.add(owner.slice(0,-suffix.length)+'.test'+suffix)
  for (const path of paths) assert(allowed.has(path),'Outside ticket scope: '+path)
  return allowed
}

if(process.argv[2]==='--test'){
  const reserved=new Set<string>()
  for(const t of graph.tickets){
    for(const p of scope(t.id,t.owner_paths)){
      assert(!reserved.has(p.toLowerCase()),'Conflicting owner: '+p)
      reserved.add(p.toLowerCase())
      assert(!/(^|\/)(?:package\.json|Cargo\.toml|.*\.lock|package-lock\.json|pnpm-lock\.yaml|index\.ts)$/i.test(p))
    }
  }
  const [a,b]=graph.tickets
  for(const path of [b.owner_paths[0],'package.json','Cargo.toml','bun.lock','../outside','components/index.ts'])
    assert.throws(()=>scope(a.id,[...a.owner_paths,path]))
  assert.throws(()=>scope('V1-00-X',[]))
  console.log('Exclusive owner and test paths verified for',graph.tickets.length,'tickets')
} else {
  const input=readFileSync(0,'utf8')
  assert(input.endsWith('\0'),'Expected nonempty NUL-delimited Git diff. Use the proof-only route for zero edits.')
  const paths=input.slice(0,-1).split('\0')
  scope(process.argv[2],paths)
  console.log('Within planned file scope',process.argv[2],paths.length)
}
