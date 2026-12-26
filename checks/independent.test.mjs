import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { displayName, isDeferred } from '../docs/research/2026-12-15-aiur-v1-component-review/implementation/tools/presentation.mjs'

const base = new URL('../docs/research/2026-12-15-aiur-v1-component-review/implementation/', import.meta.url)
const read = path => readFileSync(new URL(path, base), 'utf8')
const report = read('integration/INDEPENDENT.md')
const plan = JSON.parse(read('../plan.json')).tickets
const { tickets, capstone } = JSON.parse(read('graph.json'))
const owner = new Map(tickets.map(t => [t.id, t.component]))
const groups = new Map(['Direct', 'Integration', 'Companion'].map(kind => {
  const section = report.split('## ' + kind + '\n')[1].split('\n## ')[0]
  const rows = section.split('\n').filter(line => line.startsWith('| [BO-'))
  return [kind, rows.map(line => line.slice(2, -2).split(' | '))]
}))

test('Each component has one useful job linked to a reviewed ticket of its own', () => {
  const names = new Map(plan.map(t => [t.id, displayName(t)]))
  const seen = new Set()
  for (const [kind, rows] of groups) {
    for (const [label, job, supply, beyond] of rows) {
      const id = label.slice(1, 6)
      const path = '../components/' + id + '.md'
      assert.equal(label, '[' + id + ' ' + names.get(id) + '](' + path + ')')
      assert(!seen.has(id), id)
      seen.add(id)
      const ticket = job.match(/\[(V1-\d\d-[A-D])\]/)?.[1]
      assert.equal(owner.get(ticket), id, job)
      assert(job.endsWith(' [' + ticket + '](' + path + '#' + ticket.toLowerCase() + ')'), id)
      const spec = read('integration/' + path)
      assert(spec.includes('\n### ' + ticket + '\n'), ticket)
      if (isDeferred(id)) assert.match(spec, /Deferred indefinitely.*Research only/)
      assert(spec.includes('(https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-26-component-packaging/README.md#what-a-clean-consumer-must-establish)'), id + ' missing consumer checks')
      assert(supply.trim() && beyond.trim(), id)
      assert.equal(supply.includes('[BO-'), kind === 'Companion', id)
      for (const [, peer, link] of (supply + beyond).matchAll(/\[(BO-\d\d)\]\(([^)]+)\)/g)) {
        assert(names.has(peer) && peer !== id, id + ' links to ' + peer)
        assert.equal(link, '../components/' + peer + '.md')
      }
    }
  }
  assert.deepEqual(seen, new Set(names.keys()))
})

test('each composition has an isolated consumer example linked to its own specification', () => {
  const catalog = JSON.parse(read('integration/groups.json'))
  const guide = read('../../2026-12-26-component-packaging/README.md')
  assert(guide.includes('\n## What a clean consumer must establish\n'))
  const table = guide.split('| Composition |')[1].split('\n\n')[0]
  const links = [...table.matchAll(/^\| \[([^\]]+)\]\(\.\.\/\.\.\/spec\/([^#)]+)(?:#[^)]+)?\) \| (.+?) \| (.+?) \|$/gm)]
  const entries = links.map(([, name, spec]) => [name, 'docs/spec/' + spec])
  const products = catalog.filter(g => g.choice === 'composition')
  assert.deepEqual(entries.sort(), products.map(g => [g.name, g.capability.spec]).sort())
})

test('Consumer proof counts come from cross-component prerequisites, separately from first use', () => {
  const starters = tickets.filter(t => !t.depends_on.length)
  assert.equal(starters.length, plan.length)
  assert.deepEqual(new Set(starters.map(t => t.component)), new Set(plan.map(t => t.id)))
  const edges = tickets.flatMap(t => t.depends_on.map(id => [t, id]))
  const cross = edges.filter(([t, id]) => t.component !== owner.get(id))
  const proof = new Set(cross.map(([t]) => t.component))
  assert(cross.every(([t, id]) => owner.has(id) && t.kind === 'consumer'))
  assert.equal(new Set(cross.map(([t]) => t.id)).size, proof.size)
  assert(report.includes(`contains ${edges.length} prerequisite links`))
  assert(report.includes(`Across ${tickets.length} tickets, ${edges.length - cross.length} prerequisite links stay inside one component and ${cross.length} cross`))
  const combined = cross.filter(([t]) => t.id === capstone)
  assert(report.includes(`All ${cross.length} belong to ${proof.size} later consumer checks, including ${combined.length} links`))
  for (const [kind, rows] of groups) {
    const count = rows.filter(([label]) => proof.has(label.slice(1, 6))).length
    assert(report.includes(`| [${kind}](#${kind.toLowerCase()}) | ${rows.length} | ${count} | ${rows.length - count} |`))
  }
  assert(report.includes(`| Total | ${plan.length} | ${proof.size} | ${plan.length - proof.size} |`))
  assert(report.includes(`${plan.length - groups.get('Companion').length} of the ${plan.length} jobs`))
})

test('The CLI example counts primary bindings and additional commands separately', () => {
  const interfaces = JSON.parse(read('integration/interfaces.json'))
  const primary = interfaces.filter(i => i.cli)
  const owners = new Set(primary.map(i => i.owner))
  const extra = interfaces.flatMap(i => i.more ?? []).filter(i => i.cli)
  assert(report.includes(`${primary.length} primary CLI bindings across ${owners.size} components plus ${extra.length} additional commands`))
  const run = primary.find(i => i.owner === 'BO-01' && i.entry === 'agent.run')
  assert(report.includes('`' + run.cli + '`'))
})
