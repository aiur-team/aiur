import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { catalog, serialize } from './api-docs.mts'
import { inspect } from './api-docs/inspect.mts'

const file = 'components/demo/src/start.ts'

test('Only caller-facing declarations are published. No code or import runs.', () => {
  const input = `import './throw-on-load.ts'
throw Error('fixture executed')
/** Start one worker.
 * @param key - Existing reservation.
 * @returns Accepted operation.
 */
export async function start(key: string, timeout = secrets()): Promise<Result> {
  throw Error('body leaked')
}
/** @internal */
export function helper() {}
/** The recorded outcome. */
export type Result = 'started' | 'waiting'`
  const { entries, errors } = inspect(file, input)
  assert.deepEqual(errors, [])
  assert.deepEqual(entries.map(row => [row.name, row.kind, row.line]), [['start', 'function', 7], ['Result', 'type', 13]])
  assert.equal(entries[0].summary, 'Start one worker.')
  assert.deepEqual(entries[0].parameters, [['key', 'Existing reservation.']])
  assert.equal(entries[0].returns, 'Accepted operation.')
  assert.match(entries[0].signature, /start\(key: string, timeout\?\): Promise<Result>/)
  assert.doesNotMatch(JSON.stringify(entries), /helper|secrets|fixture executed|body leaked/)
})

test('public controllers describe their consumer surface without exposing private state or executable defaults', () => {
  const { entries, errors } = inspect(file, `/** Read one authorized ticket. */
export class TicketController<T> extends EventTarget {
  #secret = hidden()
  private hidden: string
  protected trace() { return this.hidden }
  static { hidden() }
  /** @internal */
  debug() {}
  readonly status: string = hidden()
  constructor(grant: T, delay = hidden()) { super() }
  get state(): T { return this.#secret }
  set source(input: T) { hidden(input) }
  static mount(scope: T) { return hidden(scope) }
  async load({ from = hidden() } = {}): Promise<void> { await hidden(from) }
}`)
  assert.deepEqual(errors, [])
  assert.deepEqual(entries.map(row => [row.kind, row.name]), [['class', 'TicketController']])
  const signature = entries[0].signature
  assert.match(signature, /^class TicketController<T> extends EventTarget/)
  assert.match(signature, /constructor\(grant: T, delay\?\)/)
  assert.match(signature, /readonly status: string/)
  assert.match(signature, /get state\(\): T/)
  assert.match(signature, /set source\(input: T\)/)
  assert.match(signature, /static mount\(scope: T\)/)
  assert.match(signature, /load\(.*from.*\?\): Promise<void>/)
  assert.doesNotMatch(JSON.stringify(entries), /secret|hidden|trace|debug|super|return|await/)
})

test('class signatures refuse dynamic names, decorator calls and dynamic base classes', () => {
  for (const declaration of ['class C extends hidden() {}', 'class C extends obj["hidden"] {}', 'class C { [hidden()]() {} }',
    'class C { @hidden() load() {} }', 'class C { run(value: { [hidden()]: number }) {} }',
    'class C { constructor(private key: string) {} }', 'default class {}']) {
    const result = inspect(file, '/** Public. */ export ' + declaration)
    assert.equal(result.entries.length, 0, declaration)
    assert.equal(result.errors.length, 1)
    assert.doesNotMatch(result.errors[0], /hidden/)
  }
})

test('Missing documentation, invalid syntax and unsupported exports stop publication', () => {
  for (const source of ['export const data = 42', '// Read.\nexport function get() {}',
    '/** @param value - Read. */\nexport function get(value: number) {}',
    'export * from "./other.js"', 'export { alias }', '/** Wrong. */ export const =']) {
    const { errors } = inspect(file, source)
    assert.ok(errors.length, source)
    assert.ok(errors[0].startsWith(file + ':'), source)
  }
})

test('Documented failures keep their order, optional error types and conditions', () => {
  const { entries, errors } = inspect(file, `/** Test a trusted decision.
 * @throws If the declared domain, examples or control are invalid.
 * @throws {RangeError} - Outside the configured limit.
 * @exception {TypeError}
 */
export function checkTable<T>(table: Table<T>, run: (input: T) => string): Capture {
  throw Error('implementation detail')
}`)
  assert.deepEqual(errors, [])
  assert.equal(entries[0].signature, 'function checkTable<T>(table: Table<T>, run: (input: T) => string): Capture')
  assert.deepEqual(entries[0].throws, [
    'If the declared domain, examples or control are invalid.',
    'RangeError — Outside the configured limit.',
    'TypeError',
  ])
  assert.doesNotMatch(JSON.stringify(entries), /implementation detail/)
})

test('Type positions cannot smuggle a body or a default value into the reference', () => {
  for (const declaration of [
    'export interface Registry { [(() => { return secret() })()]: string }',
    'export type Reader = (key = secret()) => void',
    'export function read(input: { [secret()]: number }) {}',
    'export const value: { [secret()]: number } = data',
  ]) {
    const result = inspect(file, '/** Public. */ ' + declaration)
    assert.equal(result.entries.length, 0, declaration)
    assert.equal(result.errors.length, 1)
    assert.doesNotMatch(result.errors[0], /secret/)
  }
})

test('No initializer appears in the signature, including destructuring defaults', () => {
  const { entries, errors } = inspect(file, `/** Read the current state. */
export function read({ user = secret(), limits: [max = privateValue()] } = {}) {}`)
  assert.deepEqual(errors, [])
  assert.match(entries[0].signature, /user.*max/)
  assert.doesNotMatch(entries[0].signature, /secret|privateValue/)
  assert.ok(inspect(file, '/** Members. */ export interface X { /** @internal */ hidden: string }').errors.length)
})

test('The same checked tree yields the same bytes and rejects stale or incomplete publication', () => {
  const root = mkdtempSync(join(tmpdir(), 'aiur-api-'))
  try {
    const dir = join(root, 'components/demo')
    mkdirSync(dir, { recursive: true })
    const path = join(dir, 'input.ts')
    writeFileSync(join(root, 'tsconfig.json'), '{"extends":"./untrusted.cjs"}')
    writeFileSync(join(root, 'untrusted.cjs'), "throw Error('config loaded')")
    writeFileSync(path, '/** Parse a key. */\nexport const parse = secret()')
    mkdirSync(join(dir, '__tests__'))
    for (const helper of ['invalid.spec.ts', '__tests__/fixture.ts', 'test_helper.ts', 'start.tests.ts', 'start-test.mjs'])
      writeFileSync(join(dir, helper), 'broken syntax () (')
    const first = serialize(catalog(root))
    assert.equal(first, serialize(catalog(root)))
    assert.doesNotMatch(first, /secret/)
    writeFileSync(path, '/** Parse a key. */\nexport const parse = next()')
    assert.notEqual(first, serialize(catalog(root)))
    writeFileSync(path, 'export const parse = next()')
    assert.throws(() => serialize(catalog(root)), /incomplete/)
    symlinkSync(path, join(dir, 'other.ts'))
    assert.throws(() => catalog(root), /linked API source/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('the index check rejects corrupt UTF-8 even when decoded text matches', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'api-bytes-'))
  try {
    mkdirSync(join(cwd, 'components/demo/src'), { recursive: true })
    mkdirSync(join(cwd, 'docs'))
    writeFileSync(join(cwd, file), '/** Mark \uFFFD on input. */\nexport const mark = 1')
    const text = serialize(catalog(cwd))
    const bytes = Buffer.from(text)
    const index = bytes.indexOf('\uFFFD')
    assert.notEqual(index, -1)
    const corrupt = Buffer.concat([bytes.subarray(0, index), Buffer.from([255]), bytes.subarray(index + 3)])
    assert.equal(corrupt.toString('utf8'), text)
    writeFileSync(join(cwd, 'docs/api.json'), corrupt)
    const result = spawnSync(process.execPath, [join(import.meta.dirname, 'api-docs.mts'), '--check'],
      { cwd, encoding: 'utf8', timeout: 15000 })
    assert.equal(result.status, 1)
    assert.match(result.stderr, /Stale API reference/)
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})
