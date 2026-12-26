import assert from 'node:assert/strict'
import test from 'node:test'

// Skill Manager. A model of its decisions, not a check of the shipped code.
// Sources: components/BO-41.md, reviews V1-41-A to V1-41-D and the V1-41-C row
// of methods.json.
// Domains: 512 selections of two skills with shared, conflicting and missing
// helpers; 24,192 updates of two files with one user edit at any moment, a stop
// after any move, and clients with or without safe replacement.
export const contract = {
  owner: 'BO-41',
  scope: 'Which files one selected skill needs, when an update may touch a file, and what an interrupted update may put back.',
  assumptions: [
    'The receipt names what the manager installed last. Everything else belongs to the user.',
    'The installer either replaces a file only if it still has the expected content, or says that it cannot.',
    'The previous bundle stays available until the update is complete.',
    'One update runs per client at a time.',
  ],
  invariants: [
    'A plan holds exactly the selected skills and what they require, each shared file once. Optional files are only listed.',
    'Two different contents for one path, or a missing required file, stage nothing.',
    'If any file differs from what the manager left there, nothing is written.',
    'No step ever removes or replaces content the user wrote.',
    'After a stop, only files this update wrote and nobody changed go back.',
    'A receipt is written only when every file has been read back with its planned content.',
  ],
  progress: 'Without a user edit, an update on a client with safe replacement either completes or can be put back completely.',
  exclusions: [
    'A user who writes exactly the planned bytes. That file cannot be told apart from the update, and the receipt then claims it.',
    'Whether a session really received the new guide (BO-01), and publishing bundles (BO-43).',
    'Real folders, links, permissions and several clients at once. Those need real files.',
  ],
  tickets: {
    'V1-41-A': 'closure: required files once, no optional package, no plan with a conflict or a gap.',
    'V1-41-B': 'judge and preview: a user file or a changed file stops the whole plan before any write.',
    'V1-41-C': 'update: each move checks the content again, and recovery touches only its own unchanged writes.',
    'V1-41-D': 'update trace: one client moves to v2 while the other keeps v1 and its receipt.',
  },
} as const

export type Need = { path: string, digest: string, required: boolean }
export type Staged = { path: string, digest: string, owners: string[] }
export function closure(selected: readonly string[], needs: Readonly<Record<string, readonly Need[]>>, store: ReadonlySet<string>): Staged[] | 'conflict' | 'missing' {
  const files = new Map<string, Staged>()
  for (const skill of [...selected].sort()) for (const { path, digest, required } of needs[skill]) {
    if (!required) continue
    if (!store.has(digest)) return 'missing'
    const file = files.get(path) ?? { path, digest, owners: [] }
    if (file.digest !== digest) return 'conflict'
    if (!file.owners.includes(skill)) file.owners.push(skill)
    files.set(path, file)
  }
  return [...files.values()].sort((a, b) => a.path < b.path ? -1 : 1)
}

// null means there is no file.
export type Content = 'v1' | 'v2' | 'user' | null
export type File = { installed: Content, found: Content, wanted: Content }
export function judge({ installed, found, wanted }: File): 'keep' | 'move' | 'local edit' {
  if (found === wanted) return 'keep'
  if (installed === null && wanted === null) return 'keep'
  return found === installed ? 'move' : 'local edit'
}
export function preview(files: readonly File[]) {
  return files.some(file => judge(file) === 'local edit') ? 'local edit' : files.flatMap((file, index) => judge(file) === 'move' ? [index] : [])
}

export type Edit = { file: number, before: number } | null
export type Outcome = { files: Content[], state: 'refused' | 'manual' | 'installed' | 'restored' | 'needs a person', receipt: Content[] }
// Move the files one by one, stop after `stop` moves, then recover. `edit` is a
// user write just before the given step. Steps after the last move are recovery.
export function update(files: readonly File[], safe: boolean, stop: number, edit: Edit): Outcome {
  const now = files.map(file => file.found), receipt = files.map(file => file.installed), moves = preview(files), wrote: number[] = []
  const user = (step: number) => { if (edit?.before === step) now[edit.file] = 'user' }
  if (moves === 'local edit') return { files: now, state: 'refused', receipt }
  if (!safe && moves.length) return { files: now, state: 'manual', receipt }
  for (const [step, file] of moves.entries()) {
    if (step === stop) break
    user(step)
    // The preview is old by now, so the installer compares once more.
    if (now[file] !== files[file].installed) break
    now[file] = files[file].wanted
    wrote.push(file)
  }
  user(moves.length)
  if (files.every((file, index) => judge({ ...file, found: now[index] }) === 'keep')) return { files: now, state: 'installed', receipt: files.map(file => file.wanted) }
  let left = false
  for (const file of wrote.reverse()) {
    if (now[file] === files[file].wanted) now[file] = files[file].installed
    else left = true
  }
  return { files: now, state: left ? 'needs a person' : 'restored', receipt }
}

const subsets = <T,>(items: readonly T[]) => Array.from({ length: 2 ** items.length }, (_, bits) => items.filter((_, index) => bits & 1 << index))
const need = (path: string, digest: string, required = true): Need => ({ path, digest, required })
const v1: File = { installed: 'v1', found: 'v1', wanted: 'v2' }

test('allowed: two skills share one helper, and one client moves while the other stays', () => {
  const needs = { a: [need('g', 'g1'), need('extra', 'e1', false)], b: [need('g', 'g1'), need('g', 'g1')] }
  assert.deepEqual(closure(['b', 'a'], needs, new Set(['g1'])), [{ path: 'g', digest: 'g1', owners: ['a', 'b'] }])
  assert.deepEqual(update([v1, v1], true, 9, null), { files: ['v2', 'v2'], state: 'installed', receipt: ['v2', 'v2'] })
  assert.deepEqual(update([{ ...v1, wanted: 'v1' }], true, 9, null), { files: ['v1'], state: 'installed', receipt: ['v1'] })
})

test('refused: conflicting pins, a file the user owns, and a client without safe replacement', () => {
  assert.equal(closure(['a', 'b'], { a: [need('g', 'g1')], b: [need('g', 'g2')] }, new Set(['g1', 'g2'])), 'conflict')
  assert.equal(closure(['a'], { a: [need('g', 'g1')] }, new Set()), 'missing')
  assert.deepEqual(update([v1, { installed: null, found: 'user', wanted: 'v2' }], true, 9, null).files, ['v1', 'user'])
  assert.deepEqual(update([v1], false, 9, null), { files: ['v1'], state: 'manual', receipt: ['v1'] })
})

test('recovery: a stopped update goes back, except where the user wrote since', () => {
  assert.deepEqual(update([v1, v1], true, 1, null), { files: ['v1', 'v1'], state: 'restored', receipt: ['v1', 'v1'] })
  assert.deepEqual(update([v1, v1], true, 1, { file: 0, before: 2 }), { files: ['user', 'v1'], state: 'needs a person', receipt: ['v1', 'v1'] })
})

function checkClosures(rule: typeof closure) {
  const options = subsets([need('g', 'g1'), need('g', 'g2'), need('h', 'h1')])
  let cases = 0
  for (const a of options) for (const b of options) for (const selected of subsets(['a', 'b'])) for (const store of [['g1', 'g2'], ['g1', 'g2', 'h1']]) {
    const optional = need('extra', 'e1', false), needs = { a: [...a, optional], b }, result = rule(selected, needs, new Set(store))
    const wanted = [...selected.includes('a') ? a : [], ...selected.includes('b') ? b : []], digests = new Set(wanted.map(item => item.digest))
    const gap = digests.has('h1') && !store.includes('h1'), clash = digests.has('g1') && digests.has('g2')
    if (gap || clash) assert.ok(typeof result === 'string' && (result === 'missing' ? gap : clash))
    else {
      assert.ok(typeof result !== 'string')
      assert.deepEqual(result.map(file => file.digest).sort(), [...digests].sort())
      for (const file of result) assert.deepEqual(file.owners, selected.filter(skill => needs[skill as 'a' | 'b'].some(item => item.digest === file.digest)))
    }
    assert.deepEqual(rule(selected.toReversed(), needs, new Set(store)), result)
    cases++
  }
  return cases
}

test('exhaustive: all 512 selections of two skills', () => {
  assert.equal(checkClosures(closure), 8 * 8 * 4 * 2)
})

function checkUpdates(rule: typeof update) {
  const options: File[] = []
  for (const installed of [null, 'v1'] as const) for (const found of [null, 'v1', 'v2', 'user'] as const) for (const wanted of [null, 'v1', 'v2'] as const) options.push({ installed, found, wanted })
  const edits: Edit[] = [null, ...[0, 1].flatMap(file => [0, 1, 2].map(before => ({ file, before })))]
  let cases = 0
  for (const first of options) for (const second of options) for (const safe of [false, true]) for (const stop of [0, 1, 2]) for (const edit of edits) {
    const files = [first, second], result = rule(files, safe, stop, edit), label = JSON.stringify({ files, safe, stop, edit })
    const moves = files.filter(file => file.found !== file.wanted && file.found === file.installed).length
    const differs = files.some(file => file.found !== file.installed && file.found !== file.wanted && !(file.installed === null && file.wanted === null))
    for (const [index, { installed, found, wanted }] of files.entries()) {
      // The edit happened if the update was still running, or right after its last move.
      const ran = !differs && (safe || !moves), end = result.files[index]
      const wrote = ran && edit?.file === index && (edit.before === moves || edit.before < Math.min(stop, moves))
      // Content the manager did not install is the user's, and stays.
      if (found !== null && found !== installed) assert.ok(end === found || end === 'user' && wrote, label)
      // What the user wrote is there at the end, in every case and nowhere else.
      assert.equal(end === 'user', found === 'user' || wrote, label)
      if (result.state === 'installed') assert.ok(end === wanted || installed === null && wanted === null, label)
      else if (end !== 'user') assert.equal(end, found, label)
    }
    if (differs) assert.equal(result.state, 'refused', label)
    assert.deepEqual(result.receipt, files.map(file => result.state === 'installed' ? file.wanted : file.installed), label)
    if (!edit && !differs && safe) assert.equal(result.state, stop >= moves ? 'installed' : 'restored', label)
    if (!safe && !differs && moves) assert.equal(result.state, 'manual', label)
    cases++
  }
  return cases
}

test('exhaustive: all 24,192 updates of two files with one edit and one stop', () => {
  assert.equal(checkUpdates(update), 24 * 24 * 2 * 3 * 7)
})

test('negative control: each check catches a real weaker rule', () => {
  const caught = (run: () => unknown) => assert.throws(run, assert.AssertionError)
  // Letting the last skill choose a shared helper, and installing optional files.
  caught(() => checkClosures((selected, needs, store) => { const result = closure(selected, needs, store); return result === 'conflict' ? closure(selected.slice(-1), needs, store) : result }))
  caught(() => checkClosures((selected, needs, store) => closure(selected, { ...needs, a: needs.a.map(item => ({ ...item, required: true })) }, new Set([...store, 'e1']))))
  // Skipping the changed file but moving the others.
  caught(() => checkUpdates((files, safe, stop, edit) => update(files.map(file => judge(file) === 'local edit' ? { ...file, wanted: file.found } : file), safe, stop, edit)))
  // Putting everything back after a stop, and trusting the preview to the end.
  caught(() => checkUpdates((files, safe, stop, edit) => { const result = update(files, safe, stop, edit); return result.state === 'needs a person' ? { ...result, files: files.map(file => file.found) } : result }))
  caught(() => checkUpdates((files, safe, stop, edit) => update(files, safe, stop, edit && { ...edit, before: 99 })))
  // Writing the receipt before the files were read back.
  caught(() => checkUpdates((files, safe, stop, edit) => { const result = update(files, safe, stop, edit); return result.state === 'restored' ? { ...result, receipt: files.map(file => file.wanted) } : result }))
})
