import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { previewProfile } from '@aiur/group-runner/profile'
import { planSkills } from '@aiur/group-skills/manifest'

const digest = body => createHash('sha256').update(body).digest('hex')

// A lead reads the instructions for an existing worker. Policy, grants and clock are fixtures. No provider or store exists.
test('installed Runner shows the guide that installed Skills would stage, and nothing after a change', () => {
  const guide = 'Check one rule.', brief = 'Read only.', path = '.agents/skills/check/SKILL.md'
  const pins = [{ id: 'check', action: 'aiur-check', path, sha256: digest(guide), clients: ['codex'] }]
  const files = new Map([[path, Buffer.from(guide)]]), grants = new Set(['check'])
  const skills = { client: 'codex', files, manifest: pins, grants, maxBytes: 1000 }
  const input = {
    project: 'demo', skills,
    profile: { project: 'demo', revision: 'policy', checkout: 'R', role: 'code', step: 'work', requiredTools: ['read'], pins,
      blocks: [{ origin: 'role/code', body: brief, digest: digest(brief) }],
      guides: [{ origin: 'role/code', query: '/check', operation: 'guide.check', major: 1, id: 'check' }] },
    directory: { host: 'local', installed: {},
      catalog: [{ operation: 'guide.check', major: 1, guide: 'aiur-check', hosts: ['local'], effect: 'read', aliases: ['/check'], example: path }] },
    run: { binding: { attempt: 'one', route: 'fixture', account: 'private', model: 'none', role: 'code' }, step: 'work', revision: 'R',
      hosted: false, progressIntervalMs: 0, optional: [], maxGuideBytes: 1000, tools: { required: [], permitted: ['read'] },
      limits: { turns: 1, callsPerTurn: 1, deadlineMs: 50, spendCap: '0 USD' } },
  }
  const { stage } = planSkills({ ...skills, selected: ['aiur-check'], requireAll: true })
  assert.deepEqual(previewProfile(input, () => 10), {
    kind: 'preview',
    required: [{ digest: digest(brief), body: brief }, { digest: stage[0].sha256, body: guide }],
    sources: [{ digest: digest(brief), origin: 'role/code' }, { digest: stage[0].sha256, origin: 'role/code', path, owner: 'aiur-check' }],
  })
  assert.deepEqual(previewProfile(input, () => 50), { kind: 'unsupported', unmet: ['deadline'] })
  files.set(path, Buffer.from('Write files.'))
  assert.deepEqual(previewProfile(input, () => 10), { kind: 'unsupported', unmet: ['digestMismatch ' + path] })
  files.set(path, Buffer.from(guide))
  grants.delete('check')
  assert.deepEqual(previewProfile(input, () => 10), { kind: 'unsupported', unmet: ['missingGrant check'] })
})
