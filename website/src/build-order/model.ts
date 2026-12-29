// One read-only projection for the order, list, graph and detail views.
export const repo = 'https://github.com/aiur-team/aiur'
export const root = 'docs/research/2026-12-15-aiur-v1-component-review/implementation'
export const api = 'https://api.github.com/repos/aiur-team/aiur'
export const states = {
  done: 'Complete', working: 'Working', review: 'PR open', draft: 'Draft PR', blocked: 'Blocked',
  paused: 'Paused', feedback: 'Human review', rework: 'Rework', merging: 'Merging', landed: 'PR merged',
  available: 'Open', waiting: 'Waiting', planned: 'Planned', deferred: 'Deferred', closed: 'Closed', unknown: 'Unknown'
}

export const kinds = {contract:'Contracts', operation:'Operations', consumer:'Caller checks'}
export type Kind = keyof typeof kinds

export function isKind(value:unknown):value is Kind {
  return typeof value==='string' && Object.hasOwn(kinds,value)
}

type Draft = {
  id:string, title:string, kind:Kind, component:string, tracker:number, phase:number, depends_on:string[],
  lane:string, complexity:number, priority:number, feature:string, symbol:string, owner_paths:string[]
}
type Graph = {
  version:number, tickets:Draft[], critical_path:string[], product_features:{slug:string, label:string}[]
}
type Milestone = {name:string, benefit:string, tickets:string[]}
type Product = {name:string, owners:string[]}
type ProductGroup = {name:string, members:string[], capability?:{id:string}}
export type Plan = ReturnType<typeof prepare> & {products?:Product[], capstone?:string}
export type Saved = ReturnType<typeof capture>
export type Ticket = Plan['tickets'][number] & {
  state:keyof typeof states, alsoPaused:boolean, done:number, next:number[], unfinished:number[], time?:string, createdAt?:string, closedAt?:string, tags:string[],
  prs:Saved['prs'], landed:Saved['prs'], percent:number|null
}
export type Board = ReturnType<typeof project>
export type Issue = {
  number:number, updated_at:string, created_at?:string, closed_at?:string|null, labels:(string|{name:string})[], pull_request?:object,
  state:string, state_reason?:string|null
}
export type Pull = {
  number:number, updated_at:string, head:{ref:string}, base:{ref:string},
  state:string, merged_at:string|null, draft?:boolean, body?:string|null
}

function expect(valid:unknown): asserts valid { if (!valid) throw Error('Inconsistent build data') }
const deferred = new Set(['BO-70','BO-71'])

/** Keep the full graph visible. Its last report requires the deferred device applications. */
export function activeTickets(data:Ticket[], capstone:string) {
  return data.filter(t=>!deferred.has(t.owner) && t.id!==capstone)
}

/** Carry only public names and original ticket owners into the offline plan. */
export function productMap(tickets:{owner:string}[], inventory:{id:string,component:string}[], groups:ProductGroup[]): Product[] {
  const pending=new Set(tickets.map(t=>t.owner).filter(id=>!deferred.has(id)))
  const ids=new Map(inventory.map(row=>[row.component,row.id]))
  const names=new Set<string>()
  expect(ids.size===inventory.length && new Set(ids.values()).size===inventory.length)
  const products=groups.map(({name,members,capability})=>{
    expect(name && !names.has(name) && (members.length || capability?.id))
    names.add(name)
    const owners=members.map(member=>{
      const id=ids.get(member)
      expect(id && pending.delete(id))
      return id
    })
    return {name,owners}
  })
  expect(!pending.size)
  return products
}

/** Count only GitHub completions. A group without original tickets is outside that measure. */
export function productProgress(products:Product[], data:Pick<Ticket,'owner'|'state'>[]) {
  const done=new Set<string>(), pending=new Set<string>()
  for(const {owner,state} of data) (state==='done'?done:pending).add(owner)
  const complete=(id:string)=>done.has(id) && !pending.has(id)
  const tracked=products.filter(p=>p.owners.length)
  const tools=tracked.flatMap(p=>p.owners)
  return {
    complete:tracked.filter(p=>p.owners.every(complete)).length,total:products.length,
    partial:tracked.filter(p=>p.owners.some(id=>done.has(id)) && !p.owners.every(complete)).length,
    outside:products.length-tracked.length,tools:tools.filter(complete).length,active:tools.length,
    deferred:new Set(data.filter(t=>deferred.has(t.owner)).map(t=>t.owner)).size
  }
}

export function prepare(graph:Graph, order:Milestone[], sha:string) {
  expect(/^[a-f0-9]{40}$/.test(sha) && graph.version === 1)
  const source = new Map(graph.tickets.map(t => [t.id, t]))
  const tickets: {
    id:string, n:number, name:string, title:string, kind:Kind, group:number, rank:number, owner:string, wave:number,
    area:string, points:number, priority:number, feature:string, need:number[], operation:string, path:string
  }[] = []
  const known = new Set<number>(), ids = new Set<string>()
  const stages = order.map((stage, group) => {
    expect(stage.tickets.length && typeof stage.name === 'string' && typeof stage.benefit === 'string')
    for (const key of stage.tickets) {
      const t = source.get(key)
      expect(t && /^V1-\d{2}-[A-Z]$/.test(t.id) && /^BO-\d{2}$/.test(t.component))
      expect(!ids.has(key) && Number.isSafeInteger(t.tracker) && !known.has(t.tracker))
      expect(Array.isArray(t.depends_on) && new Set(t.depends_on).size === t.depends_on.length)
      expect(t.depends_on.every(d => ids.has(d)))
      expect(t.phase === 1 + Math.max(0, ...t.depends_on.map(d => source.get(d)!.phase)))
      const [name, ...action] = t.title.split(' — ')
      expect(name && action.length && isKind(t.kind))
      ids.add(key)
      known.add(t.tracker)
      tickets.push({ id: t.id, n: t.tracker, name, title: action.join(' — '), group, rank: tickets.length + 1,
        kind:t.kind, owner: t.component, wave: t.phase, area: t.lane, points: t.complexity, priority: t.priority,
        feature: graph.product_features.find(f => f.slug === t.feature)?.label ?? t.feature,
        need: t.depends_on.map(x => source.get(x)!.tracker), operation: t.symbol, path: t.owner_paths[0] })
    }
    return { name: stage.name, benefit: stage.benefit, group }
  })
  expect(tickets.length === graph.tickets.length && tickets.length > 0)
  return { sha, tickets, stages, critical: graph.critical_path.map(x => source.get(x)!.tracker) }
}

// Discard free text, authors and branch URLs from issues and PRs. Only explicit progress labels
// count as a percentage. Text mentions of related tickets are not work links.
export function observation(raw:Issue) {
  const names = raw.labels.map(l => typeof l === 'string' ? l : l.name)
  expect(!raw.pull_request && Number.isSafeInteger(raw.number) && ['open','closed'].includes(raw.state))
  expect(Number.isFinite(Date.parse(raw.updated_at)))
  const createdAt=raw.created_at, closedAt=raw.state==='closed' ? raw.closed_at ?? undefined : undefined
  for (const date of [createdAt,closedAt]) if (date!==undefined) {
    expect(typeof date==='string' && /^\d{4}-\d{2}-\d{2}T\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(date))
    const at = new Date(date)
    // Date.parse silently rolls dates such as February 30 into March.
    expect(at.getTime() <= Date.parse(raw.updated_at) && at.toISOString().slice(0,19) === date.slice(0,19))
  }
  if (createdAt && closedAt) expect(Date.parse(createdAt) <= Date.parse(closedAt))
  const readings = names.map(s => /^progress:\s*(100|[0-9]{1,2})%$/i.exec(s)?.[1]).filter(Boolean)
  const tags = names.flatMap(tag => {
    if (/^(?:aiur|agent):(?:blocked|paused)$/i.test(tag)) return [tag.toLowerCase()]
    return /^(?:agent:(?:in-progress|human-review|rework|merging|todo|review|working)|human:todo|needs-triage|donate:open)$/.test(tag) ? [tag] : []
  })
  return { n: raw.number, time: raw.updated_at, closed: raw.state === 'closed',
    ...(createdAt ? {createdAt} : {}), ...(closedAt ? {closedAt} : {}),
    complete: raw.state === 'closed' && raw.state_reason === 'completed',
    tags: tags.sort(),
    percent: readings.length === 1 ? Number(readings[0]) : null }
}
// Only the list next to the verb belongs to it. "Resolves #8 and #9 after #7" links 8 and 9.
function ticketList(sentence:string, allowRefs:boolean) {
  const start = /^(?:also\s+)?(closes|fixes|resolves|implements|addresses|refs?)\s+/i.exec(sentence)
  if (!start || (!allowRefs && /^refs?$/i.test(start[1]))) return []
  const list = /^#\d+\b(?:(?:,\s*(?:and\s+)?|\s+and\s+)(?:refs?\s+)?#\d+\b)*/i.exec(sentence.slice(start[0].length))
  return list ? [...list[0].matchAll(/#(\d+)/g)].map(m => Number(m[1])) : []
}

function linkedTickets(p:Pull, ids:Set<number>) {
  const ref = p.head?.ref ?? ''
  const branch = /^(donate|fix|build|test|feat|chore|docs|components)\/(\d+)(?:[-/]|$)/.exec(ref)
  const primary = Number(branch?.[2])
  if (branch && !ids.has(primary)) return []
  if (branch?.[1] === 'donate') return [primary]

  const body = p.body ?? ''
  const links = new Set<number>()
  for (const line of body.split(/\r?\n/)) {
    for (const [index,sentence] of line.split(/\.[ \t]+/).entries()) {
      const tickets = ticketList(sentence, !!branch && index === 0)
      if (!tickets.length) break
      if (branch && !tickets.includes(primary)) continue
      for (const n of tickets) links.add(n)
    }
  }
  if (branch) links.add(primary)
  if (!links.size && !/^(?:docs|research|spec)\//.test(ref)) {
    const tags = new Set([...body.matchAll(/^refs? +#(\d+)\s*$/gim)].map(m => Number(m[1])))
    if (tags.size === 1) return [...tags]
  }
  return [...links]
}
export function workLinks(plan:Plan, pulls:Pull[]) {
  const ids = new Set(plan.tickets.map(t => t.n))
  return pulls.flatMap(p => {
    if ((!p.merged_at && p.state !== 'open') || p.base?.ref !== 'v1' || !Number.isSafeInteger(p.number)) return []
    const ns = linkedTickets(p,ids)
    return ns.filter(n => ids.has(n)).map(n => ({ n, number: p.number, merged: !!p.merged_at, draft: p.draft === true }))
  })
}
export function capture(plan:Plan, raw:Issue[], prs:Pull[], checked:string) {
  const ns = new Set(plan.tickets.map(t => t.n))
  const issues = raw.filter(r => ns.has(r.number)).map(observation)
  expect(issues.length === ns.size && new Set(issues.map(r => r.n)).size === ns.size)
  expect(Number.isFinite(Date.parse(checked)))
  return { checked, issues, prs: workLinks(plan, prs) }
}

export function project(plan:Plan, saved:Saved) {
  const facts = new Map(saved.issues.map(t => [t.n, t]))
  const by = new Map<number,Ticket>()
  const data = plan.tickets.map(t => {
    const f = facts.get(t.n), tags = f?.tags ?? []
    const prs = saved.prs.filter(p => p.n === t.n && !p.merged)
    const landed = saved.prs.filter(p => p.n === t.n && p.merged)
    const done = t.need.filter(n => by.get(n)?.state === 'done').length
    // Count each ticket once. A blocker and a pause clear independently.
    const blocked = tags.includes('agent:blocked') || tags.includes('aiur:blocked')
    const paused = tags.includes('agent:paused') || tags.includes('aiur:paused')
    const state = !f ? 'unknown' : f.complete ? 'done' : f.closed ? 'closed' :
      deferred.has(t.owner) ? 'deferred' :
      blocked ? 'blocked' : paused ? 'paused' :
      tags.includes('agent:human-review') ? 'feedback' :
      tags.includes('agent:rework') ? 'rework' :
      tags.includes('agent:merging') ? 'merging' :
      prs.some(p=>!p.draft) ? 'review' : prs.length ? 'draft' :
      landed.length ? 'landed' :
      tags.includes('agent:review') ? 'feedback' :
      tags.includes('agent:in-progress') || tags.includes('agent:working') ? 'working' :
      done < t.need.length ? 'waiting' :
      tags.includes('human:todo') || tags.includes('needs-triage') ? 'planned' :
      tags.includes('donate:open') || tags.includes('agent:todo') ? 'available' : 'planned'
    // Preserve GitHub's completion. Follow completed inputs to the first unfinished one on each path.
    const unfinished = state === 'done' ? [...new Set(t.need.flatMap(n=>{
      const input=by.get(n)!
      return input.state==='done' ? input.unfinished : [n]
    }))] : []
    const task: Ticket = { ...t, time: f?.time, createdAt:f?.createdAt, closedAt:f?.closedAt, state, alsoPaused: state==='blocked' && paused,
      done, next: [], unfinished, prs, landed, tags, percent: state === 'done' ? 100 : f?.percent ?? null }
    for (const n of t.need) by.get(n)!.next.push(task.n)
    by.set(t.n, task)
    return task
  })
  const groups = plan.stages.map(stage => ({ ...stage, tickets: data.filter(t=>t.group === stage.group) }))
  return { by, data, groups, edges: data.reduce((v,t)=>v+t.need.length,0), owners: [...new Set(data.map(t=>t.owner))] }
}

export function chain(by:ReadonlyMap<number, Pick<Ticket,'need'|'next'>>, n:number) {
  const depth = new Map([[n,0]])
  for (const direction of ['need','next'] as const) {
    const q=[n]
    for (const x of q) for (const y of by.get(x)![direction]) {
      if (!depth.has(y)) { depth.set(y, depth.get(x)! + 1); q.push(y) }
    }
  }
  return depth
}

/** A held ticket counts once overall and once under each active control. */
export function matchesStatus(t:Ticket, state:string){
  if(state==='held')return t.state==='blocked'||t.state==='paused'
  if(state==='paused')return t.state==='paused'||t.alsoPaused
  if(state==='recheck')return t.unfinished.length>0
  return !state||state===t.state
}

export function filterTasks(data:Ticket[], { group, query, state, scope, kind }: {
  group:number, query:string, state:string, scope:Set<number>|null, kind?:Kind|''
}) {
  const words = query.toLowerCase().replace(/#/g,'').trim().split(/\s+/)
  return data.filter(t => (!kind || t.kind===kind) && (group === -1 || t.group === group) &&
    (!scope || scope.has(t.n)) && matchesStatus(t,state) &&
    words.every(w => [t.n,t.title,t.name,t.id,t.owner,t.area,t.feature,t.operation,t.path]
      .some(v => String(v ?? '').toLowerCase().includes(w))))
}
