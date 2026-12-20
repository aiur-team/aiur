import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineLoader } from 'vitepress'
import { assemble, research } from '../scripts/audit'

// Keep the short reference tied to the same proposal, skill routes and filed example as the full guide.
const descriptions: Record<string, string> = {
  'agent-runner': 'Starts one task and recovers its result.',
  'provider-adapters': 'Translate provider events and errors.',
  'agent-roles': 'Check tools and deliver required instructions.'
}

function load() {
  const root = resolve('../..')
  const { entries, skills } = assemble(root)
  const runner = entries.find(e => e.summary.id === 'BO-01')!
  const capabilities = runner.capabilities.map(({ id, name }) => {
    if (!descriptions[id]) throw Error('Review the short description for ' + id)
    return { name, description: descriptions[id] }
  })
  const guides = skills.get(runner.summary.id)!.when!.map(([cue, id]) => {
    const target = entries.find(e => e.summary.id === id)!.summary
    return { cue: cue[0].toLowerCase() + cue.slice(1), slug: target.slug, skill: target.skill }
  })
  const port = runner.profile.entries.find(p => p.entry === 'agent.run')
  if (!port?.cli || !('packet' in port)) throw Error('Review the proposed Agent Runner command')
  const graph = JSON.parse(readFileSync(resolve(root, research, 'implementation/graph.json'), 'utf8'))
  const example = graph.tickets.find((t: {id: string}) => t.id === port.packet)
  if (example?.component !== runner.summary.id || example.kind !== 'consumer' ||
      !example.owner_paths[0].includes('/examples/') || !example.tracker || !example.symbol) {
    throw Error('Review the Agent Runner command and its assigned example')
  }
  return { capabilities, guides, cli: port.cli, symbol: example.symbol, issue: example.tracker }
}

declare const data: ReturnType<typeof load>
export { data }
export default defineLoader({
  watch: ['library/src/catalog.json', 'implementation/graph.json', 'implementation/integration/interfaces.json',
    'implementation/integration/skill-links.json', 'plan.json'].map(file => '../../../' + research + '/' + file),
  load
})
