// Read the existing inventory. The index never infers a proof from an implementation ticket.
import assert from 'node:assert/strict'
import { lstatSync, readFileSync, writeFileSync } from 'node:fs'

const design = '../research/2026-12-15-aiur-v1-component-review'
const root = design + '/implementation'
const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
const { tickets }: { tickets: { id: string, component: string, tracker: number }[] } = read(root + '/graph.json')
const entries: { id: string, component: string, name: string }[] = read(design + '/inventory.json')
const groups: { name: string, members: string[], choice: string, capability?: { ticket: number, spec: string } }[] = read(root + '/integration/groups.json')
const login = read(root + '/additions/login-profiles/component.json')
const holds = new Set(['BO-70', 'BO-71'])
export const flows = ['Dispatch', 'Landing', 'Resume'] as const

type Row = {
  id: string, name: string, group: string, file: string, tickets: string[], graph: boolean, held: boolean, source: string,
}
export const catalog: Row[] = entries.toSorted((a,b) => a.id.localeCompare(b.id, 'en')).map(entry => {
  assert.match(entry.id, /^BO-\d\d$/)
  const membership = groups.filter(g => g.members.includes(entry.component))
  const held = holds.has(entry.id)
  assert.equal(membership.length, held ? 0 : 1, entry.id + ' group')
  const owned = tickets.filter(t => t.component === entry.id).map(t => t.id)
  assert.ok(owned.length, entry.id + ' has no work packets')
  return { id: entry.id, name: entry.name, group: membership[0]?.name ?? 'Deferred', file: entry.id + '.mts',
    tickets: owned, graph: true, held, source: root + '/components/' + entry.id + '.md' }
})
const parent = catalog.find(entry => entry.id === login.owner)
assert.ok(parent && !parent.held && parent.id === 'BO-24')
assert.equal(login.id, 'BO-79')
catalog.push({ id: login.id, name: login.title, group: parent.group, file: login.id + '.mts',
  tickets: login.tickets.map((ticket: { id: string }) => ticket.id),
  graph: false, held: false, source: root + '/additions/login-profiles/CONTRACT.md' })
for (const group of groups.filter(g => g.choice === 'composition')) {
  assert.match(group.name, /^[A-Z][a-zA-Z]+$/)
  const binding = group.capability
  assert.ok(binding && Number.isSafeInteger(binding.ticket) && binding.ticket > 0 && /^docs\/spec\/[a-z-]+\.md$/.test(binding.spec), group.name + ' needs a specification route')
  catalog.push({ id: group.name, name: group.name, group: group.name, file: group.name + '.mts',
    tickets: ['#' + binding.ticket], graph: false, held: false, source: '../' + binding.spec.slice('docs/'.length) })
}
assert.deepEqual(catalog.filter(row => row.graph).flatMap(row => row.tickets).sort(), tickets.map(t => t.id).sort())
assert.equal(new Set(catalog.map(row => row.id)).size, catalog.length)

// Shared with the contributor CLI. Neither a hold nor a display group adds
// a runnable model. Every accepted alias must have exactly one owner.
export const bindings = new Map<string, string>()
export const files = new Map<string, string>()
export const heldAliases = new Set<string>()
export const obligations = new Map<string, string>()
function bind(alias: string, owner: string, obligation?: string) {
  const issue = /^#?([1-9]\d*)$/.exec(alias)
  for (const key of issue ? [issue[1], '#' + issue[1]] : [alias]) {
    assert.ok(key && !bindings.has(key), 'duplicate model route ' + key)
    bindings.set(key, owner)
    if (obligation) obligations.set(key, obligation)
  }
}
for (const row of catalog) {
  if (row.held) {
    heldAliases.add(row.id)
    for (const packet of tickets.filter(t => t.component === row.id)) {
      for (const key of [packet.id, String(packet.tracker), '#' + packet.tracker]) heldAliases.add(key)
    }
    continue
  }
  bind(row.id, row.id)
  files.set(row.id, row.file)
  for (const ticket of row.tickets) {
    assert.match(ticket, /^(?:V1-\d\d-[A-Z]|#[1-9]\d*)$/)
    bind(ticket, row.id, ticket)
  }
}
for (const row of tickets) if (!holds.has(row.component)) {
  assert.ok(Number.isSafeInteger(row.tracker) && row.tracker > 0 && bindings.get(row.id) === row.component)
  bind(String(row.tracker), row.component, row.id)
}
for (const name of flows) {
  bind(name, name)
  files.set(name, 'flows/' + name + '.mts')
}

for (const key of heldAliases) assert.ok(!bindings.has(key), 'held route ' + key)

export function checkCoverage(actual: string[]) {
  const expected = new Set(files.values())
  for (const file of actual) {
    assert.ok(!catalog.some(row => row.file === file && row.held), 'On hold: ' + file)
    assert.ok(expected.delete(file), 'unexpected or duplicate model ' + file)
  }
  assert.equal(expected.size, 0, 'missing models: ' + [...expected].join(', '))
}

const meaningful = (value: unknown) => typeof value === 'string' && value.trim().length > 0
export function validate(row: Pick<Row, 'id'|'file'|'tickets'>, module: Record<string, unknown>) {
  const c = module.contract as Record<string, unknown>
  assert.equal(c?.owner, row.id, row.file + ' owner mismatch')
  assert.ok(Object.entries(module).some(([name, value]) => name !== 'contract' && typeof value === 'function'),
    row.id + ' must expose its decision or transition')
  for (const name of ['scope', 'progress']) assert.ok(meaningful(c[name]), row.id + ' ' + name)
  for (const name of ['assumptions', 'invariants', 'exclusions']) {
    const list = c[name]
    assert.ok(Array.isArray(list) && list.length && [...list].every(meaningful), row.id + ' ' + name)
  }
  const duties = c.tickets as Record<string,string>
  assert.deepEqual(Object.keys(duties ?? {}).sort(), [...row.tickets].sort(), row.id + ' obligations')
  assert.ok(Object.values(duties).every(meaningful), row.id + ' needs explicit obligations')
}

export function validateFlow(name: typeof flows[number], module: Record<string, unknown>) {
  const c = module.contract as Record<string, unknown>
  assert.equal(c?.flow, name, name + ' flow mismatch')
  const owners = c.owners as Record<string, string>
  const refs = Object.keys(owners ?? {})
  assert.ok(refs.every(ref => obligations.has(ref)), name + ' references an unknown or held obligation')
  assert.equal(new Set(refs.map(ref => obligations.get(ref))).size, refs.length, name + ' duplicate obligation')
  assert.ok(new Set(refs.map(ref => bindings.get(ref))).size > 1, name + ' needs a handoff')
  validate({ id: name, file: 'flows/' + name + '.mts', tickets: refs }, {
    ...module, contract: { ...c, owner: name, tickets: owners },
  })
}

export function renderIndex() {
  for (const row of catalog) assert.ok(lstatSync(new URL(row.source, import.meta.url)).isFile(), row.source)
  const active = catalog.filter(r => !r.held)
  const owners = active.filter(row => row.graph)
  const packages = active.filter(row => !row.graph && row.id !== login.id).map(row => row.name).sort()
  const total = owners.flatMap(row => row.tickets).length
  const header = [
    '# Specification index', '',
    '[Read a model](README.md) · ' + flows.map(name => '[' + name + '](flows/' + name + '.mts)').join(' · '), '',
    active.length + ' model routes across ' + groups.length + ' public groups. ' +
      owners.length + ' owners map to ' + total + ' work packets outside the two device holds. BO-79 tracks the login drafts. ' +
      new Intl.ListFormat('en').format(packages) + ' each have a package contract.', '',
    'Select a design or open its model for the rules, checks and limits. A route alone gives no evidence about an implementation.', '',
    '| Group | Design | Model | Work |', '| --- | --- | --- | --- |',
  ]
  const rows = [...catalog].sort((a,b) => a.group.localeCompare(b.group, 'en') || a.id.localeCompare(b.id, 'en')).map(r => {
    const model = r.held ? 'Owner hold' : '[' + r.id + '](' + r.file + ')'
    const task = r.graph ? r.tickets.length + ' packets' : r.id === login.id ? r.tickets.length + ' drafts'
      : '[' + r.tickets[0] + '](https://github.com/aiur-team/aiur/issues/' + r.tickets[0].slice(1) + ')'
    const note = r.id === 'BO-52' ? ' · lowest priority' : ''
    return '| ' + r.group + ' | [' + r.name + '](' + r.source + ') | ' + model + ' | ' + task + note + ' |'
  })
  return [...header, ...rows, ''].join('\n')
}

if (import.meta.main === undefined) throw Error('Use Node 24.2 or newer')
if (import.meta.main) {
  const args = process.argv.slice(2)
  if (args.length > 1 || args.length && args[0] !== '--write') throw Error('Usage: node docs/formal/catalog.mts [--write]')
  if (args[0] === '--write') writeFileSync(new URL('INDEX.md', import.meta.url), renderIndex())
  else process.stdout.write(renderIndex())
}
