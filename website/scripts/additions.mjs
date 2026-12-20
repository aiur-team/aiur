// Later proposals have their own records. Keep the original filing and its
// evidence checks intact when building the current homepage and handbook.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { checkGuide } from '../../docs/research/2026-12-15-aiur-v1-component-review/implementation/tools/guide.mjs'
import { presentation } from '../../docs/research/2026-12-15-aiur-v1-component-review/implementation/tools/presentation.mjs'

export function readAdditions(implementation, slugFor) {
  const dir = join(implementation, 'additions')
  return readdirSync(dir, { withFileTypes: true }).filter(d => d.isDirectory()).map(({ name }) => {
    const row = JSON.parse(readFileSync(join(dir, name, 'component.json'), 'utf8'))
    const { id, component, guide, story, interfaces, members, settings } = row
    assert.equal(component, name)
    assert.equal(guide.id, id)
    assert.equal(story.id, id)
    checkGuide(guide)
    const card = presentation(row, row, settings)
    assert.equal(row.finding.id, id)
    assert(row.tickets.every(t => t.component === id), id + ' ticket owner')
    assert.deepEqual(interfaces.map(p => p.capability).sort(), [...members].sort(), id + ' interfaces')
    const skillActions = []
    for (const surface of interfaces) {
      assert.equal(surface.owner, id)
      for (const port of [surface, ...(surface.more ?? [])]) {
        assert(row.tickets.some(t => t.id === port.packet && t.component === id), id + ' interface ticket')
        if (surface.kind === 'skill' && port.entry !== row.skill) {
          assert(row.aliases.includes(port.entry) && port.effect.trim(), id + ' skill action')
          skillActions.push(port.entry)
        }
      }
    }
    if (skillActions.length) card.skillActions = skillActions
    // A companion skill still belongs to its own component. Pass through only
    // the public slug, never a filing ID or a path to the implementation.
    if (row.optionalSkills?.length) {
      card.optionalSkills = row.optionalSkills.map(({ name, owner, task }) => {
        const slug = slugFor(owner)
        assert(slug && owner !== id && row.when.some(([, target]) => target === owner), name + ' owner')
        assert(row.aliases.includes(name) && !skillActions.includes(name) && task.trim(), name)
        return { name, slug, task }
      })
    }
    return { ...row, card }
  }).sort((a, b) => a.id.localeCompare(b.id))
}
