import { strict as assert } from 'node:assert'
import { glyph } from '../../src/home/glyphs.js'
import type { Stage } from './journeys'

// Archify names map to the same outline glyphs used by the component cards.
const icons: Record<string,string> = {
  active:'progress-bar', ai:'sparkles', backend:'cog-6-tooth', bell:'bell', bookmark:'book-open', bot:'agent',
  brain:'academic-cap', briefcase:'folder-open', bucket:'archive-box', cache:'circle-stack',
  calendar:'calendar-days', chart:'chart-bar', clock:'watch-face', cloud:'globe-alt',
  database:'circle-stack', decision:'arrows-right-left', doc:'document-text', download:'inbox-stack',
  edit:'document-check', external:'arrow-top-right-on-square', eye:'computer-desktop',
  failure:'exclamation-triangle', filter:'adjustments-horizontal', flag:'check',
  frontend:'window', gateway:'server-stack', globe:'globe-alt', key:'shield-check',
  lock:'lock-closed', mail:'envelope', messagebus:'signal', mobile:'device-phone-mobile',
  person:'user-circle', queue:'queue-list', search:'magnifying-glass', security:'shield-check',
  server:'server', start:'play-circle', stop:'pause-circle', success:'check-badge', sync:'arrow-path',
  terminal:'command-line', tool:'wrench', upload:'arrow-up-tray', waiting:'pause-circle', webhook:'bolt'
}

interface Vertex {
  id: string
  row: number
  col: number
  icon: string
  label: string
  sublabel: string
  emphasis?: boolean
  tag?: string
}
interface Connection {
  from: string
  to: string
  label: string
  variant?: 'dashed' | 'emphasis' | 'security'
}
interface Document {
  schema_version: number
  diagram_type: string
  meta: { title:string, output:string, quality_profile:string }
  components: Vertex[]
  connections: Connection[]
}
export interface Architecture {
  title:string
  rows: (Vertex & { symbol:string })[][]
  links: (Connection & { delay:number })[]
  stage?: { id:string, title:string }
}

// Send one short pulse along each primary handoff. Simultaneous inputs share
// a start time. A conditional path stays dashed until the reader follows it.
function routeTimings(links:Connection[]) {
  const arrived = new Map<string,number>()
  const main = links.filter(link=>link.variant!=='dashed')
  for (let pass=0; pass<=main.length; pass++) {
    let changed = false
    for (const {from,to} of main) {
      const step = (arrived.get(from) ?? 0) + 1
      if (step > (arrived.get(to) ?? 0)) {
        arrived.set(to,step)
        changed = true
      }
    }
    if (!changed) break
    assert(pass<main.length,'Mark a return edge as conditional')
  }
  const interval = Math.min(680, Math.floor(3100 / Math.max(1,...arrived.values())))
  return links.map(link=>({...link, delay:440+(arrived.get(link.from) ?? 0)*interval}))
}

// Link an example to the stage where this handoff is easiest to see.
// Most guides demonstrate the first use. A few illustrate a later decision.
const illustratedStage:Record<string,string> = {
  tickets:'launch', budget:'launch', listeners:'handoff', events:'handoff'
}

// A tool guide keeps its place in the same graph. The highlighted node points
// to the tool's actual contract. Graphs outside the example have no stage link.
export function readArchitectures(
  documents: Document[], groups: {slug:string, members:string[]}[], steps: Stage[]
) {
  const result: Record<string,Architecture> = {}
  for (const { schema_version, diagram_type, meta, components, connections } of documents) {
    const slug = meta.output.replace(/\.architecture\.html$/, '')
    const group = groups.find(g => g.slug===slug)
    assert(group && !result[slug] && schema_version===1 && diagram_type==='architecture', slug)
    assert(meta.title && meta.quality_profile==='showcase', slug)
    const nodes = new Map(components.map(node => [node.id, node]))
    assert(nodes.size===components.length && nodes.size >= 3, slug)
    for (const tool of group.members) assert(nodes.has(tool), slug+' missing '+tool)
    const rows: Architecture['rows'] = []
    for (const node of components) {
      assert(node.id && node.label && node.sublabel && Object.hasOwn(icons,node.icon), slug+' at '+node.id)
      assert(Number.isInteger(node.row) && node.row>=0 && node.row<=rows.length, slug+' invalid row at '+node.id)
      const symbol = icons[node.icon]
      glyph(symbol)
      const row = rows[node.row] ??= []
      assert(node.col===row.length && node.col<3, slug+' out of order at '+node.id)
      row.push({ ...node, symbol })
    }
    const seen = new Set<string>()
    for (const link of connections) {
      const a = nodes.get(link.from), b = nodes.get(link.to)
      // The responsive layout routes a handoff between neighbors or adjacent
      // ranks. Longer jumps would cut through a card as its text wraps.
      assert(a && b && link.label && (a.row===b.row ? Math.abs(a.col-b.col)===1 : Math.abs(a.row-b.row)===1),
        slug+' invalid edge '+link.from+' to '+link.to)
      const key = [a.id,b.id].sort().join('/')
      assert(!seen.has(key), slug+' duplicate edge '+key)
      seen.add(key)
    }
    const reached = new Set([components[0].id])
    for (const id of reached) for (const {from,to} of connections) {
      if (from===id) reached.add(to)
      if (to===id) reached.add(from)
    }
    assert.equal(reached.size, nodes.size, slug+' disconnected node')
    const sameTool = steps.filter(s=>s.tools.some(([component])=>component===slug))
    const target = illustratedStage[slug]
    const at = target ? sameTool.find(s=>s.id===target) : sameTool[0]
    assert(!target || at, slug+' missing example in '+target)
    result[slug] = {
      title: meta.title, rows, links: routeTimings(connections),
      ...(at ? {stage: {id:at.id, title:at.title}} : {})
    }
  }
  assert.deepEqual(Object.keys(result).sort(),groups.map(g => g.slug).sort(),'Every guide needs an architecture')
  return result
}
