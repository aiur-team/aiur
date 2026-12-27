import assert from 'node:assert/strict'
import test from 'node:test'
import { findGuide } from '../../group-discovery/catalog.ts'
import { publicCatalog } from './catalog.ts'
import { resolvePublicRoutes } from './routes.ts'

const products = [{ id: 'aiur', prefix: '/' }, { id: 'archon', prefix: '/archon/' }, { id: 'khala', prefix: '/khala/' }]
const read = { package: '@fixture/usage', operation: 'usage.ticket', major: 1, version: '1.2.0', digest: 'fixture-1' }
const other = { ...read, operation: 'usage.account' }
const usage = { group: 'usage', component: 'ledger', claim: 'proposed' } as const
const catalog = publicCatalog({
  declarations: [{ ...usage, ...read }, { ...usage, ...other }], evidence: [],
  walkthroughs: [{ group: 'usage', steps: [read, other] }],
})
const href = '/components/ledger#read', sibling = '/components/ledger#account'
const section = { product: 'aiur', release: read, href, search: href }
const account = { product: 'aiur', release: other, href: sibling, search: sibling }
const rendered = [
  { path: '/components/ledger', headings: ['read', 'account'] },
  { path: '/guide/runner', headings: ['lost-reply'] },
  { path: '/split', headings: ['account'] },
  { path: '/khala/guide/', headings: ['read', 'account'] },
]
const input = { products, catalog, rendered, sections: [section, account], aliases: [{ from: '/usage', to: href }] }

test('the old usage URL, versioned skill and local search reach one read while CLI and API links survive', () => {
  const found = findGuide({ query: 'usage.ticket', host: 'node', catalog: [
    { operation: read.operation, major: 1, hosts: ['node'], effect: 'read', guide: '/usage', example: 'Ticket 42' },
  ] })
  assert.ok(Array.isArray(found))
  const cli = '/reference/cli#ticket-usage', api = '/apis/ticket-detail#usage'
  const aliases = [{ from: '/usage', to: '/ticket-usage' }, { from: '/ticket-usage', to: href },
    { from: cli, to: '/usage' }, { from: api, to: href }]
  const options = { ...input, aliases, sections: [account, { ...section, skill: found[0], search: '/ticket-usage', cli, api }] }
  const result = resolvePublicRoutes(options)
  assert.deepEqual(result.redirects, [api, cli, '/ticket-usage', '/usage'].map(from => ({ from, to: href })))
  const target = result.targets.find(item => item.row.operation === read.operation)!
  assert.deepEqual([target.href, target.skill, target.search, target.cli, target.api], [href, href, href, cli, api])
  assert.equal(target.row.state, 'proposed')
  assert.deepEqual(resolvePublicRoutes({ ...options, aliases: aliases.toReversed() }), result)
})

test('only independently rendered pages and headings prove that a destination exists', () => {
  const typo = '/components/ledger#raed'
  assert.throws(() => resolvePublicRoutes({ ...input, aliases: [], sections: [account,
    { ...section, href: typo, search: typo }] }), /missing_heading/)
  for (const from of ['/guide/runner', '/guide/runner/#lost-reply', '/components/ledger/']) {
    assert.throws(() => resolvePublicRoutes({ ...input, aliases: [{ from, to: href }] }), /shadow/)
  }
  for (const from of ['/guide/runner.html', '/components/ledger/index', '/components/ledger/index.html/']) {
    assert.throws(() => resolvePublicRoutes({ ...input, aliases: [{ from, to: href }] }), /invalid_url/)
  }
  const aliases = [...input.aliases, { from: '/usage/', to: sibling }]
  assert.throws(() => resolvePublicRoutes({ ...input, aliases }), /ambiguous_alias/)
  assert.deepEqual(resolvePublicRoutes({ ...input, aliases: [...input.aliases, { from: '/usage/', to: href }] }).redirects,
    input.aliases)
})

test('real CLI and API sections stay reachable without shadowing their pages', () => {
  const cli = '/reference/cli#usage', api = '/apis/tickets#read'
  const pages = [...rendered, { path: '/reference/cli/', headings: ['usage'] }, { path: '/apis/tickets', headings: ['read'] }]
  const options = { ...input, rendered: pages, sections: [{ ...section, cli, api }, account] }
  const result = resolvePublicRoutes(options)
  const read = result.targets.find(row => row.href === href)!
  assert.deepEqual([read.cli, read.api], [cli, api])
  assert.throws(() => resolvePublicRoutes({ ...options, rendered: pages.slice(0, -1) }), /target/)
  assert.throws(() => resolvePublicRoutes({ ...options, sections: [{ ...section, cli: '/khala/guide/#read' }, account] }), /target/)
})

test('unrelated rendered headings can contain punctuation and non-English text', () => {
  const guide = { path: '/guide/steps', headings: ['step-3-—-agent', '0–8', '概要'] }
  assert.deepEqual(resolvePublicRoutes({ ...input, rendered: [...rendered, guide] }).redirects, input.aliases)
  for (const id of ['', 'has space', 'extra#anchor', 'control\u0001']) {
    assert.throws(() => resolvePublicRoutes({ ...input, rendered: [...rendered,
      { ...guide, headings: [id] }] }), /invalid_heading/)
  }
})

test('two claimed successors on the same page are ambiguous in either order', () => {
  const links = [{ from: '/usage', to: href }, { from: '/usage', to: sibling }]
  for (const aliases of [links, links.toReversed()]) {
    assert.throws(() => resolvePublicRoutes({ ...input, aliases }), /ambiguous_alias/)
  }
})

test('a cycle, shadowed current address or unresolved destination stops the build', () => {
  const first = { from: '/usage', to: '/old' }
  assert.throws(() => resolvePublicRoutes({ ...input, aliases: [first, { from: '/old', to: '/usage' }] }), /cycle/)
  assert.throws(() => resolvePublicRoutes({ ...input, aliases: [{ from: href, to: sibling }] }), /shadow/)
  assert.throws(() => resolvePublicRoutes({ ...input, aliases: [{ from: '/usage', to: '/components/ledger#lost' }] }), /missing/)
  assert.throws(() => resolvePublicRoutes({ ...input, aliases: [{ from: '/khala/usage', to: href }] }), /product/)
})

test('a changed rule under the same anchor withholds the current claim until the pin is refreshed', () => {
  const anchor = '/guide/runner#lost-reply'
  const linked = { href: anchor, revision: 'r1', text: 'Check the original attempt.' }
  const selected = { href: anchor, revision: 'r2', text: 'Check the original attempt and keep an unknown launch reserved.' }
  const build = (pin: typeof linked) => resolvePublicRoutes({ ...input, sections: [account,
    { ...section, pins: [{ selected, linked: pin }] }] })
  assert.throws(() => build(linked), /stale_pin/)
  assert.throws(() => build({ ...linked, revision: 'r2' }), /stale_pin/)
  assert.throws(() => build({ ...selected, revision: 'r1' }), /stale_pin/)
  assert.throws(() => build({ ...selected, href: '/guide/runner#initial' }), /stale_pin/)
  const missing = { ...selected, href: '/guide/runner#' }
  assert.throws(() => resolvePublicRoutes({ ...input, sections: [account,
    { ...section, pins: [{ selected: missing, linked: missing }] }] }), /stale_pin/)
  assert.deepEqual(build(selected).redirects, input.aliases)
  assert.deepEqual(linked, { href: anchor, revision: 'r1', text: 'Check the original attempt.' })
})

test('clean directory URLs and old heading names remain inside the configured product', () => {
  const directory = '/khala/guide/'
  const readSection = { ...section, product: 'khala', href: directory + '#read', search: '/khala/usage/' }
  const accountSection = { ...account, product: 'khala', href: directory + '#account', search: directory + '#account' }
  const aliases = [{ from: '/khala/usage/', to: directory + '#old' }, { from: directory + '#old', to: readSection.href }]
  const result = resolvePublicRoutes({ ...input, sections: [readSection, accountSection], aliases })
  assert.equal(result.redirects[0].to, readSection.href)
  assert.throws(() => resolvePublicRoutes({ ...input, sections: [readSection, accountSection],
    aliases: [...aliases, { from: '/archon/old', to: '/khala/usage/' }] }), /product/)
})

test('a discovery result with another release, major or operation cannot inherit a working link', () => {
  for (const patch of [{ package: 'other' }, { operation: 'other.read' }, { major: 2 }, { digest: 'changed' }, { version: '1.2.1' }]) {
    const release = { ...read, ...patch }
    assert.throws(() => resolvePublicRoutes({ ...input, sections: [account, { ...section, release }] }), /release/)
  }
  const guide = { operation: read.operation, major: read.major, guide: href }
  for (const skill of [{ ...guide, operation: other.operation }, { ...guide, major: 2 }, { ...guide, guide: sibling }]) {
    assert.throws(() => resolvePublicRoutes({ ...input, sections: [account, { ...section, skill }] }), /skill/)
  }
  for (const field of ['search', 'cli', 'api']) {
    for (const target of [sibling, '/absent', '/components/ledger']) {
      const wrong = { ...section, [field]: target }
      assert.throws(() => resolvePublicRoutes({ ...input, sections: [wrong, account] }), /target/)
    }
  }
})

test('catalog problems and incomplete, split or colliding pages cannot publish redirects', () => {
  const invalid = publicCatalog({
    declarations: [{ ...usage, ...read, claim: 'live' }, { ...usage, ...other }], evidence: [],
    walkthroughs: [{ group: 'usage', steps: [other] }],
  })
  assert.equal(invalid.problems[0].code, 'unsupported_claim')
  assert.throws(() => resolvePublicRoutes({ ...input, catalog: invalid, sections: [account] }), /catalog/)
  assert.throws(() => resolvePublicRoutes({ ...input, sections: [section] }), /missing_page/)
  assert.throws(() => resolvePublicRoutes({ ...input, sections: [section, account, section] }), /release/)
  assert.throws(() => resolvePublicRoutes({ ...input, sections: [section, { ...account, href }] }), /heading/)
  assert.throws(() => resolvePublicRoutes({ ...input, sections: [section, { ...account, href: '/split#account' }] }), /page/)
  assert.throws(() => resolvePublicRoutes({ ...input, aliases: [{ from: '/components/ledger', to: href }] }), /shadow/)
})

test('external URLs, traversal and ambiguous product prefixes are rejected, even on unused aliases', () => {
  for (const from of ['//outside.test/path', 'https://outside.test', 'javascript:run()', '/a//b', '/a/../usage',
    '/khala/./old', '/%2e%2e/usage', '/khala%2fusage', '/a\\usage', '/old?', '/usage#x#y', '/usage#', '/old\n']) {
    assert.throws(() => resolvePublicRoutes({ ...input, aliases: [{ from, to: href }] }), /invalid_url/, from)
  }
  for (const extra of [{ id: 'duplicate', prefix: '/khala/' }, { id: 'khala', prefix: '/other/' },
    { id: 'bad', prefix: '//bad/' }]) {
    assert.throws(() => resolvePublicRoutes({ ...input, products: [...products, extra] }), /product/)
  }
  assert.throws(() => resolvePublicRoutes({ ...input, sections: [{ ...section, product: 'khala' }, account] }), /product/)
})

test('a Runner walkthrough reaches inspection and lost-reply recovery without executing an operation', () => {
  const inspect = { ...read, package: '@fixture/routing', operation: 'routing.inspect' }
  const recover = { ...read, package: '@fixture/runner', operation: 'runner.recover' }
  const guide = { group: 'runner', steps: [inspect, recover] }
  const site = publicCatalog({
    declarations: [
      { ...inspect, group: 'routing', component: 'routing', claim: 'proposed' },
      { ...recover, group: 'runner', component: 'runner', claim: 'proposed' },
    ],
    evidence: [], walkthroughs: [{ group: 'routing', steps: [inspect] }, guide],
  })
  const inspection = '/components/routing#inspect', recovery = '/components/runner#recover'
  const prior = '/guide/runner#lost-reply'
  const build = resolvePublicRoutes({ catalog: site, products, rendered: [
    { path: '/components/routing', headings: ['inspect'] }, { path: '/components/runner', headings: ['recover'] },
  ], sections: [
    { product: 'aiur', release: inspect, href: inspection, search: inspection },
    { product: 'aiur', release: recover, href: recovery, search: prior },
  ], aliases: [{ from: prior, to: recovery }] })
  const walk = build.walkthroughs.find(item => item.group === 'runner')!
  assert.deepEqual(walk.steps, [inspection, recovery])
  const base = new URL('https://fixture.invalid/docs/')
  const follow = (link: string) => {
    const target = build.redirects.find(item => item.from === link)?.to ?? link
    return new URL(target.slice(1), base).href
  }
  assert.equal(follow(walk.steps[0]), 'https://fixture.invalid/docs/components/routing#inspect')
  assert.equal(follow(prior), follow(walk.steps[1]))
  assert.equal(build.walkthroughs.find(item => item.steps.includes(recovery)), walk)
  assert.deepEqual(build.targets.map(item => item.row.state), ['proposed', 'proposed'])
})

test('only frozen catalog rows supply public results, including a simulated release and a proposed sibling', () => {
  const example = { input: 'Usage for ticket 42', result: '150 tokens' }
  const site = publicCatalog({ declarations: [{ ...usage, ...read, claim: 'live' }, { ...usage, ...other }],
    evidence: [{ ...read, example }], walkthroughs: [{ group: 'usage', steps: [read, other] }] })
  const current = { ...section, get research(): never { throw Error('private') }, toJSON: () => 'private' }
  const routes = resolvePublicRoutes({ ...input, catalog: site, sections: [current, account] })
  assert.deepEqual(routes.targets.map(item => item.row), site.searchRows)
  const released = site.searchRows.find(row => row.operation === read.operation)!
  assert.equal(routes.targets.find(item => item.href === href)!.row, released)
  assert.equal(released.state, 'installable')
  assert.equal(routes.targets.find(item => item.href === sibling)!.row.state, 'proposed')
  assert.doesNotMatch(JSON.stringify(routes), /private/)
  assert.ok(Object.isFrozen(routes) && Object.isFrozen(routes.redirects) && Object.isFrozen(routes.targets[0]))
  current.href = sibling
  assert.deepEqual(routes.redirects, input.aliases)
})

// The BO-56 domain has only two old URLs. Independently calculate the one- and two-hop possibilities.
test('all 6859 alias lists resolve to one exact in-product heading or stop the build', () => {
  const old = ['/khala/usage', '/khala/older'], current = ['/khala/users#read', '/khala/users#account']
  const outside = { ...read, package: '@fixture/other' }
  const site = publicCatalog({ declarations: [{ ...usage, ...read }, { ...usage, ...other },
    { ...usage, ...outside, component: 'other' }], evidence: [],
    walkthroughs: [{ group: 'usage', steps: [read, other, outside] }] })
  const sections = [
    { release: read, product: 'khala', href: current[0], search: current[0] },
    { release: other, product: 'khala', href: current[1], search: current[1] },
    { release: outside, product: 'aiur', href, search: href },
  ]
  const destinations = [...old, ...current, href, '/khala/users#missing']
  const choices = [null, ...[...old, current[0]].flatMap(from => destinations.map(to => ({ from, to })))]
  let lists = 0, accepted = 0
  for (const a of choices) for (const b of choices) for (const c of choices) {
    const aliases = [a, b, c].filter(link => link !== null)
    const starts = [...new Set(aliases.map(link => link.from))].sort()
    const one = (from: string) => {
      const edges = aliases.filter(link => link.from === from)
      return edges.length && edges.every(edge => edge.to === edges[0].to) ? edges[0].to : ''
    }
    const expected = starts.map(from => {
      const first = one(from)
      return { from, to: old.includes(first) ? one(first) : first }
    })
    const build = () => resolvePublicRoutes({ products, catalog: site, sections, aliases,
      rendered: [...rendered, { path: '/khala/users', headings: ['read', 'account'] }] })
    if (expected.every(link => old.includes(link.from) && current.includes(link.to))) {
      assert.deepEqual(build().redirects, expected, JSON.stringify(aliases))
      accepted++
    } else assert.throws(build, /shadow|ambiguous|cycle|missing|product/, JSON.stringify(aliases))
    lists++
  }
  // Empty list, four single links in seven placements, eight pairs in twelve placements.
  assert.deepEqual([lists, accepted], [6859, 1 + 4 * 7 + 8 * 12])
})
