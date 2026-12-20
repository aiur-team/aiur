import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineLoader } from 'vitepress'
import { assemble, research } from '../scripts/audit'

// The plan assigns the role check to session setup and the example to a consumer.
function load() {
  const root = resolve('../..')
  const { entries } = assemble(root)
  const runner = entries.find(e => e.summary.id === 'BO-01')!
  const port = runner.profile.entries.find(p => p.entry === 'agent.run')
  if (!port?.cli || port.kind !== 'operation' || port.effect !== 'execute' || !('packet' in port)) {
    throw Error('Review the proposed Agent Runner command')
  }
  const role = runner.profile.entries.find(p => p.capability === 'agent-roles')
  if (role?.kind !== 'export' || role.effect !== 'preview' || !('packet' in role)) {
    throw Error('Review the proposed Agent Runner role preview')
  }
  const graph = JSON.parse(readFileSync(resolve(root, research, 'implementation/graph.json'), 'utf8'))
  const session = graph.tickets.find((t: {id: string}) => t.id === role.packet)
  if (session?.component !== runner.summary.id || session.symbol !== 'openSession') {
    throw Error('Check whether the role preview now has its own implementation task')
  }
  const example = graph.tickets.find((t: {id: string}) => t.id === port.packet)
  if (example?.component !== runner.summary.id || example.kind !== 'consumer' ||
      !example.owner_paths[0].includes('/examples/') || !example.tracker || !example.symbol) {
    throw Error('Review the Agent Runner command and its assigned example')
  }
  return { cli: port.cli, symbol: example.symbol, issue: example.tracker, rolePreview: role.entry }
}

declare const data: ReturnType<typeof load>
export { data }
export default defineLoader({
  watch: ['library/src/catalog.json', 'implementation/graph.json', 'implementation/integration/interfaces.json',
    'implementation/integration/skill-links.json', 'plan.json'].map(file => '../../../' + research + '/' + file),
  load
})
