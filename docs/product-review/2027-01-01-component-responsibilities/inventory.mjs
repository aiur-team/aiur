// Structural leads only. Run with Node 24 from a clean pinned checkout.
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { strict as assert } from 'node:assert'
const read = path => readFileSync(path,'utf8')
const catalog = JSON.parse(read('docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/groups.json'))
const git = (...args) => execFileSync('git',args,{encoding:'utf8'}).trimEnd()
const revision = git('rev-parse','HEAD')
assert.equal(revision,'72712664023a320eaef96ea7c4b850b75aa37c3b')
assert.equal(git('status','--porcelain','--','components','docs/research'),'')
const files = git('ls-files','--','components').split('\n')
const roots = new Set(files.map(f=>f.split('/')[1]))
const members = catalog.flatMap(g=>g.members)
assert.deepEqual(roots,new Set([...members,'donate','verify']))
const code = files.filter(f=>/\.(?:[cm]?[jt]sx?|rs|sh|bash)$/.test(f))
  .filter(f=>!/\/(tests?|fixtures|testdata|target|dist|node_modules)\/|\.(test|spec)\./.test(f))
const shared=new Map(), records = new Map([...roots].map(k=>[k,{sources:0,examples:0}]))
const n=10
for(const file of code) {
  const owner=file.split('/')[1]
  const row=records.get(owner)
  if(file.includes('/examples/')) {row.examples++;continue}
  row.sources++
  const lines = read(file).split('\n').map((s,i)=>({text:s.trim(),at:i+1}))
    .filter(l=>l.text && !/^(?:\/\/|\/\*|\*|import |[{}()[\],;]+$)/.test(l.text))
  for(let i=0;i<=lines.length-n;i++) {
    const key=lines.slice(i,i+n).map(l=>l.text).join('\n')
    if(key.length<300) continue
    const found=shared.get(key)??[]
    found.push({owner,file,at:lines[i].at,end:lines[i+n-1].at})
    shared.set(key,found)
  }
}
const matches=[]
for(const hits of shared.values()) {
  if(new Set(hits.map(x=>x.owner)).size<2) continue
  const id=hits.map(x=>x.file).join('|')
  const prior=matches.find(t=>t.id===id && t.hits.every((x,i)=>hits[i].at>=x.at && hits[i].at<=x.end))
  if(prior)prior.hits.forEach((x,i)=>x.end=Math.max(x.end,hits[i].end))
  else matches.push({id,hits})
}
console.log('# Component inventory\n')
console.log('Commit `'+revision+'`. '+catalog.length+' product groups, '+members.length+' active tools, '+roots.size+' tracked component directories. The catalog also lists Aiur and Updates without dedicated source directories.\n')
console.log('The table counts files in selected source extensions by directory. Examples are counted separately. The scan looks for repeated text, not semantic equivalence. Production candidates include helper files and may include inline tests. Skill-only groups can have zero source files.\n')
console.log('| Group | Component directories | Source files | Examples |\n| --- | --- | ---: | ---: |')
for(const {name,members} of catalog){
  const dirs=members.length?members:roots.has(name.toLowerCase())?[name.toLowerCase()]:[]
  const total=field=>dirs.reduce((acc,k)=>acc+records.get(k)[field],0)
  console.log('| '+[name,dirs.join(', ')||'—',total('sources'),total('examples')].join(' | ')+' |')
}
console.log('\n## Textual matches for inspection\n')
console.log([...records.values()].reduce((a,r)=>a+r.sources,0)+' files scanned. '+matches.length+' candidate blocks spanning directories. Each window has at least 300 characters and ten successive retained lines. See [inventory.mjs](inventory.mjs) for filters. Overlapping hits in the same files are combined.')
for (const {hits} of matches) console.log('- '+hits.map(({file,at,end})=>'['+file+':'+at+'–'+end+'](https://github.com/aiur-team/aiur/blob/'+revision+'/'+file+'#L'+at+'-L'+end+')').join(' · '))
