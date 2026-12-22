import { strict as assert } from 'node:assert'
import type { Diagram } from './groups.ts'
import { resolve } from 'node:path'
import { assemble, research } from './audit.ts'
import { readAccountWorkflow } from '../../scripts/additions.mjs'
import { signatureNotes } from './signatures.ts'
import { capabilityHints } from './capability-hints.ts'
import { configExample, readGuides } from '../../../docs/research/2026-12-15-aiur-v1-component-review/implementation/tools/guide.mjs'
import { isDeferred } from '../../../docs/research/2026-12-15-aiur-v1-component-review/implementation/tools/presentation.mjs'
import { readFileSync } from 'node:fs'
import { invocation } from '../../src/home/trials.js'

type Pair = [string, string]
type Guide = {
  features: Pair[], diagram: Diagram, judgment: string[], rules: string[],
  config: { section: string, entries: [string, string | number | boolean | string[], string][] } | null,
  example: Pair, recovery: Pair
}

// Add the optional account capability to the reviewed registry. Keep the
// original component order, implementation estimates and funding dependencies.
export function catalog(root: string) {
  const base = assemble(root)
  const implementation = resolve(root, research, 'implementation')
  const guides: Map<string, Guide> = readGuides(implementation)
  for (const id of guides.keys()) if (isDeferred(id)) guides.delete(id)
  const { rows } = base.directory
  assert.deepEqual(new Set(guides.keys()), new Set(rows.map(r => r.id)), 'Public guide inventory')
  const accounts = readAccountWorkflow(implementation, (id: string) => rows.find(r => r.id === id)?.slug)
  const entry = base.entries.find(e => e.summary.id === accounts.owner)!
  const registry = entry.summary
  registry.members = [...registry.members, accounts.component]
  registry.aliases = [...new Set([...registry.aliases, ...accounts.aliases])]
  entry.capabilities.push(accounts.capability)
  entry.profile.entries.push(accounts.surface)
  for (const { name, slug } of accounts.optionalSkills) {
    const peer = rows.find(r => r.slug === slug)!
    if (!peer.aliases.includes(name)) peer.aliases.push(name)
  }
  return { ...base, guides, accounts, registry }
}

// Project the same reviewed records into static HTML, the inline guide, search and
// the machine-readable index. Whitelist usage fields at this boundary.
export function userGuides(root: string) {
  const { entries, skills, guides, directory, accounts, registry, cards } = catalog(root)
  const callsFor = signatureNotes(root, [...guides.keys(), accounts.id])
  const bySlug = new Map(cards.map(c => [c.id,c]))
  const rows = directory.rows
  assert.equal(cards.length, guides.size)
  assert.deepEqual(new Set(bySlug.keys()), new Set(rows.map(r => r.slug)), 'Homepage component inventory')
  // The agent index and visible cards share product connections. Build order
  // remains available separately in the implementation directory.
  const { productLinks }: { productLinks: [string,string,string][] } =
    JSON.parse(readFileSync(resolve(root, 'website/public/directory.json'), 'utf8'))
  const owners = new Map(directory.groups.flatMap(g =>
    (g.capability ? [g.capability.id] : g.members).map(slug => [slug, g.slug] as const)))
  const grouped = productLinks.map(([consumer, provider]) => {
    const from = owners.get(consumer), to = owners.get(provider)
    assert(from && to && from !== to, 'Invalid product connection ' + consumer + ' to ' + provider)
    return [from, to] as const
  })
  function peers(slug: string, links: readonly (readonly [string, string, ...string[]])[]) {
    return {
      dependencies: [...new Set(links.filter(([from]) => from === slug).map(([,to]) => to))],
      dependents: [...new Set(links.filter(([,to]) => to === slug).map(([from]) => from))]
    }
  }
  const groups = directory.groups.map(group => ({ ...group, ...peers(group.slug, grouped) }))
  const components = entries.map(({ summary: row, profile, ticket, capabilities, rules }) => {
    const { id, name, slug, icon, category, goal, ready, level, balance, skill } = row
    const guide = guides.get(id)!
    const card = bySlug.get(slug)!
    const workflow = id === accounts.owner ? {
      actions: accounts.actions as { entry: string, effect: string }[],
      detail: accounts.detail as string, recovery: accounts.recovery as Pair,
      referenceKind: 'skill', referenceNote: 'Proposed skill workflow. These examples show the inputs and expected results.',
      calls: callsFor(accounts.id, accounts.contract)
    } : undefined
    const provided = bySlug.get(registry.slug)!.optionalSkills?.filter(s => s.slug === slug)
    const optionalSkills = provided?.length ? provided : card.optionalSkills
    if (workflow) {
      assert.deepEqual(card.skillActions, accounts.skillActions)
      assert.deepEqual(card.optionalSkills, accounts.optionalSkills)
    }
    const leaf = skills.get(id)!
    const { detail, why, dashboard, data, metric } = profile.story
    const { features, diagram, judgment, rules: code, example, recovery, config } = guide
    assert.deepEqual([card.name, card.icon, card.summary, invocation(card), card.features, card.diagram],
      [name, icon, goal, skill, features.map(([label]) => label), diagram], slug + ' homepage differs from guide')

    const parts = capabilities.map(c => {
      const port = profile.entries.find(p => p.capability === c.id)!
      const optional = c.id === accounts.component
      const action = optional ? c.guide : capabilities.length === 1 ? leaf.task : capabilityHints[c.id]
      assert(action, 'Missing short action for ' + c.id)
      return { name: c.name, action, detail: port.reason, ...(optional && { optional }) }
    })
    const cues = [...(leaf.when ?? [])]
    if (workflow) for (const [cue, target] of accounts.when) {
      if (target !== id && !cues.some(([, other]) => other === target)) cues.push([cue, target])
    }
    const related = cues.filter(([, target]) => !isDeferred(target)).map(([cue, target]) => {
      const next = skills.get(target)!
      const owner = rows.find(r => r.id === target)
      const resource = target === 'formal' ? { topic: directory.formal.topic }
        : directory.groups.some(g => g.capability?.id === target) ? { topic: '/?group=' + target + '#component-detail' } : {}
      return { cue, name: next.name, slug: owner?.slug, task: next.task, ...resource }
    }).filter(item => !card.optionalSkills?.some(s => s.slug === item.slug))
    if (provided?.length) {
      const [{ entry: name, effect: task }] = accounts.actions
      related.push({ cue: 'Choose a login for one chat', name, slug: registry.slug, task })
    }
    const commands = [...new Set([card.cli, ...profile.ports.map(p => p.cli)].filter((x): x is string => !!x))]
    // Proposals are discoverable for design review, never runnable bindings.
    const proposals = profile.entries.flatMap(row => (row.cliProposals ?? []).map(
      ({ entry, cli, effect, help }) => ({ entry, cli, effect, help })))
    const channels = card.interfaces.filter(s => !['Skill', 'CLI', 'Library'].includes(s))
    const operations = (ticket.operations ?? []).map(({ id, grant, bindings }) => ({ name: id, grant, bindings }))
    const calls = callsFor(id, profile.contract)
    // An intake skill can also use a validator, and native chat can have an
    // embedded view. Neither makes the workflow a callable Aiur API.
    const primary = profile.entries[0].kind
    const referenceKind = primary === 'skill' || primary === 'native' ? primary : 'call'
    const referenceNote = id === 'BO-01' ? 'Proposed adapter for agent.run. Recover by task key.'
      : workflow ? 'Proposed signatures. Each Route has six string fields. Use id, provider, transport, model, accountRef and billingRef. Keep credentials with the provider.'
      : id === 'BO-77' ? 'Proposed signature. A checkRef identifies the approved rule, inputs, checker and limits. A report covers only the case it checked.'
      : id === 'BO-25' ? 'Proposed budget controls. The CLI only previews spend. The budget owner reserves and settles funds.'
      : referenceKind === 'call' && primary === 'binding' ? 'Proposed adapter contract.'
      : referenceKind === 'call' ? 'Proposed signatures. See Interfaces for entry points.'
      : 'Proposed ' + referenceKind + ' workflow. These examples show the inputs and expected results.'
    const page = {
      slug, name, icon, category, summary: goal, ready, features, diagram, capabilities: parts, referenceKind, referenceNote, calls,
      ...(card.providers && { providers: card.providers }),
      determinism: { level, balance, judgment, code, why },
      skill, skillActions: card.skillActions, optionalSkills, task: leaf.task, related, workflow,
      commands, library: card.library ?? [], channels, operations,
      ...(proposals.length && { cliProposals: proposals }),
      // One operation can serve several capabilities. Keep genuinely different effects.
      interfaces: [...new Map(profile.ports.map(({ entry, effect, cli }) =>
        [JSON.stringify([entry, effect, cli]), { entry, effect, cli }] as const)).values()],
      config: config && { file: '.aiur/v1.yaml', ...config, yaml: configExample(config) },
      localSettings: workflow
        ? 'Only the local owner can map a name such as “work” to a Claude.ai subscription in Claude Code. Keep credentials and profile paths out of project settings. Console credentials outside the profile are unsupported.'
        : undefined,
      example, detail, recovery, dashboard, data, metric, guidance: profile.host, checks: directory.checks[slug],
      ownership: [...rules.map(r => r.id === 'dashboard'
        ? 'The host selects the panels. Request records the decision for the reviewed revision. The feature owner applies it.'
        : r.rule), ...(workflow ? [accounts.ownership as string] : [])], ...peers(slug, productLinks), path: '/docs/components/' + slug
    }
    assert.doesNotMatch(JSON.stringify(page), /\b(?:BO|V1)-\d+\b|#\d{3,}|github\.com\/.+\/(?:issues|pull)\/|·/, slug)
    return page
  })
  assert.equal(components.flatMap(c => c.capabilities).length, new Set(rows.flatMap(r => r.members)).size)
  return { directory, groups, components, productLinks }
}

export type PublicGuide = ReturnType<typeof userGuides>['components'][number]
