import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { compareTrees, type File } from './growth.ts'

const sha = (text: string) => createHash('sha256').update(text).digest('hex')
const file = (path: string, ...lines: string[]): File => {
  const text = lines.map(line => line + '\n').join('')
  return { path, text, digest: sha(text) }
}
const body = (name: string, count: number) => Array.from({ length: count }, (_, i) => '  ' + name + '.step(' + i + ')')
const none = { added: 0, removed: 0, moved: 0, files: [], generated: [], uncounted: [] }
function delta(parent: File[], head: File[]) {
  return compareTrees({ parent, release: null, head, generated: [] }).parent
}

test('moving 80 lines adds nothing and same-length generated edits still drift', () => {
  const code = body('worker', 80), help = file('help.txt', 'usage: aiur run')
  const report = compareTrees({
    parent: [file('src/old.ts', ...code), help], release: null,
    head: [file('src/new.ts', ...code), file('help.txt', 'usage: aiur ran')],
    generated: [{ path: 'help.txt', expected: help.digest }],
  })
  assert.deepEqual(report.parent, { ...none, moved: 80, files: ['src/new.ts', 'src/old.ts'], generated: [{ path: 'help.txt', lines: 0 }] })
  assert.deepEqual(report.drift, [{ path: 'help.txt', expected: help.digest, actual: sha('usage: aiur ran\n') }])
  assert.equal(report.release, 'missingBase')
})

test('a copy is growth while its source remains, and one source explains one move', () => {
  const a = file('a.ts', ...body('job', 40)), b = { ...a, path: 'b.ts' }, c = { ...a, path: 'c.ts' }
  assert.deepEqual(delta([a], [a, b]), { ...none, added: 40, files: ['b.ts'] })
  assert.deepEqual(delta([a], [b, c]), { ...none, moved: 40, added: 40, files: ['a.ts', 'b.ts', 'c.ts'] })
  // Editing the source does not turn its copy into a move.
  const kept = file('a.ts', ...body('job', 40), '  job.done()')
  assert.deepEqual(delta([a], [kept, b]), { ...none, added: 41, files: ['a.ts', 'b.ts'] })
  // The same holds for one block pasted into two files.
  const [x, y, z] = ['x.ts', 'y.ts', 'z.ts'].map(path => (...lines: string[]) => file(path, 'keep ' + path, ...lines))
  assert.deepEqual(delta([x(...body('job', 9)), y(), z()], [x(), y(...body('job', 9)), z(...body('job', 9))]),
    { ...none, moved: 9, added: 9, files: ['x.ts', 'y.ts', 'z.ts'] })
})

test('splitting a function reports its wrapper as growth and regenerated help separately', () => {
  const code = body('run', 80), wrapper = ['export function run() {', '  first(); second()', '}']
  const help = (text: string) => file('help.txt', ...text.split(' '))
  const report = compareTrees({
    parent: [file('src/run.ts', ...code), help('run')], release: null,
    head: [file('src/run.ts', ...wrapper), file('src/first.ts', ...code.slice(0, 40)),
      file('src/second.ts', ...code.slice(40)), help('run first second')],
    generated: [{ path: 'help.txt', expected: help('run first second').digest }],
  })
  assert.deepEqual(report.parent, { ...none, added: 3, moved: 80,
    files: ['src/first.ts', 'src/run.ts', 'src/second.ts'], generated: [{ path: 'help.txt', lines: 2 }] })
  assert.deepEqual([report.drift, report.unverified], [[], []])
})

test('a moved block takes its longest source with leading braces, and short lines never move', () => {
  const code = ['', '{', ...body('task', 6), '}']
  assert.deepEqual(delta([file('a.ts', 'a', ...code.slice(2, 5)), file('b.ts', 'b', ...code), file('c.ts', 'c')],
    [file('a.ts', 'a'), file('b.ts', 'b'), file('c.ts', 'c', ...code)]),
    { ...none, moved: 9, removed: 3, files: ['a.ts', 'b.ts', 'c.ts'] })
  assert.deepEqual(delta([file('a.ts', 'keep', 'break'), file('b.ts', 'keep')], [file('a.ts', 'keep'), file('b.ts', 'keep', 'break')]),
    { ...none, added: 1, removed: 1, files: ['a.ts', 'b.ts'] })
})

test('an edit inside a moved block and a reorder within a file are told apart', () => {
  const code = body('queue', 10), edited = code.with(4, '  queue.changed()')
  assert.deepEqual(delta([file('a.ts', ...code)], [file('b.ts', ...edited)]),
    { ...none, added: 1, removed: 1, moved: 9, files: ['a.ts', 'b.ts'] })
  // Moving a function within one file is not growth either.
  const [x, y] = [body('alpha', 5), body('beta', 5)]
  assert.deepEqual(delta([file('a.ts', ...x, ...y)], [file('a.ts', ...y, ...x)]), { ...none, moved: 5, files: ['a.ts'] })
})

test('a whole function moved between or within files leaves no separator behind as growth', () => {
  const fn = (name: string, count: number) => ['function ' + name + '() {', ...body(name, count - 2), '}']
  const [a, c, moved] = [fn('alpha', 6), fn('gamma', 6), fn('mover', 80)]
  // The blank line goes with the function, whether it came before or after it.
  assert.deepEqual(delta([file('a.ts', ...moved, '', ...a), file('c.ts', ...c)], [file('a.ts', ...a), file('c.ts', ...c, '', ...moved)]),
    { ...none, moved: 81, files: ['a.ts', 'c.ts'] })
  assert.deepEqual(delta([file('a.ts', ...a), file('c.ts', ...c, '', ...moved)], [file('a.ts', ...moved, '', ...a), file('c.ts', ...c)]),
    { ...none, moved: 81, files: ['a.ts', 'c.ts'] })
  assert.deepEqual(delta([file('a.ts', ...a, '', ...c)], [file('a.ts', ...c, '', ...a)]), { ...none, moved: 7, files: ['a.ts'] })
})

test('small wrappers accumulate against the accepted release and a pure move adds none', () => {
  const core = file('core.ts', ...body('core', 30))
  const wrap = (n: number) => file('wrap' + n + '.ts', 'export const w' + n + ' = () => core()')
  const head = [{ ...core, path: 'lib/core.ts' }, wrap(1), wrap(2), wrap(3)]
  const report = compareTrees({ parent: [core, wrap(1), wrap(2)], release: [core], head, generated: [] })
  assert.deepEqual([report.parent.added, report.parent.moved], [1, 30])
  assert.notEqual(report.release, 'missingBase')
  if (report.release !== 'missingBase') assert.deepEqual([report.release.added, report.release.moved], [3, 30])
})

test('missing evidence is named instead of read as clean', () => {
  const image = { path: 'logo.png', digest: 'one' }, lock = file('lock.json', '{}')
  assert.deepEqual(delta([image], [{ ...image, digest: 'two' }]), { ...none, files: ['logo.png'], uncounted: ['logo.png'] })
  const report = compareTrees({ parent: [lock], release: [lock], head: [],
    generated: [{ path: 'lock.json', expected: lock.digest }, { path: 'api.json', expected: null }] })
  assert.deepEqual(report.drift, [{ path: 'lock.json', expected: lock.digest, actual: null }])
  assert.deepEqual(report.unverified, ['api.json'])
  assert.throws(() => compareTrees({ parent: null, release: null, head: [lock], generated: [] }), /missingBase/)
  assert.throws(() => compareTrees({ parent: [], release: null, head: [lock, lock], generated: [] }), /duplicate/)
})
