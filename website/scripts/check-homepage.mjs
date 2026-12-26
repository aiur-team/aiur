import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { groupDirectory } from '../src/home/groups.js'
import { checkStack } from './check-stack.mjs'
import { readAccountWorkflow } from './additions.mjs'
import { readGuides } from '../../docs/research/2026-12-15-aiur-v1-component-review/implementation/tools/guide.mjs'
import { glyph } from '../src/home/glyphs.js'
import { providerTags } from '../src/home/provider-tags.js'
import { stations, stories, storySteps } from '../src/home/stories.js'
import { models } from '../src/home/app-art.js'
import { projects, paint, inputIcons } from '../src/home/projects.js'
import { modelColors, modelMark } from '../src/home/model-marks.js'
import { levels } from '../src/home/balance.js'
import { groups } from '../src/home/compare.js'
import { factories, source } from '../src/home/factories.js'
import { invocation, tryPrompt } from '../src/home/trials.js'
import { isDeferred, presentation } from '../../docs/research/2026-12-15-aiur-v1-component-review/implementation/tools/presentation.mjs'
import { productLinks } from './product-links.mjs'
import { needs } from '../src/home/needs.js'
import { journeys, actions, stages, prompts, forInput } from '../src/home/journeys.js'
import { buildings } from '../src/home/yard-art.js'

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8')
const html = read('index.html')
const raw = read('public/directory.json')
const data = JSON.parse(raw)
const categories = new Set(data.categories.map(category => category.id))

// Validate the public projection against the same source used by the component pages.
const research = new URL('../../docs/research/2026-12-15-aiur-v1-component-review/', import.meta.url)
const json = path => JSON.parse(readFileSync(new URL(path, research), 'utf8'))
const sources = 'implementation/sources/'
const ratings = readdirSync(new URL(sources, research)).filter(f => f.endsWith('.json'))
  .flatMap(f => json(sources + f))
const inventory = json('inventory.json')
const { tickets: proposals, epics } = json('plan.json')
assert.deepEqual(data.categories.map(({ id, title }) => [id, title]), epics.map(e => [e.key, e.title]))
// Overrides are the same leaves that the V1 skill directory resolves over the filed plan.
const leafNames = new Map(json('implementation/integration/skill-links.json').map(t => [t.id, t.name]))
const { audit: settings, groups: catalogGroups } = json('library/src/catalog.json')
const surfaces = json('implementation/integration/interfaces.json')
assert.equal(surfaces.length, 113, 'Original capability mappings')
assert.equal(ratings.length, 78)
const implementation = fileURLToPath(new URL('implementation/', research))
const guides = readGuides(implementation)
const account = readAccountWorkflow(implementation, id => inventory.find(t => t.id === id)?.component)
// One additional skill capability, without another public card or dependency.
surfaces.push(account.surface)
proposals.find(t => t.id === account.owner).members.push(account.component)
const deferredClients = inventory.filter(c => isDeferred(c.id)).map(c => c.component)
if (process.argv.includes('--write')) {
  data.components = data.components.filter(c => c.id !== account.component && !deferredClients.includes(c.id))
}
const ids = new Set(data.components.map(c => c.id))
const byId = new Map(ratings.map(r => [r.id, r.level]))
assert.equal(new Set(surfaces.map(row => row.capability)).size, surfaces.length)
const reviewed = new Map(inventory.map(c => [c.component, byId.get(c.id)]))
assert.equal(byId.size, ratings.length)
assert.deepEqual(ids, new Set([...reviewed.keys()].filter(id => !deferredClients.includes(id))))
assert.deepEqual(new Set(guides.keys()), new Set(byId.keys()))
assert.deepEqual(data.levels, levels.map(([label]) => label))
assert.equal(data.preview, true)
assert.equal(ids.size, data.components.length)
assert.equal(categories.size, data.categories.length)
assert.equal(buildings.flat().length, categories.size)
assert.deepEqual(new Set(buildings.flat().map(owner => data.components.find(c=>c.id===owner)?.category)),categories,
  'Each gateway must represent all six directory categories')
// The same six physical buildings are used for all illustrated requests.
const line = buildings.flat().map(id=>data.components.find(c=>c.id===id).category)
assert.deepEqual(line, ['connect','extend','plan','run','ship','usage'])
assert.equal(stages.length, line.length)
assert.equal(actions.length, line.length)
assert.equal(journeys.length, 10)
for (const key of ['model', 'name', 'prompt', 'image']) {
  assert.equal(new Set(journeys.map(j => j[key])).size, journeys.length, 'Repeated journey ' + key)
}
assert.equal(prompts.length, inputIcons.length)
for (const icon of inputIcons) glyph(icon)
// Keep both specs in the research checks. Only public components belong in the demo.
for (const id of deferredClients) {
  assert(!ids.has(id), id + ' is on hold')
  assert(!buildings.flat().includes(id), id + ' in the background factory')
}
assert.doesNotMatch(raw + html, /chatgpt\.site|\.\.\/|\/Users\/|\/workspace\/|Open Game Maker|\bOGM\b/i)

// Check the private-to-the-project planning join at build time. Visitors only need the product guide.
const slugs = new Map(inventory.map(c => [c.id, c.component]))
const tickets = json('implementation/graph.json').tickets
assert(tickets.every(t => t.tracker !== null), 'A filed ticket lost its issue number')
// A proposed role preview happens inside session setup. Never advertise a new
// standalone command just because the plan names that operation.
const role = surfaces.find(row => row.capability === 'agent-roles')
const launch = surfaces.find(row => row.capability === 'agent-runner')
const session = tickets.find(t => t.id === role.packet)
const sample = tickets.find(t => t.id === launch.packet)
assert.deepEqual([role.kind, role.effect, session.component, session.symbol], ['export','preview',role.owner,'openSession'])
assert.deepEqual([launch.kind, launch.effect, sample.component, sample.kind], ['operation','execute',launch.owner,'consumer'])
assert(launch.cli && sample.owner_paths[0].includes('/examples/') && sample.tracker && sample.symbol)
const owners = new Map(tickets.map(t => [t.id, slugs.get(t.component)]))
assert.equal(owners.size, tickets.length)
assert.equal(new Set(tickets.map(t => t.tracker)).size, tickets.length)
const plans = new Map()
const methods = json('implementation/integration/methods.json')
for (const { ticket, method, rule } of methods) {
  const slug = owners.get(ticket)
  assert(reviewed.has(slug) && !plans.has(slug), ticket + ' has an unknown or repeated owner')
  assert(['Test', 'Kani', 'Lean', 'TLC'].includes(method) && rule.trim(), ticket)
  assert.doesNotMatch(rule, /https?:|[<>\r\n]|Open Game Maker|\bOGM\b/i)
  plans.set(slug, { ticket, method, rule, issues: {} })
}
assert.deepEqual(new Set(plans.keys()), new Set(reviewed.keys()))
for (const { id, tracker } of tickets) {
  assert(Number.isSafeInteger(tracker) && tracker > 0, id)
  plans.get(owners.get(id)).issues[id] = tracker
}
for (const [key, source] of [['workflows', 'workflow-choices'], ['handoffs', 'handoffs']]) {
  for (const { ticket } of json('implementation/integration/' + source + '.json')) {
    const plan = plans.get(owners.get(ticket))
    assert(plan && !plan[key]?.includes(ticket), ticket + ' unknown or repeated ' + key)
    ;(plan[key] ??= []).push(ticket)
  }
}

// Host and view names follow the reviewed capability routes. A possible
// dashboard presentation or a future MCP candidate is not a binding.
const channels = {
  'aiur-sdk': ['SDK'], 'web-api-host': ['HTTP'], dashboard: ['Dashboard'],
  'mcp-server': ['MCP', 'HTTP', 'stdio'], 'documentation-site': ['Web'],
  'experiment-viewer': ['Web'], 'build-order-renderer': ['Embed'], 'request-widget': ['Widget'],
  'ui-kit': ['Embed'], 'build-activity-board': ['Dashboard', 'Embed'],
  'ticket-details': ['Widget'], 'conversation-widget': ['Dashboard', 'Widget'],
  'khala-backend': ['Khala'], 'khala-frontend': ['Embed'],
  'repository-mirror': ['Webhook'], 'incident-alerts': ['Inbox'],
  'stream-deck': ['Stream Deck'],
  'voice-conversation': ['Voice'], tui: ['Terminal'], 'session-launcher': ['Terminal'],
  'experiment-statistics': ['Script']
}
for (const id of Object.keys(channels)) assert(surfaces.some(row => row.capability === id), id)

function proposedAccess(ticket) {
  const rows = surfaces.filter(row => row.owner === ticket.id)
  assert.deepEqual(rows.map(row => row.capability).sort(), [...ticket.members].sort(), ticket.id + ' interfaces')
  const ports = rows.flatMap(row => [row, ...(row.more ?? [])])
  // Use the first declared command. The CLI host lists help as its entry
  // because individual components own their own subcommands.
  const cli = ports.find(p => p.cli)?.cli ?? rows.find(p => p.capability === 'cli')?.entry ?? null
  const names = new Set()
  if (cli) {
    assert.match(cli, /^aiur (?:--help|[a-z][a-z0-9-]*(?: [a-z][a-z0-9-]*)*(?: <id>)?(?: --json)?)$/)
    names.add('CLI')
  }
  for (const { id, bindings } of ticket.operations ?? []) {
    assert(ports.some(p => p.entry === id && p.cli === bindings.cli), id + ' has no matching command')
    for (const [key, name] of Object.entries({
      dashboard: 'Dashboard', client: 'SDK', http: 'HTTP', mcp: 'MCP', tui: 'Terminal'
    })) if (bindings[key]) names.add(name)
  }
  // Agent Runner checks a role during session setup. Its proposed preview
  // has no assigned standalone export. Describe that distinction in the guide.
  const library = rows.filter(r => r.kind === 'export' && r.capability !== 'agent-roles').map(r => r.entry)
  if (library.length) names.add('Library')
  for (const { capability, kind } of rows) {
    if (kind === 'skill') names.add('Skill')
    for (const name of channels[capability] ?? []) names.add(name)
  }
  return { interfaces: [...names], cli, ...(library.length ? { library } : {}) }
}

for (const component of data.components) {
  const ticket = proposals.find(t => t.component === component.id)
  const review = ratings.find(r => r.id === ticket.id)
  const { features, diagram } = guides.get(ticket.id)
  const fields = {
    features: features.map(([title]) => title), diagram,
    ...presentation(ticket, review, settings.find(row => row.component === component.id).settings),
    ...proposedAccess(ticket)
  }
  if (ticket.id === account.owner) {
    fields.skillActions = account.skillActions
    fields.optionalSkills = account.optionalSkills
    fields.also = [...new Set([...component.also, ticket.title, ...account.aliases])]
  }
  const spec = '/docs/components/' + component.id
  const skill = leafNames.get(ticket.id) ?? ticket.skill
  const group = catalogGroups.find(g => g.id === component.id)
  if (group) {
    const [family, action = ''] = skill.split(' ')
    fields.skill = family
    fields.trial = { ...group.trial, action, goal: group.trial.goal.replace(ticket.title, fields.name) }
  }
  if (process.argv.includes('--write')) {
    if (!fields.library) delete component.library
    if (!fields.providers) delete component.providers
    delete component.verification
    Object.assign(component, fields, { icon: ticket.icon, spec })
    if (ticket.title !== fields.name) {
      component.also = [...new Set([...component.also, ticket.title])]
      component.trial.goal = component.trial.goal.replace(ticket.title, fields.name)
    }
    if (skill !== ticket.skill) {
      component.also = [...new Set([...component.also, ticket.skill])].filter(s => s !== skill)
      const [family, action] = skill.split(' ')
      component.skill = family
      component.trial.action = action ?? ''
    }
  }
  assert.equal(invocation(component), skill, ticket.id + ' homepage skill')
  if (ticket.title !== fields.name) assert(component.also.includes(ticket.title), ticket.id + ' previous name')
  if (skill !== ticket.skill) assert(component.also.includes(ticket.skill), ticket.id + ' previous skill')
  assert.deepEqual(component.library, fields.library, ticket.id + ' library exports')
  assert.deepEqual(component.providers, fields.providers, ticket.id + ' provider routes')
  if (component.providers) providerTags(component.providers)
  const refresh = component.id + ' is stale. Run node scripts/check-homepage.mjs --write'
  for (const [key, value] of Object.entries(fields)) assert.deepEqual(component[key], value, key + ' for ' + refresh)
  assert.equal(component.category, ticket.epic, ticket.id + ' homepage category')
  assert.equal(component.area, ticket.category, ticket.id + ' historical area')
  assert.equal(component.icon, ticket.icon, refresh)
  assert.equal(component.spec, spec, refresh)
  assert(!Object.hasOwn(component, 'verification'), 'Keep the implementation plan in the repository')
}
for (const [,name] of html.matchAll(/data-glyph="([^"]+)"/g)) glyph(name)
for (const [,id] of html.matchAll(/href="#([^"]+)"/g)) assert(html.includes('id="' + id + '"'))
for (const [,id] of html.matchAll(/data-level="([^"]+)"/g)) assert(ids.has(id), id)
for (const [,path] of html.matchAll(/(?:src|href)="\/(?!docs\/)([^"?#]+)"/g)) {
  const file = path.endsWith('/') ? path + 'index.html' : path.startsWith('src/') ? path : 'public/' + path
  assert(statSync(new URL('../' + file, import.meta.url)).isFile(), file)
}
for (const category of data.categories) glyph(category.art)
for (const component of data.components) {
  assert(categories.has(component.category))
  assert(Number.isInteger(component.level) && levels[component.level - 1])
  assert.equal(component.level, reviewed.get(component.id), component.id + ' determinism')
  glyph(component.icon)
  const { input, work, signal, recipient, outputs } = component.diagram
  for (const [name] of [input, work, signal, recipient, ...outputs].filter(Boolean)) glyph(name)
  assert.doesNotMatch(JSON.stringify(component), /\b(?:V1-\d+-[A-Z]|BO-\d+)\b|#9\d{3}\b|\/issues\/\d+/)
  assert(tryPrompt(component).includes(component.name), component.name)
}

// Publish the card fields only. Package boundaries stay in the planning files.
const groupCards = json('implementation/integration/groups.json').map(({ name, category, members, summary, features, diagram, capability }) => {
  const card = { name, category, members, summary, ...(features && { features, diagram }) }
  assert.equal(!members.length, Boolean(capability), name + ' needs either tools or its own capability')
  if (!capability) return card
  // Only expose commands declared as public interfaces on a standalone card.
  const { id, icon, level, skill, cli, interfaces } = capability
  assert(id && !ids.has(id) && summary && features && diagram && cli, name + ' standalone card')
  assert(Number.isInteger(level) && levels[level - 1])
  const showSkill = interfaces.includes('Skill')
  if (id === 'verify') {
    assert.deepEqual(interfaces, ['Skill', 'CLI', 'Dashboard'])
    assert.equal(skill, '/aiur-verify')
    assert.equal(cli, 'aiur verify show')
  } else {
    assert(interfaces.includes('CLI') && interfaces.every(key => ['Skill', 'CLI'].includes(key)))
    if (id === 'aiur') {
      assert(showSkill && skill === '/aiur-init' && cli === 'aiur --help', 'Reuse Setup and CLI entry points')
    } else if (showSkill) assert(skill && skill.startsWith('/aiur '), name + ' needs a skill route')
  }
  return { ...card, capability: { id, icon, level, ...(showSkill && { skill }), cli, interfaces } }
})
if (process.argv.includes('--write')) data.groups = groupCards
assert.deepEqual(data.groups, groupCards, 'Group cards are stale. Run node scripts/check-homepage.mjs --write')
const links = productLinks(implementation, groupCards)
if (process.argv.includes('--write')) data.productLinks = links
assert.deepEqual(data.productLinks, links, 'Operation links are stale. Run node scripts/check-homepage.mjs --write')
const { components: cards, owner: groupFor } = groupDirectory(data)
assert.deepEqual(cards.flatMap(g => g.members.map(t => t.id)).sort(), [...ids].sort())
for (const card of cards) {
  assert(categories.has(card.category))
  glyph(card.icon)
  assert.match(card.name, /^\S+$/, 'Use a single word for ' + card.name)
  const { input, work, signal, recipient, outputs } = card.diagram
  for (const [name] of [input, work, signal, recipient, ...outputs].filter(Boolean)) glyph(name)
  assert.equal(card.features.length, 3, card.name)
}
checkStack(new Set(cards.map(c => c.id)))

// A tool belongs to a physical stage. Its public component can span stages,
// but a guided story introduces it just once, with one combined meter.
for (const example of journeys) for (const input of inputIcons.keys()) {
  const story = forInput(example, input, groupFor)
  assert.deepEqual(story.steps.map(s=>s.station), line.map((_,i)=>i))
  assert(story.name && story.prompt.trim() && story.image.trim())
  const used = story.steps.flatMap(s => Object.keys(s.tools))
  assert(!used.some(id => deferredClients.includes(id)), story.name + ' uses a deferred client for ' + prompts[input])
  assert.doesNotMatch([story.prompt, story.image, ...story.steps.map(s => s.text)].join('\n'), /\b(?:phone|watch)[ -]apps?\b/i)
  assert.equal(used.includes('speech-transcription'), input === 1, story.name + ' mismatched transcription')
  if (input !== 1) assert(!used.some(id => /^(voice-|speech-|elevenlabs-)/.test(id)))
  if (input === 2) assert(used.includes('artifact-bridge'))
  assert.equal(used.length, new Set(used).size, story.name + ' repeats a tool')
  const shown = story.steps.flatMap(s => Object.keys(s.parts))
  assert.equal(shown.length, new Set(shown).size, story.name + ' repeats a component for ' + prompts[input])
  for (const { station, text, tools, parts } of story.steps) {
    const title = actions[station]
    const keys = Object.keys(tools)
    assert(title.trim() && text.trim() && Object.keys(parts).length >= 2)
    assert(Object.values(tools).every(n => Number.isFinite(n) && n > 0), title + ' needs positive widths')
    assert(keys.every(id => ids.has(id)), title + ' uses an unknown tool')
    assert(keys.every(id => data.components.find(c=>c.id===id).category === line[station]),
      title + ' must use tools from its building')
    assert.deepEqual(Object.keys(parts), [...new Set(keys.map(id => groupFor.get(id)))], title + ' component order')
    for (const [id, weight] of Object.entries(parts)) {
      const card = cards.find(c => c.id === id)
      assert.equal(weight, card.members.reduce((sum, tool) => sum + (tools[tool.id] ?? 0), 0), card.name + ' weight')
    }
  }
}

// Keep the historical build-order fixture checked separately from product links.
const planned = {}
for (const t of tickets) for (const d of t.depends_on) {
  const from = owners.get(t.id), to = owners.get(d)
  if (from !== to && ids.has(from) && ids.has(to)) (planned[from] ??= new Set()).add(to)
}
assert.deepEqual(needs, Object.fromEntries(Object.keys(planned).sort().map(id => [id, [...planned[id]].sort()])))

assert.equal(stories.length, 10)
assert.equal(projects.length, stories.length)
assert.equal(new Set(stories.map(s => s.title)).size, stories.length)
assert.deepEqual(stations.map(s => s.title), [
  'Intake', 'Scope', 'Tickets', 'Build order', 'Assign', 'Build', 'Test', 'Review', 'Merge', 'Deliver'
])
for (const s of stations) assert(ids.has(s.component), s.title)
const art = models()
const roles = new Set(['Architect', 'Designer', 'Developer', 'Planner', 'Reviewer', 'Tester',
  'Store owner', 'Release lead', 'Engine developer', 'Board developer', 'Web developer', 'API developer'])
assert.doesNotMatch(JSON.stringify(stories), /\b(?:Pip|Nova|Ari|Sage)\b/)
for (const [index, story] of stories.entries()) {
  const { title, steps } = story
  assert(title && story.ask && story.short && paint[index], title)
  assert.equal(projects[index].id, index)
  for (let layer = 1; layer <= 4; layer++) assert(art.includes(`id="model-${index}-${layer}"`), title)
  for (const { component, title: label, detail, model, message } of steps) {
    assert(ids.has(component), title + ' links to ' + component)
    assert(label && detail, title)
    if (model) assert(modelColors[model] && modelMark(model).includes('<path'), model)
    if (message) {
      assert(roles.has(message.from) && roles.has(message.to), title + ' needs role labels')
      assert(message.from !== message.to && message.text.trim(), title)
    }
  }

  // Switching the review path jumps to the same index in both versions.
  const branch = steps.findIndex(s => s.rework)
  const direct = storySteps(story, false)
  const revise = storySteps(story, true)
  assert.deepEqual(revise, steps, title)
  assert.deepEqual(revise.slice(branch, branch + 4).map(s => s.station), [7, 5, 6, 7], title)
  assert.equal(revise[branch].message?.from, 'Reviewer', title)
  assert.equal(direct[branch].station, 7, title)
  assert.deepEqual(direct, [...steps.slice(0, branch), ...steps.slice(branch + 4)], title)
  assert(direct.some(s => s.message), title)
  for (const path of [direct, revise]) {
    const route = path.map(s => s.station).filter((n, i, all) => n !== all[i - 1])
    assert.deepEqual(route, [0, 1, 2, 3, 4, 5, 6, 7, ...(path === revise ? [5, 6, 7] : []), 8, 9], title)
    assert(path.some(s => s.station === 8 && s.component === 'merge-queue'), title)
  }
}

const approved = stories.map(s => storySteps(s, false))
assert.deepEqual(approved.filter(path => path.some(s => s.model)).map(path =>
  path.filter(s => s.model).map(s => s.model)), [['codex', 'claude', 'gemini']])

// Two tickets trade evidence. Chat acceptance alone cannot release either one.
const linked = approved.find(path => path.some(s => s.detail.includes('#41')))
assert.deepEqual(linked.filter(s => s.station === 2).map(s => s.detail.match(/#\d+/)?.[0]), ['#41', '#42'])
const exchanges = linked.filter(s => s.station >= 5 && s.station <= 6 && s.component === 'group-chat')
assert.deepEqual(exchanges.map(s => [s.message.from, s.message.to]), [
  ['Engine developer', 'Board developer'], ['Board developer', 'Engine developer']
])
const [out, back] = exchanges.map(s => linked.indexOf(s))
assert(linked.slice(out + 1, back).some(s => s.component === 'message-delivery' && s.detail.includes('#42')))
assert(linked[back + 1].component === 'message-delivery')
assert(linked.slice(back + 2).some(s => s.component === 'group-workflow' && s.detail.includes('#41')))
for (const [,rows] of groups) {
  for (const [feature, ...columns] of rows) {
    assert.equal(columns.length, factories.length, feature)
    columns.forEach(([label,path], i) => {
      assert(label)
      assert.match(source(factories[i],path), /^https:\/\/github\.com\/[^/]+\/[^/]+\/blob\/[a-f0-9]{40}\/.+#L\d+(-L\d+)?$/)
    })
  }
}
if (process.argv.includes('--write')) {
  // Preserve the existing one-row-per-component format for reviewable updates.
  const compact = v => {
    if (Array.isArray(v)) return '[' + v.map(compact).join(', ') + ']'
    if (v && typeof v === 'object') return '{' + Object.entries(v).map(([k,x]) => JSON.stringify(k) + ': ' + compact(x)).join(', ') + '}'
    return JSON.stringify(v)
  }
  const entries = Object.entries(data).map(([k,v]) => ' ' + JSON.stringify(k) + ': ' +
    (Array.isArray(v) ? '[\n  ' + v.map(compact).join(',\n  ') + '\n ]' : compact(v)))
  writeFileSync(new URL('../public/directory.json', import.meta.url), '{\n' + entries.join(',\n') + '\n}\n')
}
console.log('Checked', groupCards.length, 'groups,', ids.size, 'components,', surfaces.filter(s => !isDeferred(s.owner)).length, 'public capabilities,', categories.size, 'categories,', journeys.length, 'guided routes,',
  stories.length, 'archived stories across', stations.length, 'stations and', factories.length, 'factory columns.')
