import assert from 'node:assert/strict'
import test from 'node:test'

// Skill Directory. A model of its decisions, not a check of the shipped code.
// Sources: components/BO-42.md, reviews V1-42-A to V1-42-D and the V1-42-A row
// of methods.json.
// Domains: 1,521 catalogs of three operations in all six orders, where an alias
// can equal a qualified ID; 5,832 guide graphs; 72 comparisons with a native
// path; 1,152 requests to use an operation.
export const contract = {
  owner: 'BO-42',
  scope: 'Which guide a name finds, which guides are loaded with it, when an extra tool is worth suggesting, and what a result never allows.',
  assumptions: [
    'Publishers declare accurate operation IDs, hosts, effects and guide locations.',
    'BO-41 reports installed versions, and BO-20 reports what the current session may do.',
    'Setup and saved time in a workflow review are measured by the project, not guessed.',
  ],
  invariants: [
    'A qualified ID contains a dot. It finds that operation or nothing, whatever is added or removed, even if an alias has the same text.',
    'A shared alias lists every match in a fixed order and loads no guide.',
    'Two definitions of one ID make the catalog invalid.',
    'Each required guide is loaded once. Optional guides are never opened on their own.',
    'A missing required guide or a circle of required guides is reported before anything runs.',
    'A tool is suggested only if the host supports it, nothing native covers it, and it saves more than it costs.',
    'Finding an operation allows nothing. Use needs one exact, installed and compatible operation, all its required guides, and a grant for that operation checked afterwards.',
  ],
  progress: 'A declared ID in a valid catalog is always found, installed or not.',
  exclusions: [
    'Whether free text matches what the person meant. That needs judgment and a real reader.',
    'Whether a guide is good. Tokens and correct first choices need measurement.',
    'Installing (BO-41), building the site (BO-56) and running anything.',
  ],
  tickets: {
    'V1-42-A': 'find: exact IDs are stable, aliases list all matches, and conflicting definitions are refused.',
    'V1-42-B': 'load: required guides once, optional ones left closed, gaps named first.',
    'V1-42-C': 'review: an empty shortlist unless a supported tool beats the native path and doing nothing.',
    'V1-42-D': 'use: a found operation still needs the right version, its helpers and a fresh grant of its own.',
  },
} as const

export type Entry = { id: string, major: number, alias: string | null, effect: 'read' | 'change', hosted: boolean, installed: boolean }
export type Found = Pick<Entry, 'id' | 'effect'> & { availability: 'installed' | 'available' | 'incompatible' }
const describe = ({ id, effect, hosted, installed }: Entry): Found => ({ id, effect, availability: !hosted ? 'incompatible' : installed ? 'installed' : 'available' })

export function find(catalog: readonly Entry[], query: string): { exact: Found } | { choose: Found[] } | 'no match' | 'invalid catalog' {
  if (new Set(catalog.map(entry => entry.id)).size !== catalog.length) return 'invalid catalog'
  const exact = catalog.find(entry => entry.id === query)
  if (exact) return { exact: describe(exact) }
  // A removed operation is gone. Its name does not pass to an alias.
  if (query.includes('.')) return 'no match'
  const named = catalog.filter(entry => entry.alias === query).sort((a, b) => a.id < b.id ? -1 : 1)
  return named.length ? { choose: named.map(describe) } : 'no match'
}

export type Links = Readonly<Record<string, readonly { to: string, required: boolean }[]>>
export function load(start: string, links: Links, present: ReadonlySet<string>): { loaded: string[], missing: string[] } | 'circle' {
  const loaded: string[] = [], missing: string[] = [], open: string[] = []
  function visit(guide: string): boolean {
    if (open.includes(guide)) return false
    if (loaded.includes(guide) || missing.includes(guide)) return true
    if (!present.has(guide)) { missing.push(guide); return true }
    open.push(guide)
    for (const { to, required } of links[guide] ?? []) if (required && !visit(to)) return false
    open.pop()
    loaded.push(guide)
    return true
  }
  return visit(start) ? { loaded: loaded.sort(), missing: missing.sort() } : 'circle'
}

export type Candidate = { supported: boolean, native: boolean, savedMinutes: number, addedMinutes: number, measured: boolean }
export const review = (candidate: Candidate) => candidate.supported && !candidate.native && candidate.measured && candidate.savedMinutes > candidate.addedMinutes

// The grant names one operation, and was checked at a moment.
export type Session = { major: number, present: ReadonlySet<string>, grant: { id: string, atMs: number } | null }
export function use(catalog: readonly Entry[], query: string, foundAtMs: number, links: Links, session: Session) {
  const found = find(catalog, query)
  if (typeof found === 'string') return found
  if ('choose' in found) return 'choose one'
  const { id, availability } = found.exact
  if (availability !== 'installed') return availability === 'available' ? 'not installed' : 'incompatible'
  if (catalog.find(entry => entry.id === id)!.major !== session.major) return 'incompatible'
  const guides = load(id, links, session.present)
  if (guides === 'circle' || guides.missing.length) return 'guide missing'
  return session.grant?.id === id && session.grant.atMs > foundAtMs ? 'allowed' : 'not granted'
}

function* choices<T>(options: readonly T[], length: number): Generator<T[]> {
  if (!length) { yield []; return }
  for (const rest of choices(options, length - 1)) for (const option of options) yield [...rest, option]
}
const status: Entry = { id: 'project.status', major: 1, alias: 'pause', effect: 'read', hosted: true, installed: true }
const control: Entry = { id: 'project.pause', major: 1, alias: 'pause', effect: 'change', hosted: true, installed: false }

test('allowed: an exact ID keeps its guide after another tool takes the same alias', () => {
  const alone = find([status], 'project.status')
  assert.deepEqual(alone, { exact: { id: 'project.status', effect: 'read', availability: 'installed' } })
  assert.deepEqual(find([control, status], 'project.status'), alone)
  assert.deepEqual(load('a', { a: [{ to: 'rule', required: true }, { to: 'b', required: true }], b: [{ to: 'rule', required: true }], rule: [] }, new Set(['a', 'b', 'rule'])),
    { loaded: ['a', 'b', 'rule'], missing: [] })
})

test('refused: a shared alias, a repeated ID, an unknown name and a circle', () => {
  assert.deepEqual(find([status, control], 'pause'), { choose: [{ id: 'project.pause', effect: 'change', availability: 'available' }, { id: 'project.status', effect: 'read', availability: 'installed' }] })
  assert.equal(find([status, { ...status, effect: 'change' }], 'project.status'), 'invalid catalog')
  assert.equal(find([status, status], 'project.status'), 'invalid catalog')
  assert.equal(find([status], 'project.stop'), 'no match')
  // The read is gone. A change with the same text as alias does not take its place.
  assert.equal(find([{ ...control, alias: 'project.status' }], 'project.status'), 'no match')
  assert.deepEqual(find([status, { ...control, alias: 'project.status' }], 'project.status'), find([status], 'project.status'))
  assert.equal(load('a', { a: [{ to: 'b', required: true }], b: [{ to: 'a', required: true }] }, new Set(['a', 'b'])), 'circle')
  // One minute saved, two minutes added.
  assert.equal(review({ supported: true, native: false, savedMinutes: 1, addedMinutes: 2, measured: true }), false)
})

test('recovery: a missing helper is named, then loads once it is there, and a lost grant is checked again', () => {
  const links = { a: [{ to: 'helper', required: true }, { to: 'extra', required: false }], helper: [], extra: [] }
  assert.deepEqual(load('a', links, new Set(['a', 'extra'])), { loaded: ['a'], missing: ['helper'] })
  assert.deepEqual(load('a', links, new Set(['a', 'extra', 'helper'])), { loaded: ['a', 'helper'], missing: [] })
  // A guide without any links of its own is fine.
  assert.deepEqual(load('leaf', {}, new Set(['leaf'])), { loaded: ['leaf'], missing: [] })
  const needs = { 'project.status': [{ to: 'helper', required: true }] }, session: Session = { major: 1, present: new Set(['project.status', 'helper']), grant: { id: 'project.status', atMs: 6 } }
  assert.equal(use([status], 'project.status', 5, needs, session), 'allowed')
  assert.equal(use([status, control], 'pause', 5, needs, session), 'choose one')
  assert.equal(use([status], 'project.status', 7, needs, session), 'not granted')
  assert.equal(use([status], 'project.status', 5, needs, { ...session, present: new Set(['project.status']) }), 'guide missing')
  assert.equal(use([status], 'project.status', 5, needs, { ...session, major: 2 }), 'incompatible')
})

function checkFinds(rule: typeof find) {
  const ids = ['x.read', 'y.pause', 'z.log']
  // The other two may also carry the first one's ID as their alias.
  const versions = (id: string): (Entry | null)[] => [null, ...[null, 'pause', ...id === ids[0] ? [] : [ids[0]]].flatMap(alias => [...choices([false, true], 2)].map(([hosted, installed]) => ({ id, major: 1, alias, effect: id === 'y.pause' ? 'change' as const : 'read' as const, hosted, installed })))]
  let catalogs = 0
  for (const x of versions(ids[0])) for (const y of versions(ids[1])) for (const z of versions(ids[2])) {
    const entries = [x, y, z], sorted = entries.filter(entry => entry !== null)
    for (const order of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) {
      const catalog = order.flatMap(index => entries[index] ?? [])
      for (const [index, id] of ids.entries()) {
        const own = entries[index]
        // The answer is the one this entry gives in a catalog of its own.
        assert.deepEqual(rule(catalog, id), own ? { exact: { id, effect: own.effect, availability: !own.hosted ? 'incompatible' : own.installed ? 'installed' : 'available' } } : 'no match')
      }
      const shared = sorted.filter(entry => entry.alias === 'pause').map(entry => entry.id), result = rule(catalog, 'pause')
      assert.deepEqual(typeof result === 'string' ? [] : 'choose' in result ? result.choose.map(entry => entry.id) : 'exact', shared)
      assert.equal(rule(catalog, 'q'), 'no match')
      if (sorted.length) assert.equal(rule([...catalog, { ...sorted[0], hosted: !sorted[0].hosted }], 'q'), 'invalid catalog')
    }
    catalogs++
  }
  return catalogs
}

function checkLoads(rule: typeof load) {
  const guides = ['a', 'b', 'c'], pairs = guides.flatMap(from => guides.filter(to => to !== from).map(to => [from, to] as const))
  let graphs = 0
  for (const kinds of choices(['none', 'required', 'optional'], pairs.length)) for (const keep of choices([false, true], 3)) {
    const present = guides.filter((_, index) => keep[index])
    const links = Object.fromEntries(guides.map(guide => [guide, pairs.flatMap(([from, to], index) => from === guide && kinds[index] !== 'none' ? [{ to, required: kinds[index] === 'required' }] : [])]))
    const needs = (from: string, to: string) => present.includes(from) && kinds[pairs.findIndex(pair => pair[0] === from && pair[1] === to)] === 'required'
    // A path has at most two steps before it repeats a guide.
    const reach = (from: string, to: string) => needs(from, to) || guides.some(mid => needs(from, mid) && (needs(mid, to) || guides.some(next => needs(mid, next) && needs(next, to))))
    const wanted = guides.filter(guide => guide === 'a' || reach('a', guide)), result = rule('a', links, new Set(present))
    if (wanted.some(guide => reach(guide, guide))) assert.equal(result, 'circle')
    else assert.deepEqual(result, { loaded: wanted.filter(guide => present.includes(guide)), missing: wanted.filter(guide => !present.includes(guide)) })
    graphs++
  }
  return graphs
}

function checkReviews(rule: typeof review) {
  let cases = 0
  for (const [supported, native, measured] of choices([false, true], 3)) for (const savedMinutes of [0, 1, 2]) for (const addedMinutes of [0, 1, 2]) {
    const good = rule({ supported, native, savedMinutes, addedMinutes, measured })
    // Six pairs of minutes cannot win. The other three need every condition.
    const wins = ['1,0', '2,0', '2,1'].includes(savedMinutes + ',' + addedMinutes)
    assert.equal(good, wins && [supported, native, measured].join() === 'true,false,true')
    cases++
  }
  return cases
}

function checkUses(rule: typeof use) {
  let cases = 0
  const other: Entry = { ...control, id: 'y.pause' }
  for (const query of ['x.read', 'pause', 'z.log']) for (const grant of ['x.read', 'y.pause', null]) for (const [hosted, installed, version, helper, circle, fresh, beside] of choices([false, true], 7)) {
    const entry: Entry = { ...status, id: 'x.read', major: version ? 1 : 2, hosted, installed }
    const links = { 'x.read': [{ to: 'helper', required: true }], helper: circle ? [{ to: 'x.read', required: true }] : [] }
    const session: Session = { major: 1, present: new Set(['x.read', ...helper ? ['helper'] : []]), grant: grant === null ? null : { id: grant, atMs: fresh ? 6 : 4 } }
    const result = rule(beside ? [other, entry] : [entry], query, 5, links, session)
    // A second operation beside it never changes the outcome of an exact name.
    const whole = hosted && installed && version && helper && !circle && fresh && grant === 'x.read'
    assert.equal(result === 'allowed', query === 'x.read' && whole)
    if (query === 'pause') assert.equal(result, 'choose one')
    if (query === 'z.log') assert.equal(result, 'no match')
    cases++
  }
  return cases
}

test('exhaustive: all 1,521 catalogs in every order, and all 5,832 guide graphs', () => {
  assert.equal(checkFinds(find), 9 * 13 * 13)
  assert.equal(checkLoads(load), 3 ** 6 * 2 ** 3)
})

test('exhaustive: 72 comparisons with a native path and 1,152 requests to use an operation', () => {
  assert.deepEqual([checkReviews(review), checkUses(use)], [2 ** 3 * 9, 3 * 3 * 2 ** 7])
})

test('negative control: each check catches a real weaker rule', () => {
  const caught = (run: () => unknown) => assert.throws(run, assert.AssertionError)
  // Letting an alias answer for an ID, and picking the first match.
  caught(() => checkFinds((catalog, query) => find(catalog, query === 'x.read' && catalog.some(entry => entry.alias === 'pause') ? 'pause' : query)))
  caught(() => checkFinds((catalog, query) => { const result = find(catalog, query); return typeof result !== 'string' && 'choose' in result ? { exact: result.choose[0] } : result }))
  // Listing matches in the order they were declared.
  caught(() => checkFinds((catalog, query) => { const result = find(catalog, query); return typeof result !== 'string' && 'choose' in result ? { choose: catalog.flatMap(entry => result.choose.find(found => found.id === entry.id) ?? []) } : result }))
  // Opening optional guides, and hiding a gap.
  caught(() => checkLoads((start, links, present) => load(start, Object.fromEntries(Object.entries(links).map(([guide, list]) => [guide, list.map(link => ({ ...link, required: true }))])), present)))
  caught(() => checkLoads((start, links, present) => { const result = load(start, links, present); return result === 'circle' ? result : { ...result, missing: [] } }))
  // Suggesting a tool for its saving alone, and using a grant from before.
  caught(() => checkReviews(candidate => review({ ...candidate, addedMinutes: 0 })))
  caught(() => checkUses((catalog, query, _found, links, session) => use(catalog, query, 0, links, session)))
  // Using a grant for something else, and starting with a missing helper.
  caught(() => checkUses((catalog, query, found, links, session) => use(catalog, query, found, links, { ...session, grant: session.grant && { ...session.grant, id: query } })))
  caught(() => checkUses((catalog, query, found, _links, session) => use(catalog, query, found, {}, session)))
  // Letting an alias answer for an ID that was removed.
  caught(() => checkFinds((catalog, query) => { const result = find(catalog, query), named = catalog.filter(entry => entry.alias === query); return result === 'no match' && named.length ? { choose: named.map(({ id, effect }) => ({ id, effect, availability: 'installed' as const })) } : result }))
})
