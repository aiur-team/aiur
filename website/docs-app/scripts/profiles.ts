import assert from 'node:assert/strict'
import { records, modes } from '../../../docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/steering/records.mts'
import { isDeferred } from '../../../docs/research/2026-12-15-aiur-v1-component-review/implementation/tools/presentation.mjs'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

interface Story {
  id: string
  value: string
  detail: string
  why: string
  dashboard: string
  data: string
  metric: string
  actors: string[]
  messages: string[]
}
interface Port { entry: string, cli?: string, effect: string }
interface Surface extends Port {
  capability: string, owner: string, kind: string, reason: string, more?: Port[], cliProposals?: (Port & { cli: string, help: string })[]
}
interface Review {
  id: string, contract: string, level: number, mode: string, language: string,
  references: [string, string, string, string][]
}

const projects: Record<string, string> = {
  gascity: 'Gas City', gastown: 'Gas Town', beads: 'Beads', symphony: 'Symphony',
  'agent-orchestrator': 'Agent Orchestrator', paperclip: 'Paperclip', superplane: 'SuperPlane',
  LoopForge: 'LoopForge', superpowers: 'Superpowers', gstack: 'gstack', aiur: 'Aiur V0'
}

// Keep the public editorial layer small. Interface names, research and levels
// have one source in the reviewed component plan.
export function profiles(root: string, research: string) {
  const read = (file: string) => JSON.parse(readFileSync(resolve(root, file + '.json'), 'utf8'))
  const guidance = records(resolve(root, research, 'implementation/integration/steering'))
  const stories: Story[] = ['01-20','21-40','41-60','61-78']
    .flatMap(f => read('website/docs-app/components/profiles/' + f))
  const pins: Record<string, string> = read(research + '/studies/shell/pins')
  const surfaces: Surface[] = read(research + '/implementation/integration/interfaces')
  const reviews: Review[] = ['01-13','14-26','27-39','40-52','53-65','66-78']
    .flatMap(f => read(research + '/implementation/sources/' + f))
  assert.deepEqual(stories.map(s => s.id), reviews.filter(r => !isDeferred(r.id)).map(r => r.id), 'Missing or duplicate component guide')
  assert.equal(new Set(stories.map(s => s.value)).size, stories.length)
  assert.equal(new Set(surfaces.map(s => s.capability)).size, 113)
  return (id: string, members: string[]) => {
    const { level, mode, language, contract, references } = reviews.find(r => r.id === id)!
    const peers = references.map(([project, file, action, lesson]) => {
      const repo = Object.keys(pins).find(k => k.endsWith('/' + project))
      assert(repo && /^[a-f0-9]{40}$/.test(pins[repo]) && projects[project], id + ' ' + project)
      return { project: projects[project], url: 'https://github.com/' + repo + '/blob/' + pins[repo] + '/' + file,
        action, lesson }
    })
    const entries = surfaces.filter(p => p.owner === id)
    assert.deepEqual(entries.map(p => p.capability).sort(), [...members].sort(), id + ' interfaces')
    const ports = entries.flatMap(({ entry, effect, cli, more }) => [{ entry, effect, cli }, ...(more ?? [])])
    const rule = guidance.find(r => r.id === id)!
    const host = { label: modes[rule.mode], preference: rule.preference, boundary: rule.boundary }
    // Check the sources and interface ownership for every proposal before publishing any guide.
    if (isDeferred(id)) return
    const story = stories.find(s => s.id === id)!
    assert(story && story.actors.length === 3 && story.messages.length === 4, id)
    for (const field of [story.value, story.detail, story.why, story.dashboard, story.metric, story.data,
      ...story.actors, ...story.messages]) {
      assert(field?.trim() && !/[<>\n]/.test(field), id + ' missing or unsafe guide text')
    }
    return { story, level, mode, language, contract, peers, entries, ports, host }
  }
}
