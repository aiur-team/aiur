import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { ts } from '../../../scripts/api-docs/inspect.mts'
import { check, options } from '../../../scripts/packages/compile.mts'
import { alternate, consumerRoot, install } from '../../../scripts/packages/isolated.mts'
import { pack } from '../../../scripts/packages/pack.mts'

// These type imports let CI trace the public entries used inside the disposable projects.
import type { bindOperation } from '../bind.ts'
import type { nativeTransport } from '../native.ts'
import type { httpTransport } from '../http.ts'
import type { invokeCommand } from '../../cli/invoke.ts'
import type { request } from '../../request/request-service/open.ts'
import type { Command } from '../../request/request-service/respond.ts'
import type { validateOperation } from '../../shared-contracts/src/declaration.ts'

const direct = `
import { bindOperation } from '@aiur/aiur-sdk/bind'

type Ticket = { id: string, revision: number }
const spec = { id: 'ticket.read', major: 1 }
const read = bindOperation(spec, {
  ...spec,
  parseIn(value) {
    if (typeof value !== 'string') throw Error()
    return value
  },
  parseOut(value): Ticket {
    if (!value || typeof value !== 'object' || !('id' in value) || typeof value.id !== 'string' ||
        !('revision' in value) || typeof value.revision !== 'number') throw Error()
    return { id: value.id, revision: value.revision }
  },
  invoke(id, scope: { project: string }) {
    if (scope.project !== 'garden') throw Error()
    return { id, revision: 2 }
  },
})
const row = await read('A', { project: 'garden' })
if (typeof row === 'string' || row.revision !== 2 || row.id !== 'A') throw Error('direct read')
if (false) {
  // @ts-expect-error The installed type must reject a numeric ticket reference.
  await read(4, { project: 'garden' })
  // @ts-expect-error The result must not widen to any.
  const untyped: string = row.revision
}
`

const absent = `
import assert from 'node:assert/strict'
import { nativeTransport } from '@aiur/aiur-sdk/native'
const native = nativeTransport({
  owner: 'tickets', id: 'ticket.read', major: 1, effect: 'read', version: '1',
  parseIn: String, parseOut: String,
}, [])
assert.equal(await native('A', { project: 'garden' }), 'platformMissing')
await import('./reader.mts')
`

const editors = `
import assert from 'node:assert/strict'
import { httpTransport } from '@aiur/aiur-sdk/http'
import { invokeCommand } from '@aiur/cli/invoke'
import { validateOperation } from '@aiur/shared-contracts/declaration'
import { request, type Authority, type Project } from '@aiur/request-service/open'
import { request as writer, type Command, type ResponseAuthority } from '@aiur/request-service/respond'

const actor = { kind: 'user', id: 'designer' } as const
const project = 'garden'
const state: Project = { history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [] }
const authority: Authority = { transact: (_, decide) => decide(state, actor.id, 500, actor) }
const grant: ResponseAuthority = { transact: (_, decide) => decide(state, actor) }

function endpoint<I extends { key: string }, O extends { receipt: string }>(
  operation: string, sample: I, act: (auth: ResponseAuthority, value: I) => O | string, drop = false,
) {
  const [owner, verb] = operation.split('.')
  const fields = Object.fromEntries(Object.entries(sample).map(([name, value]) =>
    [name, { type: typeof value === 'number' ? 'integer' : 'string' }]))
  const binding = {
    owner, operation, major: 1, effect: 'change',
    inputSchema: { type: 'object', properties: fields, required: Object.keys(fields), additionalProperties: false },
    resultSchema: { type: 'object', required: ['receipt'] },
    examples: [{ input: sample, error: 'conflict' }], errorCodes: ['conflict','stale','forbidden','unavailable','invalid'],
    cli: { path: [owner,verb], options: fields, entryRef: owner + '/' + verb,
      example: 'aiur ' + owner + ' ' + verb, help: 'Submit a decision' },
  }
  const target = { owner, operation, major: 1, url: 'https://project.invalid/choice',
    viewer: actor.id, project, permission: 'respond', revision: 'r1' }
  const seen: unknown[] = []
  const sdk = httpTransport({ ...binding, id: operation, parseIn: x => x as I, parseOut: x => x as O | string }, {
    target, current: () => target,
    async request(req, destination) {
      assert.deepEqual(destination, target)
      const body = await req.json()
      seen.push(body)
      const value = act(grant, body.input)
      if (drop) {
        drop = false
        throw Error('reply lost after receipt')
      }
      return Response.json(value)
    },
  })
  async function cli(input: I) {
    const caller = { actor, project, grant }
    const result = await invokeCommand({
      scope: caller, selected: [binding], validateOperation,
      argv: [owner, verb, ...Object.entries(input).map(([k,v]) => '--' + k + '=' + v), '--json'],
      lookup(ref) {
        assert.equal(ref, binding.cli.entryRef)
        return { ...binding, async load() {
          return { ...binding, invoke(parsed: unknown, scope: typeof caller) {
            assert.deepEqual(scope.actor, actor)
            assert.equal(scope.project, project)
            assert.deepEqual(parsed, input)
            const value = act(scope.grant, parsed as I)
            return typeof value === 'string' ? { ok: false, code: value } : { ok: true, value }
          } }
        } }
      },
    })
    assert.equal(result.status, result.outcome.ok ? 0 : 1)
    return result.outcome
  }
  return { sdk, cli, target, seen }
}

// BO-09 declares a decision. Only this fixture simulates a keyed rework edit.
const edits = new Map<string, { reason: string, receipt: string }>()
function rework(_: ResponseAuthority, input: { key: string, reason: string }) {
  const saved = edits.get(input.key)
  if (saved) return saved.reason === input.reason ? saved : 'conflict'
  const row = { reason: input.reason, receipt: 'rework-' + edits.size }
  edits.set(input.key, row)
  return row
}
const edit = { reason: 'Move "retry" above the card', key: 'k7' }
const reworkPort = endpoint('ticket.rework', edit, rework)
const receipt = await reworkPort.sdk(edit, edit.key)
assert.deepEqual(receipt, { reason: edit.reason, receipt: 'rework-0' })
assert.deepEqual(await reworkPort.cli(edit), { ok: true, value: receipt })
assert.deepEqual(await reworkPort.cli({ ...edit, reason: 'other' }), { ok: false, code: 'conflict' })
assert.equal(edits.size, 1)

const answer = { request_id: 'R', revision: 1, key: '007', choice: 'compact' }
const { request_id, revision, choice, key } = answer
const opened = request.open(authority, {
  request_id, revision, key: 'layout', question: 'Which layout?', options: ['compact','wide'],
  evidenceHash: 'visual-1', responder: { user: actor.id }, blocking: false, provisionalOption: 'wide',
})
assert(typeof opened !== 'string')
assert.equal(opened.revision, revision)
state.notifications.clear()
const port = endpoint('request.respond', answer, writer.respond, true)
assert.deepEqual(await port.sdk(answer, key), { status: 'uncertain', key, target: port.target })
assert.deepEqual(port.seen, [{ project, key, input: answer }])
function read(query: { key: string, choice: string }) {
  const row = request.read(authority, request_id, revision, query)
  assert(typeof row !== 'string' && row.command)
  return { submission: row.submission, command: row.command }
}
const saved = read({ choice, key })
assert.equal(saved.submission, 'matched')
assert.equal(saved.command.responder, actor.id)
assert.equal(saved.command.choice, choice)
assert.ok(saved.command.receipt && saved.command.command_id)
const command: Command = { ...saved.command, request_id, revision }
assert.deepEqual(await port.cli(answer), { ok: true, value: command })
assert.deepEqual(await port.sdk(answer, key), command)
assert.deepEqual(writer.respond(grant, answer), command)
const changed = { ...answer, choice: 'wide' }
assert.equal(read({ choice: changed.choice, key }).submission, 'unknown')
assert.deepEqual(await port.cli(changed), { ok: false, code: 'conflict' })
assert.equal(await port.sdk(changed, key), 'conflict')
assert.deepEqual(read({ choice, key }), saved)
assert.deepEqual([...state.notifications.keys()], [command.receipt])
assert.equal(state.receipts.size, 2)
`

function run(cwd: string, file: string, source: string) {
  writeFileSync(join(cwd, file), source)
  execFileSync(process.execPath, [file], {
    cwd, env: { HOME: cwd, TMPDIR: cwd, PATH: '' }, timeout: 10_000, stdio: 'pipe',
  })
}

/** Read directly with the SDK alone, then compare the simulated editor and CLI at one real owner. */
function exerciseConsumer() {
  const work = consumerRoot()
  try {
    const names = ['aiur-sdk','cli','shared-contracts','request-service']
    const bundles = pack(mkdtempSync(join(work,'packs-')), names)
    const sdk = bundles.filter(b => b.owner.slug === 'aiur-sdk')
    assert.equal(sdk.length, 1)
    const reference = install(work, sdk)
    const joint = install(work, bundles)
    for (const manager of ['npm','pnpm','yarn'] as const) {
      const cwd = manager === 'npm' ? reference : alternate(work, manager, reference, sdk)
      assert.deepEqual(readdirSync(join(cwd,'node_modules/@aiur')), ['aiur-sdk'])
      run(cwd, 'reader.mts', direct)
      const program = ts.createProgram([join(cwd, 'reader.mts')], { ...options(false), noEmit: true })
      check(program)
      assert.deepEqual(program.getSourceFiles().filter(f => f.fileName.includes('/@aiur/'))
        .map(f => f.fileName.split('/').at(-1)), ['bind.d.ts'])
      run(cwd, 'missing.mjs', absent)
      const paired = manager === 'npm' ? joint : alternate(work, manager, joint, bundles)
      run(paired, 'editor.mts', editors)
      if (manager === 'npm') check(ts.createProgram([join(paired, 'editor.mts')], { ...options(), noEmit: true }))
    }
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

test('installed reads survive missing tools and editor decisions replay through the CLI', exerciseConsumer)
