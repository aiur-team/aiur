import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, watch, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { usage } from '../group-usage/ticket.ts'
import { bindOperation } from './bind.ts'
import { nativeTransport } from './native.ts'

const operation = { owner: 'group-usage', id: 'usage.ticket', major: 1, version: '1.0.0', effect: 'read' }
const codecs = {
  ...operation,
  parseIn(value: unknown) {
    if (!value || typeof value !== 'object' || !('ticket' in value) || typeof value.ticket !== 'string') throw TypeError()
    return { ticket: value.ticket }
  },
  parseOut(value: unknown) {
    if (value === 'forbidden') return value
    if (!value || typeof value !== 'object' || !('used' in value) || typeof value.used !== 'number') throw TypeError()
    return { used: value.used }
  },
}
const data = { ticket: '42' }
const scope = { project: 'A' }

// A local executable stands in for the selected native package. The protocol and child process are real.
function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'aiur-sdk-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const file = join(root, 'usage tool.mjs')
  writeFileSync(file, `#!${process.execPath}
import { spawn } from 'node:child_process'
import { appendFileSync, readFileSync } from 'node:fs'
appendFileSync('started', 'x')
const input = readFileSync(0, 'utf8')
appendFileSync('received', input)
const { ticket } = JSON.parse(input).input
console.error('warning: estimated')
const valid = '{"used":12}'
switch (ticket) {
  case 'warn': console.error(valid); console.log('warning'); break
  case 'twice': console.log(valid); console.log(valid); break
  case 'large': process.stdout.write(valid + ' '.repeat(1048576)); break
  case 'bytes': process.stdout.write(Buffer.concat([Buffer.from('{"used":1,"x":"'), Buffer.from([255]), Buffer.from('"}')])); break
  case 'shape': console.log('{"used":"12"}'); break
  case 'lost': console.log(valid); process.exitCode = 7; break
  case 'holder':
    spawn(process.execPath, ['-e', \`
      const fs = require('node:fs')
      fs.writeFileSync('ready', 'x')
      const done = setInterval(() => { if (!fs.existsSync('ready')) process.exit(0) }, 20)
      setTimeout(() => {
        clearInterval(done)
        if (fs.existsSync('ready')) fs.writeFileSync('expired', 'x')
      }, 2000)
    \`], { stdio: ['ignore', 'inherit', 'ignore'] })
    break
  case 'wait': appendFileSync('ready', 'x'); setInterval(() => {}, 10000); break
  case 'refused': console.log(JSON.stringify('forbidden')); break
  default: console.log(JSON.stringify({used: ticket === '42' ? 12 : 0}))
}
`, { mode: 0o700 })
  return {
    root, tool: { ...operation, platform: process.platform, arch: process.arch, file },
    started: () => existsSync(join(root, 'started')) ? readFileSync(join(root, 'started'), 'utf8') : '',
    received: () => readFileSync(join(root, 'received'), 'utf8'),
  }
}

test('read ticket 42 once over stdin. A diagnostic on stderr cannot change the decoded result', async t => {
  const f = fixture(t)
  const direct = bindOperation(operation, {
    ...codecs,
    invoke({ ticket }, { project }: typeof scope) {
      const result = usage.ticket({ owner: 'team', repository: 'game', identifier: ticket, snapshot: 's1' }, {
        permits: id => id === project,
        resolve: () => ({
          id: 'A', compacted: false, index: new Map([['42', 'work']]),
          cells: new Map([['work', { input: 10, output: 2, gaps: [] }]]),
        }),
      })
      if (typeof result === 'string') return result
      const { input, output } = result.totals.tokens
      return { used: input + output }
    },
  })
  const read = nativeTransport(codecs, [f.tool])
  const expected = await direct(data, scope)
  assert.deepEqual(expected, { used: 12 })
  assert.deepEqual(await read(data, scope), expected)
  assert.equal(await nativeTransport(codecs, [])(data, scope), 'platformMissing')
  assert.deepEqual(await direct(data, scope), expected)
  assert.equal(f.started(), 'x')
  assert.deepEqual(JSON.parse(f.received()), { project: 'A', input: data })
})

test('only a unique, installed, matching binary can see the input. A broken installation is distinct from absence', async t => {
  const f = fixture(t)
  const { tool } = f
  for (const change of [{ arch: 'elsewhere' }, { platform: 'elsewhere' }]) {
    assert.equal(await nativeTransport(codecs, [{ ...tool, ...change }])(data, scope), 'platformMissing')
  }
  for (const change of [{ owner: 'other' }, { id: 'usage.other' }, { effect: 'change' }]) {
    assert.equal(await nativeTransport(codecs, [{ ...tool, ...change }])(data, scope), 'undeclaredOperation')
  }
  assert.equal(await nativeTransport(codecs, [Object.create(tool)])(data, scope), 'undeclaredOperation')
  for (const change of [{ version: '1.0.1' }, { file: 'relative' }, { file: tool.file + '.absent' }]) {
    assert.equal(await nativeTransport(codecs, [{ ...tool, ...change }])(data, scope), 'unavailable')
  }
  assert.equal(await nativeTransport(codecs, [tool, tool])(data, scope), 'unavailable')
  const write = { ...codecs, effect: 'change' }
  const v2 = { ...tool, major: 2, effect: 'change' }
  assert.equal(await nativeTransport(write, [v2])(data, { ...scope, key: 'k' }), 'unsupportedMajor')
  assert.equal(f.started(), '')
})

test('failed validation, metadata changes and early cancellation send nothing', async t => {
  const f = fixture(t)
  const read = nativeTransport(codecs, [f.tool])
  // @ts-expect-error Untyped callers still have to pass a string ticket.
  assert.equal(await read({ ticket: 42 }, scope), 'invalidInput')
  assert.equal(await read({ ticket: 'é'.repeat(530_000) }, scope), 'invalidInput')
  assert.equal(await read(data, scope, AbortSignal.abort()), 'cancelledBeforeDispatch')
  const changed = nativeTransport({
    ...codecs, parseIn(input) { f.tool.owner = 'another'; return codecs.parseIn(input) },
  }, [f.tool])
  assert.equal(await changed(data, scope), 'undeclaredOperation')
  const replacement = nativeTransport(codecs, [f.tool])
  f.tool.owner = 'group-usage'
  assert.equal(await replacement(data, scope), 'undeclaredOperation')
  assert.equal(f.started(), '')
})

test('one stdout result only. Diagnostics, extra results, invalid UTF-8 and oversized output never enter the owner decoder', async t => {
  const f = fixture(t)
  let decodes = 0
  const read = nativeTransport({
    ...codecs, parseOut(value) { decodes++; return codecs.parseOut(value) },
  }, [f.tool])
  for (const ticket of ['warn', 'twice', 'bytes', 'large']) {
    assert.equal(await read({ ticket }, scope), 'invalidReply')
  }
  assert.equal(decodes, 0)
  assert.equal(await read({ ticket: 'shape' }, scope), 'invalidReply')
  assert.equal(await read({ ticket: 'refused' }, scope), 'forbidden')
  assert.equal(await read({ ticket: 'lost' }, scope), 'unavailable')
  assert.equal(decodes, 2)
  assert.equal(f.started(), 'xxxxxxx')
})

test('a helper holding stdout cannot hold an aborted change open', async t => {
  const f = fixture(t)
  const controller = new AbortController()
  const event = watch(f.root, (_, name) => { if (name === 'ready') controller.abort() })
  t.after(() => event.close())
  const write = nativeTransport({ ...codecs, effect: 'change' }, [{ ...f.tool, effect: 'change' }])
  const result = await write({ ticket: 'holder' }, { project: 'A', key: 'k8' }, controller.signal)
  assert.equal(controller.signal.aborted, true)
  assert.deepEqual(result, { status: 'uncertain', project: 'A', key: 'k8' })
  assert.equal(existsSync(join(f.root, 'expired')), false)
})

test('keyed cancellation after the executable read its input preserves the original scope and never respawns', async t => {
  const f = fixture(t)
  const controller = new AbortController()
  const event = watch(f.root, (_, name) => { if (name === 'ready') controller.abort() })
  t.after(() => event.close())
  const write = nativeTransport({ ...codecs, effect: 'change' }, [{ ...f.tool, effect: 'change' }])
  assert.equal(await write(data, scope), 'invalidInput')
  const call = { project: 'A', key: 'k7' }
  const answer = write({ ticket: 'wait' }, call, controller.signal)
  call.project = 'B'
  assert.deepEqual(await answer, { status: 'uncertain', project: 'A', key: 'k7' })
  assert.ok(controller.signal.aborted)
  assert.deepEqual(JSON.parse(f.received()), { project: 'A', key: 'k7', input: { ticket: 'wait' } })
  assert.equal(f.started(), 'x')
})

test('one dispatch at most across valid input, declaration, platform and cancellation combinations', async t => {
  const f = fixture(t)
  let sent = 0
  const flags = [true, false]
  for (const valid of flags) for (const declared of flags) for (const present of flags) for (const cancelled of flags) {
    const read = nativeTransport({ ...codecs, major: declared ? 1 : 0 }, present ? [f.tool] : [])
    // @ts-expect-error Include an invalid ticket from a JavaScript caller.
    const actual = await read(valid ? data : { ticket: null }, scope, cancelled ? AbortSignal.abort() : undefined)
    const expected = !valid ? 'invalidInput' : !declared ? 'unsupportedMajor' : !present ? 'platformMissing' :
      cancelled ? 'cancelledBeforeDispatch' : undefined
    if (!expected) sent++
    assert.deepEqual(actual, expected ?? { used: 12 })
    assert.equal(f.started().length, sent)
  }
  assert.equal(sent, 1)
})
