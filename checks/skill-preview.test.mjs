import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { anchor } from '../docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/skill-tree.mts'

const base = new URL('../docs/research/2026-12-15-aiur-v1-component-review/implementation/', import.meta.url)
const read = file => readFileSync(new URL(file, base), 'utf8')
const data = file => JSON.parse(read(file))
const preview = read('launch/SKILL-PREVIEW.md')

test('preview examples select one owner and distinguish a skill from an unimplemented operation', () => {
  const groups = data('integration/groups.json')
  const owners = data('../plan.json').tickets
  const ports = data('integration/interfaces.json')
  const directory = read('integration/SKILLS.md')
  const rows = preview.split('\n').filter(line => line.startsWith('| ['))
  const targets = new Set()
  for (const row of rows) {
    const [, name, id, unit, slug] = row.match(/^\| \[([\w ]+)\]\(\.\.\/components\/(BO-\d+)\.md#(v1-\d+-[a-z])\) · `([\w-]+)`/) ?? []
    const owner = owners.find(t => t.id === id)
    assert(owner && owner.component === slug, row)
    assert(groups.find(g => g.name === name)?.members.includes(slug), name)
    assert(read('components/' + id + '.md').includes('\n### ' + unit.toUpperCase() + '\n'), unit)
    assert(directory.includes('\n### ' + owner.skill + '\n'), owner.skill)
    assert(row.includes('[`' + owner.skill + '`](../integration/SKILLS.md#' + anchor(owner.skill) + ')'), id)
    const [,, result, boundary] = row.slice(2, -2).split(' | ')
    const portsForUnit = ports.filter(p => p.owner === id && p.packet === unit.toUpperCase())
    const action = portsForUnit.find(p => p.kind === 'skill' && p.entry === owner.skill && p.effect === 'preview')
    if (action) {
      assert.deepEqual([...result.matchAll(/`([^`]+)`/g)].map(m => m[1]), [action.capability])
    } else {
      const operation = portsForUnit.find(p => p.kind === 'operation')
      assert(operation && boundary.includes('`' + operation.entry + '`'), id)
      assert(!result.includes(operation.entry), id)
    }
    assert(!targets.has(name), name)
    targets.add(name)
  }
  assert.deepEqual(targets, new Set(['Intake', 'Research', 'Priorities', 'Budget']))
})

test('the advisory budget examples include verification and demonstrate concurrent overspend', () => {
  const limit = Number(preview.match(/(\d+)-credit threshold/)?.[1])
  const rows = [...preview.matchAll(/^\| (\w+) \| ((?:\d+ \| ){4}\d+) \|$/gm)]
  const verdicts = rows.map(([, name, numbers]) => {
    const [workers, used, edit, verify, projected] = numbers.split(' | ').map(Number)
    const remaining = edit + verify
    assert.equal(used + workers * remaining, projected, name)
    return [name, used + remaining <= limit, projected <= limit]
  })
  assert.deepEqual(verdicts, [['Fits', true, true], ['Pause', false, false], ['Race', true, false]])
})
