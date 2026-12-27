import assert from 'node:assert/strict'
import test from 'node:test'
import { invokeCommand } from '../../cli/invoke.ts'
import { serveReads } from '../../mcp-server/src/reads.ts'
import { validateOperation } from '../../shared-contracts/src/declaration.ts'
import { mountHttp } from '../../web-api-host/routes.ts'
import { mergeReadings } from '../accounts.ts'
import { quota, type MeterReading } from '../windows.ts'

const permission = 'quota:read'
const account = { provider: 'demo', alias: 'private-login', accountRef: 'secret-id' }
const operation = 'quota.windows'
const scope = { viewer: 'operator', project: 'project', revision: 'r1', operation, permission }
const clock = { nowMs: 100, maxAgeMs: 50 }
const half = { kind: 'five_hour', observedMs: 90, resetMs: 200, usedPercent: 50 }
const expected = { ...half, ageMs: 10, freshness: 'fresh' as const }
const unavailable = 'unavailable'

test('the same meter supplies the operator, HTTP and the scoped agent tool', async () => {
  await compareWindowViews(half, expected, 50)
})

test('a failed refresh of an unused window cannot grant a fresh allowance', async () => {
  const stale = { ...half, usedPercent: 0, freshness: 'stale' as const }
  await compareWindowViews(stale, { ...stale, ageMs: 10 }, null)
  await compareWindowViews({ ...half, observedMs: 50 },
    { ...expected, observedMs: 50, ageMs: 50, freshness: 'stale' }, null)
})

test('an unavailable source has no reading, quota or diagnostics in the agent response', async () => {
  await compareWindowViews(null, null, null)
})

const declaration = {
  owner: 'group-quota', operation, major: 1, effect: 'read',
  inputSchema: { type: 'object', additionalProperties: false },
  resultSchema: { type: 'object' }, errorCodes: [unavailable],
  examples: [{ input: {}, error: unavailable }],
  cli: { path: ['accounts'], options: {}, help: 'Read quota', example: 'aiur accounts --json', entryRef: 'quota/accounts' },
  http: { method: 'GET', version: 'v1', path: '/quota', permission,
    projection: ['provider', 'windows', 'weekly_percent', 'five_hour_percent', 'remaining_percent'] },
}

function views(sample: MeterReading | null) {
  const grant = { ...account, permission }
  let attempts = 0, reads = 0
  const reading = sample && { ...sample, revision: 7, login: account.alias, diagnostic: 'private failure' }
  function observe() {
    attempts++
    if (!reading) throw Error('private failure at ' + account.alias)
    return [reading]
  }
  const snapshot = { ...account, get windows() { return observe() }, error: 'private failure' }
  function read() {
    reads++
    return quota.windows({ ...clock, ...account, snapshot, required: [half.kind] }, [grant])
  }
  function operator() {
    const pools = mergeReadings({ ...clock, required: [{ kind: half.kind }] },
      [{ ...grant, rank: 1, host: 'private-host', get readings() { return observe() } }])
    if (typeof pools === 'string') return { ok: false as const, code: unavailable }
    return { ok: true as const, value: pools.pools[0] }
  }
  const cli = () => invokeCommand({
    argv: ['accounts', '--json'], selected: [declaration], validateOperation,
    scope: { project: scope.project, actor: scope.viewer, grant: permission },
    lookup: () => ({ ...declaration, load: async () => ({ ...declaration, invoke: operator }) }),
  })
  const http = mountHttp({
    selected: [operation], validateOperation, authorize: () => scope,
    installed: new Map([[operation, {
      declaration: JSON.stringify(declaration), load: () => () => {
        const body = read()
        return Response.json(body, { status: body === unavailable ? 503 : 200 })
      },
    }]]),
  })
  const tool = { declaration, description: 'Read quota', load: () => read,
    accepts: (args: object) => Object.keys(args).length === 0 }
  const table = serveReads({
    validateOperation, context: () => ({ account: account.accountRef, project: scope.project,
      grants: [{ id: operation, major: 1 }] }),
    tools: [() => tool],
  })
  return { cli, http, counts: () => ({ attempts, reads }), aiur_quota_windows: () => table.call({ name: operation, arguments: {} }), table }
}

async function compareWindowViews(sample: MeterReading | null, window: (MeterReading & { ageMs: number }) | null, remaining: number | null) {
  const { cli, http, aiur_quota_windows, table, counts } = views(sample)
  const { status, json, outcome } = await cli()
  assert.equal(json, true)
  const response = await http(new Request('https://fixture.invalid/api/v1/quota'))
  const agent = await aiur_quota_windows()
  assert.equal(await table.call({ name: operation, arguments: { account: 'other' } }), 'invalid_input')
  assert.deepEqual(counts(), { attempts: 3, reads: 2 })
  if (!window) {
    assert.equal(status, 1)
    assert.deepEqual(outcome, { ok: false, code: unavailable })
    assert.equal(response.status, 503)
    assert.equal(await response.json(), unavailable)
    assert.equal(agent, unavailable)
    return
  }
  assert.equal(status, 0)
  assert.deepEqual(outcome, { ok: true, value: {
    provider: account.provider, accountRef: account.accountRef, remaining_percent: remaining,
    windows: [{ ...window, revision: 7, rank: 1 }],
  } })
  const allowed = {
    provider: account.provider, windows: [window], remaining_percent: remaining,
    weekly_percent: null, five_hour_percent: window.usedPercent,
  }
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), allowed)
  assert.deepEqual(agent, allowed)
}
