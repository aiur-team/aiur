import { BUILD_ORDER_CONTRACT, BUILD_ORDER_VERSION } from './aiur-build-order/contract.js'
import { parseBuildOrder } from './aiur-build-order/parse.js'
import { renderGraph } from './aiur-build-order/graph.js'
import { escapeHtml } from './aiur-build-order/html.js'

// Publish the planning pack without inventing tracker issues, start times or progress.
export function wire(plan) {
  const title = plan.title || 'Aiur component build order'
  const id = 'aiur-component-library'
  const edges = []
  const gateKeys = new Set()
  const waves = new Map()
  const lanes = new Map()
  const progress = { status: 'unknown', reason: 'This proposal has no live execution data.' }
  const tickets = plan.tickets.map(t => {
    if (!lanes.has(t.lane)) lanes.set(t.lane, {
      key: t.lane, title: t.lane, label: null, icon: null, hue: null, order: lanes.size, progress
    })
    if (!waves.has(t.wave)) waves.set(t.wave, { index: t.wave, tickets: [], starts_at: null, ends_at: null })
    waves.get(t.wave).tickets.push(t.id)
    // In Aiur's published format the dependent points to its prerequisite.
    for (const kind of ['depends_on', 'serializes_with', 'suggested_after', 'gates']) {
      for (const to of t[kind] || []) {
        if (kind === 'gates') gateKeys.add(to)
        edges.push({ from: t.id, to, kind, state: kind === 'depends_on' ? 'unknown' : null, source: 'pack' })
      }
    }
    return {
      id: t.id, title: t.title, component: t.component, impact: t.impact, number: null, url: null,
      kind: t.id === plan.capstone ? 'capstone' : 'executable', provenance: 'planned',
      epic: t.epic, feature: t.feature, lane: t.lane, phase: null, wave: t.wave, complexity: t.complexity,
      points: null, estimate_hours: null, status: 'planned', progress_percent: null,
      started_at: null, ended_at: null
    }
  })
  const ticketIds = new Set(tickets.map(t => t.id))
  for (const { parent, children } of plan.contains || []) {
    // The wire schema permits ticket endpoints only. Keep grouping metadata separately.
    if (!ticketIds.has(parent)) continue
    for (const to of children) {
      if (ticketIds.has(to)) edges.push({ from: parent, to, kind: 'contains', state: null, source: 'pack' })
    }
  }
  return {
    contract: BUILD_ORDER_CONTRACT, contract_version: BUILD_ORDER_VERSION, build_order_id: id,
    title, repository: null, generated_at: plan.generated_at || new Date().toISOString(),
    root: { id, title, number: null, url: null, epic: null, plan_version: 1, researched_at_commit: null },
    sources: { pack: { status: 'known' }, tracker: { status: 'unknown', reason: 'Unfiled proposal.' }, progress },
    epics: plan.epics.map(e=>({...e,progress})), features: plan.features.map(f=>({...f,progress})), lanes: [...lanes.values()], tickets, edges, contains: plan.contains || [],
    gates: [...gateKeys].map(key => ({ key, title: key, owner: null, resolution_criteria: null, status: 'open' })),
    waves: [...waves.values()].sort((a, b) => a.index - b.index),
    critical_path: { status: 'known', tickets: plan.critical_path, hours: null, reason: null },
    progress
  }
}

// Project the requested tickets before layout, retaining the original wave numbers.
export function graph(plan, ids = null) {
  const doc = wire(plan)
  const selected = new Set(ids ?? doc.tickets.map(t => t.id))
  doc.tickets = doc.tickets.filter(t => selected.has(t.id))
  if (!doc.tickets.length) return ''
  const used = new Set(doc.tickets.map(t => t.lane))
  doc.lanes = doc.lanes.filter(l => used.has(l.key))
  doc.waves = doc.waves.map(w => ({ ...w, tickets: w.tickets.filter(id => selected.has(id)) }))
    .filter(w => w.tickets.length)
  doc.critical_path.tickets = doc.critical_path.tickets.filter(id => selected.has(id))
  doc.edges = doc.edges.filter(e => e.kind === 'depends_on' && selected.has(e.from) && selected.has(e.to))
  doc.gates = []

  const parsed = parseBuildOrder(doc)
  if (!parsed.ok) throw new Error(parsed.error.message)
  // Show the published plan alone. The native banner, summary and five-edge legend
  // describe live sources and edge types that this focused diagram does not show.
  const title = doc.title.replace(/\s+build order$/i, '')
  const svg = renderGraph({ ...parsed.document, title, status: doc.sources.pack.status })
  const tickets = new Map(doc.tickets.map(t => [escapeHtml(t.id), t]))
  const count = (n, unit) => `${n} ${unit}${n === 1 ? '' : 's'}`
  const desc = `${count(tickets.size, 'ticket')} across ${count(doc.waves.length, 'wave')}. Arrows point to prerequisites.`
  const legendY = svg.match(/data-section="legend" transform="translate\(\d+ (\d+)\)/)?.[1]
  return svg
    .replace('role="img"', 'role="group"')
    .replace(/(<desc [^>]+>).*?<\/desc>/, `$1${desc}</desc>`)
    .replace(/<text class="aiur-bo-graph-summary".*?<\/text>/, '')
    .replace(/<text class="aiur-bo-node-percent".*?<\/text>/g, '')
    .replace(/<g class="aiur-bo-graph-node" data-ticket="([^"]+)"[^>]*>/g, (tag, id) => {
      const t = tickets.get(id)
      const title = escapeHtml(t.title)
      const complexity = escapeHtml(t.complexity)
      const label = `${id}, ${title}, wave ${t.wave}, complexity ${complexity} of 5`
      return `${tag.slice(0, -1)} role="button" tabindex="0" aria-label="${label}" data-impact="${escapeHtml(t.impact)}" data-complexity="${complexity}"><title>${title}</title>`
    })
    .replace(/<g class="aiur-bo-legend [\s\S]*$/, '</svg>')
    .replace(/viewBox="0 0 (\d+) \d+" width="\d+" height="\d+"/, (box, width) => {
      return legendY ? `viewBox="0 0 ${width} ${legendY}" width="${width}" height="${legendY}"` : box
    })
}

// A visual filter over the authorized plan. Keep direct outside blockers distinguishable.
export function scopeSlice(members){
 const inside=new Set(members.map(t=>t.id));
 const external=new Set(members.flatMap(t=>t.depends_on).filter(k=>!inside.has(k)));
 return {ids:[...inside,...external],external};
}
