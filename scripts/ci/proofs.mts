import { readFileSync } from 'node:fs'
import { bindings, files, flows, obligations } from '../../docs/formal/catalog.mts'
import { ts } from '../api-docs/inspect.mts'
import { design, review } from './inputs.mts'
import type { Tree } from './revisions.mts'

type Ticket = { id: string, owner_paths: string[] }
const ownerPaths = new Map<string,string>()
const graph = JSON.parse(readFileSync(design + 'graph.json', 'utf8'))
for (const packet of graph.tickets as Ticket[]) {
  for (const path of packet.owner_paths) ownerPaths.set(path, packet.id)
}
const inventory = JSON.parse(readFileSync(review + 'inventory.json', 'utf8')) as { component: string, id: string }[]
const owners = new Map(inventory.map(row => [row.component, row.id]))
const shared = new Set(['docs/formal/catalog.mts','components/verify/tools/models.mts','components/verify/tools/check.mts',
  'checks/verify-models.mjs','checks/run-formal.mjs', design + 'graph.json', design + 'integration/groups.json',
  review + 'inventory.json', design + 'additions/login-profiles/component.json'])

// Read the contract's own handoff declarations without evaluating a model to decide if it should run.
function flowTickets(path: string, source: string) {
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest)
  const tickets: string[] = []
  function visit(node: import('typescript').Node) {
    if (ts.isPropertyAssignment(node) && node.name.getText(file).replace(/["']/g, '') === 'owners'
      && ts.isObjectLiteralExpression(node.initializer)) {
      for (const field of node.initializer.properties) {
        if (!ts.isPropertyAssignment(field)) return
        const key = field.name.getText(file).replace(/["']/g, '')
        const ticket = obligations.get(key)
        if (!ticket) return
        tickets.push(ticket)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  return tickets
}

/** Match an implementation to its packet. For a shared file, include all handoffs of that owner. */
export function modelsFor(tree: Tree, inputs: Set<string>) {
  const models = new Set<string>(), packets = new Set<string>(), broad = new Set<string>()
  for (const input of inputs) {
    if (shared.has(input)) return [...files.keys()].sort()
    if (input.startsWith('docs/formal/')) {
      const local = input.slice('docs/formal/'.length)
      for (const [id, path] of files) if (local === path || local.startsWith(path.slice(0, -4) + '/')) models.add(id)
      continue
    }
    const path = input.startsWith(design) ? input.slice(design.length) : ''
    const packet = ownerPaths.get(input) ?? /^tickets\/(V1-\d\d-[A-Z])\.md$/.exec(path)?.[1]
    const direct = /^components\/(BO-\d\d)\.md$/.exec(path)?.[1]
    const slug = /^components\/([^/]+)\//.exec(input)?.[1]
    const id = packet ? bindings.get(packet) : direct ?? (slug && (owners.get(slug) ?? bindings.get(slug.charAt(0).toUpperCase() + slug.slice(1))))
    if (!id || !files.has(id)) continue
    models.add(id)
    if (packet) packets.add(packet)
    else broad.add(id)
  }
  if (packets.size || broad.size) for (const flow of flows) {
    const path = 'docs/formal/' + files.get(flow)
    const refs = flowTickets(path, tree.get(path)?.code ?? '')
    if (refs.length < 2 || refs.some(ref => packets.has(ref) || broad.has(bindings.get(ref)!))) models.add(flow)
  }
  return [...models].sort()
}
