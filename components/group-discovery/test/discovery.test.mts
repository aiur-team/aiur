// Runs the made-up data of discovery.md through the real lookup. It does not show that a person or agent follows the page.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { findGuide, type Entry } from '../catalog.ts'

type Guide = { bytes: number, required: string[], optional: string[] }
const page = readFileSync(new URL('./discovery.md', import.meta.url), 'utf8')
const [{ catalog, guides }, versions] = [...page.matchAll(/^```json\n([\s\S]*?)^```$/gm)].map(match => JSON.parse(match[1])) as [{ catalog: Entry[], guides: Record<string, Guide> }, Record<'current' | 'older', Record<string, string>>]
const [status, project] = catalog, host = 'node'
const saved = (entries = catalog, installed = versions.current) => findGuide({ query: '', operation: 'pause.status', host, installed, catalog: entries })
/** The cells of the row that starts with this text. */
const row = (start: string) => page.split('\n').find(line => line.startsWith('| ' + start))!.split('|').slice(1, -1).map(cell => cell.trim())
/** Opens a guide and what it requires, each file once. */
function open(start: string, seen = new Set<string>()) {
  if (seen.has(start)) return seen
  seen.add(start)
  for (const next of guides[start].required) open(next, seen)
  return seen
}
const bytes = (names: Iterable<string>) => [...names].reduce((sum, name) => sum + guides[name].bytes, 0)

test('a saved ID keeps its answer when another owner takes the same alias', () => {
  const before = saved([status])
  assert.ok(Array.isArray(before))
  assert.deepEqual(before.map(({ operation, effect, availability }) => [operation, effect, availability]), [['pause.status', 'read', 'installed']])
  assert.deepEqual([saved(), saved([project, status])], [before, before])
  assert.equal(row('1. ')[1], '`pause.status`, a read, installed')
})

test('the alias lists both IDs and names no guide', () => {
  const found = findGuide({ query: 'pause', host, installed: versions.current, catalog })
  assert.deepEqual(found, { ambiguous: ['pause.project', 'pause.status'] })
  assert.match(row('3. ')[1], /^Two IDs: `pause.project` and `pause.status`/)
  // The effect separates the two requests of the page.
  assert.deepEqual([row('"Explain')[1], row('"Pause')[1]], [status, project].map(({ operation, effect }) => '`' + operation + '`, a ' + effect))
})

test('an older installation is incompatible, and a removed ID does not fall back to the alias', () => {
  const older = saved(catalog, versions.older)
  assert.ok(Array.isArray(older))
  assert.deepEqual(older.map(({ availability, major, version }) => [availability, major, version]), [['incompatible', 2, '1.4.0']])
  assert.match(row('4. ')[1], /is incompatible. It needs major 2, and 1.4.0 is installed/)
  assert.equal(saved([project]), 'noMatch')
  assert.match(row('5. ')[1], /^No match/)
})

test('the lookup says nothing about access, so a lost grant needs another check', () => {
  const found = saved()
  assert.ok(Array.isArray(found))
  assert.deepEqual(Object.keys(found[0]).filter(key => !(key in status)).sort(), ['availability', 'version'])
  assert.match(row('6. ')[1], /fresh capability check\]\(\.\.\/\.\.\/capability-routing\/SKILL\.md\)/)
})

test('the byte counts of the page follow from the required guides', () => {
  const one = open(status.guide), both = open(project.guide, open(status.guide))
  assert.deepEqual([...one], ['guides/pause-status.md', 'guides/project-scope.md'])
  assert.equal(row('You know')[2], bytes(one).toLocaleString('en-US'))
  assert.equal(row('Both operations')[2], bytes(both).toLocaleString('en-US'))
  // An optional guide has no entry here, so opening one would fail.
  for (const name of [status, project].flatMap(({ guide }) => guides[guide].optional)) assert.equal(guides[name], undefined)
})
