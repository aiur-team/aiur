import assert from 'node:assert/strict'
import test from 'node:test'

// Skill Directory. A model of its decisions, not a check of the shipped code.
// Sources: components/BO-42.md, reviews V1-42-A to V1-42-D and the V1-42-A row
// of methods.json.
// Domains: 729 catalogs of three operations, each asked five questions in all
// six orders; 5,832 guide graphs; 72 comparisons with a native path; 32
// checks before use.
export const contract = {
  owner: 'BO-42',
  scope: 'Which guide a name finds, which guides are loaded with it, when an extra tool is worth suggesting, and what a result never allows.',
  assumptions: [
    'Publishers declare accurate operation IDs, hosts, effects and guide locations.',
    'BO-41 reports installed versions, and BO-20 reports what the current session may do.',
    'Setup and saved time in a workflow review are measured by the project, not guessed.',
  ],
  invariants: [
    'An exact operation ID always finds that operation or nothing else, whatever is added beside it.',
    'A shared alias lists every match in a fixed order and loads no guide.',
    'Two definitions of one ID make the catalog invalid.',
    'Each required guide is loaded once. Optional guides are never opened on their own.',
    'A missing required guide or a circle of required guides is reported before anything runs.',
    'A tool is suggested only if the host supports it, nothing native covers it, and it saves more than it costs.',
    'Finding an operation allows nothing. Use needs the installed version and a grant checked afterwards.',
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
    'V1-42-D': 'usable: a found operation still needs the right version and a fresh grant.',
  },
} as const

export type Entry = { id: string, alias: string | null, effect: 'read' | 'change', hosted: boolean, installed: boolean }
export type Found = Pick<Entry, 'id' | 'effect'> & { availability: 'installed' | 'available' | 'incompatible' }
const describe = ({ id, effect, hosted, installed }: Entry): Found => ({ id, effect, availability: !hosted ? 'incompatible' : installed ? 'installed' : 'available' })

export function find(catalog: readonly Entry[], query: string): { exact: Found } | { choose: Found[] } | 'no match' | 'invalid catalog' {
  for (const a of catalog) for (const b of catalog) if (a !== b && a.id === b.id) return 'invalid catalog'
  const exact = catalog.find(entry => entry.id === query)
  if (exact) return { exact: describe(exact) }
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
    for (const { to, required } of links[guide]) if (required && !visit(to)) return false
    open.pop()
    loaded.push(guide)
    return true
  }
  return visit(start) ? { loaded: loaded.sort(), missing: missing.sort() } : 'circle'
}

export type Candidate = { supported: boolean, native: boolean, savedMinutes: number, addedMinutes: number, measured: boolean }
export const review = (candidate: Candidate) => candidate.supported && !candidate.native && candidate.measured && candidate.savedMinutes > candidate.addedMinutes

export type Use = { installed: boolean, version: boolean, granted: boolean, checkedAfterFinding: boolean, requested: boolean }
export const usable = (use: Use) => use.installed && use.version && use.granted && use.checkedAfterFinding && use.requested

function* choices<T>(options: readonly T[], length: number): Generator<T[]> {
  if (!length) { yield []; return }
  for (const rest of choices(options, length - 1)) for (const option of options) yield [...rest, option]
}
const status: Entry = { id: 'project.status', alias: 'pause', effect: 'read', hosted: true, installed: true }
const control: Entry = { id: 'project.pause', alias: 'pause', effect: 'change', hosted: true, installed: false }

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
  assert.equal(find([status], 'project.stop'), 'no match')
  assert.equal(load('a', { a: [{ to: 'b', required: true }], b: [{ to: 'a', required: true }] }, new Set(['a', 'b'])), 'circle')
  // One minute saved, two minutes added.
  assert.equal(review({ supported: true, native: false, savedMinutes: 1, addedMinutes: 2, measured: true }), false)
})

test('recovery: a missing helper is named, then loads once it is there, and a lost grant is checked again', () => {
  const links = { a: [{ to: 'helper', required: true }, { to: 'extra', required: false }], helper: [], extra: [] }
  assert.deepEqual(load('a', links, new Set(['a', 'extra'])), { loaded: ['a'], missing: ['helper'] })
  assert.deepEqual(load('a', links, new Set(['a', 'extra', 'helper'])), { loaded: ['a', 'helper'], missing: [] })
  const use = { installed: true, version: true, granted: true, requested: true }
  assert.deepEqual([usable({ ...use, checkedAfterFinding: false }), usable({ ...use, checkedAfterFinding: true })], [false, true])
})

function checkFinds(rule: typeof find) {
  const ids = ['x.read', 'y.pause', 'z.log'], flags = [...choices([false, true], 3)]
  const versions = (id: string): (Entry | null)[] => [null, ...flags.map(([shared, hosted, installed]) => ({ id, alias: shared ? 'pause' : null, effect: id === 'y.pause' ? 'change' as const : 'read' as const, hosted, installed }))]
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

function checkUses(rule: typeof usable) {
  let cases = 0
  for (const [installed, version, granted, checkedAfterFinding, requested] of choices([false, true], 5)) {
    const doubts = [installed, version, granted, checkedAfterFinding, requested].filter(value => !value).length
    assert.equal(rule({ installed, version, granted, checkedAfterFinding, requested }), doubts === 0)
    cases++
  }
  return cases
}

test('exhaustive: all 729 catalogs in every order, and all 5,832 guide graphs', () => {
  assert.equal(checkFinds(find), 9 ** 3)
  assert.equal(checkLoads(load), 3 ** 6 * 2 ** 3)
})

test('exhaustive: 72 comparisons with a native path and 32 checks before use', () => {
  assert.deepEqual([checkReviews(review), checkUses(usable)], [2 ** 3 * 9, 2 ** 5])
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
  caught(() => checkUses(use => usable({ ...use, checkedAfterFinding: true })))
})
