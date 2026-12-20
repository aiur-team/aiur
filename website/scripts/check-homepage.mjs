import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { examples } from '../src/home/examples.js'
import { glyph } from '../src/home/glyphs.js'
import { stations, stories, storySteps } from '../src/home/stories.js'
import { models } from '../src/home/app-art.js'
import { projects, paint } from '../src/home/projects.js'
import { modelColors, modelMark } from '../src/home/model-marks.js'
import { levels } from '../src/home/balance.js'
import { groups } from '../src/home/compare.js'
import { factories, source } from '../src/home/factories.js'
import { tryPrompt } from '../src/home/trials.js'
import { needs } from '../src/home/needs.js'

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8')
const html = read('index.html')
const raw = read('public/directory.json')
const data = JSON.parse(raw)
const ids = new Set(data.components.map(c => c.id))
const categories = new Set(data.categories.map(category => category.id))

// The marketing snapshot is independently deployable. Only this check reads the research.
const research = new URL('../../docs/research/2026-12-15-aiur-v1-component-review/', import.meta.url)
const json = path => JSON.parse(readFileSync(new URL(path, research), 'utf8'))
const sources = 'implementation/sources/'
const ratings = readdirSync(new URL(sources, research)).filter(f => f.endsWith('.json'))
  .flatMap(f => json(sources + f))
const byId = new Map(ratings.map(r => [r.id, r.level]))
const reviewed = new Map(json('inventory.json').map(c => [c.component, byId.get(c.id)]))
assert.equal(ratings.length, 78)
assert.equal(byId.size, ratings.length)
assert.deepEqual(ids, new Set(reviewed.keys()))
assert.deepEqual(ids, new Set(Object.keys(examples)))
assert.deepEqual(data.levels, levels.map(([label]) => label))
assert.equal(data.preview, true)
assert.equal(ids.size, data.components.length)
assert.equal(categories.size, data.categories.length)
assert.doesNotMatch(raw + html, /chatgpt\.site|\.\.\/|\/Users\/|\/workspace\/|Open Game Maker|\bOGM\b/i)
for (const [,name] of html.matchAll(/data-glyph="([^"]+)"/g)) glyph(name)
for (const [,id] of html.matchAll(/href="#([^"]+)"/g)) assert(html.includes('id="' + id + '"'))
for (const [,id] of html.matchAll(/data-level="([^"]+)"/g)) assert(ids.has(id), id)
for (const [,path] of html.matchAll(/(?:src|href)="\/(?!docs\/)([^"?#]+)"/g)) {
  const file = path.startsWith('src/') ? path : 'public/' + path
  assert(statSync(new URL('../' + file, import.meta.url)).isFile(), file)
}
for (const category of data.categories) glyph(category.art)
for (const component of data.components) {
  assert(categories.has(component.category))
  assert(Number.isInteger(component.level) && levels[component.level - 1])
  assert.equal(component.level, reviewed.get(component.id), component.id + ' determinism')
  glyph(component.icon)
  const [summary, ...steps] = examples[component.id]
  assert(summary && steps.length)
  for (const [name,label] of steps) {
    glyph(name)
    assert(label)
  }
  assert(tryPrompt(component).includes(component.name), component.name)
}

// The map draws a line for each build prerequisite that crosses two components.
const inventory = new Map(json('inventory.json').map(c => [c.id, c.component]))
const tickets = json('implementation/graph.json').tickets
const owner = new Map(tickets.map(t => [t.id, inventory.get(t.component)]))
const planned = {}
for (const t of tickets) for (const d of t.depends_on) {
  const from = owner.get(t.id), to = owner.get(d)
  if (from !== to) (planned[from] ??= new Set()).add(to)
}
assert.deepEqual(needs, Object.fromEntries(Object.keys(planned).sort().map(id => [id, [...planned[id]].sort()])))

assert.equal(stories.length, 10)
assert.equal(projects.length, stories.length)
assert.equal(new Set(stories.map(s => s.title)).size, stories.length)
assert.deepEqual(stations.map(s => s.title), [
  'Intake', 'Scope', 'Tickets', 'Build order', 'Assign', 'Build', 'Test', 'Review', 'Merge', 'Deliver'
])
const plannedIcons = new Map(json('plan.json').tickets.map(t => [t.component, t.icon]))
for (const c of data.components) assert.equal(c.icon, plannedIcons.get(c.id), c.id + ' component icon')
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
console.log('Checked', ids.size, 'components,', categories.size, 'categories, both review paths for',
  stories.length, 'stories across', stations.length, 'stations and', factories.length, 'factory columns.')
