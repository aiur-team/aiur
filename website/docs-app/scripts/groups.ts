import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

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
type Listing = {
  name: string, category: string, members: string[], summary: string, features?: string[], diagram?: Diagram
}

// Keep the usage surface small. Implementation choices and cost estimates
// belong to the planning record, never the guide or its JSON index.
export function publicGroups(root: string, listings: Listing[]) {
  const { components: cards, categories: families }: { components: Card[], categories: Family[] } =
    JSON.parse(readFileSync(resolve(root, 'website/public/directory.json'), 'utf8'))
  const bySlug = new Map(cards.map(c => [c.id, c]))
  const groups = listings.map(({ name, category, members, summary, features, diagram }) => {
    const lead = bySlug.get(members[0])
    assert(lead, 'Missing lead tool for ' + name)
    const slug = name.toLowerCase()
    const family = families.find(f => f.id === category)
    assert(family, 'Unknown category for ' + name)
    if (members.length > 1) assert(summary && features?.length && diagram, 'Incomplete group card for ' + name)
    return {
      name, slug, family: category, category: family.title, members, icon: lead.icon,
      summary: summary || lead.summary, features: features ?? lead.features, diagram: diagram ?? lead.diagram,
      path: '/docs/?group=' + slug + '#component-detail'
    }
  })
  assert.equal(new Set(groups.map(g => g.slug)).size, groups.length, 'Duplicate group URL')
  const bindings = Object.fromEntries(cards.map(({ id, cli, providers, library }) => [id, { cli, providers, library }]))
  return { cards, families, groups, bindings }
}
