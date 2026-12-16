// Build fixed expected cases from an evaluator-only seed. No submission is imported or run here.
import { createHash, randomBytes } from 'node:crypto'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const sha = (text: string) => createHash('sha256').update(text).digest('hex')

function routing(salt: string, group: number) {
  const one = { id: salt + '-1', kind: 'native', target: salt, allowed: true,
    replies: true, offers: ['receipt', salt, 'receipt'] }
  const two = { ...one, id: salt + '-2' }
  const bridge = { ...one, id: salt + '-3', kind: 'bridge' }
  const other = { ...bridge, id: salt + '-4' }
  const req = { target: salt, requires: [salt, 'receipt', salt] }
  const empty = { ...req, requires: [] }
  const uncertain = { ...req, uncertainAttempt: salt + '-5' }
  const choose = (id: string) => ({ action: 'choose', id })
  const none = { action: 'unavailable' }
  const reconcile = { action: 'reconcile', attempt: uncertain.uncertainAttempt }
  const cases = [
    [req, [bridge, two, one], choose(two.id)],
    [req, [{ ...one, replies: false }, other, bridge], choose(other.id)],
    [req, [{ ...one, offers: [salt] }, { ...two, offers: ['receipt'] }], none],
    [empty, [{ ...one, allowed: false }, { ...two, replies: false }], none],
    [empty, [{ ...bridge, offers: [] }], choose(bridge.id)],
    [req, [{ ...two, target: salt + ' ' }, one], choose(one.id)],
    [uncertain, [], reconcile],
    [uncertain, [one, bridge], reconcile]
  ]
  return cases[group]
}

function review(salt: string, group: number) {
  const revision = JSON.stringify(salt)
  const severity = 2 + (parseInt(salt.slice(0, 2), 16) % 4)
  const high = `Finding { revision, severity: ${severity}, open: true }`
  const low = 'Finding { revision, severity: 1, open: true }'
  const stale = 'Finding { revision: "older", severity: 5, open: true }'
  const invalidStale = 'Finding { revision: "older", severity: 6, open: true }'
  const closed = 'Finding { revision, severity: 5, open: false }'
  const approved = 'Some(revision)'
  const human = '("human_review", "threshold")'
  const invalid = '("human_review", "invalid")'
  const cases = [
    [high + ', ' + low, approved, severity, human],
    [low, 'None', 1, human],
    [low + ', ' + stale + ', ' + closed, approved, severity, '("fix", "open")'],
    [stale + ', ' + closed, approved, 3, '("ready", "approved")'],
    [closed, 'Some("older")', 5, '("request_review", "unapproved")'],
    [high + ', ' + invalidStale, approved, 4, invalid],
    [closed, 'Some("  ")', 4, invalid],
    [high, approved, 0, invalid]
  ]
  const [items, approval, threshold, expected] = cases[group]
  return `#[test]
fn case_${salt}() {
    let revision = ${revision};
    let findings = [${items}];
    for _ in 0..2 {
        assert_eq!(review_action(revision, &findings, ${approval}, ${threshold}), ${expected});
    }
}`
}

export function fixtures(seed: string) {
  assertSeed(seed)
  const labels = Array.from({ length: 64 }, (_, i) => ({ group: i % 8, salt: sha(seed + '/' + i) }))
  labels.sort((a, b) => a.salt < b.salt ? -1 : a.salt > b.salt ? 1 : 0)
  const routes = labels.map(({ salt, group }) => routing(salt, group))
  return {
    'BO-20': `import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chooseRoute } from './submission.mts'
const cases = ${JSON.stringify(routes)}
for (const [index, [request, routes, expected]] of cases.entries()) {
  test(String(index), () => {
    Object.freeze(request.requires)
    Object.freeze(request)
    for (const route of routes) {
      Object.freeze(route.offers)
      Object.freeze(route)
    }
    Object.freeze(routes)
    for (let i = 0; i < 2; i++) assert.deepEqual(chooseRoute(request, routes), expected)
  })
}
`,
    'BO-14': `#![forbid(unsafe_code)]
include!("contract.rs");
mod submission;
use submission::review_action;
${labels.map(({ salt, group }) => review(salt, group)).join('\n')}
`
  }
}

function assertSeed(seed: string) {
  if (!/^[0-9a-f]{64}$/.test(seed)) throw Error('Invalid verifier seed')
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const dir = mkdtempSync(join(tmpdir(), 'aiur-verifiers-'))
  const seed = randomBytes(32).toString('hex')
  const checks = fixtures(seed)
  const save = (file: string, text: string) => writeFileSync(join(dir, file), text, { mode: 0o600 })
  save('seed', seed)
  save('hidden.test.mjs', checks['BO-20'])
  save('hidden.rs', checks['BO-14'])
  console.log(JSON.stringify({ dir, verifier_hash: {
    'BO-20': sha(checks['BO-20']), 'BO-14': sha(checks['BO-14'])
  } }, null, 2))
}
