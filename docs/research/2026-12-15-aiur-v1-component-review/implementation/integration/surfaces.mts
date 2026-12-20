// Research coverage only. Never load a component, invoke a command or contact a service.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { skillTree } from './skill-tree.mts'

const file = (name: string) => resolve(import.meta.dirname, name)
const read = (name: string) => readFileSync(file(name), 'utf8')
const json = <T,>(name: string): T => JSON.parse(read(name))
type Entry = {entry: string, cli?: string, effect: string, packet: string}
type Row = Entry & {capability: string, owner: string, kind: string, reason: string, more?: Entry[]}
type Pilot = {id: string, grant: string, bindings: {cli: string, client: string, http: string, mcp?: string, dashboard: string, tui: string}}
type Item = {id: string, members?: string[], skill: string, operations?: Pilot[], mcp: {route: string}}
type Owner = {id: string, component: string, members: string[], skill: string, mcp: {route: string}, depends_on: string[]}
type Ticket = {id: string, component: string, symbol: string, depends_on: string[]}

const rows = json<Row[]>('interfaces.json')
const catalog = json<{items: Item[], groups: Item[], internal: string[]}>('../../library/src/catalog.json')
const plan = json<{tickets: Owner[]}>('../../plan.json').tickets
const tickets = json<{tickets: Ticket[]}>('../graph.json').tickets
const publicItems = catalog.items.filter(item => !catalog.internal.includes(item.id))
const library = new Map([...publicItems, ...catalog.groups].map(item => [item.id, item]))
const owners = new Map(plan.map(owner => [owner.id, owner]))
const actions = new Map(skillTree(file('../..')).leaves.map(l => [l.id, l.name]))
const packets = new Map(tickets.map(ticket => [ticket.id, ticket]))
// Cross-component prerequisites come exclusively from integration checks.
// Reusing a guide, description or subcommand prefix cannot create a blocker.
const planned = plan.flatMap(t => t.depends_on.map(id => id + ' → ' + t.id))
const filed = tickets.flatMap(t => t.depends_on.map(id => packets.get(id)!.component)
  .filter(id => id !== t.component).map(id => id + ' → ' + t.component))
assert.deepEqual(filed.sort(), planned.sort(), 'Unexpected cross-component prerequisite')

const routes = new Map<string, Owner[]>()
for (const owner of plan) {
  const prefix = owner.skill.split(' ')[0]
  const group = routes.get(prefix) ?? []
  group.push(owner)
  routes.set(prefix, group)
}
const shared = [...routes].filter(([, group]) => group.length > 1)
const pairs = shared.reduce((n, [, g]) => n + g.length * (g.length - 1) / 2, 0)
const sharedLinks = (group: Owner[]) => group.flatMap(t => t.depends_on
  .filter(id => group.some(peer => peer.id === id)).map(id => id + ' → ' + t.id))
const direct = shared.flatMap(([, group]) => sharedLinks(group)).length
assert(!planned.includes('BO-34 → BO-11') && !planned.includes('BO-11 → BO-34'))
assert(planned.includes('BO-10 → BO-11'), 'Merge admission needs current check evidence')
const ids = rows.map(row => row.capability)
const commands = new Map<string, Entry & {owner: string}>()
const paths = new Set<string>()
const pilots = new Map<string, Pilot>()
const checkUnique = (items: string[], n: number) => {
  assert.equal(items.length, n)
  assert.equal(new Set(items).size, n)
}
checkUnique(plan.map(owner => owner.id), 78)
checkUnique(ids, 113)
assert.deepEqual(rows.map(row => row.owner), rows.map(row => row.owner).sort())
assert.deepEqual(ids.toSorted(), publicItems.map(item => item.id).sort())
assert.deepEqual(ids.toSorted(), plan.flatMap(owner => owner.members).sort())

for (const owner of plan) {
  const definition = library.get(owner.component)
  assert(definition, owner.component)
  assert.deepEqual(definition.members ?? [definition.id], owner.members, owner.id)
  assert.equal(definition.mcp.route, owner.mcp.route, owner.id)
  assert(definition.skill === owner.skill || definition.skill === owner.skill.split(' ')[0], owner.id)
  const study = read('../components/' + owner.id + '.md')
  for (const member of owner.members) {
    assert(study.includes('`' + member + '`'), owner.id + ' ' + member)
  }
  for (const pilot of definition.operations ?? []) {
    assert(!pilots.has(pilot.id), pilot.id)
    assert.equal(rows.find(row => [row, ...(row.more ?? [])].some(op => op.entry === pilot.id))?.owner, owner.id)
    pilots.set(pilot.id, pilot)
  }
}

const effects = ['read', 'preview', 'change', 'execute', 'delegate']
const kinds = ['operation', 'export', 'binding', 'view', 'host', 'skill', 'native']
for (const row of rows) {
  const owner = owners.get(row.owner)
  assert(owner && owner.members.includes(row.capability), row.capability)
  assert(kinds.includes(row.kind) && row.reason.trim().length > 20, row.capability)
  assert.equal(row.kind === 'operation', !!row.cli, row.capability)
  if (row.kind === 'skill') {
    const special = { 'skill-directory': '/aiur', 'workflow-audit': '/aiur-tools audit' }
    assert.equal(row.entry, special[row.capability as keyof typeof special] ?? owner.skill)
  }
  if (row.more) assert.equal(row.kind, 'operation')
  for (const action of [row, ...(row.more ?? [])]) {
    const packet = packets.get(action.packet)
    assert(packet && packet.component === row.owner, action.packet)
    const evidence = read('../tickets/' + action.packet + '.md')
    assert(evidence.startsWith('# ' + packet.id + ' ') && evidence.includes(packet.symbol), packet.id)
    assert(action.entry && effects.includes(action.effect), row.capability)
    if (row.kind !== 'operation') continue
    assert(/^[a-z][a-z0-9]*\.[a-z][a-z0-9]*$/.test(action.entry), action.entry)
    assert(!commands.has(action.entry), action.entry)
    const path = action.cli?.replace(/ (?:<id> )?--json$/, '')
    assert(path && /^aiur(?: [a-z][a-z0-9-]*)+$/.test(path), action.entry)
    assert(!paths.has(path), 'Conflicting CLI path ' + path)
    paths.add(path)
    commands.set(action.entry, {...action, owner: row.owner})
  }
}

const expected: Record<string, string[]> = {
  'quota.windows': ['BO-23', 'read', 'quota:read', 'aiur_quota_windows'],
  'usage.ticket': ['BO-22', 'read', 'usage:read', 'aiur_ticket_usage'],
  'request.open': ['BO-15', 'change', 'request:open'],
  'request.respond': ['BO-15', 'change', 'request:respond'],
}
assert.deepEqual([...pilots.keys()].sort(), Object.keys(expected).sort())
checkUnique([...pilots.values()].map(op => op.bindings.http), 4)
for (const [id, op] of pilots) {
  const [owner, effect, grant, mcp] = expected[id]
  const action = commands.get(id)
  assert(action, id)
  assert.deepEqual([action.owner, action.effect, op.grant, op.bindings.mcp], [owner, effect, grant, mcp])
  assert.equal(action.cli, op.bindings.cli, id)
  assert.equal(op.bindings.client, id)
  assert.equal(packets.get(action.packet)?.symbol, id)
  assert(op.bindings.dashboard && op.bindings.tui)
}
for (const verb of ['show', 'pause', 'resume', 'block', 'unblock']) {
  const op = commands.get('ticket.' + verb)
  assert.deepEqual([op?.owner, op?.effect, op?.cli, op?.packet], ['BO-09', verb === 'show' ? 'read' : 'change', 'aiur ticket ' + verb, verb === 'show' ? 'V1-09-A' : 'V1-09-B'])
}
for (const id of ['request.read', 'request.list']) {
  const op = commands.get(id)
  assert.deepEqual([op?.owner, op?.effect], ['BO-15', 'read'])
}

const marker = '<!-- Generated by surfaces.mts from this line onward. -->'
const doc = read('INTERFACES.md')
const [intro, tail, duplicate] = doc.split(marker)
assert(tail !== undefined && duplicate === undefined, 'Expected exactly one generated section')
const code = (value: string) => '`' + value + '`'
const evidence = (id: string) => '[' + id + '](../tickets/' + id + '.md)'
const operation = (entry: Entry) => code(entry.entry) + ' · ' + entry.effect + (entry.cli ? ' · ' + code(entry.cli) : '')
const output = [
  intro + marker, '', '## Four library examples', '',
  '| Typed operation | CLI example | HTTP | MCP | Dashboard and terminal intent | Grant |',
  '| --- | --- | --- | --- | --- | --- |',
  ...[...pilots.values()].map(({bindings: b, grant}) =>
    '| ' + [code(b.client), code(b.cli), code(b.http), b.mcp ? code(b.mcp) : 'Excluded', b.dashboard + ' / ' + b.tui, code(grant)].join(' | ') + ' |'),
  '', '## Shared skill routes', '',
  'Grouping the proposed routes by their first word gives ' + shared.length + ' shared names across ' +
    shared.flatMap(([, g]) => g).length + ' components. Of ' + pairs + ' pairs under those names, ' +
    direct + ' have a direct integration link and ' + (pairs - direct) + ' do not. Indirect paths may still exist. ' +
    'A shared name alone proves neither shared files nor installation requirements.', '',
  'Arrows run from input to consumer. All ' + planned.length + ' cross-component prerequisites in the ticket graph match the original integration plan. [How to classify a dependency](#sharing-guidance).', '',
  '| Skill prefix | Components with this prefix | Direct integration tests within the group |',
  '| --- | --- | --- |',
  ...shared.map(([prefix, g]) => '| ' + code(prefix) + ' | ' +
    g.map(t => '[' + t.id + '](../components/' + t.id + '.md)').join(' · ') +
    ' | ' + (sharedLinks(g).join(', ') || 'None') + ' |'),
  '', '## Capability decisions', '',
  'Of ' + rows.length + ' capabilities, ' + rows.filter(row => row.cli).length +
  ' have a proposed CLI entry, covering ' + commands.size + ' operations including secondary actions. The others use a narrower route. Only the four examples above have recovered operation bindings. All entries remain proposals.', '',
  'The owner links to the design and the packet to the nearest implementation example. The listed skills provide discovery only. The MCP column records the original owner classification. Even within a pilot owner only the named read above qualifies.', '',
]
let group = ''
for (const row of rows) {
  const owner = owners.get(row.owner)!
  const first = Math.floor((Number(row.owner.slice(3)) - 1) / 10) * 10 + 1
  const heading = '### BO-' + String(first).padStart(2, '0') + ' through BO-' + Math.min(first + 9, 78)
  if (group !== heading) {
    if (group) output.push('')
    group = heading
    output.push(heading, '', '| Capability and owner | Route and effect | Discovery skill | MCP | Packet and rationale |',
      '| --- | --- | --- | --- | --- |')
  }
  const entries = [row, ...(row.more ?? [])]
  const links = [...new Set(entries.map(item => evidence(item.packet)))].join(' ')
  output.push('| ' + code(row.capability) + ' [' + row.owner + '](../components/' + row.owner + '.md) | ' +
    row.kind + ' · ' + entries.map(operation).join(' / ') + ' | ' + code(row.kind === 'skill' ? row.entry : actions.get(owner.id)!) +
    ' | ' + owner.mcp.route + ' | ' + links + ' ' + row.reason + ' |')
}
const rendered = output.join('\n') + '\n'
const args = process.argv.slice(2)
assert(!args.length || args.length === 1 && args[0] === '--write', 'Usage: node surfaces.mts [--write]')
if (args.length) writeFileSync(file('INTERFACES.md'), rendered)
else assert(doc === rendered, 'INTERFACES.md is stale. Run node surfaces.mts --write')
console.log(rows.length + ' capabilities, ' + owners.size + ' owners, ' + commands.size + ' candidate CLI bindings, ' + pilots.size + ' library examples, 2 MCP reads. Static research checks only.')
