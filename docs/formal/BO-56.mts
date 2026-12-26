import assert from 'node:assert/strict'
import test from 'node:test'

// Documentation Site. A model of its decisions, not a check of shipped code.
// Sources: components/BO-56.md, reviews V1-56-A to V1-56-D and the V1-56-A row
// of methods.json.
// Domains: 4,624 catalogs of two operations and one of the same name in another
// package, with up to two proofs; 24 orders of
// one late release and three outputs; 6,859 lists of up to three aliases over
// two old links, three pages and one missing page; 145 looks at production;
// 256 trials in two embed hosts.
export const contract = {
  owner: 'BO-56',
  scope: 'Which examples the site may call installable, where an old link leads, and when a deployment or an embed host counts as checked.',
  assumptions: [
    'A proof names a real artifact and an operation that was run on it (BO-43).',
    'Every page has one address with its product and anchor.',
    'The look at production reads the served pages, not the build output.',
  ],
  invariants: [
    'An example is installable only with a proof for the same package, version, digest and operation. A proof for a sibling proves nothing.',
    'Every row names package, version, digest and operation, so equal names in two packages stay apart.',
    'A live claim without that proof is rejected and shown nowhere. Other examples stay.',
    'Page, search and agent index come from one frozen input and always agree. Private research notes appear in none.',
    'An old link leads to one existing page and anchor of the same product. A cycle, two targets, a missing page or a link over a current page stops the build.',
    'Production is verified only when its revision and every page match the build. A preview, or status 200 alone, proves nothing.',
    'Each embed host counts for itself. Without a connection the data is simulated.',
  ],
  progress: 'With a matching proof and an example, an operation is installable on all three surfaces.',
  exclusions: [
    'Whether a guide is useful or an example well chosen. A person judges both.',
    'Rendering, search ranking, keyboard, phone size and motion. Those need a browser.',
    'A deployment that changes between two page reads.',
  ],
  tickets: {
    'V1-56-A': 'catalog and build: exact proofs, one frozen input, equal surfaces, no private notes.',
    'V1-56-B': 'routes: one current page and anchor for each old link, or no build.',
    'V1-56-C': 'embed: the result of each host apart, with simulated data named.',
    'V1-56-D': 'published: production content compared with the build. No look means unverified.',
  },
} as const

export type Proof = { package: string, version: number, digest: string, operation: string }
export type Entry = Proof & { claim: 'live' | 'proposed', example: boolean, note: string }
// A row keeps the whole identity, because two packages can use one name.
export type Row = Proof & { state: 'installable' | 'proposed' }
export type Site = { page: Row[], search: Row[], agent: Row[], problems: string[] }
const proves = (proof: Proof, entry: Entry) => proof.package === entry.package && proof.version === entry.version && proof.digest === entry.digest && proof.operation === entry.operation

export function catalog(entries: readonly Entry[], proofs: readonly Proof[], matches = proves): Site {
  const rows: Row[] = [], problems: string[] = []
  for (const entry of entries) {
    const { package: name, version, digest, operation } = entry, identity = { package: name, version, digest, operation }
    if (entry.claim === 'proposed') rows.push({ ...identity, state: 'proposed' })
    else if (!proofs.some(proof => matches(proof, entry))) problems.push(`unsupported claim: ${name} ${operation}`)
    else if (!entry.example) problems.push(`missing example: ${name} ${operation}`)
    else rows.push({ ...identity, state: 'installable' })
  }
  return { page: rows, search: rows, agent: rows, problems }
}

const read: Entry = { package: 'k', version: 1, digest: 'd', operation: 'read', claim: 'live', example: true, note: 'private' }
const write: Entry = { ...read, operation: 'write', claim: 'proposed' }
const proof: Proof = { package: 'k', version: 1, digest: 'd', operation: 'read' }

// One release arrives while the three outputs are written.
type Output = 'page' | 'search' | 'agent'
export function build(events: readonly (Output | 'release')[], frozen = true) {
  const entries = [read, { ...write, claim: 'live' as const }], proofs = [proof], start = [...proofs], site: Partial<Record<Output, Row[]>> = {}
  for (const event of events) {
    if (event === 'release') proofs.push({ ...proof, operation: 'write' })
    else site[event] = catalog(entries, frozen ? start : proofs)[event]
  }
  return site
}

export type Alias = { from: string, to: string }
const pages = ['khala#read', 'khala#write', 'aiur#read'], product = (link: string) => link.split('#')[0]
export function routes(aliases: readonly Alias[]): Map<string, string> | 'shadows a page' | 'two targets' | 'cycle' | 'missing page' | 'other product' {
  const next = new Map<string, string>(), found = new Map<string, string>()
  for (const { from, to } of aliases) {
    if (pages.includes(from)) return 'shadows a page'
    if ((next.get(from) ?? to) !== to) return 'two targets'
    next.set(from, to)
  }
  for (const from of next.keys()) {
    const seen = new Set<string>()
    let link = from
    while (next.has(link)) {
      if (seen.has(link)) return 'cycle'
      seen.add(link)
      link = next.get(link)!
    }
    if (!pages.includes(link)) return 'missing page'
    if (product(link) !== product(from)) return 'other product'
    found.set(from, link)
  }
  return found
}

export type Served = { from: 'production' | 'preview', status: 200 | 500, revision: string, pages: Readonly<Record<string, string>> }
const built = { revision: 'new', pages: { home: 'new', guide: 'new' } as Readonly<Record<string, string>> }
export function published(look: Served | null): 'verified' | 'stale' | 'unverified' {
  if (!look || look.from !== 'production' || look.status !== 200) return 'unverified'
  const names = new Set([...Object.keys(built.pages), ...Object.keys(look.pages)])
  return look.revision === built.revision && [...names].every(name => look.pages[name] === built.pages[name]) ? 'verified' : 'stale'
}

export type Trial = { available: boolean, connected: boolean, pinned: boolean, changed: boolean }
export function embed(trial: Trial) {
  if (!trial.available) return { host: 'unverified', data: 'none' }
  return { host: trial.pinned && trial.changed ? 'works' : 'failed', data: trial.connected ? 'live' : 'simulated' }
}
export const embeds = (artifact: Trial, site: Trial) => ({ artifact: embed(artifact), site: embed(site) })

test('allowed: a proven read is installable everywhere and an old usage link finds it', () => {
  const site = catalog([read, write], [proof]), rows = [{ ...proof, state: 'installable' }, { ...proof, operation: 'write', state: 'proposed' }]
  assert.deepEqual(site, { page: rows, search: rows, agent: rows, problems: [] })
  assert.deepEqual(routes([{ from: 'khala#old', to: 'khala#older' }, { from: 'khala#older', to: 'khala#read' }]), new Map([['khala#old', 'khala#read'], ['khala#older', 'khala#read']]))
  assert.equal(published({ from: 'production', status: 200, ...built }), 'verified')
})

test('refused: a sibling proof, another digest, a reverse alias and a stale page with status 200', () => {
  const both = catalog([read, { ...write, claim: 'live' }], [proof])
  assert.deepEqual([both.page.map(row => row.operation), both.problems], [['read'], ['unsupported claim: k write']])
  assert.deepEqual(catalog([read], [{ ...proof, digest: 'e' }]).problems, ['unsupported claim: k read'])
  assert.deepEqual(catalog([{ ...read, example: false }], [proof]).problems, ['missing example: k read'])
  assert.equal(routes([{ from: 'khala#old', to: 'khala#older' }, { from: 'khala#older', to: 'khala#old' }]), 'cycle')
  assert.equal(routes([{ from: 'khala#old', to: 'khala#read' }, { from: 'khala#old', to: 'khala#write' }]), 'two targets')
  assert.equal(routes([{ from: 'khala#old', to: 'aiur#read' }]), 'other product')
  assert.equal(routes([{ from: 'khala#read', to: 'khala#write' }]), 'shadows a page')
  assert.equal(routes([{ from: 'khala#old', to: 'khala#gone' }]), 'missing page')
  assert.equal(published({ from: 'production', status: 200, revision: 'new', pages: { home: 'new', guide: 'old' } }), 'stale')
  assert.equal(published({ from: 'preview', status: 200, ...built }), 'unverified')
})

test('recovery: a later proof turns the rejected claim into an example, and a new look verifies the site', () => {
  const claim = { ...write, claim: 'live' as const }
  assert.equal(catalog([read, claim], [proof]).problems.length, 1)
  assert.deepEqual(catalog([read, claim], [proof, { ...proof, operation: 'write' }]).problems, [])
  assert.equal(published({ from: 'production', status: 200, revision: 'old', pages: { home: 'old', guide: 'old' } }), 'stale')
  assert.equal(published({ from: 'production', status: 200, ...built }), 'verified')
  const off = { available: false, connected: false, pinned: true, changed: false }
  assert.deepEqual(embeds({ ...off, available: true, changed: true }, off), { artifact: { host: 'works', data: 'simulated' }, site: { host: 'unverified', data: 'none' } })
})

function choices<T>(items: readonly T[], length: number): T[][] {
  return length === 0 ? [[]] : choices(items, length - 1).flatMap(start => items.map(item => [...start, item]))
}
const flags = [false, true]

function checkCatalog(rule: typeof catalog) {
  const proofs: (Proof | null)[] = [null, ...['k', 'q'].flatMap(name => [1, 2].flatMap(version => ['d', 'e'].flatMap(digest => ['read', 'write'].map(operation => ({ package: name, version, digest, operation })))))]
  const kinds = (['live', 'proposed'] as const).flatMap(claim => flags.map(example => ({ claim, example })))
  let sets = 0
  for (const held of choices(proofs, 2)) for (const kind of choices(kinds, 2)) {
    const kept = held.filter(item => item !== null), entries = [{ ...read, ...kind[0] }, { ...write, ...kind[1] }, { ...read, package: 'q' }], site = rule(entries, kept)
    // The right proof has the same text as the released operation.
    const proven = ({ package: name, operation }: Entry) => kept.map(item => JSON.stringify(item)).includes(JSON.stringify({ ...proof, package: name, operation }))
    for (const surface of [site.page, site.search, site.agent]) for (const entry of entries) {
      const { claim, example } = entry, rows = surface.filter(row => row.package === entry.package && row.operation === entry.operation), state = rows[0]?.state ?? null
      assert.ok(surface.every(row => row.package && row.version === 1 && row.digest === 'd'), 'two packages look the same')
      assert.ok(rows.length <= 1, 'shown twice')
      if (state === 'installable') assert.ok(proven(entry), 'installable without its own proof')
      assert.equal(state, claim === 'proposed' ? 'proposed' : proven(entry) && example ? 'installable' : null, 'a surface shows the wrong state')
    }
    assert.equal(site.problems.length, entries.filter(entry => entry.claim === 'live' && !(proven(entry) && entry.example)).length, 'a rejected claim was not reported')
    assert.doesNotMatch(JSON.stringify(site), /private/, 'a private note was published')
    sets++
  }
  return sets
}

function checkBuild(rule: typeof build) {
  let orders = 0
  for (const order of choices(['page', 'search', 'agent', 'release'] as const, 4)) if (new Set(order).size === 4) {
    const site = rule(order)
    assert.deepEqual([site.search, site.agent], [site.page, site.page], 'the surfaces disagree')
    orders++
  }
  return orders
}

function checkRoutes(rule: typeof routes) {
  const olds = ['khala#old', 'khala#older'], targets = [...olds, ...pages, 'khala#gone']
  const links: (Alias | null)[] = [null, ...[...olds, 'khala#read'].flatMap(from => targets.map(to => ({ from, to })))]
  let lists = 0
  for (const picked of choices(links, 3)) {
    const aliases = picked.filter(item => item !== null), result = rule(aliases)
    // Follow every link from a start at once, for longer than any path without a cycle.
    const ends = (from: string) => {
      const last = new Set<string>()
      let now = new Set([from])
      for (let step = 0; step < 5; step++) {
        const after = new Set<string>()
        for (const link of now) {
          const out = aliases.filter(alias => alias.from === link)
          if (out.length === 0) last.add(link)
          for (const { to } of out) after.add(to)
        }
        now = after
      }
      return now.size ? null : [...last]
    }
    const starts = [...new Set(aliases.map(alias => alias.from))], reached = starts.map(ends)
    const good = !starts.includes('khala#read') && starts.every(from => new Set(aliases.filter(alias => alias.from === from).map(alias => alias.to)).size === 1)
      && reached.every(end => end?.length === 1 && ['khala#read', 'khala#write'].includes(end[0]))
    assert.equal(result instanceof Map, good, good ? 'refused good links' : 'accepted a bad link')
    if (result instanceof Map) assert.deepEqual([...result].sort(), starts.map((from, index) => [from, reached[index]![0]]).sort(), 'a link leads elsewhere')
    lists++
  }
  return lists
}

function checkPublished(rule: typeof published) {
  assert.equal(rule(null), 'unverified', 'claimed a look that never happened')
  let looks = 1
  for (const from of ['production', 'preview'] as const) for (const status of [200, 500] as const) for (const revision of ['new', 'old']) for (const home of ['new', 'old', null]) for (const guide of ['new', 'old', null]) for (const extra of flags) {
    const result = rule({ from, status, revision, pages: { ...home && { home }, ...guide && { guide }, ...extra && { left: 'old' } } })
    const same = revision === 'new' && home === 'new' && guide === 'new' && !extra
    if (result === 'verified') assert.ok(from === 'production' && status === 200 && same, 'verified the wrong content')
    assert.equal(result, from === 'preview' || status === 500 ? 'unverified' : same ? 'verified' : 'stale', 'wrong report about production')
    looks++
  }
  return looks
}

function checkEmbeds(rule: typeof embeds) {
  const trials = flags.flatMap(available => flags.flatMap(connected => flags.flatMap(pinned => flags.map(changed => ({ available, connected, pinned, changed })))))
  let pairs = 0
  for (const artifact of trials) for (const site of trials) {
    const result = rule(artifact, site)
    for (const [trial, { host, data }] of [[artifact, result.artifact], [site, result.site]] as const) {
      assert.equal(host, !trial.available ? 'unverified' : trial.pinned && trial.changed ? 'works' : 'failed', 'one host spoke for the other')
      assert.equal(data === 'live', trial.available && trial.connected, 'simulated data was called live')
    }
    pairs++
  }
  return pairs
}

test('exhaustive: 4,624 catalogs show an operation as installable only with its own proof', () => assert.equal(checkCatalog(catalog), 17 ** 2 * 16))
test('exhaustive: a release during the build changes no surface alone, in 24 orders', () => assert.equal(checkBuild(build), 24))
test('exhaustive: 6,859 alias lists lead to one page of the same product or stop the build', () => assert.equal(checkRoutes(routes), 19 ** 3))
test('exhaustive: 145 looks at production and 256 pairs of embed trials', () => assert.deepEqual([checkPublished(published), checkEmbeds(embeds)], [145, 256]))

test('negative control: each check catches a real weaker rule, for the expected reason', () => {
  const fails = (run: () => unknown, message: RegExp) => assert.throws(run, { name: 'AssertionError', message })
  // Proofs that forget one field.
  for (const field of ['package', 'version', 'digest', 'operation'] as const) fails(() => checkCatalog((entries, proofs) => catalog(entries, proofs, (item, entry) => proves({ ...item, [field]: entry[field] }, entry))), /installable without its own proof/)
  // Search that shows a rejected claim, a silent rejection, and a leaked note.
  fails(() => checkCatalog((entries, proofs) => ({ ...catalog(entries, proofs), search: entries.map(({ claim, example: _example, note: _note, ...identity }) => ({ ...identity, state: claim === 'live' ? 'installable' : 'proposed' })) })), /installable without its own proof/)
  fails(() => checkCatalog((entries, proofs) => ({ ...catalog(entries, proofs), problems: [] })), /a rejected claim was not reported/)
  fails(() => checkCatalog((entries, proofs) => ({ ...catalog(entries, proofs), page: catalog(entries, proofs).page.map(row => ({ ...row, note: 'private' })) })), /a private note was published/)
  // Showing the operation without its package.
  fails(() => checkCatalog((entries, proofs) => ({ ...catalog(entries, proofs), agent: catalog(entries, proofs).agent.map(row => ({ ...row, package: '' })) })), /two packages look the same/)
  fails(() => checkBuild(order => build(order, false)), /the surfaces disagree/)
  // Taking the last of two targets, and following only one link.
  fails(() => checkRoutes(aliases => routes([...new Map(aliases.map(alias => [alias.from, alias])).values()])), /accepted a bad link/)
  fails(() => checkRoutes(aliases => { const found = routes(aliases); return found instanceof Map ? new Map(aliases.map(({ from, to }) => [from, to])) : found }), /a link leads elsewhere/)
  // Trusting the revision, the status, or a preview.
  fails(() => checkPublished(look => published(look && { ...look, pages: look.revision === 'new' ? built.pages : look.pages })), /verified the wrong content/)
  fails(() => checkPublished(look => look?.status === 200 && look.from === 'production' ? 'verified' : published(look)), /verified the wrong content/)
  fails(() => checkPublished(look => published(look && { ...look, from: 'production' })), /verified the wrong content/)
  fails(() => checkPublished(look => published(look ?? { from: 'production', status: 200, ...built })), /claimed a look that never happened/)
  fails(() => checkEmbeds(artifact => embeds(artifact, artifact)), /one host spoke for the other/)
  fails(() => checkEmbeds((artifact, site) => { const result = embeds(artifact, site); return { ...result, site: { ...result.site, data: 'live' } } }), /simulated data was called live/)
  // The unchanged rules pass in the same kind of wrapper.
  assert.equal(checkCatalog((entries, proofs) => structuredClone(catalog(entries, proofs, (item, entry) => proves({ ...item }, entry)))), 4624)
  assert.equal(checkBuild(order => build([...order], true)), 24)
  assert.equal(checkRoutes(aliases => { const found = routes([...aliases]); return found instanceof Map ? new Map(found) : found }), 6859)
  assert.equal(checkPublished(look => published(look && { ...look })), 145)
  assert.equal(checkEmbeds((artifact, site) => ({ ...embeds(artifact, site) })), 256)
})
