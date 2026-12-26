// Look up and stage a real repository skill without writing to an agent's installation.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { findGuide } from '../group-discovery/catalog.ts'
import { planSkills } from './manifest.ts'

test('Discover a guide, stage only the chosen skill and reject a changed file before installation', () => {
  const skills = ['aiur-tdd', 'aiur-typescript']
  const files = new Map<string, Buffer>()
  const manifest = skills.map(action => {
    const path = action + '/SKILL.md'
    const body = readFileSync(new URL('../../.agents/skills/' + path, import.meta.url))
    assert.ok(body.toString().includes('name: ' + action + '\n'))
    files.set(path, body)
    return { id: action, action, path, clients: ['codex'], sha256: createHash('sha256').update(body).digest('hex') }
  })
  const catalog = manifest.map(skill => ({
    operation: 'guide.' + skill.action, major: 1, guide: skill.action, effect: 'read' as const,
    hosts: ['codex'], aliases: ['/' + skill.action], example: skill.path,
  }))
  const found = findGuide({ catalog, query: '/aiur-tdd', host: 'codex' })
  assert.ok(Array.isArray(found) && found.length === 1)
  const selected = found.map(hit => hit.guide)
  const input = { client: 'codex', manifest, selected, files, maxBytes: 16_384, grants: new Set(['aiur-tdd']) }
  assert.deepEqual(planSkills(input).stage?.map(item => item.path), ['aiur-tdd/SKILL.md'])
  assert.equal(planSkills({ ...input, grants: new Set() }).error, 'missingGrant')
  files.set(manifest[0].path, Buffer.from('substituted'))
  assert.equal(planSkills(input).error, 'digestMismatch')
})
