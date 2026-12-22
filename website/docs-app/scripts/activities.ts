import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { research } from './audit.ts'
import type { Artifact, Example } from './journeys.ts'
import { commandManifest } from '../../../docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/cli-manifest.mts'
import { catalog } from './usage.ts'
import { commandAnchor } from './command-anchor.ts'
import { publicSkills } from './skills.ts'
import { signatureNotes } from './signatures.ts'

const kinds = ['Skill', 'CLI', 'Agent', 'Human', 'Code', 'Event', 'Listener', 'Automation'] as const
type Invocation = 'CLI' | 'Skill' | 'Code'
export type Action = {
  checkpoint?: string
  component: string
  owner: string
  actor: string
  title: string
  detail: string
  reference?: string
  output?: Artifact['kind']
  estimate?: string
  across?: 'gateways' | 'workers' | 'tickets'
} & ({ kind: Invocation, via: string } | { kind: Exclude<typeof kinds[number], Invocation>, via?: string })
type Fork = {
  checkpoint?: string
  paths: { label: string, actions: Action[] }[]
  join: string
  more?: true
} & ({ choice: string, parallel?: never } | { parallel: string, choice?: never })
export type Activity = Action | Fork
export type Recovery = { after: string, expanded?: boolean, title: string, trigger: string, actions: Action[], outcome: string }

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
  if (item.more) {
    assert('parallel' in item && item.paths.every(p => p.actions.length === 1 && p.actions[0].kind === 'Agent' &&
      p.actions[0].component === item.paths[0].actions[0].component), 'Expected parallel research tickets in ' + stage)
  }
  return item.paths.flatMap(path => {
    text(path?.label, stage + ' path label')
    assert(Array.isArray(path.actions) && path.actions.length, 'Empty path in ' + stage)
    return path.actions
  })
}

type Port = { owner: string, entry: string, packet: string, cli?: string, more?: { cli?: string }[] }
type Ticket = { id: string, component: string, symbol: string, tracker: number, owner_paths: string[] }

// Prefer the exact rendered call. Bindings without a guide signature use the
// registered operation's ticket, checked against the same owner's public plan.
function codeReferences(root: string, source: ReturnType<typeof catalog>, ports: Port[]) {
  const { guides, accounts, entries, directory } = source
  const calls = signatureNotes(root, [...guides.keys(), accounts.id])
  const packets: Ticket[] = JSON.parse(readFileSync(resolve(root, research, 'implementation/graph.json'), 'utf8')).tickets
  const targets = new Map<string, string>()
  for (const { summary: {id,slug}, profile } of entries) {
    const page = '/components/' + slug + '#'
    const link = (name: string, url: string) => targets.set(id + '/' + name, url)
    for (const ticket of packets.filter(t => t.component === id)) {
      const issue = directory.plans[slug].issues.find(i => i.number === ticket.tracker)
      assert(issue, 'Missing operation ticket ' + ticket.id)
      // Verification-only tickets can name test fixtures that never ship.
      if (ticket.owner_paths.length && ticket.owner_paths.every(path =>
        /(?:^|\/)(?:__tests__|tests?|fixtures?)\/|\.(?:spec|test)\./.test(path))) continue
      link(ticket.symbol, issue.url)
      for (const port of ports.filter(p => p.owner === id && p.packet === ticket.id)) link(port.entry, issue.url)
    }
    const config = guides.get(id)?.config
    if (config) for (const [key] of config.entries) link(config.section + '.' + key, page + 'configuration-and-data')
    for (const call of calls(id, profile.contract)) link(call.name, page + call.anchor)
  }
  for (const { capability } of directory.groups) {
    if (!capability?.guide) continue
    for (const call of capability.guide.calls) {
      targets.set(capability.id + '/' + call.name, '/?group=' + capability.id + '#' + call.anchor)
    }
  }
  return targets
}

export function readActivities(root: string, examples: Example[], source = catalog(root)) {
  // Resolve display values in a copy so the source retains the setting keys.
  const routes = structuredClone(examples)
  const read = (path: string) => JSON.parse(readFileSync(resolve(root, path), 'utf8'))
  const data: Record<string, Activity[]> = read('website/docs-app/components/activities.json')
  const recoveries: Record<string, Recovery[]> = read('website/docs-app/components/recoveries.json')
  const stages = routes.flatMap(route => route.steps.map(step => step.id))
  assert(stages.length && data && typeof data === 'object' && !Array.isArray(data), 'Missing walkthrough activities')
  assert.deepEqual(Object.keys(data).sort(), stages.sort(), 'Activity stages must match the walkthrough')
  assert.deepEqual(Object.keys(recoveries).sort(), stages, 'Recovery stages must match the walkthrough')

  const { directory, skills } = source
  const groups = new Map(directory.groups.map(group => [group.slug, group]))
  const owners = new Map(directory.rows.map(row => [row.id, row.slug]))
  const skillNames = new Map([...skills.values()].map(skill => [skill.name, skill.owner]))
  const skillLinks = new Map(publicSkills(root).entries.map(s => [s.name, '/v1/skills#' + s.id]))
  const ports: Port[] = read(research + '/implementation/integration/interfaces.json')
  const codeLinks = codeReferences(root, source, ports)
  const commands = new Map<string, string>()
  const integration = research + '/implementation/integration/'
  for (const { owner, command } of commandManifest(read(integration+'interfaces.json'),read(integration+'groups.json'))) {
    commands.set(command, owner)
  }
  // Project the setup sample from the same component-owned values as each guide.
  const defaults = new Map<string,string>()
  for (const {config} of source.guides.values()) if (config) {
    for (const [key,value] of config.entries) defaults.set(config.section + '.' + key, String(value))
  }

  // Topic badges open the definition used here. GitHub observes the label
  // chosen by Tickets. A worker estimate and its publication are separate.
  const topics = new Map([
    ['BO-17/' + defaults.get('tickets.ready_label'), 'BO-09/tickets.ready_label'],
    ['BO-01/progress', 'BO-01/runner.progress_interval_seconds']
  ])
  for (const topic of defaults.get('event_journal.topics')?.split(',') ?? []) {
    topics.set('BO-16/' + topic, 'BO-16/publish')
  }

  // Each stage must show its own chips. Later steps can also reuse any component on this route.
  for (const { id: route, steps } of routes) {
    const available = new Set(steps.flatMap(step => step.tools.map(([slug]) => slug)))
    if (route === 'full') {
      // This example has no custom client or external tool server.
      const omitted = [...groups.keys()].filter(slug=>!available.has(slug)).sort()
      assert.deepEqual(omitted, ['mcp','sdk'], 'Review the full factory scenario when the catalog changes')
    }
    for (const { id, tools, commands: examples, recovery, artifacts = [], estimates = {} } of steps) {
      assert(Array.isArray(data[id]) && data[id].length, 'Empty stage ' + id)
      const actions = data[id].flatMap(item => actionsIn(item, id))
      const outputs = actions.filter(a => a.output)
      const reports = actions.filter(a=>a.estimate)
      assert.deepEqual(reports.map(a=>a.estimate),Object.keys(estimates),'Missing progress report in ' + id)
      for (const action of reports) {
        const value = estimates[action.estimate!]
        assert(action.kind==='Event' && Number.isInteger(value) && value>=0 && value<=100, 'Invalid estimate in ' + id)
      }
      for (const item of artifacts.filter(a=>a.kind==='mock' || a.kind==='prototype')) {
        assert(item.rows.some(r=>r[0]===item.approved), 'Selection missing in ' + id)
        if (item.kind==='prototype') assert.equal(item.from,artifacts.find(a=>a.kind==='mock')?.approved, 'Stale mock')
      }
      assert.deepEqual(outputs.map(action=>action.output), artifacts.map(out=>out.kind), 'Missing or misplaced artifact in ' + id)
      assert.equal(new Set(artifacts.map(out=>out.kind)).size, artifacts.length, 'Duplicate artifact in ' + id)
      assert(outputs.every(a => data[id].includes(a)), 'Expected artifact on the main path in ' + id)
      for (const {rows,columns,kind} of artifacts) {
        assert(rows.length && rows.every(r=>r.length===columns.length), 'Incomplete artifact in ' + id)
        if (kind === 'settings') for (const row of rows) {
          const value = defaults.get(row[1])
          assert(value !== undefined, 'Unknown setting ' + row[1])
          row[1] = value
        }
      }
      const cases = recoveries[id]
      assert(Array.isArray(cases) && cases.length && cases.length <= 3, 'Expected 1–3 recovery cases in ' + id)
      // The primary case uses the canonical scenario heading, also used by search.
      cases[0].title = recovery[0]
      // Every failure branches from a single operation, lane or decision.
      const roots = data[id].flatMap((node): Activity[] => 'paths' in node && !node.more
        ? [node, ...node.paths.flatMap(path=>path.actions)] : [node])
      const points = roots.flatMap(a=>a.checkpoint ? [a.checkpoint] : [])
      assert.equal(new Set(points).size, points.length, 'Repeated checkpoint in '+id)
      assert.deepEqual(cases.map(c=>c.after).sort(), points.sort(), 'Misplaced failure branch in '+id)
      for (const entry of cases) {
        for (const key of ['title', 'trigger', 'outcome'] as const) text(entry[key], id + ' recovery ' + key)
        assert(Array.isArray(entry.actions) && entry.actions.length && entry.actions.length <= 3,
          'Expected 1–3 recovery actions in ' + id)
        assert(entry.actions.some(a => ['Skill','Code','CLI'].includes(a.kind)), 'Missing recovery operation in ' + id)
      }
      assert.equal(new Set(cases.map(entry => entry.title)).size, cases.length, 'Duplicate recovery in ' + id)
      for (const action of [...actions, ...cases.flatMap(entry => entry.actions)]) {
        assert(action && typeof action === 'object' && !('paths' in action), 'Invalid action in ' + id)
        const { component, owner, kind, via } = action
        for (const key of ['component', 'owner', 'actor', 'title', 'detail'] as const) text(action[key], id + ' ' + key)
        assert(kinds.includes(kind), 'Unknown action kind in ' + id)
        const group = groups.get(component)
        assert(group && available.has(component), 'Unknown component in ' + id + ' — ' + component)
        assert(group.capability?.id === owner || group.members.includes(owners.get(owner) ?? ''),
          owner + ' does not belong to ' + component + ' in ' + id)
        assert(!('reference' in action), 'Action references must come from published guides')
        if (via !== undefined || kind === 'Skill' || kind === 'CLI' || kind === 'Code') text(via, id + ' invocation')
        if (kind === 'Skill') {
          assert.equal(skillNames.get(via), owner, 'Unknown skill in ' + id + ' — ' + via)
          action.reference = skillLinks.get(via)
          assert(action.reference, 'No public skill bookmark for ' + via)
        }
        if (kind === 'Code' || (via && ['Listener','Event','Automation'].includes(kind))) {
          const id = owner + '/' + via
          const target = codeLinks.get(kind === 'Event' ? topics.get(id) ?? id : id)
          assert(target, 'No published reference for ' + owner + ' — ' + via)
          action.reference = target
        }
        if (kind === 'CLI') {
          // The route can spell out flags for a registered command, as in the saved build order example.
          const base = examples.includes(via) ? via.split(' --')[0] : via
          assert.equal(commands.get(via) ?? commands.get(base), owner, 'Unknown command in ' + id + ' — ' + via)
          const command = commands.has(via) ? via : base
          const anchor = command.startsWith('aiur ') ? commandAnchor(command) : 'cli-reference'
          action.reference = '/components/cli#' + anchor
        }
      }
      for (const [slug] of tools) {
        assert(actions.some(action => action.component === slug) ||
          cases.some(entry=>entry.actions.some(a=>a.component === slug)), 'Missing ' + slug + ' in ' + id)
      }
      for (const command of examples) {
        assert(actions.some(action => action.kind === 'CLI' && action.via === command), 'Missing ' + command + ' in ' + id)
      }
    }
  }
  return { routes, activities: data, recoveries }
}
