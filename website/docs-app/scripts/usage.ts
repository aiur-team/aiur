import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { assemble, research, totalsFor, type Audit, type Row } from './audit.ts'
import { readAdditions } from '../../scripts/additions.mjs'
import { signatureNotes } from './signatures.ts'
import { capabilityHints } from './capability-hints.ts'
import { configExample, readGuides } from '../../../docs/research/2026-12-15-aiur-v1-component-review/implementation/tools/guide.mjs'
import { needs } from '../../src/home/needs.js'
import { invocation } from '../../src/home/trials.js'
import { levels } from '../../src/home/balance.js'

type Pair = [string, string]
type Diagram = {
  input: Pair, center: string, work?: Pair, signal?: Pair, recipient?: Pair, outputs: Pair[]
}
type Guide = {
  features: Pair[], diagram: Diagram, judgment: string[], rules: string[],
  config: { section: string, entries: [string, string | number | boolean | string[], string][] } | null,
  example: Pair, recovery: Pair
}
type Card = {
  id: string, name: string, icon: string, summary: string, interfaces: string[],
  library?: string[], cli?: string, skill: string, skillActions?: string[], trial?: { action?: string },
  optionalSkills?: { name: string, slug: string, task: string }[],
  features: string[], diagram: Diagram
}

type Filed = Audit['entries'][number]
type Entry = {
  summary: Row
  profile: Pick<Filed['profile'], 'entries' | 'ports' | 'contract' | 'host'> & {
    story: Omit<Filed['profile']['story'], 'actors' | 'messages'>
  }
  ticket: Pick<Filed['ticket'], 'operations'>
  capabilities: { id: string, name: string }[]
  rules: { rule: string }[]
}

// Publish new proposals after the original review order. Only the archived
// rows contribute to audit/REPORT.md. Both sets use the same guide renderer.
export function catalog(root: string) {
  const base = assemble(root)
  const entries: Entry[] = [...base.entries]
  const skills = new Map<string, { name: string, task?: string, when?: Pair[] }>(base.skills)
  const implementation = resolve(root, research, 'implementation')
  const guides: Map<string, Guide> = readGuides(implementation)
  const { rows, families, areas } = base.directory
  for (const proposal of readAdditions(implementation, (id: string) => rows.find(r => r.id === id)?.slug)) {
    const { id, component: slug, card, epic, members, skill, aliases, story, contract, guidance,
      guide, finding, interfaces, depends_on: dependencies, task, when, ownership } = proposal
    assert(!guides.has(id) && !rows.some(r => r.slug === slug), id + ' already filed')
    const family = families.find(f => f.id === epic)
    assert(family && areas.includes(card.area), id + ' category')
    const inputs = dependencies.map((dep: string) => {
      const input = rows.find(r => r.id === dep)
      assert(input, id + ' unknown prerequisite ' + dep)
      return input.wave
    })
    const { name, icon, level, summary: goal, area } = card
    const { current, ready, effort, full, confidence, approach, availability } = finding
    const summary: Row = {
      id, name, slug, aliases, family: epic, area, category: family.title, icon, goal, members, skill,
      value: story.value, level, balance: levels[level - 1][0], reviewRank: rows.length + 1,
      dependencies, wave: Math.max(0, ...inputs) + 1, phase: 'proposal', method: proposal.method.method,
      current, ready, effort, full, confidence, approach, availability
    }
    const ports = interfaces.flatMap(({ entry, effect, cli, more }: Entry['profile']['entries'][number]) =>
      [{ entry, effect, cli }, ...(more ?? [])])
    entries.push({
      summary, profile: { story, contract, entries: interfaces, ports, host: guidance },
      ticket: proposal, capabilities: [{ id: slug, name }], rules: [{ rule: ownership }]
    })
    rows.push(summary)
    guides.set(id, guide)
    skills.set(id, { name: skill, task, when })
    for (const { name, owner } of proposal.optionalSkills ?? []) {
      const peer = rows.find(r => r.id === owner)!
      if (!peer.aliases.includes(name)) peer.aliases.push(name)
      const route = skills.get(owner)!
      const cues = route.when ??= []
      if (!cues.some(([, target]) => target === id)) cues.push([story.value, id])
    }
  }
  return { entries, skills, guides, directory: { ...base.directory, totals: totalsFor(rows) } }
}

// Project the same reviewed records into static HTML, the inline guide, search and
// the machine-readable index. Whitelist usage fields at this boundary.
export function userGuides(root: string) {
  const { entries, skills, guides, directory } = catalog(root)
  const callsFor = signatureNotes(root, guides.keys())
  const cards: Card[] = JSON.parse(readFileSync(resolve(root, 'website/public/directory.json'), 'utf8')).components
  const bySlug = new Map(cards.map(c => [c.id,c]))
  const companions = cards.flatMap(c => c.optionalSkills ?? [])
  const build: Record<string,string[]> = needs
  const rows = directory.rows
  assert.equal(cards.length, guides.size)
  const components = entries.map(({ summary: row, profile, ticket, capabilities, rules }) => {
    const { id, name, slug, icon, category, goal, ready, level, balance, skill } = row
    const guide = guides.get(id)!
    const card = bySlug.get(slug)!
    const provided = companions.filter(s => s.slug === slug)
    const optionalSkills = provided.length ? [...(card.optionalSkills ?? []), ...provided] : card.optionalSkills
    const leaf = skills.get(id)!
    const { detail, why, dashboard, data, metric } = profile.story
    const { features, diagram, judgment, rules: code, example, recovery, config } = guide
    assert.deepEqual([card.name, card.icon, card.summary, invocation(card), card.features, card.diagram],
      [name, icon, goal, skill, features.map(([label]) => label), diagram], slug + ' homepage differs from guide')

    const parts = capabilities.map(c => {
      const port = profile.entries.find(p => p.capability === c.id)!
      const action = capabilities.length === 1 ? leaf.task : capabilityHints[c.id]
      assert(action, 'Missing short action for ' + c.id)
      return { name: c.name, action, detail: port.reason }
    })
    const related = (leaf.when ?? []).map(([cue, target]) => {
      const next = skills.get(target)!
      const owner = rows.find(r => r.id === target)
      return { cue, name: next.name, slug: owner?.slug, task: next.task }
    }).filter(item => !card.optionalSkills?.some(s => s.slug === item.slug))
    const commands = [...new Set([card.cli, ...profile.ports.map(p => p.cli)].filter((x): x is string => !!x))]
    const channels = card.interfaces.filter(s => !['Skill', 'CLI', 'Library'].includes(s))
    const operations = (ticket.operations ?? []).map(({ id, grant, bindings }) => ({ name: id, grant, bindings }))
    const connections = {
      dependencies: build[slug] ?? [],
      dependents: rows.filter(r => build[r.slug]?.includes(slug)).map(r => r.slug)
    }
    const calls = callsFor(id, profile.contract)
    // An intake skill can also use a validator, and native chat can have an
    // embedded view. Neither makes the workflow a callable Aiur API.
    const primary = profile.entries[0].kind
    const referenceKind = id === 'BO-70' ? 'phone'
      : primary === 'skill' || primary === 'native' ? primary : 'call'
    const referenceNote = id === 'BO-01' ? 'Proposed adapter for agent.run. Recover by task key.'
      : id === 'BO-25' ? 'Proposed budget controls. The CLI only previews spend. The budget owner reserves and settles funds.'
      : referenceKind === 'call' && primary === 'binding' ? 'Proposed adapter contract.'
      : referenceKind === 'call' ? 'Proposed signatures. See Interfaces for entry points.'
      : 'Proposed ' + referenceKind + ' workflow. These examples show the inputs and expected results.'
    const page = {
      slug, name, icon, category, summary: goal, ready, features, diagram, capabilities: parts, referenceKind, referenceNote, calls,
      determinism: { level, balance, judgment, code, why },
      skill, skillActions: card.skillActions, optionalSkills, task: leaf.task, related,
      commands, library: card.library ?? [], channels, operations,
      interfaces: profile.ports.map(({ entry, effect, cli }) => ({ entry, effect, cli })),
      config: config && { file: '.aiur/v1.yaml', ...config, yaml: configExample(config) },
      localSettings: slug === 'login-profiles'
        ? 'Choose a name such as “work” for a Claude.ai subscription in Claude Code. Only the local owner can read the mapping from that name to a profile. Keep credentials and profile paths out of project settings. This proposal excludes Console credentials stored outside the profile.'
        : undefined,
      example, detail, recovery, dashboard, data, metric, guidance: profile.host,
      ownership: rules.map(r => r.rule), ...connections, path: '/docs/components/' + slug
    }
    assert.doesNotMatch(JSON.stringify(page), /\b(?:BO|V1)-\d+\b|#\d{3,}|github\.com\/.+\/(?:issues|pull)\/|·/, slug)
    return page
  })
  assert.equal(components.flatMap(c => c.capabilities).length, new Set(rows.flatMap(r => r.members)).size)
  return { directory, components }
}

export type PublicGuide = ReturnType<typeof userGuides>['components'][number]
