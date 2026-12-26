import assert from 'node:assert/strict'
import test from 'node:test'
import { validateOperation } from '../shared-contracts/src/declaration.ts'
import { resolveCommand } from './commands.ts'

// BO-04 validates the declarations. The selected installer and owner packages are simulated.
const quota = {
  owner: 'quota-monitor', operation: 'quota.windows', major: 1, effect: 'read',
  inputSchema: { type: 'object' }, resultSchema: { type: 'object' }, errorCodes: ['denied'],
  examples: [{ input: {}, result: {} }, { input: {}, error: 'denied' }],
  cli: { path: ['accounts'], options: {}, help: 'Show quota windows',
    example: 'aiur accounts --json', entryRef: 'quota-monitor/accounts' },
}
const graph = {
  ...quota, owner: 'orders', operation: 'graph.show',
  cli: { path: ['order', 'show'], shortcut: 'show', options: { file: { type: 'string' } },
    sources: ['file', 'stdin'], help: 'Read a saved order', example: 'aiur order show --file saved.json',
    entryRef: 'missing/reader' },
}
const outside = {
  ...quota, owner: 'vendor', operation: 'archive.inspect',
  cli: { ...quota.cli, path: ['archive', 'read'], shortcut: 'show', help: 'Read the archive',
    example: 'aiur archive read', entryRef: 'outside/reader' },
}
const find = (selected: readonly unknown[], ...words: string[]) => resolveCommand({ selected, validateOperation, words })

test('two shortcuts list sorted choices while a qualified name and its distinct path each resolve once', () => {
  for (const selected of [[graph, outside], [outside, graph]]) {
    assert.deepEqual(find(selected, 'show'), { kind: 'choose', choices: ['archive.inspect', 'graph.show'] })
    for (const declaration of selected) {
      for (const words of [[declaration.operation], declaration.cli.path]) {
        const lookup = find(selected, ...words)
        assert.equal(lookup.kind, 'command')
        assert.equal(lookup.command.operation, declaration.operation)
        assert.equal(lookup.command.major, 1)
        assert.equal(lookup.command.owner, declaration.owner)
        assert.equal(lookup.command.cli.entryRef, declaration.cli.entryRef)
      }
    }
  }
})

function help(selected: readonly unknown[], ...words: string[]) {
  const reply = resolveCommand({ selected, validateOperation, words, help: true })
  assert.equal(reply.kind, 'help')
  return reply
}

test('independent installations compose the same offline help in either order and remove only their own rows', () => {
  let loads = 0
  const external = { ...outside, get handler() { loads++; throw new Error('optional package unavailable') } }
  const library = { ...quota, operation: 'library.read', cli: undefined }
  const initial = Object.freeze([graph, library, quota])
  const combined = Object.freeze([...initial, external])
  const rows = help(combined)
  assert.deepEqual(rows, help(combined.toReversed()))
  assert.deepEqual(rows.commands.map(x => x.operation), ['archive.inspect', 'graph.show', 'quota.windows'])
  for (const entry of [graph, quota, outside]) {
    const row = rows.commands.find(x => x.operation === entry.operation)
    assert.ok(row)
    assert.equal(row.owner, entry.owner)
    assert.equal(row.major, 1)
    assert.equal(row.effect, entry.effect)
    assert.equal(row.purpose, entry.cli.help)
    assert.deepEqual(row.path, entry.cli.path)
    assert.ok(rows.text.includes('aiur ' + entry.cli.path.join(' ')))
    assert.ok(rows.text.includes(entry.cli.help))
    assert.ok(rows.text.includes(entry.cli.example))
    assert.ok(!JSON.stringify(rows).includes(entry.cli.entryRef))
  }
  for (const flag of ['--json', '--help', '--file']) assert.ok(rows.text.includes(flag))
  assert.deepEqual(rows.commands.find(row => row.operation === 'graph.show')?.sources, ['file', 'stdin'])
  assert.ok(rows.text.includes('stdin'))
  assert.equal(rows.commands.find(row => row.operation === 'graph.show')?.shortcut, null)
  assert.equal(help(initial, 'graph.show').commands[0].shortcut, 'show')
  assert.deepEqual(help(combined, 'order').commands.map(x => x.operation), ['graph.show'])
  assert.deepEqual(help(combined, 'graph.show'), help(combined, 'order', 'show'))
  assert.equal(find(combined, 'library.read').kind, 'unknown')
  assert.equal(find(combined, 'archive.inspect').kind, 'command')
  assert.equal(loads, 0)
  assert.deepEqual(help(initial).commands.map(x => x.operation), ['graph.show', 'quota.windows'])
  assert.equal(find(initial, 'archive.inspect').kind, 'unknown')
  assert.equal(find(initial, 'show').kind, 'command')
})

test('duplicate qualified paths report a conflict in either order without hiding other qualified IDs', () => {
  const other = { ...outside, cli: { ...outside.cli, path: ['order', 'show'] } }
  for (const selected of [[graph, other, quota], [quota, other, graph]]) {
    assert.equal(find(selected, 'order', 'show').kind, 'duplicate')
    assert.equal(find(selected, 'graph.show').kind, 'command')
    assert.equal(find(selected, 'archive.inspect').kind, 'command')
    assert.equal(find(selected, 'accounts').kind, 'command')
    assert.ok(!help(selected).text.includes('aiur order show'))
  }
  assert.equal(find([quota], 'accounts').kind, 'command')
})

test('two claims to a name disable both bindings, even across majors, with recovery after removal', () => {
  for (const major of [1, 2]) {
    const other = { ...outside, operation: graph.operation, major }
    for (const selected of [[graph, other, quota], [quota, other, graph]]) {
      for (const words of [[graph.operation], graph.cli.path, other.cli.path])
        assert.equal(find(selected, ...words).kind, 'duplicate')
      assert.equal(find(selected, 'show').kind, 'unknown')
      assert.deepEqual(help(selected), help([quota]))
    }
  }
  assert.equal(find([{ ...graph, major: 2 }], 'graph.show').kind, 'unknown')
  assert.equal(find([graph], 'graph.show').kind, 'command')
})

test('reserved flags, malformed descriptors and library-only operations cannot shadow a valid command', () => {
  for (const major of [1, 2]) {
    for (const option of ['json', '--json', 'help', '--help']) {
      const bad = { ...graph, major, cli: { ...graph.cli, options: { [option]: true } } }
      assert.deepEqual(find([bad, graph], 'graph.show'), find([graph], 'graph.show'))
      assert.deepEqual(help([graph, bad]), help([graph]))
    }
  }
  for (const bad of [null, {}, { ...graph, examples: [{ input: {}, error: 'bogus' }] },
    { ...graph, major: 2, cli: { ...graph.cli, options: [] } },
    { ...graph, cli: undefined }, { ...graph, cli: { ...graph.cli, entryRef: '' } }]) {
    assert.deepEqual(help([graph, bad]), help([graph]))
    assert.equal(find([graph, bad], 'show').kind, 'command')
  }
})

test('a one-word path can collide with a shortcut, but aliases cannot replace a missing name or path', () => {
  const alias = { ...outside, cli: { ...outside.cli, shortcut: 'accounts' } }
  assert.deepEqual(find([quota, alias], 'accounts'), { kind: 'choose', choices: ['archive.inspect', 'quota.windows'] })
  for (const shortcut of ['order show', 'graph.show', '--help', 'json', 'help', 'SHOW', '--json']) {
    const forged = { ...outside, cli: { ...outside.cli, shortcut } }
    assert.equal(find([forged], shortcut).kind, 'unknown')
    assert.equal(find([forged], ...shortcut.split(' ')).kind, 'unknown')
    assert.equal(find([forged], 'archive.inspect').kind, 'command')
  }
  assert.equal(find([graph], 'order show').kind, 'unknown')
  assert.equal(find([graph], 'order', 'show', 'extra').kind, 'unknown')
})

test('shortcut help lists each qualified option while a misspelled name is unknown', () => {
  const selected = [graph, outside]
  const reply = help(selected, 'show')
  assert.deepEqual(reply.commands.map(c => c.operation), ['archive.inspect', 'graph.show'])
  assert.ok(reply.commands.every(c => c.shortcut === null))
  assert.deepEqual(resolveCommand({ selected, words: ['shew'], validateOperation, help: true }), { kind: 'unknown' })
})

test('one external example cannot add lines or terminal controls to rendered help', () => {
  const cli = { ...outside.cli, help: 'History\narchive', example: 'aiur archive read\r\x1b[2J\u202e' }
  const rendered = help([{ ...outside, cli }]).text
  assert.equal(rendered.split('\n').length, help([outside]).text.split('\n').length)
  assert.doesNotMatch(rendered, /[\r\x1b\u202e]/)
})
