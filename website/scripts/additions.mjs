// The original login study supplies an optional Model Registry workflow.
// Its briefing and sketch identifiers remain valid without adding a public component.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { checkGuide } from '../../docs/research/2026-12-15-aiur-v1-component-review/implementation/tools/guide.mjs'

export function readAccountWorkflow(implementation, slugFor) {
  const file = join(implementation, 'additions/login-profiles/component.json')
  const row = JSON.parse(readFileSync(file, 'utf8'))
  const { id, owner, guide, story, interfaces, tickets, skill, task, component, title } = row
  assert.equal(slugFor(owner), 'group-providers')
  assert.equal(component, 'login-profiles')
  assert.equal(guide.id, id)
  assert.equal(story.id, id)
  checkGuide(guide)
  assert(tickets.every(t => t.component === owner), id + ' ticket owner')
  assert.deepEqual(interfaces.map(p => p.capability), [component])
  assert.deepEqual(row.members, [component])
  assert.deepEqual(row.depends_on, [])
  assert.equal(guide.config, null)
  const actions = [{ entry: skill, effect: task }]
  for (const surface of interfaces) {
    assert.equal(surface.owner, owner)
    assert.equal(surface.kind, 'skill')
    for (const { entry, effect, packet } of [surface, ...(surface.more ?? [])]) {
      assert(tickets.some(t => t.id === packet), id + ' interface ticket')
      assert(row.aliases.includes(entry) && effect.trim(), id + ' skill action')
      actions.push({ entry, effect })
    }
  }
  const skillActions = actions.map(a => a.entry)
  assert.equal(new Set(skillActions).size, actions.length)
  const optionalSkills = row.optionalSkills.map(({ name, owner: peer, task }) => {
    const slug = slugFor(peer)
    assert(slug && peer !== owner && row.when.some(([, target]) => target === peer), name + ' owner')
    assert(row.aliases.includes(name) && !skillActions.includes(name) && task.trim(), name)
    return { name, slug, task }
  })
  const aliases = [...new Set([title, component, 'model-registry', skill, ...row.aliases])]
  const capability = { id: component, name: 'Account workflows (optional)', long: story.detail, guide: task, example: row.example }
  return { id, owner, component, capability, surface: interfaces[0], aliases, actions, skillActions, optionalSkills, contract: row.contract,
    when: row.when, detail: story.detail, recovery: guide.recovery, ownership: row.ownership }
}
