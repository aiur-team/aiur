import assert from 'node:assert/strict'
import {readFileSync, existsSync} from 'node:fs'
import {extname, join} from 'node:path'

export const root = join(import.meta.dirname,'..')
export const read = (file:string) => JSON.parse(readFileSync(join(root,file),'utf8'))
export const plan = read('../plan.json')
export const inventory = read('../inventory.json')
export const history = ['01-19','20-39','40-59','60-78'].flatMap(key=>read('../audit/'+key+'.json'))
export const sources = ['01-13','14-26','27-39','40-52','53-65','66-78'].flatMap(key=>read('sources/'+key+'.json'))
const numbers = existsSync(join(root,'tracker.json')) ? read('tracker.json').issues : {}
export const byId = (rows:any[],id:string) => {
  const matches = rows.filter(r=>r.id===id)
  assert.equal(matches.length,1,id)
  return matches[0]
}
const lanes = {
  Execution:'command-line', Core:'cube', Work:'clipboard-document-list',
  Delivery:'arrow-up-tray', Evidence:'chart-bar', Automation:'bolt',
  Fleet:'server-stack', Interfaces:'window', Devices:'device-phone-mobile'
}
const slug = (label:string) => 'v1-'+label.toLowerCase().replace(/ & /g,'-').replaceAll(' ','-')
const priority = {'First handoff':1,'One coordinator':2,'Resource split':3,'Two machines':3,'OGM migration':3,'Wider library':4}
const ids = (s:any) => s.slices.map((_,i)=>'V1-'+s.id.slice(3)+'-'+'ABCD'[i])
const paths = new Set<string>()
const capabilities = new Set<string>()
export const visual = [15,36,47,48,49,51,52,56,58,59,60,70,71,76]
export const visualGate = 'Ship safe defaults. Require a revision-bound design Command only for reserved or unsafe choices.'
// Keep the filing and the first linked issue receipt reproducible.
export const filedReuse='Try the existing path first. If it passes, record proof and stop.'
export const nativeFirst=(text:string)=>text.replace('Try the existing path first.', 'Try a native tool first.')
// The current brief and spec distinguish the research result from package delivery.
export const reuseGuidance=(text:string)=>text.replace(filedReuse,
  'Check native evidence first. A native example can settle an investigation if it proves the requested behavior and failure case. For delivery, verify the approved Aiur package from a clean consumer.')
const gate = 'Parked for research. Requires V1 activation and a named caller.'
const tickets = sources.flatMap((s,n)=>{
  assert.equal(s.id,'BO-'+String(n+1).padStart(2,'0'))
  const t = byId(plan.tickets,s.id), inv=byId(inventory,s.id)
  assert.equal(t.component,inv.component)
  assert.deepEqual(t.members,inv.members)
  for(const m of t.members) {
    assert(!capabilities.has(m))
    capabilities.add(m)
  }
  assert(Object.hasOwn(lanes,t.lane) && Object.hasOwn(priority,t.priority))
  assert(Number.isInteger(s.level) && s.level>=1 && s.level<=5)
  assert(['Skill','Native','TypeScript','Rust','Mixed','Reuse'].includes(s.mode))
  assert(s.slices.length>=2 && s.slices.length<=4 && s.references.length>0)
  for(const key of ['language','choice','owner','contract','failure','migration','probe']) assert(s[key].trim())
  const local=ids(s)
  return s.slices.map((slice:any[],i:number)=>{
    assert(slice.length===6 && slice.slice(0,5).every(v=>v.trim()))
    const [title,file,symbol,,,complexity]=slice
    assert([1,2,3].includes(complexity))
    const path='components/'+t.component+'/'+file
    assert(/^[\w./-]+$/.test(path) && !path.split('/').some(p=>['','.','..'].includes(p)),path)
    assert(!paths.has(path.toLowerCase()),path)
    paths.add(path.toLowerCase())
    const id=local[i], last=i===local.length-1
    // A establishes the reviewed example. B and C use separate files and that example.
    // The consumer proof waits for siblings and its upstream proofs, never the entire wave.
    const needs = !i ? [] : last && i>1 ? local.slice(1,i) : [local[0]]
    if(last) for(const dep of t.depends_on) needs.push(ids(byId(sources,dep)).at(-1))
    const gates=[gate]
    if(visual.includes(n+1)) gates.push(visualGate)
    if([68,69,70,71,76,77].includes(n+1) && last) gates.push('Live proof needs authorized equipment and targets.')
    if(s.id==='BO-77' && last) gates.push('Full coverage only. A reduced release declares its own required cases.')
    const feature=slug(plan.features.find(f=>f.key===t.feature).title)
    return {id,component:s.id,title:t.title+' — '+title,lane:t.lane,feature,complexity,
      priority:s.id==='BO-77'&&!last ? 1 : priority[t.priority],
      kind:!i?'contract':last?'consumer':'operation',owner_paths:[path],symbol,
      phase:0,depends_on:needs,serializes_with:[],suggested_after:[],gates,tracker:numbers[id]??null}
  })
})
assert.equal(capabilities.size,113)
assert.equal(sources.length,78)
assert.equal(history.length,78)
assert.equal(new Set(tickets.map(t=>t.title)).size,tickets.length)
const index = new Map(tickets.map(t=>[t.id,t]))
assert.equal(index.size,tickets.length)
const capstone=ids(byId(sources,'BO-77')).at(-1)!
// One reproducible explanation of this plan. A tied path never implies a scheduling preference.
export function planPaths(rows:{id:string, depends_on:string[]}[], end:string){
  const edges=new Map(rows.map(t=>[t.id,t.depends_on]))
  assert.equal(edges.size,rows.length,'duplicate ticket')
  const visiting = new Set<string>()
  const routes = new Map<string,string[]>()
  function walk(id:string):string[]{
    const parents=edges.get(id)
    assert(parents && !visiting.has(id),'missing or cyclic '+id)
    if(routes.has(id))return routes.get(id)!
    visiting.add(id)
    // The smallest immediate predecessor ID wins equal depths, independent of input order.
    let best:string[]=[]
    for(const predecessor of parents.toSorted()){
      const path=walk(predecessor)
      if(path.length>best.length)best=path
    }
    const route=[...best,id]
    visiting.delete(id)
    routes.set(id,route)
    return route
  }
  walk(end)
  assert.equal(routes.size,edges.size,'orphan outside full coverage report')
  return routes
}
const routes=planPaths(tickets,capstone)
const critical_path=routes.get(capstone)!
for(const t of tickets)t.phase=routes.get(t.id)!.length
for(const t of tickets){
  assert(new Set(t.depends_on).size===t.depends_on.length && t.depends_on.length<=50)
  assert(tickets.filter(u=>u.depends_on.includes(t.id)).length<=50)
}
assert(Object.keys(numbers).every(id=>index.has(id)) && new Set(Object.values(numbers)).size===Object.keys(numbers).length)
const product_features=plan.features.map(f=>({slug:slug(f.title),label:f.title,
  ticket_ids:tickets.filter(t=>t.feature===slug(f.title)).map(t=>t.id)}))
assert.deepEqual(product_features.flatMap(f=>f.ticket_ids).sort(),tickets.map(t=>t.id).sort())
const workstreams=Object.entries(lanes).map(([name,icon])=>({name,icon,summary:'V1 '+name.toLowerCase()+' work',label:'lane:'+name.toLowerCase()}))
export const graph={version:1,plan_version:'v1-research-1',researched_at_commit:'2b3933dabae1a6fc426da9d8b853c66b510d9763',
  capstone,critical_path,product_features,workstreams,contains:product_features.map(f=>({parent:'feature:'+f.slug,children:f.ticket_ids})),
  label_projection:{workstreams:Object.fromEntries(workstreams.map(l=>[l.name,l.label]))},
  creatable_labels:[...workstreams.map(l=>l.label),...product_features.map(f=>'feature:'+f.slug)],
  tickets}
export function schedule(limit:number){
  const finish=new Map<string,number>()
  const slots = Array.from({length:limit},()=>0)
  let now=0
  while(finish.size<tickets.length) {
    const ready=tickets.filter(t=>!finish.has(t.id)&&t.depends_on.every(d=>finish.has(d)&&finish.get(d)!<=now))
      .sort((a,b)=>a.priority-b.priority || a.phase-b.phase || a.id.localeCompare(b.id))
    for(let i=0;i<slots.length&&ready.length;i++) if(slots[i]<=now){
      const t=ready.shift()!
      slots[i]=now+[0,1,2,4][t.complexity]
      finish.set(t.id,slots[i])
    }
    now=Math.min(...slots.filter(end=>end>now))
    assert(Number.isFinite(now))
  }
  return Math.max(...slots)
}

export function allowedPaths(t: {owner_paths:string[]}) {
  const [owner]=t.owner_paths
  const suffix=extname(owner)
  const allowed=new Set([owner])
  if (/^\.(?:[mc]?ts|tsx|rs|js|mjs)$/.test(suffix) && !/\.(test|spec)\./.test(owner))
    allowed.add(owner.slice(0,-suffix.length)+'.test'+suffix)
  return allowed
}
