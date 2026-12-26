import assert from 'node:assert/strict'
import test from 'node:test'

// Skill Manager. A model of its decisions, not a check of the shipped code.
// Sources: components/BO-41.md, reviews V1-41-A to V1-41-D and the V1-41-C row
// of methods.json.
// Domains: 2,048 selections of two skills with shared, conflicting, missing and
// equal-content helpers; 48,384 updates of two files with one user edit at any
// moment, a stop after any move, clients with or without safe replacement and a
// receipt of this or another client; 576 stale previews of one file; 288 installs
// followed by a user write and a removal.
export const contract = {
  owner: 'BO-41',
  scope: 'Which files one selected skill needs, when an update may touch a file, and what an interrupted update may put back.',
  assumptions: [
    'The receipt names what the manager installed last. Everything else belongs to the user.',
    'The installer either replaces a file only if it still has the expected content, or says that it cannot.',
    'Paths are already checked and distinct. This model compares content, not spelling.',
    'The previous bundle stays available until the update is complete.',
    'One update runs per client at a time.',
  ],
  invariants: [
    'A plan holds exactly the selected skills and what they require, each shared file once. Optional files are only listed.',
    'Two different contents for one path, or a missing required file, stage nothing.',
    'If a file that is not the manager’s stands in the way, nothing is written. A receipt of another client allows no write either.',
    'A file that already has the planned content, or needs no change, stays with whoever put it there. The receipt never claims it, and no later update removes it.',
    'No step ever removes or replaces content the user wrote.',
    'A preview is used only while the files and the receipt are still what it saw.',
    'After a stop, only files this update wrote and nobody changed go back.',
    'A receipt is written only when every needed file, including one of somebody else, has been read back with its planned content. A kept user edit is reported as that, not as a clean install.',
  ],
  progress: 'Without a user edit, an update on a client with safe replacement either completes or can be put back completely.',
  exclusions: [
    'A user who writes exactly the planned bytes while the update runs. That edit cannot be told apart from the update.',
    'Whether a session really received the new guide (BO-01), and publishing bundles (BO-43).',
    'Real folders, links, permissions and several clients at once. Those need real files.',
  ],
  tickets: {
    'V1-41-A': 'closure: required files once, no optional package, no plan with a conflict or a gap.',
    'V1-41-B': 'judge and preview: a user file or a changed file in the way stops the whole plan before any write, and a matching one is left alone.',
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
export function judge({ installed, found, wanted }: File): 'keep' | 'move' | 'theirs' | 'blocked' {
  if (found === null) return wanted === null ? 'keep' : 'move'
  if (found === installed) return found === wanted ? 'keep' : 'move'
  // Not what the manager left there, so it belongs to someone else.
  const inTheWay = wanted === null ? installed !== null : found !== wanted && wanted !== installed
  return inTheWay ? 'blocked' : 'theirs'
}
export function preview(files: readonly File[]) {
  return files.some(file => judge(file) === 'blocked') ? 'blocked' : files.flatMap((file, index) => judge(file) === 'move' ? [index] : [])
}

export type Edit = { file: number, before: number } | null
export type Client = { safe: boolean, receipt: 'own' | 'other' }
export type Outcome = { files: Content[], state: 'refused' | 'manual' | 'installed' | 'installed, an edit was kept' | 'restored' | 'needs a person', receipt: Content[] }
// Move the files one by one, stop after `stop` moves, then recover. `edit` is a
// user write just before the given step. Steps after the last move are recovery.
export function update(files: readonly File[], client: Client, stop: number, edit: Edit): Outcome {
  const now = files.map(file => file.found), receipt = files.map(file => file.installed), moves = preview(files), wrote: number[] = []
  const user = (step: number) => { if (edit?.before === step) now[edit.file] = 'user' }
  if (moves === 'blocked' || client.receipt === 'other') return { files: now, state: 'refused', receipt }
  if (!client.safe && moves.length) return { files: now, state: 'manual', receipt }
  for (const [step, file] of moves.entries()) {
    if (step === stop) break
    user(step)
    // The preview is old by now, so the installer compares once more.
    if (now[file] !== files[file].found) break
    now[file] = files[file].wanted
    wrote.push(file)
  }
  user(moves.length)
  // Read everything back. A file of somebody else that is needed as it is counts
  // too. An edit that was already there is kept, and only that may differ.
  const edited = (file: File) => judge(file) === 'theirs' && file.found !== file.wanted
  if (files.every((file, index) => edited(file) || now[index] === file.wanted)) {
    // Keep an old record only while that version is still wanted. Otherwise a
    // user who restores it would lose the file at the next removal.
    const record = (file: File) => judge(file) !== 'theirs' ? file.wanted : file.wanted === file.installed ? file.installed : null
    return { files: now, state: files.some(file => edited(file) && file.wanted !== null) ? 'installed, an edit was kept' : 'installed', receipt: files.map(record) }
  }
  let left = false
  for (const file of wrote.reverse()) {
    if (now[file] === files[file].wanted) now[file] = files[file].found
    else left = true
  }
  return { files: now, state: left ? 'needs a person' : 'restored', receipt }
}

// A preview is a promise about the files it saw. Compare them before the first move.
export function apply(seen: readonly File[], current: readonly File[], client: Client): Outcome {
  if (JSON.stringify(seen) !== JSON.stringify(current)) return { files: current.map(file => file.found), state: 'refused', receipt: current.map(file => file.installed) }
  return update(current, client, current.length, null)
}

const subsets = <T,>(items: readonly T[]) => Array.from({ length: 2 ** items.length }, (_, bits) => items.filter((_, index) => bits & 1 << index))
const need = (path: string, digest: string, required = true): Need => ({ path, digest, required })
const v1: File = { installed: 'v1', found: 'v1', wanted: 'v2' }, own: Client = { safe: true, receipt: 'own' }

test('allowed: two skills share one helper, and one client moves while the other stays', () => {
  const needs = { a: [need('g', 'g1'), need('extra', 'e1', false)], b: [need('g', 'g1'), need('g', 'g1')] }
  assert.deepEqual(closure(['b', 'a'], needs, new Set(['g1'])), [{ path: 'g', digest: 'g1', owners: ['a', 'b'] }])
  assert.deepEqual(update([v1, v1], own, 9, null), { files: ['v2', 'v2'], state: 'installed', receipt: ['v2', 'v2'] })
  assert.deepEqual(update([{ ...v1, wanted: 'v1' }], own, 9, null), { files: ['v1'], state: 'installed', receipt: ['v1'] })
  // A managed file that is gone is put there again. An edited one that needs no
  // change stays, and does not stop the other file.
  assert.deepEqual(update([{ ...v1, found: null }, { installed: 'v1', found: 'user', wanted: 'v1' }], own, 9, null), { files: ['v2', 'user'], state: 'installed, an edit was kept', receipt: ['v2', 'v1'] })
})

test('allowed: a file that already matched is used, never claimed, and survives the removal of the skill', () => {
  const first = update([{ installed: null, found: 'v2', wanted: 'v2' }], own, 9, null)
  assert.deepEqual(first, { files: ['v2'], state: 'installed', receipt: [null] })
  assert.deepEqual(update([{ installed: first.receipt[0], found: 'v2', wanted: null }], own, 9, null), { files: ['v2'], state: 'installed', receipt: [null] })
  // The manager's v1 was replaced by the user's own v2. The old record ends, so
  // a user who goes back to v1 keeps that file as well.
  const taken = update([{ installed: 'v1', found: 'v2', wanted: 'v2' }], own, 9, null)
  assert.deepEqual(taken.receipt, [null])
  assert.deepEqual(update([{ installed: taken.receipt[0], found: 'v1', wanted: null }], own, 9, null).files, ['v1'])
})

test('refused: conflicting pins, a file the user owns, and a client without safe replacement', () => {
  assert.equal(closure(['a', 'b'], { a: [need('g', 'g1')], b: [need('g', 'g2')] }, new Set(['g1', 'g2'])), 'conflict')
  assert.equal(closure(['a'], { a: [need('g', 'g1')] }, new Set()), 'missing')
  assert.deepEqual(update([v1, { installed: null, found: 'user', wanted: 'v2' }], own, 9, null).files, ['v1', 'user'])
  assert.deepEqual(update([v1], { ...own, receipt: 'other' }, 9, null), { files: ['v1'], state: 'refused', receipt: ['v1'] })
  assert.deepEqual(update([v1], { ...own, safe: false }, 9, null), { files: ['v1'], state: 'manual', receipt: ['v1'] })
})

test('refused: an old preview, and a needed file that changed before the last look', () => {
  // The preview was made from v1. Another approved update has installed v2 since.
  const now: File = { installed: 'v2', found: 'v2', wanted: 'v1' }
  assert.deepEqual(apply([v1], [now], own), { files: ['v2'], state: 'refused', receipt: ['v2'] })
  // The second file matched and was not the manager's. The user edits it meanwhile.
  assert.deepEqual(update([v1, { installed: null, found: 'v2', wanted: 'v2' }], own, 9, { file: 1, before: 1 }), { files: ['v1', 'user'], state: 'restored', receipt: ['v1', null] })
})

test('recovery: a stopped update goes back, except where the user wrote since', () => {
  assert.deepEqual(update([v1, v1], own, 1, null), { files: ['v1', 'v1'], state: 'restored', receipt: ['v1', 'v1'] })
  assert.deepEqual(update([v1, v1], own, 1, { file: 0, before: 2 }), { files: ['user', 'v1'], state: 'needs a person', receipt: ['v1', 'v1'] })
})

function checkClosures(rule: typeof closure) {
  // The last helper has its own path and the same content as the first.
  const options = subsets([need('g', 'g1'), need('g', 'g2'), need('h', 'h1'), need('k', 'g1')])
  let cases = 0
  for (const a of options) for (const b of options) for (const selected of subsets(['a', 'b'])) for (const store of [['g1', 'g2'], ['g1', 'g2', 'h1']]) {
    const optional = need('extra', 'e1', false), needs = { a: [...a, optional], b }, result = rule(selected, needs, new Set(store))
    const wanted = [...selected.includes('a') ? a : [], ...selected.includes('b') ? b : []], names = new Set(wanted.map(item => item.path + ' ' + item.digest))
    const gap = names.has('h h1') && !store.includes('h1'), clash = names.has('g g1') && names.has('g g2')
    if (gap || clash) assert.ok(typeof result === 'string' && (result === 'missing' ? gap : clash))
    else {
      assert.ok(typeof result !== 'string')
      assert.deepEqual(result.map(file => file.path + ' ' + file.digest).sort(), [...names].sort())
      for (const file of result) assert.deepEqual(file.owners, selected.filter(skill => needs[skill as 'a' | 'b'].some(item => item.path === file.path)))
    }
    assert.deepEqual(rule(selected.toReversed(), needs, new Set(store)), result)
    cases++
  }
  return cases
}

test('exhaustive: all 2,048 selections of two skills', () => {
  assert.equal(checkClosures(closure), 16 * 16 * 4 * 2)
})

const files24 = ([null, 'v1'] as const).flatMap(installed => ([null, 'v1', 'v2', 'user'] as const).flatMap(found => ([null, 'v1', 'v2'] as const).map((wanted): File => ({ installed, found, wanted }))))
// Written from the outside: whose file is it, and does it stand in the way?
const others = ({ installed, found }: File) => found !== null && found !== installed
const obstacle = (file: File) => others(file) && file.found !== file.wanted && file.wanted !== file.installed

function checkUpdates(rule: typeof update) {
  const edits: Edit[] = [null, ...[0, 1].flatMap(file => [0, 1, 2].map(before => ({ file, before })))]
  let cases = 0
  for (const first of files24) for (const second of files24) for (const safe of [false, true]) for (const receipt of ['own', 'other'] as const) for (const stop of [0, 1, 2]) for (const edit of edits) {
    const files = [first, second], result = rule(files, { safe, receipt }, stop, edit), label = JSON.stringify({ files, safe, receipt, stop, edit })
    const moves = files.filter(file => !others(file) && file.found !== file.wanted).length, stopped = files.some(obstacle) || receipt === 'other'
    const ran = !stopped && (safe || !moves)
    for (const [index, file] of files.entries()) {
      const wrote = ran && edit?.file === index && (edit.before === moves || edit.before < Math.min(stop, moves)), end = result.files[index]
      // What the user wrote is there at the end, in every case and nowhere else.
      assert.equal(end === 'user', file.found === 'user' || wrote, label)
      const complete = result.state.startsWith('installed')
      if (end !== 'user') assert.equal(end, complete && !others(file) ? file.wanted : file.found, label)
      // Nothing is called installed with a needed file missing, whoever changed it.
      if (complete) assert.ok(end === file.wanted || others(file) && file.found !== file.wanted, label)
      // The receipt never gains a file of someone else, and forgets a version it no longer wants.
      assert.equal(result.receipt[index], !complete || !others(file) && file.wanted === file.installed ? file.installed : !others(file) ? file.wanted : file.wanted === file.installed ? file.installed : null, label)
    }
    if (stopped) assert.equal(result.state, 'refused', label)
    else if (!safe && moves) assert.equal(result.state, 'manual', label)
    else if (!edit) assert.equal(result.state, stop < moves ? 'restored' : files.some(file => others(file) && file.wanted !== null && file.found !== file.wanted) ? 'installed, an edit was kept' : 'installed', label)
    else assert.ok(!['refused', 'manual'].includes(result.state), label)
    cases++
  }
  return cases
}

// Install, let the user write anything or nothing, then remove the skill.
function checkRemovals(rule: typeof update) {
  let cases = 0
  for (const file of files24) for (const wrote of ['nothing', 'v1', 'v2', 'user'] as const) for (const later of [null, 'v1', 'v2'] as const) {
    const first = rule([file], own, 9, null), content = wrote === 'nothing' ? first.files[0] : wrote
    const second = rule([{ installed: first.receipt[0], found: content, wanted: later }], own, 9, null), label = JSON.stringify({ file, wrote, later })
    // The user put the first file there. Whatever they write in it stays theirs,
    // unless they still use the exact version that the manager recorded.
    const recorded = first.receipt[0] !== null && first.receipt[0] === content
    if (others(file) && !recorded) assert.equal(second.files[0], content, label)
    if (!others(file) && wrote === 'nothing') assert.deepEqual([second.files[0], second.receipt[0]], [later, later], label)
    if (others(file) && file.wanted !== file.installed) assert.equal(first.receipt[0], first.state === 'refused' ? file.installed : null, label)
    cases++
  }
  return cases
}

function checkStale(rule: typeof apply) {
  let cases = 0
  for (const seen of files24) for (const current of files24) {
    const result = rule([seen], [current], own)
    if (seen !== current) assert.deepEqual(result, { files: [current.found], state: 'refused', receipt: [current.installed] })
    else assert.deepEqual(result, update([current], own, 9, null))
    cases++
  }
  return cases
}

test('exhaustive: all 48,384 updates of two files, 288 later removals and 576 stale previews', () => {
  assert.equal(checkUpdates(update), 24 * 24 * 2 * 2 * 3 * 7)
  assert.equal(checkRemovals(update), 24 * 4 * 3)
  assert.equal(checkStale(apply), 24 ** 2)
})

test('negative control: each check catches a real weaker rule', () => {
  const caught = (run: () => unknown) => assert.throws(run, assert.AssertionError)
  // Letting the last skill choose a shared helper, and installing optional files.
  caught(() => checkClosures((selected, needs, store) => { const result = closure(selected, needs, store); return result === 'conflict' ? closure(selected.slice(-1), needs, store) : result }))
  caught(() => checkClosures((selected, needs, store) => closure(selected, { ...needs, a: needs.a.map(item => ({ ...item, required: true })) }, new Set([...store, 'e1']))))
  // Treating distinct paths with equal content as one file.
  caught(() => checkClosures((selected, needs, store) => { const result = closure(selected, needs, store); return typeof result === 'string' ? result : result.filter((file, index) => result.findIndex(other => other.digest === file.digest) === index) }))
  // Skipping the blocked file but moving the others, and using a foreign receipt.
  caught(() => checkUpdates((files, client, stop, edit) => update(files.map(file => judge(file) === 'blocked' ? { ...file, wanted: file.found } : file), client, stop, edit)))
  caught(() => checkUpdates((files, client, stop, edit) => update(files, { ...client, receipt: 'own' }, stop, edit)))
  // Claiming a file because its content matches.
  const claims: typeof update = (files, client, stop, edit) => { const result = update(files, client, stop, edit); return result.state.startsWith('installed') ? { ...result, receipt: files.map((file, index) => result.files[index] === file.wanted ? file.wanted : file.installed) } : result }
  caught(() => checkUpdates(claims))
  caught(() => checkRemovals(claims))
  // Keeping the old record after the user replaced the file, and trusting an old preview.
  caught(() => checkRemovals((files, client, stop, edit) => { const result = update(files, client, stop, edit); return { ...result, receipt: files.map((file, index) => judge(file) === 'theirs' ? file.installed : result.receipt[index]) } }))
  caught(() => checkStale((_seen, current, client) => apply(current, current, client)))
  // Calling it installed although a needed file changed before the last look.
  caught(() => checkUpdates((files, client, stop, edit) => { const result = update(files, client, stop, edit); return result.state === 'needs a person' ? { ...result, state: 'installed' } : result }))
  // Putting everything back after a stop, and trusting the preview to the end.
  caught(() => checkUpdates((files, client, stop, edit) => { const result = update(files, client, stop, edit); return result.state === 'needs a person' ? { ...result, files: files.map(file => file.found) } : result }))
  caught(() => checkUpdates((files, client, stop, edit) => update(files, client, stop, edit && { ...edit, before: 99 })))
  // Writing the receipt before the files were read back.
  caught(() => checkUpdates((files, client, stop, edit) => { const result = update(files, client, stop, edit); return result.state === 'restored' ? { ...result, receipt: files.map(file => file.wanted) } : result }))
})
