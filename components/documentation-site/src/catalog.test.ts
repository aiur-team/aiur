import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { request as owner, type Authority, type Project } from '../../request/request-service/open.ts'
import { publicCatalog, type CatalogInput } from './catalog.ts'

const read = { package: '@aiur/request', version: '1.0.0', digest: 'D1', operation: 'request.read', major: 1 }
const write = { ...read, operation: 'request.respond' }
const request = { group: 'request', component: 'request' }
const released = { ...read, ...request, claim: 'live' } as const
const proposed = { ...write, ...request, claim: 'proposed' } as const
const example = { input: 'R', result: 'open' }
const proof = { ...read, example }
const guide = { group: request.group, steps: [read, write] }

test('One verified read and one proposed write agree across the page, search, agent index and walkthrough', () => {
  const site = publicCatalog({
    declarations: [released, proposed], evidence: [proof], walkthroughs: [guide],
  })
  const expected = [
    { ...request, ...read, state: 'installable', example },
    { ...request, ...write, state: 'proposed' },
  ]
  assert.deepEqual(site.problems, [])
  assert.deepEqual(site.pages[0].operations, expected)
  assert.deepEqual(site.searchRows, expected)
  assert.deepEqual(site.agentIndex.components[0].operations, expected)
  assert.deepEqual(site.walkthroughs[0].steps, expected)

  const unsupported = publicCatalog({
    declarations: [released, { ...proposed, claim: 'live' }], evidence: [proof], walkthroughs: [guide],
  })
  assert.equal(unsupported.problems[0]?.code, 'unsupported_claim')
  assert.deepEqual(unsupported.searchRows, [expected[0]])
})

const separate = { ...read, package: '@other/request', digest: 'T1' }
const other = { ...separate, component: 'other', group: 'other', claim: 'live' } as const
const secondProof = { ...separate, example: { input: 'Q', result: 'closed' } }
const secondGuide = { group: other.group, steps: [separate] }

test('An artifact substitution loses every runnable reference to it, preserving another package with the same name', () => {
  const changed = { ...released, digest: 'D2' }
  const site = publicCatalog({
    declarations: [changed, other], evidence: [proof, secondProof],
    walkthroughs: [{ ...guide, steps: [changed] }, secondGuide],
  })
  assert.ok(site.problems.some(p => p.code === 'unsupported_claim'))
  const surviving = { ...separate, component: 'other', group: 'other', state: 'installable', example: secondProof.example }
  for (const rows of [site.searchRows, site.pages.flatMap(p => p.operations),
    site.agentIndex.components.flatMap(p => p.operations), site.walkthroughs.flatMap(p => p.steps)]) {
    assert.deepEqual(rows, [surviving])
  }
})

test('SIZE-03: two independent branches combine in either order. A duplicate operation and major cannot publish', () => {
  const local = { ...guide, steps: [read] }
  const left = publicCatalog({
    declarations: [other, released], evidence: [proof, secondProof], walkthroughs: [local, secondGuide],
  })
  const right = publicCatalog({
    declarations: [released, other], evidence: [secondProof, proof], walkthroughs: [secondGuide, local],
  })
  assert.deepEqual(left, right)
  assert.equal(left.pages.length, 2)
  assert.deepEqual(left.problems, [])
  const collision = publicCatalog({
    declarations: [released, { ...released, digest: 'new' }, other], evidence: [proof, secondProof],
    walkthroughs: [local, secondGuide],
  })
  assert.ok(collision.problems.some(p => p.code === 'duplicate'))
  assert.deepEqual(collision.searchRows.map(row => row.package), [separate.package])
})

test('SIZE-06: future settings and private notes stay outside release examples', () => {
  const declaration = { ...released, example: { input: 'futureSetting', result: 'future' }, note: 'private' }
  const checked = { ...proof, example: { ...example, note: 'private' }, registryToken: 'private' }
  const site = publicCatalog({
    declarations: [declaration, { ...proposed, version: '2.0.0' }],
    evidence: [checked], walkthroughs: [{ group: 'request', steps: [read] }],
  })
  assert.equal(site.searchRows[0].state, 'installable')
  assert.deepEqual(site.searchRows[0].example, example)
  assert.doesNotMatch(JSON.stringify(site), /private|future/)
  const future = { ...released, version: '2.0.0' }
  const refused = publicCatalog({ declarations: [future], evidence: [proof], walkthroughs: [{ ...guide, steps: [future] }] })
  assert.equal(refused.problems[0].code, 'unsupported_claim')
  assert.deepEqual(refused.pages, [])
})

test('A live claim needs a public example. A proposal stays non-runnable even with a later proof', () => {
  for (const match of [read, { ...proof, example: { input: '', result: 'ok' } }]) {
    const rejected = publicCatalog({
      declarations: [released, proposed], evidence: [match, { ...write, example }], walkthroughs: [guide],
    })
    assert.equal(rejected.problems[0].code, 'missing_example')
    assert.deepEqual(rejected.searchRows, [{ ...write, ...request, state: 'proposed' }])
  }
})

test('Each group has one walkthrough and every step resolves against the exact checked operation', () => {
  const declarations = [released, proposed]
  for (const walkthroughs of [[], [guide, guide], [{ ...guide, steps: [] }],
    [{ ...guide, steps: [{ ...read, digest: 'D2' }] }], [{ ...guide, steps: [{ ...read, major: 2 }] }]]) {
    const site = publicCatalog({ declarations, evidence: [proof], walkthroughs })
    assert.ok(site.problems.length)
    assert.deepEqual(site.walkthroughs, [])
  }
  const site = publicCatalog({
    declarations: [other, proposed, released], evidence: [secondProof, proof],
    walkthroughs: [{ group: request.group, steps: [write, separate, read] }, secondGuide],
  })
  assert.deepEqual(site.problems, [])
  assert.deepEqual(site.walkthroughs.find(item => item.group === request.group)?.steps.map(row => row.state),
    ['proposed', 'installable', 'installable'])
})

test('A local docs build serializes the verified Request example without reading or publishing private fields', t => {
  // Real Request operation. The registry, artifact, caller authority and static data loader are fixtures.
  const directory = mkdtempSync(join(tmpdir(), 'aiur-docs-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const artifact = join(directory, 'fixture.json')
  writeFileSync(artifact, JSON.stringify({ package: read.package, version: read.version, operations: [read.operation] }))
  const checksum = () => createHash('sha256').update(readFileSync(artifact)).digest('hex')
  const db: Project = { history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [] }
  const login: Authority = { transact: (_, decide) => decide(db, 'owner', 20) }
  assert.equal(typeof owner.open(login, {
    request_id: 'R', revision: 1, key: 'private-key', question: 'private-review', evidenceHash: 'private-hash',
    options: ['publish', 'hold'], responder: { user: 'owner' }, blocking: false, provisionalOption: 'hold',
  }), 'object')
  const result = owner.read(login, 'R')
  assert.ok(typeof result === 'object' && !result.command)
  const publication = { ...released, digest: checksum(), get research(): never { throw Error('private note') } }
  const validated = {
    ...read, digest: checksum(), example: { input: result.request_id, result: result.command ? 'answered' : 'open', internal: result },
    toJSON: () => 'private serialization', proofLocation: 'private-registry',
  }
  const input = {
    declarations: [publication, proposed], evidence: [validated],
    walkthroughs: [{ group: request.group, notes: 'private draft', steps: [publication, proposed] }],
    research: [result],
  }
  const site = publicCatalog(input)
  assert.deepEqual(site.problems, [])
  assert.equal(site.searchRows[0].digest, checksum())
  const surfaces = [site.pages, site.searchRows, site.agentIndex, site.walkthroughs]
  const outputs = ['pages', 'search', 'agent', 'walkthroughs']
  for (const [index, records] of surfaces.entries()) {
    const path = join(directory, outputs[index] + '.json')
    writeFileSync(path, JSON.stringify(records))
    const bytes = readFileSync(path, 'utf8')
    assert.doesNotMatch(bytes, /private|research|internal|proofLocation/)
    assert.equal(bytes.match(/"state":"installable"/g)?.length, 1)
    assert.equal(bytes.match(/"state":"proposed"/g)?.length, 1)
    assert.equal(bytes.match(/"example"/g)?.length, 1)
    assert.ok(bytes.includes(JSON.stringify(example)))
  }
  writeFileSync(artifact, 'a different artifact at the same version')
  const replacement = { ...released, digest: checksum() }
  const failed = publicCatalog({
    ...input, declarations: [replacement], walkthroughs: [{ group: 'request', steps: [replacement] }],
  })
  assert.equal(failed.problems[0].code, 'unsupported_claim')
  assert.deepEqual(failed.searchRows, [])
})

test('Private metadata, even nested in public input, is never spread or read a second time', () => {
  let reads = 0
  const changing = {
    ...released,
    get group() { return reads++ === 0 ? 'request' : 'private' },
    get research(): never { throw Error('private') },
  }
  const checked = { ...proof, example: { ...example, toJSON: () => 'private' } }
  const site = publicCatalog({ declarations: [changing], evidence: [checked], walkthroughs: [{ ...guide, steps: [read] }] })
  assert.doesNotMatch(JSON.stringify(site), /private/)
  assert.equal(reads, 1)
  assert.deepEqual(site.problems, [])
})

test('Missing identities or non-text examples cannot authorize a release. Conflicting proof order is immaterial', () => {
  const local = [{ ...guide, steps: [read] }]
  type Proof = CatalogInput['evidence'][number]
  const check = (...evidence: Proof[]) => publicCatalog({ declarations: [released], evidence, walkthroughs: local })
  for (const field of ['package', 'version', 'operation', 'digest', 'major']) {
    const incomplete = { ...proof, [field]: null }
    const missing = { ...released, [field]: null }
    const site = publicCatalog({ declarations: [missing], evidence: [incomplete], walkthroughs: local })
    assert.deepEqual(site.searchRows, [])
    assert.ok(site.problems.some(item => item.code === 'unsupported_claim'))
  }
  const malformed = { ...proof, example: { ...example, input: { private: 'secret' } } } as unknown as Proof
  assert.deepEqual(check(malformed).pages, [])
  const changed = { ...proof, example: { ...example, input: 'not the verified example' } }
  assert.deepEqual(check(changed, proof), check(proof, changed))
  assert.deepEqual(check(changed, proof).pages, [])
  assert.deepEqual(check(proof, proof), check(proof))
})

test('One snapshot survives a late release in all 24 output orders. Rebuilding each surface diverges in 12', () => {
  const events = ['page', 'search', 'agent', 'release']
  const orders = (items: string[]): string[][] => items.length === 0 ? [[]] :
    items.flatMap(item => orders(items.filter(next => next !== item)).map(rest => [item, ...rest]))
  let checked = 0, caught = 0
  for (const order of orders(events)) {
    const evidence = [{ ...proof, example: { ...example } }]
    const build = () => publicCatalog({
      declarations: [released, { ...proposed, claim: 'live' }], evidence, walkthroughs: [guide],
    })
    const site = build()
    const correct = new Set(), broken = new Set()
    for (const event of order) {
      if (event === 'release') {
        evidence.push({ ...write, example: { input: 'R', result: 'answered' } })
        continue
      }
      const snapshot = (source: ReturnType<typeof publicCatalog>) => JSON.stringify(
        event === 'page' ? source.pages[0].operations
          : event === 'search' ? source.searchRows : source.agentIndex.components[0].operations)
      correct.add(snapshot(site))
      broken.add(snapshot(build()))
    }
    assert.equal(correct.size, 1)
    if (broken.size > 1) caught++
    assert.equal(site.searchRows.length, 1)
    assert.equal(build().searchRows.length, 2)
    evidence[0].example.input = 'changed later'
    assert.deepEqual(site.searchRows[0].example, example)
    assert.ok(Object.isFrozen(site) && Object.isFrozen(site.searchRows) && Object.isFrozen(site.searchRows[0]) &&
      Object.isFrozen(site.searchRows[0].example))
    checked++
  }
  assert.deepEqual({ checked, caught }, { checked: 24, caught: 12 })
})

test('Bounded: 4,624 combinations of two release proofs, operation claims and example availability', () => {
  // Independent expected answers by position in the fixture. In order, slots 0 and 1 prove the
  // first package's read and write. Slot 8 proves the same read in the other package.
  const options: CatalogInput['evidence'][number][] = []
  for (const name of [read.package, separate.package]) for (const version of ['1.0.0', '2.0.0']) {
    for (const digest of ['D1', 'D2']) for (const operation of [read.operation, write.operation]) {
      options.push({ package: name, version, digest, operation, major: 1 })
    }
  }
  const targets = [{ ...released }, { ...proposed }, { ...other, digest: 'D1' }]
  const walkthroughs = [guide, { ...secondGuide, steps: [targets[2]] }]
  let cases = 0, successes = 0
  for (let a = -1; a < options.length; a++) for (let b = -1; b < options.length; b++) {
    for (let mask = 0; mask < 16; mask++) {
      const live = [Boolean(mask & 1), Boolean(mask & 2), true]
      const present = [Boolean(mask & 4), Boolean(mask & 8), true]
      const declarations = targets.map((item, i) => ({ ...item, claim: live[i] ? 'live' as const : 'proposed' as const }))
      const evidence = [a, b].filter(n => n >= 0).map(n => ({
        ...options[n], example: n > 1 || present[n] ? example : undefined,
      }))
      const site = publicCatalog({ declarations, evidence, walkthroughs })
      const expected = [0, 1, 8].map((slot, i) => !live[i] ? 'proposed'
        : (a === slot || b === slot) && present[i] ? 'installable' : undefined)
      for (const rows of [site.searchRows, site.pages.flatMap(p => p.operations), site.agentIndex.components.flatMap(p => p.operations)]) {
        assert.equal(rows.length, expected.filter(Boolean).length)
        for (const [index, target] of targets.entries()) {
          const row = rows.find(r => r.package === target.package && r.operation === target.operation)
          assert.equal(row?.state, expected[index])
          assert.equal(!!row?.example, expected[index] === 'installable')
        }
      }
      assert.equal(site.problems.length, expected.filter(state => !state).length)
      if (expected.includes('installable')) successes++
      cases++
    }
  }
  assert.equal(cases, 4624)
  assert.ok(successes > 0)
})

test('stop an empty public build and distinguish a missing guide body from duplicate guides', () => {
  const empty = publicCatalog({ declarations: [], evidence: [], walkthroughs: [] })
  assert.deepEqual(empty.problems, [{ code: 'missing_example', target: 'catalog' }])
  const broken = { group: 'request', steps: null } as unknown as CatalogInput['walkthroughs'][number]
  const result = publicCatalog({ declarations: [released], evidence: [proof], walkthroughs: [broken] })
  assert.deepEqual(result.problems, [{ code: 'missing_example', target: 'request' }])
  assert.deepEqual(result.walkthroughs, [])
  assert.equal(result.pages.length, 1)
})
