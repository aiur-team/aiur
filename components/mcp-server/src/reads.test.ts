import assert from 'node:assert/strict'
import test from 'node:test'
import { validateOperation } from '../../shared-contracts/src/declaration.ts'
import { quota } from '../../group-quota/windows.ts'
import { usage } from '../../group-usage/ticket.ts'
import { serveReads } from './reads.ts'

const windows = { name: 'quota.windows', arguments: {} }
const ticket = { name: 'usage.ticket', arguments: { identifier: '7' } }
const scope = { account: 'ann', project: 'garden' }
const grants = [windows, ticket].map(({ name }) => ({ id: name, major: 1 }))
const context = () => ({ ...scope, grants })

const declaration = {
  owner: 'group-quota', operation: windows.name, major: 1, effect: 'read',
  inputSchema: { type: 'object', additionalProperties: false },
  resultSchema: { type: 'object', required: ['remaining_percent', 'windows'] },
  errorCodes: ['forbidden'], examples: [{ input: {}, error: 'forbidden' }],
}
const quotaRead = {
  declaration, description: 'Read last observed quota windows',
  accepts: (args: Record<string, unknown>) => Object.keys(args).length === 0,
}
const stale = { remaining_percent: null, windows: [{ kind: 'weekly', observedMs: 5, ageMs: 95 }] }

test('the first selected quota reader survives a duplicate and a worker request never loads anything', async () => {
  const loads: string[] = []
  const calls: unknown[] = []
  const first = {
    ...quotaRead,
    load() {
      loads.push('first')
      return (args: unknown, host: typeof scope) => {
        calls.push({ args, host })
        return stale
      }
    },
  }
  const duplicate = {
    ...quotaRead,
    load() {
      loads.push('duplicate')
      return () => ({ remaining_percent: 0 })
    },
  }
  const table = serveReads({ validateOperation, tools: [() => first, () => duplicate], context })
  assert.deepEqual(table.registration, ['selected', 'duplicate'])
  assert.deepEqual(table.list(), [{
    name: windows.name, major: 1, description: quotaRead.description, inputSchema: declaration.inputSchema,
  }])
  assert.equal(await table.call({ name: 'worker.launch', arguments: {} }), 'unavailable')
  assert.deepEqual(loads, [])
  assert.deepEqual(await table.call(windows), stale)
  assert.deepEqual(loads, ['first'])
  assert.deepEqual(calls, [{ args: {}, host: scope }])
})

type Options = Parameters<typeof serveReads>[0]
type Tool = NonNullable<ReturnType<Options['tools'][number]>>
type Reader = Awaited<ReturnType<Tool['load']>>

const usageRead = {
  declaration: {
    ...declaration, owner: 'group-usage', operation: ticket.name,
    inputSchema: {
      type: 'object', properties: { identifier: { type: 'string' } },
      additionalProperties: false, required: ['identifier'],
    },
    resultSchema: { type: 'object' }, examples: [{ input: ticket.arguments, error: 'forbidden' }],
  },
  description: 'Read ticket usage',
  accepts: (args: Record<string, unknown>) => Object.keys(args).length === 1 && typeof args.identifier === 'string',
}

test('a cached name cannot call either usage reader across an incompatible replacement, quota stays live', async () => {
  const loaded: string[] = []
  const called: string[] = []
  function reader(label: string, data: object) {
    return () => {
      loaded.push(label)
      return () => {
        called.push(label)
        return data
      }
    }
  }
  const balance = { ...quotaRead, load: reader('quota', stale) }
  const original = { ...usageRead, load: reader('old', { input: 10 }) }
  let installed: Tool | undefined = original
  const table = serveReads({ validateOperation, context, tools: [() => balance, () => installed] })
  const names = table.list().map(tool => tool.name)
  assert.deepEqual(names, [windows.name, ticket.name])
  assert.deepEqual(loaded, [])
  const cached = { ...ticket, name: names[1] }
  for (const change of [{ major: 2 }, { effect: 'change' }, { owner: 'other' }, { operation: windows.name }]) {
    installed = {
      ...usageRead, declaration: { ...usageRead.declaration, ...change }, load: reader('new', { input: 20 }),
    }
    assert.equal(await table.call(cached), 'incompatible')
    assert.deepEqual(table.list().map(tool => tool.name), [windows.name])
  }
  installed = undefined
  assert.equal(await table.call(cached), 'unavailable')
  assert.deepEqual([loaded, called], [[], []])
  assert.deepEqual(await table.call(windows), stale)
  installed = original
  assert.deepEqual(await table.call(cached), { input: 10 })
  assert.deepEqual([loaded, called], [['quota', 'old'], ['quota', 'old']])
})

test('registration does not install, load or evaluate denied, unselected, malformed or worker handlers', async () => {
  let touched = 0
  const guarded = (metadata: unknown): Tool => ({
    ...quotaRead,
    declaration: metadata,
    get load(): Tool['load'] {
      touched++
      throw Error('handler was evaluated')
    },
  })
  const denied = guarded(declaration)
  const unsupported = guarded({ ...usageRead.declaration, major: 2 })
  let installed = false
  const available = {
    ...usageRead,
    load() {
      touched++
      return () => ({ input: 1 })
    },
  }
  const optional = () => installed ? available : undefined
  const worker = guarded({ ...declaration, operation: 'worker.launch' })
  const change = guarded({ ...usageRead.declaration, effect: 'change' })
  const malformed = guarded({ ...usageRead.declaration, examples: [{ input: 7, error: 'forbidden' }] })
  const host = { ...scope, grants: grants.slice(1) }
  const table = serveReads({
    validateOperation, context: () => host,
    tools: [() => denied, () => unsupported, () => worker, () => change, () => malformed, optional],
  })
  assert.deepEqual(table.registration, ['selected', 'incompatible', 'unavailable', 'unavailable', 'incompatible', 'unavailable'])
  installed = true
  assert.deepEqual(table.list(), [])
  assert.equal(await table.call(windows), 'denied')
  assert.equal(await table.call({ name: 'worker.launch', arguments: {} }), 'unavailable')
  assert.equal(await table.call(ticket), 'unavailable')
  assert.equal(touched, 0)
  const selected = serveReads({ validateOperation, context: () => host, tools: [optional] })
  assert.deepEqual(await selected.call(ticket), { input: 1 })
  assert.equal(touched, 1)
})

test('a supported quota survives an unsupported initial usage export and listing has no mutable metadata aliases', async () => {
  const entry = { ...quotaRead, load: () => () => stale }
  const other = { ...usageRead, declaration: { ...usageRead.declaration, major: 2 }, load: () => () => ({}) }
  const table = serveReads({ tools: [() => entry, () => other], validateOperation, context })
  const visible = table.list()
  assert.deepEqual(visible.map(row => row.name), [windows.name])
  Object.assign(visible[0].inputSchema, { type: 'number' })
  assert.deepEqual(table.list()[0].inputSchema, { type: 'object', additionalProperties: false })
  assert.deepEqual(await table.call(windows), stale)
})

test('only the host supplies identity, grants and scope, including when clients cache tool names', async () => {
  let access: ReturnType<Options['context']> = context()
  let loads = 0
  const entry = {
    ...quotaRead, accepts: () => true,
    load() {
      loads++
      return () => stale
    },
  }
  const table = serveReads({ tools: [() => entry], validateOperation, context: () => access })
  assert.equal(table.list().length, 1)
  for (const host of [null, { ...scope, grants: [] }, { ...scope, grants: [{ id: windows.name, major: 2 }] },
    { ...context(), account: '' }, { ...context(), project: '' }]) {
    access = host
    assert.equal(await table.call(windows), 'denied')
    assert.deepEqual(table.list(), [])
  }
  access = context()
  for (const args of [null, 7, [], { account: 'foreign' }, { project: 'foreign' }, Object.create({ project: 'foreign' })]) {
    assert.equal(await table.call({ name: windows.name, arguments: args }), 'invalid_input')
  }
  assert.equal(loads, 0)
  assert.deepEqual(await table.call(windows), stale)
  assert.equal(loads, 1)
})

test('a loaded but revoked, reassigned or replaced read cannot reach its owner', async () => {
  for (const change of ['grant', 'account', 'project', 'major', 'effect', 'replacement']) {
    let host = context()
    let sent = 0
    const deferred = Promise.withResolvers<Reader>()
    const metadata = { ...usageRead.declaration }
    let tool = { ...usageRead, declaration: metadata, load: () => deferred.promise }
    const table = serveReads({ tools: [() => tool], context: () => host, validateOperation })
    const response = table.call(ticket)
    if (change === 'grant') host = { ...scope, grants: [grants[0]] }
    else if (change === 'replacement') tool = { ...tool }
    else if (change === 'major') metadata.major = 2
    else if (change === 'effect') metadata.effect = 'execute'
    else host = { ...host, [change]: 'different' }
    deferred.resolve(() => {
      sent++
      return { input: 5 }
    })
    assert.equal(await response, ['major', 'effect', 'replacement'].includes(change) ? 'incompatible' : 'denied')
    assert.equal(sent, 0)
  }
})

test('the reader cannot return old-scope data or absence after the host revokes its grant', async () => {
  for (const outcome of ['answer', 'failure']) {
    let host = context()
    const started = Promise.withResolvers<void>()
    const deferred = Promise.withResolvers<object>()
    const tool = {
      ...usageRead,
      load: () => () => {
        started.resolve()
        return deferred.promise
      },
    }
    const table = serveReads({ tools: [() => tool], context: () => host, validateOperation })
    const response = table.call(ticket)
    await started.promise
    host = { ...scope, grants: [grants[0]] }
    if (outcome === 'answer') deferred.resolve({ detail: 'private' })
    else deferred.reject(Error('private'))
    assert.equal(await response, 'denied')
  }
})

test('selected quota and usage match the direct owners on simulated snapshots with separate grants', async () => {
  const account = { provider: 'P', alias: 'team', accountRef: scope.account }
  const meter = {
    ...account, nowMs: 100, maxAgeMs: 80, required: ['weekly'],
    snapshot: {
      ...account, windows: [{ kind: 'weekly', observedMs: 5, resetMs: 250, usedPercent: 30 }],
    },
  }
  const readQuota = (host: typeof scope) => quota.windows(meter, [
    { ...account, accountRef: host.account, permission: 'quota:read' },
  ])
  const readUsage = (host: typeof scope, identifier: string) => usage.ticket({
    owner: host.account, repository: host.project, snapshot: 'm1', identifier,
  }, {
    resolve: (account, project, snapshot) => {
      if (account !== 'ann' || project !== 'garden' || snapshot !== 'm1') return
      return {
        id: 'repository', index: new Map([['7', 'ticket']]), compacted: false,
        cells: new Map([['ticket', { input: 9, output: 1, gaps: ['partial period'] }]]),
      }
    },
    permits: (id, action) => id === 'repository' && action === 'usage:read',
  })
  const calls: string[] = []
  const quotaTool: Tool = {
    ...quotaRead,
    load: () => (_, host) => {
      calls.push('quota')
      return readQuota(host)
    },
  }
  const usageTool: Tool = {
    ...usageRead,
    load: () => (args, host) => {
      calls.push('usage')
      const value = readUsage(host, args.identifier as string)
      return value === 'compacted' || value === 'noRecord' ? { status: value } : value
    },
  }
  let authorized = grants
  const table = serveReads({
    validateOperation, context: () => ({ ...scope, grants: authorized }), tools: [() => quotaTool, () => usageTool],
  })
  assert.deepEqual(table.list().map(tool => tool.name), [windows.name, ticket.name])
  assert.deepEqual(calls, [])
  const direct = readQuota(scope)
  assert.ok(typeof direct === 'object')
  assert.deepEqual([direct.remaining_percent, direct.windows[0].observedMs, direct.windows[0].ageMs], [null, 5, 95])
  assert.deepEqual(await table.call(windows), direct)
  assert.deepEqual(await table.call(ticket), readUsage(scope, '7'))
  assert.equal(await table.call({ ...ticket, arguments: { identifier: 7 } }), 'invalid_input')
  authorized = [grants[0]]
  assert.equal(await table.call(ticket), 'denied')
  assert.deepEqual(await table.call(windows), direct)
  assert.deepEqual(calls, ['quota', 'usage', 'quota'])
})

test('a loader error, owner refusal or failure never selects a backup, retries or changes another read', async () => {
  const backup = { ...quotaRead, load: () => () => stale }
  for (const fault of ['load', 'denied', 'owner']) {
    const trace: string[] = []
    const tool: Tool = {
      ...quotaRead,
      async load() {
        trace.push('load')
        if (fault === 'load') throw Error('private path')
        return () => {
          trace.push('read')
          if (fault === 'owner') throw Error('token')
          return 'forbidden'
        }
      },
    }
    const table = serveReads({ validateOperation, tools: [() => tool, () => backup], context })
    assert.equal(await table.call(windows), fault === 'denied' ? 'denied' : 'unavailable')
    assert.deepEqual(trace, fault === 'load' ? ['load'] : ['load', 'read'])
  }
})

test('a malformed operation, mismatched major or changed arguments cannot redirect a selected read', async () => {
  const seen: unknown[] = []
  const load = Promise.withResolvers<Reader>()
  const entry = { ...usageRead, load: () => load.promise }
  const table = serveReads({ context, validateOperation, tools: [() => entry] })
  assert.equal(await table.call({ ...ticket, major: 2 }), 'incompatible')
  for (const name of ['__proto__', 'constructor', 'worker.launch', 'usage.ticket ']) {
    assert.equal(await table.call({ ...ticket, name }), 'unavailable')
  }
  const request = structuredClone(ticket)
  const pending = table.call(request)
  request.arguments.identifier = '8'
  load.resolve(args => {
    seen.push(args)
    return { received: true }
  })
  assert.deepEqual(await pending, { received: true })
  assert.deepEqual(seen, [ticket.arguments])
})

test('bounded selections report every duplicate and dispatch only the first supported read of each name', async () => {
  const options = [
    quotaRead, usageRead, { ...usageRead, declaration: { ...usageRead.declaration, major: 2 } },
    { ...quotaRead, declaration: { ...declaration, major: 2 } },
    { ...quotaRead, declaration: { ...declaration, operation: 'worker.launch', effect: 'execute' } },
    { ...quotaRead, declaration: { ...declaration, effect: 'change' } },
  ]
  let checked = 0
  async function visit(indices: number[]) {
    checked++
    const loads: number[] = []
    const exports = indices.map((index, position) => ({
      ...options[index],
      load() {
        loads.push(position)
        return () => ({ position })
      },
    }))
    const table = serveReads({ context, validateOperation, tools: exports.map(item => () => item) })
    const permitted = indices.filter((index, i) => index < 2 && indices.indexOf(index) === i)
    assert.deepEqual(table.list().map(tool => tool.name), permitted.map(index => [windows, ticket][index].name))
    assert.deepEqual(loads, [])
    assert.deepEqual(table.registration, indices.map((index, i) => {
      if (index >= 4) return 'unavailable'
      if (index >= 2) return 'incompatible'
      return indices.indexOf(index) === i ? 'selected' : 'duplicate'
    }))
    for (const [index, request] of [windows, ticket].entries()) {
      const position = indices.indexOf(index)
      assert.deepEqual(await table.call(request), position < 0 ? 'unavailable' : { position })
    }
    assert.deepEqual(loads, [0, 1].filter(index => permitted.includes(index)).map(index => indices.indexOf(index)))
    if (indices.length < 3) for (const index of options.keys()) await visit([...indices, index])
  }
  await visit([])
  assert.equal(checked, 259)
})

test('revocation during argument validation prevents even lazy evaluation', async () => {
  let authenticated: ReturnType<Options['context']> = context()
  let loads = 0
  const entry = {
    ...quotaRead,
    accepts() {
      authenticated = null
      return true
    },
    load() {
      loads++
      return () => stale
    },
  }
  const table = serveReads({ validateOperation, tools: [() => entry], context: () => authenticated })
  assert.equal(await table.call(windows), 'denied')
  assert.equal(loads, 0)
})

test('unavailable or inherited identity does not expose a description or cause evaluation', async () => {
  let loads = 0
  const entry = {
    ...quotaRead,
    load() {
      loads++
      return () => stale
    },
  }
  for (const failed of [
    () => { throw Error('session expired') },
    () => Object.create(context()),
    () => ({ ...scope, grants: [Object.create(grants[0])] }),
  ]) {
    const table = serveReads({ validateOperation, tools: [() => entry], context: failed })
    assert.deepEqual(table.list(), [])
    assert.equal(await table.call(windows), 'denied')
  }
  const table = serveReads({ validateOperation, tools: [() => entry], context })
  assert.equal(await table.call(Object.create(windows)), 'invalid_input')
  assert.equal(loads, 0)
})
