import { profiles } from './profiles.ts'
import { publicGroups } from './groups.ts'
import { displayName, isDeferred, presentation } from '../../../docs/research/2026-12-15-aiur-v1-component-review/implementation/tools/presentation.mjs'
import { skillTree } from '../../../docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/skill-tree.mts'
import type { Method } from '../../../docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/examples.mts'
import { readFileSync } from 'node:fs'
import { methods, questions } from '../../../docs/research/2026-12-15-aiur-v1-component-review/library/src/study-map.js'
import { resolve } from 'node:path'
import { strict as assert } from 'node:assert'

export const revision = '9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd'
export const reviewed = '2026-12-16'
export const research = 'docs/research/2026-12-15-aiur-v1-component-review'
export const source = 'https://github.com/aiur-team/aiur/blob/' + revision + '/'
export const states = ['Built', 'Partial', 'Not built', 'Unverified']
export const sizes = ['None', 'S', 'M', 'L', 'XL']
export const strategies = ['Reuse unchanged', 'Extract', 'Wrap', 'Refactor', 'Rewrite',
  'Build from scratch', 'Native', 'Skill', 'Consolidate', 'Retire']
export const confidence = ['High', 'Medium', 'Low']
const availability = ['Released', 'Source', 'Integrated', 'Experimental', 'Absent', 'Unknown']

export interface Finding {
  id: string
  current: string
  ready: string
  availability: string
  effort: string
  full: string
  approach: string
  confidence: string
  works: string
  usage: string
  gap: string
  reuse: string
  estimate: string
  risk: string
  test: string
  evidence: string[]
  verification: string
  days?: [number, number]
}

interface Ticket {
  id: string
  title: string
  component: string
  members: string[]
  category: string
  epic: string
  icon: string
  outcome: string
  example: string
  why: string
  skill: string
  depends_on: string[]
  wave: number
  milestone: string
  risk: string
  mcp: { route: string, note: string }
  assessment: { level: number, agent: string, code: string, retirement: string, test: string }
  operations?: { id: string, grant: string,
    bindings: { cli: string, http: string, client: string, dashboard: string, tui: string, mcp?: string } }[]
  measures?: { unit: string, rule: string, id: string }[]
}
interface Capability { id: string, name: string, long: string, guide: string, example: string }
interface Catalog {
  items: Capability[]
  cats: [string, string][]
  internal: string[]
  groups: { id: string, boundary: string, reason: string }[]
  audit: { component: string, settings: { options: string[], example: string } }[]
  authority: { id: string, question: string, rule: string }[]
}
interface Identity { id: string, name: string, component: string, members: string[], proposal: string, study: string }
export interface Inputs {
  epics: { key: string, title: string }[]
  catalog: Catalog
  tickets: Ticket[]
  inventory: Identity[]
  levels: string[][]
  findings: Finding[]
}

export function readInputs(root: string): Inputs {
  const read = (name: string) => JSON.parse(readFileSync(resolve(root, research, name + '.json'), 'utf8'))
  // The later implementation review supersedes the plan's original determinism ratings.
  const reviewed: { id: string, level: number, choice: string, failure: string, probe: string }[] =
    ['01-13', '14-26', '27-39', '40-52', '53-65', '66-78']
    .flatMap(file => read('implementation/sources/' + file))
  const { tickets, epics }: Pick<Inputs, 'tickets' | 'epics'> = read('plan')
  const catalog: Catalog = read('library/src/catalog')
  unique(reviewed.map(r => r.id), tickets.length, 'reviewed rating')
  for (const t of tickets) {
    const rating = reviewed.find(r => r.id === t.id)
    assert(rating && Number.isInteger(rating.level) && rating.level >= 1 && rating.level <= 5, t.id + ' rating')
    const owner = catalog.audit.find(a => a.component === t.component)!
    const card = presentation(t, rating, owner.settings)
    t.outcome = card.summary
    t.example = card.example
    t.assessment.level = card.level
    t.assessment.agent = card.judgment
    t.assessment.code = card.operation
    owner.settings = card.settings
    // These capabilities changed scope after the original inventory was filed.
    if (['tui', 'elevenlabs-adapter'].includes(t.component)) {
      t.why = rating.choice
      t.assessment.test = rating.failure
      t.assessment.retirement = rating.probe
      const capability = catalog.items.find(c => c.id === t.component)!
      if (t.component === 'elevenlabs-adapter') {
        capability.long = 'Use native speech when it meets the request. Otherwise bind one authorized operation on one account. Dictation, narration, two-way conversation and quota reads each require their own capability.'
        capability.example = card.example
        continue
      }
      capability.long = 'Open a saved result in a terminal pager. Use a separate pane for a live session if one is available.'
      capability.guide = 'Check the project and session before attaching. Keep the worker running when you detach.'
      capability.example = card.example
    }
  }
  return {
    catalog, tickets, epics, inventory: read('inventory'),
    levels: read('library/src/policies').method.levels,
    findings: ['01-19', '20-39', '40-59', '60-78'].flatMap(file => read('audit/' + file))
  }
}

function unique(keys: string[], size: number, what: string) {
  assert.equal(keys.length, size, what + ' count')
  assert.equal(new Set(keys).size, size, 'duplicate ' + what)
}

export function validate(root: string, { tickets, epics, catalog, findings, inventory }: Inputs) {
  for (const rows of [tickets, findings, inventory]) unique(rows.map(r => r.id), 78, 'BO ID')
  unique(tickets.map(t => t.component), 78, 'component')
  unique(tickets.flatMap(t => t.members), 113, 'historical capability')
  unique(catalog.items.map(i => i.id), 114, 'catalog capability')
  unique(catalog.audit.map(a => a.component), 78, 'settings owner')
  unique(catalog.cats.map(c => c[0]), 14, 'historical area')
  unique(epics.map(e => e.key), 6, 'category')
  unique(epics.map(e => e.title), 6, 'category title')
  assert.deepEqual(new Set(tickets.map(t => t.epic)), new Set(epics.map(e => e.key)))
  assert.deepEqual(catalog.internal, ['system-utilities'])
  assert.deepEqual(tickets.flatMap(t => t.members).sort(),
    catalog.items.map(i => i.id).filter(id => !catalog.internal.includes(id)).sort(), 'orphan capability')
  assert.equal(catalog.authority.length, 43)
  assert.equal(tickets.flatMap(t => t.depends_on).length, 125)
  const request = tickets.find(t => t.id === 'BO-15')!
  assert.deepEqual([request.component, request.title, request.skill], ['request', 'Request', '/aiur-request'])
  assert.deepEqual(request.operations?.map(op => op.id), ['request.open', 'request.respond'])
  for (const a of catalog.authority) {
    assert.equal(tickets.filter(t => t.members.includes(a.id) || t.component === a.id).length, 1, a.id)
  }
  // Source links are permanent. Keep a shallow build independent of later V0 deletions.
  const manifest = JSON.parse(readFileSync(resolve(root, research, 'audit/source-lines.json'), 'utf8'))
  assert.equal(manifest.revision, revision)
  const files = new Map<string, number>(Object.entries(manifest.lineCounts))
  for (const t of tickets) {
    const check = (ok: unknown, label: string) => assert(ok, t.id + ' ' + label)
    check(/^BO-(0[1-9]|[1-6]\d|7[0-8])$/.test(t.id) && /^[a-z][a-z0-9-]+$/.test(t.component), 'identity')
    const record = inventory.find(i => i.id === t.id)
    assert(record && record.component === t.component && record.name === t.title, t.id + ' mismatch')
    assert.deepEqual(record.members, t.members)
    check(catalog.cats.some(([name]) => name === t.category), 'category')
    check(catalog.audit.some(a => a.component === t.component), 'settings')
    unique(t.depends_on, t.depends_on.length, 'edge')
    for (const id of t.depends_on) check(tickets.some(o => o.id === id && o.wave < t.wave), 'edge ' + id)
    const row = findings.find(f => f.id === t.id)
    assert(row, t.id + ' missing finding')
    for (const [key, valid] of Object.entries({ current: states, ready: states, approach: strategies,
      confidence, availability, effort: sizes, full: sizes }) as [keyof Finding, string[]][]) {
      check(valid.includes(String(row[key])), key)
    }
    for (const key of ['works', 'usage', 'gap', 'reuse', 'estimate', 'risk', 'test', 'verification'] as const) {
      check(typeof row[key] === 'string' && row[key].trim().length > 8, key)
    }
    if (row.days) check(row.days.length === 2 && row.days.every(Number.isFinite)
      && row.days[0] >= 0 && row.days[1] >= row.days[0], 'day range')
    check(Array.isArray(row.evidence) && new Set(row.evidence.map(e => e.split('#')[0])).size >= 3, 'evidence')
    for (const ref of row.evidence) {
      const match = /^([\w@./+\[\]-]+)(?:#L(\d+)(?:-L(\d+))?)?$/.exec(ref)
      assert(match && !match[1].startsWith('/') && !match[1].split('/').includes('..'), 'path ' + ref)
      const [, file, start, end] = match
      check(Number.isInteger(files.get(file)), file + ' missing at review revision')
      if (start) check(+start > 0 && +(end || start) >= +start && +(end || start) <= files.get(file)!, ref)
    }
    if (row.current === 'Built' || row.ready === 'Built') {
      check(!['Absent', 'Unknown'].includes(row.availability)
        && row.evidence.some(p => /test|spec|fixture|smoke|assert|check/i.test(p))
        && row.evidence.some(p => /#L\d/.test(p)), 'Built needs test and source')
    }
    if (row.ready === 'Built') {
      check(row.current === 'Built' && /clean|isolated|standalone/i.test(row.verification)
        && /pass|succeed/i.test(row.verification), 'standalone proof')
    }
    if (row.effort === 'None') check(row.ready === 'Built' && row.approach === 'Reuse unchanged', 'reuse proof')
  }
}

type Rating = Pick<Finding, 'current' | 'ready' | 'effort' | 'full' | 'confidence' | 'approach'>
function totalsFor(rows: Rating[]) {
  const count = (key: keyof Rating, values: string[]) => {
    const counts = Object.fromEntries(values.map(v => [v, rows.filter(r => r[key] === v).length]))
    assert.equal(Object.values(counts).reduce((sum, n) => sum + n, 0), rows.length, 'Unknown ' + key)
    return counts
  }
  return {
    current: count('current', states), ready: count('ready', states), effort: count('effort', sizes),
    full: count('full', sizes), confidence: count('confidence', confidence), approach: count('approach', strategies)
  }
}

// The dated report covers every filed proposal, including deferred clients.
export function historicalAudit(root: string) {
  const inputs = readInputs(root)
  validate(root, inputs)
  const entries = inputs.tickets.map(ticket => {
    const { study, proposal } = inputs.inventory.find(i => i.id === ticket.id)!
    const finding = inputs.findings.find(f => f.id === ticket.id)!
    return { ticket, finding, study, proposal }
  })
  return { inputs, entries, totals: totalsFor(inputs.findings) }
}

// Keep the public projection explicit. The review app also holds draft notes and private-source pointers.
export function assemble(root: string) {
  const { inputs, entries: records } = historicalAudit(root)
  const { catalog, tickets, epics, levels } = inputs
  // Review each component on its first appearance. Later slices keep their prerequisites.
  const load = (name: string) => JSON.parse(readFileSync(resolve(root, research, 'implementation', name + '.json'), 'utf8'))
  // The public category follows a tool's group. Its original epic remains on the ticket.
  const listings: Parameters<typeof publicGroups>[1] = load('integration/groups')
  const { cards, families, groups, bindings } = publicGroups(root, listings)
  const groupFor = new Map(groups.flatMap(group => group.members.map(slug => [slug, group] as const)))
  const graph: { id: string, component: string, title: string, tracker: number }[] = load('graph').tickets
  const blocks: { tickets: string[] }[] = load('launch/order')
  const order = blocks.flatMap(b => b.tickets)
  unique(order, graph.length, 'review ticket')
  const owners = new Map(graph.map(t => [t.id, t.component]))
  const ordered = new Set(order.map(id => owners.get(id)!))
  assert.deepEqual(ordered, new Set(tickets.map(t => t.id)), 'unknown review component')
  const review = [...ordered].filter(id => !isDeferred(id))
  const profileFor = profiles(root, research)
  const skills = new Map(skillTree(resolve(root, research)).leaves.map(leaf => [leaf.id, leaf]))
  const formalSkill = skills.get('formal')!
  // Resolve references in public prose without renaming filed tickets, URLs or contract symbols.
  const renamed = tickets.filter(t => displayName(t) !== t.title)
  const currentText = (text: string) => renamed.reduce((s, t) => s.replaceAll(t.title, displayName(t)), text)
  const entries = records.flatMap(({ ticket: t, finding: f, study, proposal }) => {
    const profile = profileFor(t.id, t.members)
    if (!profile) return []
    const name = displayName(t)
    const skill = skills.get(t.id)!.name
    const aliases = new Set<string>()
    if (name !== t.title) aliases.add(t.title)
    if (skill !== t.skill) aliases.add(t.skill)
    const group = catalog.groups.find(g => g.id === t.component)
    if (group) group.boundary = currentText(group.boundary)
    t.mcp.note = currentText(t.mcp.note)
    const settings = catalog.audit.find(a => a.component === t.component)!.settings
    const capabilities = t.members.map(id => {
      const { name: filed, long, guide, example } = catalog.items.find(i => i.id === id)!
      const label = id === t.component && name !== t.title ? name : filed
      if (label !== filed) aliases.add(filed)
      return { id, name: label, long: currentText(long), guide, example }
    })
    const rules = catalog.authority.filter(a => a.id === t.component || t.members.includes(a.id))
    const [codes, , question] = questions[Number(t.id.slice(3)) as keyof typeof questions]
    const leads = [...codes].map(key => methods[key as keyof typeof methods][0])
    const listed = groupFor.get(t.component)
    assert(listed, 'Missing group for ' + t.component)
    const summary = {
      method: leads[0], value: profile.story.value, level: profile.level,
      id: t.id, name, slug: t.component, aliases: [...aliases], family: listed.family, area: t.category, reviewRank: review.indexOf(t.id) + 1,
      category: listed.category, icon: t.icon, goal: t.outcome,
      members: t.members, skill, phase: t.milestone, wave: t.wave, dependencies: t.depends_on.filter(id => !isDeferred(id)),
      current: f.current, ready: f.ready, effort: f.effort, full: f.full, confidence: f.confidence,
      approach: f.approach, availability: f.availability, balance: levels[t.assessment.level - 1][0]
    }
    return [{ summary, profile, leads, question, finding: f, ticket: t, capabilities, rules, settings, group, study, proposal }]
  })
  const rows = entries.map(e => e.summary)
  // Resolve the filed owner once. Only the proposed rule and its checks belong in a guide.
  const choices: Method[] = load('integration/methods')
  const byOwner = new Map(choices.map(m => [owners.get(m.ticket), m]))
  assert.equal(byOwner.size, choices.length, 'Duplicate check owner')
  const checks = Object.fromEntries(rows.map(({ id, slug }) => {
    const choice = byOwner.get(id)
    assert(choice?.model && choice.assumes, 'Missing check design for ' + slug)
    const { rule, model, assumes, boundary, method, when } = choice
    return [slug, { rule, model, assumes, boundary, method, when }] as const
  }))
  const formal = { name: formalSkill.name, topic: '/v1/verification#formal-verification' }
  // Keep tracker links separate from the usage API and marketing copy.
  const byTicket = new Map(graph.map(t => [t.id, t]))
  const scheduled = order.map(id => byTicket.get(id)!)
  const repository = 'https://github.com/aiur-team/aiur'
  const plans = Object.fromEntries(rows.map(row => {
    const spec = repository + '/blob/v1/' + research + '/implementation/components/' + row.id + '.md'
    const issues = scheduled.filter(t => t.component === row.id).map(({ tracker, title }) => {
      assert(Number.isSafeInteger(tracker) && tracker > 0, 'Missing GitHub issue for ' + row.name)
      return { number: tracker, title: title.replace(/^.+? — /, ''), url: repository + '/issues/' + tracker }
    })
    assert(issues.length, 'Missing implementation tickets for ' + row.name)
    return [row.slug, { name: row.name, spec, issues }] as const
  }))
  for (const { name, capability } of listings) {
    if (!capability) continue
    const { id, spec, ticket } = capability
    const plan = {
      aiur: { spec: 'docs/spec/aiur.md', issue: 9422, anchor: '#factory-profile', title: 'Factory package and setup (on hold)' },
      donate: { spec: 'docs/spec/volunteer-agents.md', issue: 9400, anchor: '#first-release', title: 'Track the Donate helper' },
      updates: { spec: 'docs/spec/updates.md', issue: 9419, anchor: '#check-for-changes', title: 'Track provider and project updates' },
      verify: { spec: 'docs/spec/verify.md', issue: 9544, anchor: '#pr-review', title: 'Check a rule and review its evidence' }
    }[id]
    assert(!plans[id] && plan && spec === plan.spec && ticket === plan.issue, 'Invalid plan for ' + name)
    plans[id] = { name, spec: repository + '/blob/v1/' + spec + plan.anchor, issues: [
      { number: ticket, title: plan.title, url: repository + '/issues/' + ticket }
    ] }
  }
  assert.deepEqual(groups.flatMap(g => g.members).sort(), rows.map(r => r.slug).sort(), 'Group membership must cover each public tool once')
  const totals = totalsFor(rows)
  const areas = catalog.cats.map(([name]) => name)
  const categories = epics.map(e => e.title)
  assert.deepEqual(families.map(g => [g.id, g.title]), epics.map(e => [e.key, e.title]))
  return { entries, skills, cards, directory: { revision, reviewed, categories, families, groups, bindings, areas, totals, rows, plans, checks, formal } }
}
export type Audit = ReturnType<typeof assemble>
export type Row = Audit['entries'][number]['summary']
