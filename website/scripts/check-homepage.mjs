import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { examples } from '../src/home/examples.js'
import { glyph } from '../src/home/glyphs.js'
import { tickets, journey } from '../src/home/fleet.js'
import { groups } from '../src/home/compare.js'
import { factories, source } from '../src/home/factories.js'
import { tryPrompt } from '../src/home/trials.js'

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8')
const html = read('index.html')
const raw = read('public/directory.json')
const data = JSON.parse(raw)
const ids = new Set(data.components.map(c => c.id))
const categories = new Set(data.categories.map(category => category.id))

assert.equal(data.preview, true)
assert.equal(ids.size, data.components.length)
assert.equal(categories.size, data.categories.length)
assert.doesNotMatch(raw + html, /chatgpt\.site|\.\.\/|\/Users\/|\/workspace\/|Open Game Maker|\bOGM\b/i)
for (const [,name] of html.matchAll(/data-glyph="([^"]+)"/g)) glyph(name)
for (const [,id] of html.matchAll(/href="#([^"]+)"/g)) assert(html.includes('id="' + id + '"'))
for (const category of data.categories) glyph(category.art)
for (const component of data.components) {
  assert(categories.has(component.category))
  assert(component.level >= 1 && component.level <= 5)
  glyph(component.icon)
  const [summary, ...steps] = examples[component.id]
  assert(summary && steps.length)
  for (const [name,label] of steps) {
    glyph(name)
    assert(label)
  }
  assert(tryPrompt(component).includes(component.name), component.name)
}

for (const ticket of tickets()) {
  for (const rework of [false,true]) {
    const events = journey({...ticket,rework})
    assert.equal(events.some(e => e.state === 'Rework'), rework)
    assert.equal(events.at(-1).state, 'Merged')
    for (const e of events) assert(ids.has(e.source) && ids.has(e.target))
  }
}
assert(ids.has('event-journal'))
for (const [,rows] of groups) {
  for (const [feature, ...columns] of rows) {
    assert.equal(columns.length, factories.length, feature)
    columns.forEach(([label,path], i) => {
      assert(label)
      assert.match(source(factories[i],path), /^https:\/\/github\.com\/[^/]+\/[^/]+\/blob\/[a-f0-9]{40}\/.+#L\d+(-L\d+)?$/)
    })
  }
}
console.log('Checked', ids.size, 'components,', categories.size, 'categories, both ticket outcomes and', factories.length, 'factory columns.')
