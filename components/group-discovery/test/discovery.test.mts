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

type Check = { operation: string, major: number, version: string, effect: string, project: string, revision: number }
/** A made-up client. The capability check stands in for BO-20 and answers for this moment only. */
function client({ granted = true, missing = [] as string[], installed = versions.current, entries = catalog } = {}) {
  const checks: Check[] = [], opened: string[] = [], effects: string[] = []
  const port = {
    granted, missing,
    check(request: Check) { checks.push(request); return port.granted },
    read(guide: string) { assert.ok(!port.missing.includes(guide), 'opened a missing guide'); opened.push(guide) },
    invoke(operation: string) { effects.push('invoke ' + operation) }, edit(file: string) { effects.push('edit ' + file) }, install(name: string) { effects.push('install ' + name) },
  }
  /** The steps of the page for the saved ID. */
  function resolve() {
    const found = saved(entries, installed)
    if (!Array.isArray(found)) return found
    const [{ operation, major, version, effect, guide, availability }] = found
    if (availability !== 'installed') return availability
    if (!port.check({ operation, major, version: version!, effect, project: 'orchard', revision: 12 })) return 'not permitted'
    const needed = [...open(guide)], gone = needed.filter(name => port.missing.includes(name))
    if (gone.length) return { missing: gone }
    for (const name of needed) if (!opened.includes(name)) port.read(name)
    return operation
  }
  return { port, checks, opened, effects, resolve }
}

test('a lost grant is noticed by a new check, although the lookup did not change', () => {
  const lookup = saved(), { port, checks, opened, effects, resolve } = client()
  assert.ok(Array.isArray(lookup))
  assert.deepEqual(Object.keys(lookup[0]).filter(key => !(key in status)).sort(), ['availability', 'version'])
  assert.equal(resolve(), 'pause.status')
  port.granted = false
  assert.deepEqual([saved(), resolve()], [lookup, 'not permitted'])
  port.granted = true
  assert.equal(resolve(), 'pause.status')
  // One check for each use, for exactly this operation, version, effect and project.
  const request = { operation: 'pause.status', major: 2, version: '2.1.0', effect: 'read', project: 'orchard', revision: 12 }
  assert.deepEqual(checks, [request, request, request])
  assert.deepEqual([opened, effects], [['guides/pause-status.md', 'guides/project-scope.md'], []])
  assert.match(row('6. ')[1], /fresh capability check\]\(\.\.\/\.\.\/capability-routing\/SKILL\.md\)/)
})

test('a missing required guide stops before any guide is opened, and a missing optional one does not', () => {
  const required = client({ missing: ['guides/project-scope.md'] }), optional = client({ missing: ['guides/history.md'] })
  assert.deepEqual([required.resolve(), required.opened, required.effects], [{ missing: ['guides/project-scope.md'] }, [], []])
  assert.deepEqual([optional.resolve(), optional.opened, optional.effects], ['pause.status', ['guides/pause-status.md', 'guides/project-scope.md'], []])
  assert.match(row('7. ')[2], /^None/)
  assert.equal(row('8. ')[2], 'The same')
  // An incompatible or removed operation needs no check and opens nothing.
  for (const stopped of [client({ installed: versions.older }), client({ entries: [project] })]) {
    assert.ok(['incompatible', 'noMatch'].includes(stopped.resolve() as string))
    assert.deepEqual([stopped.checks, stopped.opened, stopped.effects], [[], [], []])
  }
})

test('the byte counts of the page follow from the required guides', () => {
  const one = open(status.guide), both = open(project.guide, open(status.guide))
  assert.deepEqual([...one], ['guides/pause-status.md', 'guides/project-scope.md'])
  assert.equal(row('You know')[2], bytes(one).toLocaleString('en-US'))
  assert.equal(row('Both operations')[2], bytes(both).toLocaleString('en-US'))
  // An optional guide has no entry here, so opening one would fail.
  for (const name of [status, project].flatMap(({ guide }) => guides[guide].optional)) assert.equal(guides[name], undefined)
})
