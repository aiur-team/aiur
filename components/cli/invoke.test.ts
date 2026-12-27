import assert from 'node:assert/strict'
import test from 'node:test'
import type { readOrder } from '../group-build-order/planner/readOrder.ts'
import type { Project } from '../request/request-service/open.ts'
import type { Response, ResponseAuthority } from '../request/request-service/respond.ts'
import { validateOperation } from '../shared-contracts/src/declaration.ts'
import { invokeCommand } from './invoke.ts'
import { emitResult } from './output.ts'

const graph = {
  owner: 'group-build-order', operation: 'order.show', major: 1, effect: 'read',
  inputSchema: { type: 'object', properties: { revision: { type: 'string' } }, required: ['revision'] },
  resultSchema: { type: 'object' }, errorCodes: ['invalid'],
  examples: [{ input: { revision: 'r7' }, error: 'invalid' }],
  cli: {
    path: ['order', 'show'], options: { file: { type: 'string' } },
    sources: ['file', 'stdin'], help: 'Read a saved order', example: 'aiur order show --file saved.json',
    entryRef: 'orders/reader',
  },
}
const saved = { revision: 'r7', tickets: [{ id: 'A' }], gates: [], edges: [] }
const scope = { project: 'A', actor: 'operator', grant: 'read' }
const success = (value: unknown) => ({ ok: true as const, value })
const failure = (code: string) => ({ ok: false as const, code })

function showOrder(read: typeof readOrder, input: unknown) {
  const result = read(input)
  return result.ok ? result : failure('invalid')
}

test('a source conflict leaves stdin and the reader untouched, then a saved order reaches it once', async () => {
  const events: unknown[] = []
  const host = {
    selected: [graph], validateOperation, scope,
    read(source: unknown) {
      events.push(source)
      return JSON.stringify(saved)
    },
    lookup(ref: string) {
      events.push(ref)
      return {
        ...graph,
        async load() {
          events.push('load')
          const { readOrder } = await import('../group-build-order/planner/readOrder.ts')
          return { ...graph, invoke(input: unknown) {
            events.push(input)
            return showOrder(readOrder, input)
          } }
        },
      }
    },
  }
  const argv = ['order', 'show', '--stdin', '--json']
  const wrong = await invokeCommand({ ...host, argv: [...argv, '--file', 'a.json'] })
  assert.deepEqual(wrong, { status: 2, json: true, outcome: failure('usage') })
  assert.deepEqual(events, [])

  const reply = await invokeCommand({ ...host, argv })
  assert.deepEqual(events, ['orders/reader', 'load', { kind: 'stdin' }, saved])
  const { readOrder } = await import('../group-build-order/planner/readOrder.ts')
  assert.deepEqual(reply, { status: 0, json: true, outcome: readOrder(saved) })
})

const keyed = { ...graph, cli: { ...graph.cli, options: { ...graph.cli.options, key: { type: 'string' } } } }
const identity = { owner: graph.owner, operation: graph.operation, major: 1 }

test('wrong commands and malformed options cannot consume stdin or consult the installer', async () => {
  const touched: string[] = []
  const host = {
    scope, selected: [keyed], validateOperation,
    read() { touched.push('read'); return '{}' },
    lookup() { touched.push('lookup'); return undefined },
  }
  for (const argv of [
    ['order.show', '--stdin', '--workspace'], ['order.show', '--stdin', '--help'],
    ['order.show', '--stdin', '--stdin'], ['order.show', '--stdin', '--stdin=false'],
    ['order.show', '--file=a', '--file', 'b'], ['order.show', '--file='],
    ['order.show', '--file', '--stdin'], ['order.show', '--file', 'a', '--key=k', '--key', 'k'],
    ['order.show', '--stdin', '--key='], ['order.show', '--stdin', '--json', '--json'],
    ['order.show', '--stdin', '--'], ['order.show', '--stdin', 'stray'], ['order.show', '--stdin', '-s'],
    ['order.show', '--stdin', '--constructor'], ['order.show', '--stdin', '--__proto__=x'],
    ['order.show'], ['order show', '--stdin'], ['missing.show', '--stdin'], [],
  ]) {
    const run = await invokeCommand({ ...host, argv })
    assert.equal(run.status, 2, argv.join(' '))
    assert.deepEqual(touched, [], argv.join(' '))
  }
  const argv = ['order.show', '--stdin']
  for (const selected of [[keyed, graph], [{ ...keyed, major: 2 }], [],
    [{ ...keyed, cli: { ...keyed.cli, sources: ['file'] } }]]) {
    assert.equal((await invokeCommand({ ...host, selected, argv })).status, 2)
    assert.deepEqual(touched, [])
  }
})

test('one bounded comparison covers all 1,555 argument lists up to four tokens', async () => {
  const tokens = ['--file=a', '--file=b', '--stdin', '--json', '--key=k', '--other']
  const accepted = new Map<string, { source: unknown, fields: object }>()
  for (const source of ['a', 'b', 'stdin']) {
    const flag = source === 'stdin' ? '--stdin' : '--file=' + source
    for (const extra of [[], ['--key=k'], ['--json'], ['--key=k', '--json']]) {
      accepted.set([flag, ...extra].sort().join(' '), {
        source: source === 'stdin' ? { kind: 'stdin' } : { kind: 'file', path: source },
        fields: extra.includes('--key=k') ? { ...saved, key: 'k' } : saved,
      })
    }
  }
  let count = 0, good = 0
  async function check(args: string[]) {
    const expected = accepted.get([...args].sort().join(' '))
    const calls: unknown[] = []
    const run = await invokeCommand({
      selected: [keyed], validateOperation, scope, argv: ['order.show', ...args],
      read(source) { calls.push(source); return JSON.stringify(saved) },
      lookup() {
        return { ...identity, async load() {
          calls.push('load')
          return { ...identity, invoke(input, session) {
            calls.push([input, session])
            return success({})
          } }
        } }
      },
    })
    assert.equal(run.status, expected ? 0 : 2, args.join(' '))
    assert.equal(run.json, args.includes('--json'))
    assert.deepEqual(calls, expected ? ['load', expected.source, [expected.fields, scope]] : [], args.join(' '))
    count++
    if (expected) good++
    if (args.length < 4) for (const next of tokens) await check([...args, next])
  }
  await check([])
  assert.deepEqual([count, good], [1555, 33])
})

test('an absent session, grant or optional reader and a partial upgrade cannot touch the order', async () => {
  for (const cause of ['session', 'project', 'grant', 'actor', 'missing', 'major', 'operation', 'owner', 'broken', 'loaded']) {
    const events: string[] = []
    const result = await invokeCommand({
      selected: [graph], validateOperation, argv: ['order', 'show', '--file', 'a path'],
      scope: cause === 'session' ? null : {
        ...scope,
        project: cause === 'project' ? '' : 'A',
        actor: cause === 'actor' ? '' : 'operator',
        grant: cause === 'grant' ? '' : 'read',
      },
      read() { events.push('read'); return JSON.stringify(saved) },
      lookup() {
        if (cause === 'missing') return
        return {
          ...identity, major: cause === 'major' ? 2 : 1,
          operation: cause === 'operation' ? 'order.change' : graph.operation,
          owner: cause === 'owner' ? 'other' : graph.owner,
          async load() {
            events.push('load')
            if (cause === 'broken') throw new Error('private path')
            return { ...identity, major: cause === 'loaded' ? 2 : 1, invoke() {
              events.push('call')
              return success({})
            } }
          },
        }
      },
    })
    assert.equal(result.status, 1, cause)
    assert.deepEqual(events, ['broken', 'loaded'].includes(cause) ? ['load'] : [], cause)
    assert.ok(!JSON.stringify(result).includes('private path'))
  }
})

test('validate decoded input and owner replies with BO-04, preserving a lost key without retry', async () => {
  const invalid = ['{', 'null', '[]', '{}', '{"revision":1}', '{"revision":"r7","key":"k7"}']
  let calls = 0
  const run = (text: string, act: () => ReturnType<typeof success | typeof failure>) => invokeCommand({
    scope, selected: [keyed], validateOperation, argv: ['order.show', '--stdin', '--key=k7'],
    read: () => text,
    lookup: () => ({ ...identity, load: async () => ({ ...identity, invoke() {
      calls++
      return act()
    } }) }),
  })
  for (const body of invalid) {
    assert.equal((await run(body, () => success({}))).status, 2, body)
    assert.equal(calls, 0)
  }
  const text = JSON.stringify(saved)
  const lost = { status: 1, json: false, outcome: { ok: false, code: 'uncertain', key: 'k7' } }
  assert.deepEqual(await run(text, () => { throw new Error('secret credentials') }), lost)
  assert.equal(calls, 1)
  assert.deepEqual(await run(text, () => success('wrong schema')), lost)
  assert.deepEqual(await run(text, () => failure('undeclared')), lost)
  assert.equal(calls, 3)
  assert.deepEqual(await run(text, () => failure('invalid')), { status: 1, json: false, outcome: failure('invalid') })
  assert.equal(calls, 4)
})

test('a selected declaration removed or replaced during loading or reading is stale at dispatch', async () => {
  for (const phase of ['load', 'read']) {
    const selected = [structuredClone(graph)]
    const events: string[] = []
    const result = await invokeCommand({
      selected, validateOperation, scope, argv: ['order.show', '--file=a'],
      read() {
        events.push('read')
        selected[0].cli.entryRef = 'other/reader'
        return JSON.stringify(saved)
      },
      lookup: () => ({
        ...identity, async load() {
          if (phase === 'load') selected.length = 0
          return { ...identity, invoke() { events.push('call'); return success({}) } }
        },
      }),
    })
    assert.equal(result.status, 1)
    assert.deepEqual(events, phase === 'load' ? [] : ['read'])
  }
})

const response = { request_id: 'R-15', revision: 2, choice: 'compact', key: '001' }
const string = { type: 'string' }
const fields = { request_id: string, revision: { type: 'integer' }, choice: string, key: string }
const respond = {
  owner: 'request', operation: 'request.respond', major: 1, effect: 'change',
  inputSchema: { type: 'object', required: Object.keys(fields), properties: fields, additionalProperties: false },
  resultSchema: { type: 'object', required: ['command_id', 'receipt'] },
  errorCodes: ['stale', 'unavailable', 'conflict', 'invalid', 'forbidden'],
  examples: [{ input: response, error: 'stale' }],
  cli: { path: ['request', 'respond'], options: fields, help: 'Answer one request',
    example: 'aiur request respond --request_id R-15 --revision 2 --choice compact --key 001',
    entryRef: 'requests/respond' },
}

test('an uncertain reply cannot lose or replace the key a script needs to reconcile a write', async () => {
  const binding = { ...respond, errorCodes: [...respond.errorCodes, 'uncertain'] }
  const original = { ...failure('uncertain'), key: '001' }
  const args = ['request.respond', '--request_id=R-15', '--revision=2', '--choice=compact', '--key=001']
  for (const outcome of [failure('uncertain'), { ...original, key: '002' }, original, failure('stale')]) {
    for (const json of [false, true]) {
      const calls: unknown[] = []
      const reply = await invokeCommand({
        scope: { ...scope, grant: 'respond' }, selected: [binding], validateOperation,
        argv: json ? [...args, '--json'] : args,
        lookup: () => ({ ...binding, load: async () => ({ ...binding, invoke(input) {
          calls.push(input)
          return outcome
        } }) }),
      })
      assert.deepEqual(calls, [response])
      const lines: string[] = []
      const sink = { write: (line: string) => lines.push(line) }
      assert.equal(emitResult({ ...reply, stdout: sink, stderr: sink }), 1)
      assert.equal(lines.length, 1)
      const uncertain = outcome.code === 'uncertain'
      if (json) assert.deepEqual(JSON.parse(lines[0]), uncertain ? original : outcome)
      else assert.deepEqual(lines, [uncertain ? 'Failed uncertain · key = 001\n' : 'Failed stale\n'])
    }
  }
})

test('a real Request writer agrees with direct refusal, replay and revocation under simulated authority', async () => {
  const { request: service } = await import('../request/request-service/open.ts')
  const project: Project = {
    history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [],
  }
  for (const revision of [1, 2]) {
    const opened = service.open({ transact: (_, decide) => decide(project, 'agent', 100) }, {
      request_id: response.request_id, revision, key: 'layout-' + revision, question: 'Which layout?',
      options: ['compact', 'wide'], evidenceHash: 'mock-' + revision, responder: { user: 'owner' },
      blocking: false, provisionalOption: 'wide',
    })
    assert.equal(typeof opened, 'object')
  }
  project.notifications.clear()
  let granted = true
  const actor = { kind: 'user', id: 'owner' } as const
  const grant: ResponseAuthority = {
    transact: (_, decide) => granted ? decide(project, actor) : 'forbidden',
  }
  const auth = { project: 'A', incarnation: 'ticket:A/7@2', actor, grant }
  const dispatched: unknown[] = []
  let loads = 0
  const run = (revision: string, choice = 'compact') => invokeCommand({
    scope: auth, selected: [graph, respond], validateOperation,
    argv: ['request', 'respond', '--request_id=R-15', '--revision', revision, '--choice', choice, '--key=001'],
    lookup(ref) {
      if (ref !== respond.cli.entryRef) return
      return { ...respond, async load() {
        loads++
        const { request } = await import('../request/request-service/respond.ts')
        return { ...respond, invoke(input, session) {
          dispatched.push([input, session])
          const result = request.respond(session.grant, input as Response)
          return typeof result === 'string' ? failure(result) : success(result)
        } }
      } }
    },
  })
  for (const revision of ['bad', '2.0', '2e0', '9007199254740992']) assert.equal((await run(revision)).status, 2)
  assert.equal(loads, 0)
  const stale = { ...response, revision: 1 }
  assert.deepEqual(await run('1'), { status: 1, json: false, outcome: failure('stale') })
  assert.deepEqual(dispatched, [[stale, auth]])
  const { request } = await import('../request/request-service/respond.ts')
  assert.equal(request.respond(grant, stale), 'stale')
  assert.equal(project.notifications.size, 0)
  const accepted = await run('2')
  assert.deepEqual(accepted, { status: 0, json: false, outcome: success(request.respond(grant, response)) })
  assert.deepEqual(await run('2'), accepted)
  assert.deepEqual((await run('2', 'wide')).outcome, failure('conflict'))
  granted = false
  assert.deepEqual((await run('2')).outcome, failure('forbidden'))
  assert.equal(dispatched.length, 5)
  assert.equal(loads, 5)
  assert.equal(project.notifications.size, 1)
})

test('ticket controls retain scope, target, revision and key across one simulated stale refusal each', async () => {
  const binding = (action: string) => ({
    ...respond, owner: 'tickets', operation: 'ticket.' + action,
    inputSchema: { type: 'object', required: ['ref', 'expectedRevision', 'key'] },
    examples: [{ input: { ref: 'A/7', expectedRevision: 'r4', key: 'k' }, error: 'stale' }],
    cli: { ...respond.cli, path: ['ticket', action], entryRef: 'tickets/' + action,
      options: { ref: string, expectedRevision: string, key: string } },
  })
  const selected = ['pause', 'resume', 'block', 'unblock'].map(binding)
  const context = { project: 'A', actor: { id: 'one' }, incarnation: 'g3', grant: 'control', attempt: 'a1' }
  const args = { ref: 'A/7', expectedRevision: 'r4', key: '0001' }
  const refusal = { ...failure('stale'), reason: { revision: 'r5', code: 'already changed' } }
  for (const expected of selected) {
    const calls: unknown[] = []
    const run = await invokeCommand({
      scope: context, selected, validateOperation, argv: [...expected.cli.path, '--key', '0001',
        '--ref', 'A/7', '--expectedRevision', 'r4'],
      lookup(ref) {
        const entry = selected.find(item => item.cli.entryRef === ref)
        if (!entry) return
        return { ...entry, load: async () => ({ ...entry, invoke(input, session) {
          calls.push([entry.operation, input, session])
          return refusal
        } }) }
      },
    })
    assert.deepEqual(run, { status: 1, json: false, outcome: refusal })
    assert.deepEqual(calls, [[expected.operation, args, context]])
  }
})

test('simulated queue, intake and settings owners keep project A and refuse without fallback to checkout B', async () => {
  const declarations = ['queue.reorder', 'intake.submit', 'settings.apply'].map(operation => ({
    ...graph, operation, owner: operation.split('.')[0], effect: 'change',
    inputSchema: { type: 'object' }, errorCodes: ['denied', 'invalid', 'unsupported'],
    examples: [{ input: {}, error: 'denied' }],
    cli: { ...graph.cli, path: operation.split('.'), entryRef: operation, sources: [],
      options: { value: string, key: string } },
  }))
  const writes: string[] = []
  const attempts: string[] = []
  const run = (operation: string, value: string, grant: string) => invokeCommand({
    selected: declarations, validateOperation, scope: { ...scope, grant, checkout: 'B' },
    argv: [operation, '--value=' + value, '--key=k7'],
    lookup(ref) {
      const entry = declarations.find(item => item.operation === ref)
      if (!entry) return
      return { ...entry, load: async () => ({ ...entry, invoke(input, session) {
        attempts.push(entry.operation)
        if (session.project !== 'A') throw new Error('wrong target')
        if (entry.operation === 'settings.apply') {
          const field = (input as { value: string }).value
          return { ...failure(field === 'future' ? 'unsupported' : 'invalid'), applied: 'r1' }
        }
        if (entry.operation !== 'queue.reorder' || session.grant !== 'queue') {
          return { ...failure('denied'), reason: 'policy' }
        }
        writes.push(session.project)
        return success({ revision: 'r2' })
      } }) }
    },
  })
  for (const operation of ['intake.submit', 'queue.reorder']) {
    assert.deepEqual((await run(operation, 'ticket-7', 'feature')).outcome, { ...failure('denied'), reason: 'policy' })
  }
  for (const [value, code] of [['-1', 'invalid'], ['future', 'unsupported']]) {
    const reply = await run('settings.apply', value, 'settings')
    assert.deepEqual(reply.outcome, { ...failure(code), applied: 'r1' })
  }
  assert.deepEqual(writes, [])
  assert.equal((await run('queue.reorder', 'ticket-7', 'queue')).status, 0)
  assert.deepEqual(writes, ['A'])
  assert.deepEqual(attempts, ['intake.submit', 'queue.reorder', 'settings.apply', 'settings.apply', 'queue.reorder'])
})

test('file paths and booleans survive decoding, including shell punctuation and a failed read', async () => {
  const path = 'dir/one & $(two) 3.json'
  const files: unknown[] = []
  const calls: unknown[] = []
  const cli = { ...graph.cli, sources: ['file'], options: { '--verbose': { type: 'boolean' } } }
  const run = () => invokeCommand({
    selected: [{ ...graph, cli }], validateOperation, scope, argv: ['order.show', '--file', path, '--verbose'],
    read(source) {
      files.push(source)
      if (files.length === 1) throw new Error('user path')
      return JSON.stringify(saved)
    },
    lookup: () => ({ ...identity, load: async () => ({ ...identity, invoke(input) {
      calls.push(input)
      return success({})
    } }) }),
  })
  assert.deepEqual(await run(), { status: 1, json: false, outcome: failure('unavailable') })
  assert.deepEqual(calls, [])
  assert.equal((await run()).status, 0)
  assert.deepEqual(calls, [{ ...saved, verbose: true }])
  assert.deepEqual(files, [{ kind: 'file', path }, { kind: 'file', path }])
})

test('bad option declarations cannot reinterpret an operation key or relax source selection', async () => {
  let loads = 0
  for (const options of [
    { key: { type: 'integer' } }, { key: { type: 'boolean' } }, { key: { type: 'string', multiple: true } },
    { key: string, '--key': string }, { key: string, file: { type: 'boolean' } },
    { key: string, stdin: { type: 'boolean', multiple: true } },
  ]) {
    const run = await invokeCommand({
      selected: [{ ...graph, cli: { ...graph.cli, options } }], validateOperation, scope,
      argv: ['order.show', '--stdin', '--key=7'], read: () => JSON.stringify(saved),
      lookup: () => ({ ...identity, async load() {
        loads++
        return { ...identity, invoke: () => success({}) }
      } }),
    })
    assert.equal(run.status, 2)
    assert.equal(loads, 0)
  }
})
