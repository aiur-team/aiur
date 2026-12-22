import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { research } from './audit.ts'
import type { Example } from './journeys.ts'
import { catalog } from './usage.ts'

const kinds = ['Skill', 'CLI', 'Agent', 'Human', 'Code', 'Event', 'Listener', 'Automation'] as const
type Invocation = 'CLI' | 'Skill'
export type Action = {
  component: string
  owner: string
  actor: string
  title: string
  detail: string
} & ({ kind: Invocation, via: string } | { kind: Exclude<typeof kinds[number], Invocation>, via?: string })
type Fork = {
  paths: { label: string, actions: Action[] }[]
  join: string
} & ({ choice: string, parallel?: never } | { parallel: string, choice?: never })
export type Activity = Action | Fork

function text(value: unknown, field: string) {
  assert(typeof value === 'string' && value.trim(), 'Missing ' + field)
  assert(!/\b(?:Claude|Fable|Codex)\b/i.test(value), 'Use a model-neutral name in ' + field)
}

// Keep both branches in the walkthrough. Only the top level can fork.
function actionsIn(item: Activity, stage: string): Action[] {
  assert(item && typeof item === 'object', 'Invalid activity in ' + stage)
  if (!('paths' in item)) return [item]
  assert(('choice' in item) !== ('parallel' in item), 'Expected a choice or parallel paths in ' + stage)
  text(item.choice ?? item.parallel, stage + ' fork')
  text(item.join, stage + ' outcome')
  assert(Array.isArray(item.paths) && item.paths.length >= 2, 'Missing paths in ' + stage)
  return item.paths.flatMap(path => {
    text(path?.label, stage + ' path label')
    assert(Array.isArray(path.actions) && path.actions.length, 'Empty path in ' + stage)
    return path.actions
  })
}

type Port = { owner: string, cli?: string, more?: { cli?: string }[] }

export function readActivities(root: string, routes: Example[], source = catalog(root)): Record<string, Activity[]> {
  const read = (path: string) => JSON.parse(readFileSync(resolve(root, path), 'utf8'))
  const data: Record<string, Activity[]> = read('website/docs-app/components/activities.json')
  const stages = routes.flatMap(route => route.steps.map(step => step.id))
  assert(stages.length && data && typeof data === 'object' && !Array.isArray(data), 'Missing walkthrough activities')
  assert.deepEqual(Object.keys(data).sort(), stages.sort(), 'Activity stages must match the walkthrough')

  const { directory, skills } = source
  const groups = new Map(directory.groups.map(group => [group.slug, group]))
  const owners = new Map(directory.rows.map(row => [row.id, row.slug]))
  const skillNames = new Map([...skills.values()].map(skill => [skill.name, skill.owner]))
  const ports: Port[] = read(research + '/implementation/integration/interfaces.json')
  const commands = new Map<string, string>()
  for (const port of ports) {
    for (const { cli } of [port, ...(port.more ?? [])]) if (cli) commands.set(cli, port.owner)
  }
  for (const row of directory.rows) {
    const cli = directory.bindings[row.slug]?.cli
    if (cli) commands.set(cli, row.id)
  }
  for (const { capability } of directory.groups) {
    if (capability) commands.set(capability.cli, capability.id)
  }

  // Each stage must show its own chips. Later steps can also reuse any component on this route.
  for (const { id: route, steps } of routes) {
    const available = new Set(steps.flatMap(step => step.tools.map(([slug]) => slug)))
    if (route === 'full') assert.deepEqual(available, new Set(groups.keys()), 'Full factory must cover every component')
    for (const { id, tools, commands: examples } of steps) {
      assert(Array.isArray(data[id]) && data[id].length, 'Empty stage ' + id)
      const actions = data[id].flatMap(item => actionsIn(item, id))
      for (const action of actions) {
        assert(action && typeof action === 'object' && !('paths' in action), 'Invalid action in ' + id)
        const { component, owner, kind, via } = action
        for (const key of ['component', 'owner', 'actor', 'title', 'detail'] as const) text(action[key], id + ' ' + key)
        assert(kinds.includes(kind), 'Unknown action kind in ' + id)
        const group = groups.get(component)
        assert(group && available.has(component), 'Unknown component in ' + id + ' — ' + component)
        assert(group.capability?.id === owner || group.members.includes(owners.get(owner) ?? ''),
          owner + ' does not belong to ' + component + ' in ' + id)
        if (via !== undefined || kind === 'Skill' || kind === 'CLI') text(via, id + ' invocation')
        if (kind === 'Skill') assert.equal(skillNames.get(via), owner, 'Unknown skill in ' + id + ' — ' + via)
        if (kind === 'CLI') {
          // The route can spell out flags for a registered command, as in the saved build order example.
          const base = examples.includes(via) ? via.split(' --')[0] : via
          assert.equal(commands.get(via) ?? commands.get(base), owner, 'Unknown command in ' + id + ' — ' + via)
        }
      }
      for (const [slug] of tools) {
        assert(actions.some(action => action.component === slug), 'Missing ' + slug + ' in ' + id)
      }
      for (const command of examples) {
        assert(actions.some(action => action.kind === 'CLI' && action.via === command), 'Missing ' + command + ' in ' + id)
      }
    }
  }
  return data
}
