import assert from 'node:assert/strict'
import test from 'node:test'
import { bindOrderShow, orderShow } from '../group-build-order/planner/orderShow.ts'
import { validateOperation } from '../shared-contracts/src/declaration.ts'
import { runCli } from './process.ts'

// A selected package exposes two read operations through the same lazy entry.
const selected = ['queue', 'agents'].map(name => ({
  owner: 'example', operation: name + '.list', major: 1, effect: 'read',
  inputSchema: { type: 'object' }, resultSchema: { type: 'object' }, errorCodes: ['denied'],
  examples: [{ input: {}, result: {} }],
  cli: { path: [name, 'list'], shortcut: 'list', entryRef: 'example/reads', options: {},
    help: 'List ' + name, example: 'aiur ' + name + ' list' },
}))
const scope = { project: 'demo', actor: 'operator', grant: 'read' }

test('a shared shortcut lists alternatives, then the qualified operation loads once with the original scope', async () => {
  const seen: string[] = []
  async function run(...argv: string[]) {
    const out: string[] = [], err: string[] = []
    const status = await runCli({
      selected, validateOperation, scope, argv: [...argv, '--json'],
      stdout: { write: line => out.push(line) }, stderr: { write: line => err.push(line) },
      lookup(ref, id) {
        seen.push(ref, id.owner, id.operation, String(id.major))
        return { ...id, async load() {
          seen.push('load')
          return { ...id, invoke(input, current) {
            seen.push('invoke')
            return { ok: true, value: { sameScope: current === scope, input } }
          } }
        } }
      },
    })
    assert.equal(out.length, 1)
    assert.deepEqual(err, [])
    return [status, JSON.parse(out[0])]
  }

  assert.deepEqual(await run('list'), [2, { ok: false, code: 'usage', choices: ['agents.list', 'queue.list'] }])
  assert.deepEqual(seen, [])
  assert.deepEqual(await run('queue.list'), [0, { ok: true, value: { sameScope: true, input: {} } }])
  assert.deepEqual(seen, ['example/reads', 'example', 'queue.list', '1', 'load', 'invoke'])
})

const saved = orderShow.examples[0]

async function show(flags: string[], body: string | Error = JSON.stringify(saved.input)) {
  const seen: string[] = [], out: string[] = [], err: string[] = []
  const status = await runCli({
    selected: [orderShow], validateOperation, scope, argv: ['order', 'show', ...flags, '--json'],
    stdout: { write: line => out.push(line) }, stderr: { write: line => err.push(line) },
    async read(source) {
      seen.push(source.kind)
      if (body instanceof Error) throw body
      return body
    },
    lookup(ref) {
      seen.push('lookup')
      if (ref !== orderShow.cli.entryRef) return
      const binding = bindOrderShow(validateOperation)
      return { ...binding, async load() {
        seen.push('load')
        const owner = await binding.load()
        return { ...owner, invoke(input) {
          seen.push('invoke')
          return owner.invoke(input)
        } }
      } }
    },
  })
  assert.equal(out.length, 1)
  assert.deepEqual(err, [])
  return [status, JSON.parse(out[0]), seen]
}

test('invalid order options reach neither the input stream nor the owner', async () => {
  for (const flags of [
    ['--stdin', '--workspace'], ['--stdin', '--stdin'], ['--file=a', '--file=b'], ['--stdin', '--file=a'],
  ]) assert.deepEqual(await show(flags), [2, { ok: false, code: 'usage' }, []], flags.join(' '))
  assert.deepEqual(await show(['--stdin']),
    [0, { ok: true, value: saved.result }, ['lookup', 'load', 'stdin', 'invoke']])
})

test('an empty or failed stdin read ends the command without a retry or owner call', async () => {
  const once = ['lookup', 'load', 'stdin']
  assert.deepEqual(await show(['--stdin'], ''), [2, { ok: false, code: 'usage' }, once])
  assert.deepEqual(await show(['--stdin'], Error('private detail')), [1, { ok: false, code: 'unavailable' }, once])
})

test('help renders from metadata alone and does not retry a broken output stream', async () => {
  let calls = 0
  const touch = () => { calls++; throw Error('unexpected invocation') }
  const status = await runCli({
    argv: ['agents', '--help'], scope: null, selected, validateOperation, lookup: touch, read: touch,
    stdout: { write: touch }, stderr: { write: touch },
  })
  assert.deepEqual([status, calls], [1, 1])
})
