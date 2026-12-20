import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { examples } from '../src/home/examples.js'
import { glyph } from '../src/home/glyphs.js'
import { flowOf, hasReview, slug, stations, stories, storySteps } from '../src/home/stories.js'
import { models } from '../src/home/app-art.js'
import { projects, paint } from '../src/home/projects.js'
import { modelColors, modelMark } from '../src/home/model-marks.js'
import { levels } from '../src/home/balance.js'
import { groups } from '../src/home/compare.js'
import { factories, source } from '../src/home/factories.js'
import { tryPrompt } from '../src/home/trials.js'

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

// Five flows share the ten illustrated loads in the yard, two loads per flow.
assert.equal(stories.length, 5)
assert.equal(projects.length % stories.length, 0)
assert.deepEqual(projects.map(p => flowOf(p.id)), [0, 1, 2, 3, 4, 0, 1, 2, 3, 4])
assert.equal(new Set(stories.map(s => s.title)).size, stories.length)
assert.deepEqual(stories.map(slug), [
  'direct-request', 'executor-delegates', 'listener-no-executor', 'crash-recovery', 'two-gateways'
])
assert.deepEqual(stations.map(s => s.title), [
  'Intake', 'Scope', 'Tickets', 'Build order', 'Assign', 'Build', 'Test', 'Review', 'Merge', 'Deliver'
])
for (const s of stations) glyph(s.icon)
const art = models()
const roles = new Set(['Developer', 'Reviewer', 'Executor', 'Person', 'Laptop', 'Second machine',
  'Web developer', 'API developer'])
// A flow explains the factory from a plain prompt. It names no invented product or character.
assert.doesNotMatch(JSON.stringify(stories), /\b(?:Pip|Nova|Ari|Sage|Skyport|Open Game Maker|OGM)\b/)
const uses = (story, id) => story.steps.some(s => s.component === id)
for (const [index, story] of stories.entries()) {
  const { title, steps } = story
  assert(title && story.ask && story.short && paint[index], title)
  assert(story.ask.split(' ').length <= 10, title + ' starts from a short prompt')
  for (let layer = 1; layer <= 4; layer++) assert(art.includes(`id="model-${index}-${layer}"`), title)
  for (const { station, component, title: label, detail, model, message } of steps) {
    assert(stations[station], title)
    assert(ids.has(component), title + ' links to ' + component)
    assert(label && detail, title)
    if (model) assert(modelColors[model] && modelMark(model).includes('<path'), model)
    if (message) {
      assert(roles.has(message.from) && roles.has(message.to), title + ' needs role labels')
      assert(message.from !== message.to && message.text.trim(), title)
    }
  }

  const direct = storySteps(story, false)
  const revise = storySteps(story, true)
  assert.deepEqual(revise, steps, title)
  const branch = steps.findIndex(s => s.rework)
  assert.equal(hasReview(story), branch >= 0, title)
  if (hasReview(story)) {
    // Switching the review path jumps to the same index in both versions.
    assert.deepEqual(revise.slice(branch, branch + 4).map(s => s.station), [7, 5, 6, 7], title)
    assert.equal(revise[branch].message?.from, 'Reviewer', title)
    assert.equal(direct[branch].station, 7, title)
    assert.deepEqual(direct, [...steps.slice(0, branch), ...steps.slice(branch + 4)], title)
  } else assert.deepEqual(direct, steps, title)
  for (const path of [direct, revise]) {
    // Stations only move forward, apart from the one loop back from review. A flow may skip some.
    const route = path.map(s => s.station).filter((n, i, all) => n !== all[i - 1])
    const loop = path === revise && hasReview(story) ? route.lastIndexOf(5) : 0
    const legs = loop ? [route.slice(0, loop), route.slice(loop)] : [route]
    for (const leg of legs) assert.deepEqual(leg, [...leg].sort((a, b) => a - b), title + ' ' + route)
    assert.equal(route[0], 0, title)
    assert.equal(route.at(-1), 9, title)
    assert(path.some(s => s.station === 5 && s.component === 'group-runner'), title)
    assert(path.some(s => s.station === 8 && s.component === 'merge-queue'), title)
  }
}

const approved = stories.map(s => storySteps(s, false))
const [direct, delegated, listener, crash, fleet] = stories
// The direct flow needs no ticket, plan, placement or coordinator.
assert.deepEqual([...new Set(direct.steps.map(s => s.station))], [0, 5, 6, 7, 8, 9])
assert(!hasReview(direct))
for (const id of ['group-tracker', 'group-tickets', 'executor-fallback', 'group-scheduler', 'work-claims']) {
  assert(!uses(direct, id), 'direct flow should not use ' + id)
}
// Only the Executor flow has a coordinator. It delegates three parallel jobs and runs none.
assert.deepEqual(stories.filter(s => uses(s, 'executor-fallback')), [delegated])
assert.equal(delegated.steps[0].component, 'executor-fallback')
assert.equal(delegated.steps.at(-1).component, 'executor-fallback')
assert.deepEqual(new Set(delegated.steps.map(s => s.station)).size, stations.length)
assert.deepEqual(approved.filter(path => path.some(s => s.model)).map(path =>
  path.filter(s => s.model).map(s => [s.model, s.component])),
  [[['codex', 'group-runner'], ['claude', 'group-runner'], ['gemini', 'group-runner']]])
// The listener flow starts from an event and reaches the worker through a claim.
const order = (story, ...components) => components.map(id => story.steps.findIndex(s => s.component === id))
const rising = list => list.every((n, i) => n >= 0 && (i === 0 || n > list[i - 1]))
assert(rising(order(listener, 'repository-mirror', 'event-journal', 'group-triggers', 'group-tickets',
  'work-claims', 'group-runner')), 'listener order')
// Recovery reuses the attempt. The second machine takes a claim only after it finds the run.
const runs = crash.steps.filter(s => s.component === 'group-runner' && !s.rework)
assert(runs.length >= 3 && /launches nothing/.test(runs[2].detail), 'recovery must not relaunch')
assert(rising([crash.steps.findIndex(s => s.component === 'group-telemetry'), crash.steps.indexOf(runs[2]),
  crash.steps.findLastIndex(s => s.component === 'work-claims')]), 'crash order')
// Two gateways share one claim store, one queue and one merge target.
assert(rising(order(fleet, 'group-gateway', 'host-capacity', 'group-scheduler', 'work-claims', 'project-runtime')),
  'fleet order')
assert(uses(fleet, 'fleet-view') && uses(fleet, 'capability-routing'))
assert.deepEqual(fleet.steps.find(s => s.message && !s.rework).message.from, 'API developer')
for (const [,rows] of groups) {
  for (const [feature, ...columns] of rows) {
    assert.equal(columns.length, factories.length, feature)
    columns.forEach(([label,path], i) => {
      assert(label)
      assert.match(source(factories[i],path), /^https:\/\/github\.com\/[^/]+\/[^/]+\/blob\/[a-f0-9]{40}\/.+#L\d+(-L\d+)?$/)
    })
  }
}
console.log('Checked', ids.size, 'components,', categories.size, 'categories,',
  stories.length, 'flows across', stations.length, 'stations and', factories.length, 'factory columns.')
