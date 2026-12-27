import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { decodeRevision, readOutsidePackage } from './outside-consumer.mts'
import { validateOperation } from '../src/declaration.ts'

const fixture = JSON.parse(readFileSync(new URL('../fixtures/versions.json', import.meta.url), 'utf8'))
const cli = {
  path: ['accounts', 'usage'], options: {}, help: 'Read usage',
  example: 'aiur accounts usage', entryRef: 'never-installed/usage',
}
const command = {
  ...fixture.declaration, owner: 'usage', operation: 'accounts.usage', cli,
  inputSchema: { type: 'object', properties: { accountRef: { type: 'string' } }, required: ['accountRef'] },
  examples: [{ input: { accountRef: 'sample' }, error: 'denied' }],
}

test('the installed import-only subpath binds offline with no checkout, handlers or Cargo', async () => {
  const { pack, npm } = await import('../../../scripts/packages/pack.mts')
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'outside-declaration-')))
  try {
    const tar = join(root, 'tar')
    const consumer = join(root, 'consumer')
    mkdirSync(tar)
    mkdirSync(consumer)
    const [entry] = pack(tar, ['shared-contracts'])
    writeFileSync(join(consumer, 'package.json'), '{"private":true,"type":"module"}')
    const add = (name: string, version: number, declaration: object) => {
      const source = join(root, name + version)
      mkdirSync(source)
      const manifest = { name, version: version + '.0.0', exports: './declaration.json' }
      writeFileSync(join(source, 'package.json'), JSON.stringify(manifest))
      writeFileSync(join(source, 'declaration.json'), JSON.stringify(declaration))
      const [file] = JSON.parse(npm(root, source, ['pack', '--json', '--pack-destination', tar]))
      return join(tar, file.filename)
    }
    const install = (...paths: string[]) => npm(root, consumer,
      ['install', '--save-exact', '--package-lock=false', entry.file, ...paths])
    const local = add('library-example', 1, fixture.declaration)
    install(local, add('usage-example', 1, command))
    copyFileSync(new URL('./outside-consumer.mts', import.meta.url), join(consumer, 'read.mts'))
    const program = `
      import { validateOperation } from '@aiur/shared-contracts/declaration'
      import { readOutsidePackage, decodeRevision } from './read.mts'
      import { readFileSync } from 'node:fs'
      import command from 'usage-example' with { type: 'json' }
      import library from 'library-example' with { type: 'json' }
      const { input, cases } = JSON.parse(readFileSync(0, 'utf8'))
      console.log(JSON.stringify({
        picked: readOutsidePackage(validateOperation, [command, library], input),
        outcomes: cases.map(c => decodeRevision(Buffer.from(c.wire))),
      }))
    `
    const inspect = (input: object) => JSON.parse(execFileSync(process.execPath, [
      '--permission', '--allow-fs-read=' + consumer, '--input-type=module', '-e', program,
    ], {
      cwd: consumer, timeout: 10_000, env: { PATH: '', HOME: consumer }, encoding: 'utf8',
      input: JSON.stringify({ input, cases: fixture.cases }),
    }))
    const library = { id: 'fixture.revision', major: 1 }
    const help = { id: 'accounts.usage', major: 1, help: 'aiur accounts usage  Read usage' }
    const present = inspect({ accountRef: 'acct_1' })
    assert.deepEqual(present.picked, [{ ...help, form: 'valid' }, library])
    assert.deepEqual(present.outcomes, fixture.cases.map((row: {expect: unknown}) => row.expect))
    assert.deepEqual(inspect({}).picked, [{ ...help, form: 'invalid', missing: ['accountRef'] }, library])
    assert.deepEqual(inspect({ accountRef: 7 }).picked, [{ ...help, form: 'invalid', missing: [] }, library])
    install(local, add('usage-example', 99, { ...command, major: 99 }))
    assert.deepEqual(inspect({}).picked, ['unsupportedMajor', library])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('reject only the colliding declaration and never resolve a handler', () => {
  const input = { accountRef: 'sample' }
  const result = readOutsidePackage(validateOperation, [
    command, { ...command, operation: 'other.command' }, { ...command, major: 0 }, fixture.declaration,
  ], input)
  assert.deepEqual(result.slice(1), ['duplicate', { invalid: 'major' }, { id: 'fixture.revision', major: 1 }])
})

test('read the original UTF-8 spelling of every version fixture', () => {
  assert.equal(fixture.cases.length, 14)
  for (const row of fixture.cases) assert.deepEqual(decodeRevision(Buffer.from(row.wire)), row.expect, row.name)
})

test('reject ambiguous objects, malformed bytes and non-integer versions', () => {
  for (const wire of [
    '{"major":1,"major":1,"error":{"code":"denied"}}',
    '{"major":1,"result":{"revision":"a","\\u0072evision":"b"}}',
    '{"major":1,"result":{"revision":"a"}} {}',
    '{"major":1,"error":{"code":"denied","code":"denied"}}',
    '{"major":01,"result":{"revision":"x"}}',
    '{"major":1,"result":{"revision":"\\ud800"}}',
    '{"major":1,"result":{"revision":"a","extra":true,"extra":false}}',
    '{"major":1,"error":{"code":"denied"},"error":null}',
  ]) assert.deepEqual(decodeRevision(Buffer.from(wire)), { reject: 'invalid' }, wire)
  const damaged = Buffer.from('{"major":1,"result":{"revision":"!"}}')
  damaged[damaged.indexOf('!')] = 0xff
  assert.deepEqual(decodeRevision(damaged), { reject: 'invalid' })
  assert.deepEqual(decodeRevision(Buffer.from('{"result":[7],"major":1000000000000000000000000000}')),
    { reject: 'unsupportedMajor' })
  assert.deepEqual(decodeRevision(Buffer.from('{"result":{"revision":" 00e\\u0301 "},"major": 1 }')),
    { result: {revision: ' 00e\u0301 '}, revisionUtf8Hex: '20303065cc8120' })
})

test('the Rust reader’s 9 x 8 x 5 raw version, result and error combinations agree with BO-04', () => {
  const majors = ['1', '2', '99', '1.0', '1e0', '0', '-1', '"1"', '']
  const results = ['', 'null', '[]', '{}', '{"revision":"9007199254740993"}',
    '{"revision":"009007199254740993","note":"later"}', '{"revision":9007199254740993}', '{"revision":null}']
  const errors = ['', 'null', '{"code":"denied","reason":"ended"}', '{"code":"unheard of"}', '{"code":7}']
  for (const major of majors) for (const [r, result] of results.entries()) for (const [e, error] of errors.entries()) {
    const parts = Object.entries({ major, result, error }).filter(([, v]) => v).map(([k, v]) => '"' + k + '":' + v)
    const wire = '{' + parts.join(',') + '}'
    const answer = decodeRevision(Buffer.from(wire))
    if (major === '99' || major === '2') assert.deepEqual(answer, { reject: 'unsupportedMajor' }, wire)
    else if (major === '1' && (r === 4 || r === 5) && !e) {
      const revision = r === 4 ? '9007199254740993' : '009007199254740993'
      assert.deepEqual(answer, { result: { revision }, revisionUtf8Hex: Buffer.from(revision).toString('hex') }, wire)
    } else if (major === '1' && !r && e === 2) assert.deepEqual(answer, { error: { code: 'denied' } }, wire)
    else assert.deepEqual(answer, { reject: 'invalid' }, wire)
  }
})
