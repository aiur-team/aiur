import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { updatesGuide } from './updates.ts'
import { verifyGuide } from './verify.ts'

type Pair = [string, string]
export type Diagram = {
  input: Pair, center: string, work?: Pair, signal?: Pair, recipient?: Pair, outputs: Pair[]
}
type Card = {
  id: string, name: string, icon: string, summary: string, interfaces: string[],
  providers?: { mark: string, name: string, use: string }[],
  library?: string[], cli?: string, skill: string, skillActions?: string[], trial?: { action?: string },
  optionalSkills?: { name: string, slug: string, task: string }[],
  features: string[], diagram: Diagram
}
type Family = { id: string, title: string, art: string, example: string }
export const donateInstructions = 'https://github.com/aiur-team/aiur/blob/v1/components/donate/SKILL.md'
type Capability = {
  id: 'aiur' | 'donate' | 'updates' | 'verify', icon: string, level: number, skill: string, cli: string,
  interfaces: string[], uses: string[], spec: string, ticket: number
}
const aliases = {
  aiur: ['software factory', 'full factory', 'aiur factory', 'factory profile'],
  donate: ['volunteer agents', 'volunteer-agents', 'unused tokens', 'aiur-donate'],
  updates: ['provider updates', 'release watch', 'artist updates', 'package updates'],
  verify: ['formal verification', 'proof review', 'counterexample', '/aiur-component-test formal']
}
type Listing = {
  name: string, category: string, members: string[], summary: string, features?: string[], diagram?: Diagram
  capability?: Capability
}

// Keep the usage surface small. Implementation choices and cost estimates
// belong to the planning record, never the guide or its JSON index.
export function publicGroups(root: string, listings: Listing[]) {
  const { components: cards, categories: families }: { components: Card[], categories: Family[] } =
    JSON.parse(readFileSync(resolve(root, 'website/public/directory.json'), 'utf8'))
  const bySlug = new Map(cards.map(c => [c.id, c]))
  const groups = listings.map(({ name, category, members, summary, features, diagram, capability }) => {
    const lead = bySlug.get(members[0])
    const slug = name.toLowerCase()
    const family = families.find(f => f.id === category)
    assert(family, 'Unknown category for ' + name)
    // Compositions can use existing tools without owning their audit rows.
    if (capability) {
      assert(!members.length && capability.id === slug && Object.hasOwn(aliases, slug), 'Invalid standalone group ' + name)
      assert(capability.uses.every(id => bySlug.has(id)), 'Unknown related tool for ' + name)
      assert(Number.isInteger(capability.level) && capability.level >= 1 && capability.level <= 5)
    } else assert(lead, 'Missing lead tool for ' + name)
    if (members.length === 1 && lead) {
      summary ||= lead.summary
      features ??= lead.features
      diagram ??= lead.diagram
    }
    const icon = capability?.icon ?? lead?.icon
    assert(icon && summary && features?.length && diagram, 'Incomplete group card for ' + name)
    const path = capability?.id === 'donate' ? '/docs/donate' : '/docs/?group=' + slug + '#component-detail'
    return {
      name, slug, family: category, category: family.title, members, icon, summary, features, diagram, path,
      ...(capability && { capability: {
        id: capability.id, icon, level: capability.level, skill: capability.skill, cli: capability.cli,
        interfaces: capability.interfaces, uses: capability.uses, path,
        // The factory points to Setup and CLI. Leave exact skill and command searches with their owners.
        aliases: capability.id === 'aiur' ? aliases.aiur : [...aliases[capability.id], 'aiur ' + slug, capability.skill, capability.cli],
        ...(capability.id === 'updates' && { guide: updatesGuide }),
        ...(capability.id === 'verify' && { guide: verifyGuide }),
        ...(capability.id === 'donate' && {
          instructions: donateInstructions,
          limit: 'Set limits once. Recheck each window before work. The helper cannot enforce spending caps.'
        })
      } })
    }
  })
  assert.equal(new Set(groups.map(g => g.slug)).size, groups.length, 'Duplicate group URL')
  const bindings = Object.fromEntries(cards.map(({ id, cli, providers, library }) => [id, { cli, providers, library }]))
  return { cards, families, groups, bindings }
}
