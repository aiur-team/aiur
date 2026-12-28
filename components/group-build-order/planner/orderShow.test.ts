import assert from 'node:assert/strict'
import test from 'node:test'
import { validateOperation } from '../../shared-contracts/src/declaration.ts'
import { resolveCommand } from '../../cli/commands.ts'
import { invokeCommand } from '../../cli/invoke.ts'
import { bindOperation } from '../../aiur-sdk/bind.ts'
import { bindOrderShow, orderShow } from './orderShow.ts'

const scope = { project: 'demo', actor: 'sam', grant: 'local' }
const plan = {
  revision: 'r7', tickets: [
    { id: 'demo/A', roles: { explicit: ['engineer'] } },
    { id: 'demo/B', roles: { suggested: ['reviewer'] }, tools: ['private'] },
  ],
  gates: [{ key: 'review' }],
  edges: [
    { from: 'A', to: 'B', kind: 'contains' },
    { from: 'B', to: 'A', kind: 'depends_on' },
    { from: 'B', to: 'review', kind: 'gates' },
    { from: 'A', to: 'B', kind: 'suggested_after' },
  ],
  verified: { revision: 'r7', gates: ['review'], checks: ['demo/A'] },
} as const

function select() {
  const choice = validateOperation(orderShow)
  assert.ok(typeof choice === 'object' && 'id' in choice)
  return choice
}

test('a selected saved order has one offline help entry and executable BO-04 examples', async () => {
  assert.deepEqual(select(), { id: 'order.show', major: 1, cliPath: ['order', 'show'] })
  const data = JSON.parse(JSON.stringify(orderShow))
  assert.deepEqual(data, orderShow)
  assert.equal(validateOperation(data, [select()]), 'duplicate')
  const help = resolveCommand({ selected: [data], validateOperation, words: ['order'], help: true })
  assert.equal(help.kind, 'help')
  assert.equal(help.commands.length, 1)
  assert.deepEqual(help.commands[0].sources, ['file', 'stdin'])
  assert.match(help.text, /aiur order show --stdin --json/)
  const owner = await bindOrderShow(validateOperation).load()
  const viaSdk = bindOperation(select(), owner)
  for (const example of orderShow.examples) {
    const expected = 'result' in example ? { ok: true, value: example.result } : { ok: false, code: example.error }
    assert.deepEqual(owner.invoke(example.input), expected)
    assert.deepEqual(await viaSdk(example.input, scope), expected)
  }
})

test('CLI and SDK project the same offline holds, even when input claims checks and grants', async () => {
  const initial = structuredClone(plan), actions: string[] = []
  const host = {
    selected: [orderShow], validateOperation, scope,
    lookup(ref: string) {
      actions.push('lookup')
      return ref === orderShow.cli.entryRef ? bindOrderShow(validateOperation) : undefined
    },
    read(source: { kind: string }) { actions.push(source.kind); return JSON.stringify(plan) },
  }
  const args = ['order', 'show', '--json']
  assert.equal((await invokeCommand({ ...host, argv: [...args, '--file', 'a', '--stdin'] })).status, 2)
  assert.equal((await invokeCommand({ ...host, argv: [...args, '--stdin'], scope: null })).status, 1)
  assert.deepEqual(actions, [])
  const owner = await bindOrderShow(validateOperation).load()
  const read = bindOperation(select(), owner)
  const result = await read(plan, scope)
  assert.ok(typeof result === 'object' && result.ok)
  const { revision, holds, tickets } = result.value
  assert.equal(revision, 'r7')
  assert.deepEqual(holds, [
    { ticket: 'demo/B', kind: 'check', on: 'demo/A' },
    { ticket: 'demo/B', kind: 'gate', on: 'review' },
  ])
  assert.deepEqual(tickets[1].roles, { explicit: [], inherited: ['engineer'], suggested: ['reviewer'] })
  assert.doesNotMatch(JSON.stringify(result), /verified|private|tools/)
  for (const flags of [['--stdin'], ['--file', 'local.json']]) {
    assert.deepEqual(await invokeCommand({ ...host, argv: [...args, ...flags] }), { status: 0, json: true, outcome: result })
  }
  assert.deepEqual(actions, ['lookup', 'stdin', 'lookup', 'file'])
  assert.deepEqual(initial, plan)
})

test('typed consumers refuse incomplete replies, undeclared details and invented hold kinds', async () => {
  const owner = await bindOrderShow(validateOperation).load()
  const selected = select()
  const read = bindOperation(selected, owner)
  assert.equal(await read({ ...plan, revision: 42 } as never, scope), 'invalidInput')
  const current = owner.invoke(plan)
  assert.ok(current.ok)
  const { value } = current
  const bad = [
    { ok: false, code: 'other' }, { ok: false, code: 'invalid', detail: 'private' },
    Object.assign(Object.create({ value }), { ok: true, other: 'private' }),
    { ...current, raw: 'private' }, { ok: true, value: { revision: 'r7' } },
    { ok: true, value: { ...value, authority: true } },
    { ok: true, value: { ...value, tickets: [{ ...value.tickets[0], private: true }] } },
    { ok: true, value: { ...value, edges: [{ ...value.edges[0], kind: 'approves' }] } },
    { ok: true, value: { ...value, holds: [{ ...value.holds[0], kind: 'ready' }] } },
  ]
  for (const reply of bad) {
    assert.equal(await bindOperation(selected, { ...owner, invoke: () => reply })(plan, scope), 'invalidReply')
  }
  const cycle = { ...plan, edges: [...plan.edges, { kind: 'depends_on', from: 'A', to: 'B' }] } as const
  assert.deepEqual(await read(cycle, scope), { ok: false, code: 'invalid' })
  assert.deepEqual(await read({ ...plan, gates: [] }, scope), { ok: false, code: 'invalid' })
  assert.deepEqual(await read(plan, scope), current)
})
