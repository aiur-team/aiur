import assert from 'node:assert/strict'
import test from 'node:test'
import { findGuide, type Entry } from './catalog.ts'

const quota: Entry = {
  operation: 'quota.windows', major: 1, hosts: ['node'], effect: 'read',
  guide: 'quota.md', example: '{}', command: 'aiur quota windows', aliases: ['/aiur-usage'],
}
const ticket: Entry = {
  operation: 'usage.ticket', major: 2, hosts: ['node'], effect: 'read',
  guide: 'usage.md', example: '{"identifier":"5698"}', aliases: ['/aiur-usage'],
  keywords: ['quota.windows', 'tokens'],
}
const skill: Entry = {
  operation: 'tools.audit', major: 1, hosts: ['agent'], effect: 'preview',
  guide: 'audit.md', example: 'audit workflow',
}
const request = {
  catalog: [ticket, skill, quota], host: 'node', installed: { 'usage.ticket': '2.1.0' },
  query: 'quota.windows',
}

test('exact operations win over installed keyword hits and shared aliases', () => {
  const match = findGuide(request)
  assert.deepEqual(match, findGuide({ ...request, catalog: [quota] }))
  assert.ok(Array.isArray(match))
  assert.equal(match[0].availability, 'available')
  assert.equal(match[0].guide, 'quota.md')
  assert.deepEqual(findGuide({ ...request, query: '/aiur-usage' }),
    { ambiguous: ['quota.windows', 'usage.ticket'] })
  assert.equal(findGuide({ ...request, operation: 'missing.id' }), 'noMatch')
  assert.equal(findGuide({ ...request, query: 'unknown' }), 'noMatch')
})

test('portable projection preserves only declared commands and supported majors', () => {
  const all = findGuide({ ...request, query: '' })
  assert.ok(Array.isArray(all))
  assert.deepEqual(all.map(row => [row.operation, row.command, row.major, row.availability]), [
    ['quota.windows', 'aiur quota windows', 1, 'available'],
    ['tools.audit', undefined, 1, 'incompatible'],
    ['usage.ticket', undefined, 2, 'installed'],
  ])
  const renamed = findGuide({ ...request, catalog: [{ ...quota, aliases: ['/renamed'] }] })
  assert.ok(Array.isArray(renamed))
  assert.equal(renamed[0].command, quota.command)
  const older = findGuide({ ...request, query: 'tokens', installed: { 'usage.ticket': '1.9.0' } })
  assert.ok(Array.isArray(older))
  assert.equal(older[0].availability, 'incompatible')
})

test('routes require unique owners and direct declared targets', () => {
  const route = { name: '/usage quota', target: quota.operation }
  assert.deepEqual(findGuide({ ...request, routes: [route], query: route.name }), findGuide(request))
  for (const routes of [
    [route, { ...route, target: ticket.operation }],
    [{ ...route, target: 'missing.id' }],
    [{ name: '/a', target: '/b' }, { name: '/b', target: '/a' }],
  ]) assert.equal(findGuide({ ...request, routes }), 'invalidCatalog')
  assert.equal(findGuide({ ...request, catalog: [quota, { ...quota, major: 3 }] }), 'invalidCatalog')
})
