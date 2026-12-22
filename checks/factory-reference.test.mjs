import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { anchor } from '../docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/skill-tree.mts'

const path = 'docs/research/2026-12-15-aiur-v1-component-review/implementation/'
const read = file => readFileSync(new URL('../' + path + file, import.meta.url), 'utf8')
const data = file => JSON.parse(read(file))

test('each factory handoff points to an operation and skill owned by a participant', () => {
  const [full] = data('launch/journeys.json')
  const groups = data('integration/groups.json')
  const owners = data('../plan.json').tickets
  const ports = data('integration/interfaces.json')
  const directory = read('integration/SKILLS.md')
  const reference = read('launch/FACTORY-REFERENCE.md')
  const rows = reference.split('\n').filter(line => line.startsWith('| [`'))
  assert.equal(rows.length, full.steps.length)
  for (const [index, { id, source, tools }] of full.steps.entries()) {
    const row = rows[index]
    const href = source.startsWith('launch/') ? source.slice(7) : '../' + source
    assert(row.startsWith('| [`' + id + '`](' + href + ') |'), id)
    const [, operation, owner] = row.match(/\[`([^`]+)`\]\(\.\.\/components\/(BO-\d+)\.md#interfaces\)/) ?? []
    const spec = owners.find(t => t.id === owner)
    assert(spec && tools.some(([slug]) => groups.find(g => g.name.toLowerCase() === slug)?.members.includes(spec.component)), id)
    assert(ports.some(p => p.owner === owner && [p, ...p.more ?? []].some(a => a.entry === operation)), id)
    assert(directory.includes('\n### ' + spec.skill + '\n'), spec.skill)
    assert(row.includes('[`' + spec.skill + '`](../integration/SKILLS.md#' + anchor(spec.skill) + ')'), id)
  }
})
