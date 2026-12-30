import { bindings, catalog } from './formal/catalog.mts'
import { assign } from '../components/group-runner/examples/assignment.mts'
import { allowedPaths, graph } from './research/2026-12-15-aiur-v1-component-review/implementation/tools/graph.mts'
import { readLoginProfiles } from './research/2026-12-15-aiur-v1-component-review/implementation/tools/additions.mjs'
import { deferredNotice, pilot } from './research/2026-12-15-aiur-v1-component-review/implementation/launch/order.mts'

type Guides = {
  ticketFor(id: string): typeof graph.tickets[number] | undefined
  donate: ReadonlyMap<number, string>
  card(role: string): string
  ref(id: string): string
  order(id: string): string
  reuse(id: string): string
}

/** Bind the existing packet to either its rollout entry or a separately approved standalone parent. */
export function assignBrief(file: string | undefined, guides: Guides) {
  assign(file, {
    card: guides.card, standalone,
    known: id => !!(guides.ticketFor(id) ?? readLoginProfiles(id) ?? composition(id)),
    original(id) {
      const t = guides.ticketFor(id)
      if (!t) return
      const deferred = deferredNotice(t.component)
      return {
        title: guides.ref(t.id) + ' · ' + t.title, paths: [...allowedPaths(t)],
        gates: [deferred, ...t.gates].filter(Boolean), order: guides.order(t.id), reuse: guides.reuse(t.id),
        direct: !guides.donate.has(t.tracker) && !pilot.includes(t.id) && !deferred && t.id !== graph.capstone,
      }
    },
  })
}

/** Resolve an existing composition by its filed issue. No rollout rank or permission is implied. */
function composition(issue: string) {
  const owner = bindings.get(issue)
  return catalog.find(row => !row.graph && !row.held && row.id === owner &&
    row.tickets.length === 1 && row.tickets[0] === '#' + issue)
}

/** Match a lead's reference against the same owner and specification used by Verify. */
function standalone(issue: string, followUp: number, reference: unknown) {
  const row = composition(issue)
  if (!row || !row.source.startsWith('../spec/') || !reference || typeof reference !== 'object') return
  const source = 'docs/' + row.source.slice(3)
  const fields = new Map(Object.entries(reference))
  const needs: unknown = fields.get('needs')
  if (fields.size !== 2 || fields.get('source') !== source || !Array.isArray(needs) ||
    !needs.includes(Number(issue)) || needs.includes(followUp) ||
    needs.some(id => !Number.isSafeInteger(id) || id <= 0) || new Set(needs).size !== needs.length) return
  return {
    source, title: 'Standalone · ' + row.name + ' · ' + source, paths: [], gates: [],
    order: 'Prerequisites · #' + needs.join(', #') + '\nOutside automatic pickup. No build position.',
    reuse: 'Use the existing ' + row.name + ' contract. Test the follow-up separately from its parent model.',
  }
}
