// One read-only projection for the order, list, graph and detail views.
export const repo = 'https://github.com/aiur-team/aiur'
export const root = 'docs/research/2026-12-15-aiur-v1-component-review/implementation'
export const api = 'https://api.github.com/repos/aiur-team/aiur'
export const states = {
  done: 'Complete', working: 'Working', review: 'PR open', draft: 'Draft PR', blocked: 'Blocked',
  available: 'Open', waiting: 'Waiting', planned: 'Planned', deferred: 'Deferred', closed: 'Closed', unknown: 'Unknown'
}

function expect(valid) { if (!valid) throw Error('Inconsistent build data') }
export function prepare(graph, order, sha) {
  expect(/^[a-f0-9]{40}$/.test(sha) && graph.version === 1)
  const source = new Map(graph.tickets.map(t => [t.id, t]))
  const tickets = [], known = new Set(), ids = new Set()
  const stages = order.map((stage, group) => {
    expect(stage.tickets.length && typeof stage.name === 'string' && typeof stage.benefit === 'string')
    for (const key of stage.tickets) {
      const t = source.get(key)
      expect(t && /^V1-\d{2}-[A-Z]$/.test(t.id) && /^BO-\d{2}$/.test(t.component))
      expect(!ids.has(key) && Number.isSafeInteger(t.tracker) && !known.has(t.tracker))
      expect(Array.isArray(t.depends_on) && new Set(t.depends_on).size === t.depends_on.length)
      expect(t.depends_on.every(d => ids.has(d)))
      expect(t.phase === 1 + Math.max(0, ...t.depends_on.map(d => source.get(d).phase)))
      const [name, ...action] = t.title.split(' — ')
      expect(name && action.length)
      ids.add(key)
      known.add(t.tracker)
      tickets.push({ id: t.id, n: t.tracker, name, title: action.join(' — '), group, rank: tickets.length + 1,
        owner: t.component, wave: t.phase, area: t.lane, points: t.complexity, priority: t.priority,
        feature: graph.product_features.find(f => f.slug === t.feature)?.label ?? t.feature,
        need: t.depends_on.map(x => source.get(x).tracker), operation: t.symbol, path: t.owner_paths[0] })
    }
    return { name: stage.name, benefit: stage.benefit, group }
  })
  expect(tickets.length === graph.tickets.length && tickets.length > 0)
  return { sha, tickets, stages, critical: graph.critical_path.map(x => source.get(x).tracker) }
}

// Discard free text, authors and branch URLs from issues and PRs. Only explicit progress labels
// count as a percentage. Text mentions of related tickets are not work links.
export function observation(raw) {
  const names = raw.labels.map(l => typeof l === 'string' ? l : l.name)
  expect(!raw.pull_request && Number.isSafeInteger(raw.number) && ['open','closed'].includes(raw.state))
  expect(Number.isFinite(Date.parse(raw.updated_at)))
  const readings = names.map(s => /^progress:\s*(100|[0-9]{1,2})%$/i.exec(s)?.[1]).filter(Boolean)
  return { n: raw.number, time: raw.updated_at, closed: raw.state === 'closed',
    complete: raw.state === 'closed' && raw.state_reason === 'completed',
    tags: names.filter(x => /^(agent:(?:in-progress|blocked|todo|review|working)|human:todo|needs-triage|donate:open)$/.test(x)).sort(),
    percent: readings.length === 1 ? Number(readings[0]) : null }
}
export function workLinks(plan, pulls) {
  const ids = new Set(plan.tickets.map(t => t.n))
  return pulls.flatMap(p => {
    if ((!p.merged_at && p.state !== 'open') || p.base?.ref !== 'v1' || !Number.isSafeInteger(p.number)) return []
    const branch = /^(?:donate|fix|build|test|feat|chore|docs)\/(\d+)(?:[-/]|$)/.exec(p.head?.ref ?? '')
    const refs = [...(p.body || '').matchAll(/^(?:closes|fixes|resolves|implements|addresses)[ \t]+#(\d+)\b/gim)]
    const ns = branch ? [Number(branch[1])] : [...new Set(refs.map(m => Number(m[1])))]
    // A single, standalone Refs line is the contributor convention. Discard
    // ambiguous references and research cross-links to unrelated work.
    if (!ns.length && !/^(?:docs|research|spec)\//.test(p.head?.ref ?? '')) {
      const tags = [...new Set([...(p.body ?? '').matchAll(/^refs? +#(\d+)\s*$/gim)].map(m=>Number(m[1])))]
      if (tags.length === 1) ns.push(tags[0])
    }
    return ns.filter(n => ids.has(n)).map(n => ({ n, number: p.number, merged: !!p.merged_at, draft: p.draft === true }))
  })
}
export function capture(plan, raw, prs, checked) {
  const ns = new Set(plan.tickets.map(t => t.n))
  const issues = raw.filter(r => ns.has(r.number)).map(observation)
  expect(issues.length === ns.size && new Set(issues.map(r => r.n)).size === ns.size)
  expect(Number.isFinite(Date.parse(checked)))
  return { checked, issues, prs: workLinks(plan, prs) }
}

export function project(plan, saved) {
  const facts = new Map(saved.issues.map(t => [t.n, t]))
  const by = new Map()
  const data = plan.tickets.map(t => {
    const f = facts.get(t.n), tags = f?.tags ?? []
    const prs = saved.prs.filter(p => p.n === t.n && !p.merged)
    const landed = saved.prs.filter(p => p.n === t.n && p.merged)
    const done = t.need.filter(n => by.get(n)?.state === 'done').length
    const state = !f ? 'unknown' : f.complete ? 'done' : f.closed ? 'closed' :
      ['BO-70','BO-71'].includes(t.owner) ? 'deferred' :
      tags.includes('agent:blocked') ? 'blocked' :
      prs.some(p=>!p.draft) ? 'review' : prs.length ? 'draft' :
      tags.includes('agent:in-progress') || tags.includes('agent:working') ? 'working' :
      tags.includes('human:todo') || tags.includes('needs-triage') ? 'planned' :
      done < t.need.length ? 'waiting' : tags.includes('donate:open') || tags.includes('agent:todo') ? 'available' : 'planned'
    const task = { ...t, time: f?.time, state, done, next: [], prs, landed, tags, percent: state === 'done' ? 100 : f?.percent ?? null }
    for (const n of t.need) by.get(n).next.push(task.n)
    by.set(t.n, task)
    return task
  })
  const groups = plan.stages.map(stage => ({ ...stage, tickets: data.filter(t=>t.group === stage.group) }))
  return { by, data, groups, edges: data.reduce((v,t)=>v+t.need.length,0), owners: [...new Set(data.map(t=>t.owner))] }
}

export function chain(by, n) {
  const depth = new Map([[n,0]])
  for (const direction of ['need','next']) {
    const q=[n]
    for (const x of q) for (const y of by.get(x)[direction]) {
      if (!depth.has(y)) { depth.set(y, depth.get(x) + 1); q.push(y) }
    }
  }
  return depth
}

export function filterTasks(data, { group, query, state, scope }) {
  const words = query.toLowerCase().replace(/#/g,'').trim().split(/\s+/)
  return data.filter(t => (group === -1 || t.group === group) &&
    (!scope || scope.has(t.n)) && (!state || state === t.state) &&
    words.every(w => [t.n,t.title,t.name,t.id,t.owner,t.area,t.feature,t.operation,t.path]
      .some(v => String(v ?? '').toLowerCase().includes(w))))
}
