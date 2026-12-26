import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { baseDigest, diffTarget, type Observed, type Receipt } from './diff.ts'
import { planSkills, type Entry } from './manifest.ts'

const digest = (text: string) => createHash('sha256').update(text).digest('hex')
const A = 'aiur-a/SKILL.md', B = 'aiur-b/SKILL.md', guide = 'shared/guide.md'

// Build the desired files with the real planner. Both skills need one guide.
function desired(selected: string[], text = 'g1') {
  const entry = (id: string, path: string, body: string): Entry => ({ id, path, sha256: digest(body), clients: ['codex'] })
  const manifest = [{ ...entry('guide', guide, text) }, ...['a', 'b'].map(name => ({
    ...entry(name, `aiur-${name}/SKILL.md`, name), action: 'aiur-' + name, required: [{ id: 'guide', sha256: digest(text) }] }))]
  const { stage } = planSkills({ client: 'codex', selected: selected.map(name => 'aiur-' + name), manifest, maxBytes: 1000,
    grants: new Set(['guide', 'a', 'b']), files: new Map([[guide, text], [A, 'a'], [B, 'b']].map(([path, body]) => [path, Buffer.from(body)])) })
  assert.ok(stage)
  return stage
}
const receipt = (files = desired(['a', 'b'])): Receipt => ({ client: 'codex', files })
const files = (changes: Record<string, Observed | string> = {}) => new Map<string, Observed>(
  Object.entries({ [A]: 'a', [B]: 'b', [guide]: 'g1', ...changes }).map(([path, state]) =>
    [path, typeof state === 'string' && !['absent', 'link', 'other'].includes(state) ? { sha256: digest(state) } : state as Observed]))

function diff(want: ReturnType<typeof desired>, changes = {}, installed: Receipt | null = receipt()) {
  return diffTarget({ client: 'codex', desired: want, installed, target: { client: 'codex', files: files(changes) } })
}
function plan(...args: Parameters<typeof diff>) {
  const result = diff(...args)
  assert.ok(!result.error, result.error)
  return { stage: result.stage.map(({ path, from }) => [path, from]), release: result.release.map(file => file.path),
    keep: result.keep.map(file => file.path), retain: result.retain }
}
const empty = { stage: [], release: [], keep: [], retain: [] }

test('removing A keeps the guide that B still needs', () => {
  assert.deepEqual(plan(desired(['b'])), { ...empty, release: [A], keep: [B, guide] })
  const result = diff(desired(['b']))
  assert.ok(!result.error)
  assert.deepEqual(result.keep.find(file => file.path === guide)?.owners, ['aiur-b'])
  assert.deepEqual(plan([]).release, [A, B, guide], 'the last skill releases it')
})

test('replacing an edited guide is refused and an unedited one shows only that change', () => {
  assert.deepEqual(diff(desired(['a', 'b'], 'g2'), { [guide]: 'mine' }), { error: 'localEdit', at: [guide] })
  assert.deepEqual(plan(desired(['a', 'b'], 'g2')), { ...empty, stage: [[guide, digest('g1')]], keep: [A, B] })
  // No write is needed here, so the edit simply stays.
  assert.deepEqual(plan(desired(['a', 'b']), { [guide]: 'mine' }), { ...empty, keep: [A, B], retain: [guide] })
  // Removing the edited file would also lose the edit.
  assert.deepEqual(diff([], { [guide]: 'mine', [A]: 'other' }), { error: 'localEdit', at: [A, guide] })
})

test('a link made by the user is never replaced or removed', () => {
  assert.deepEqual(plan([], { [guide]: 'link' }), { ...empty, release: [A, B], retain: [guide] })
  assert.deepEqual(plan(desired(['b']), { [guide]: 'link' }), { ...empty, release: [A], keep: [B], retain: [guide] })
  assert.deepEqual(diff(desired(['b'], 'g2'), { [guide]: 'link' }), { error: 'localEdit', at: [guide] })
  assert.deepEqual(diff(desired(['b']), { [guide]: 'link', [B]: 'absent' }, null), { error: 'unownedPath', at: [guide] })
})

test('a file in the right place is not owned without a receipt', () => {
  assert.deepEqual(diff(desired(['b']), { [B]: 'mine' }, null), { error: 'unownedPath', at: [B] })
  assert.deepEqual(diff(desired(['b']), { [B]: 'other' }, null), { error: 'unownedPath', at: [B] })
  assert.deepEqual(plan(desired(['b']), {}, null), { ...empty, retain: [B, guide] })
  assert.deepEqual(plan(desired(['b']), { [B]: 'absent', [guide]: 'absent' }, null), { ...empty, stage: [[B, null], [guide, null]] })
})

test('an edit that equals the new version is never claimed, so a later removal keeps it', () => {
  assert.deepEqual(plan(desired(['a', 'b'], 'g2'), { [guide]: 'g2' }), { ...empty, keep: [A, B], retain: [guide] })
  // The receipt still names g1, or the installer dropped the record.
  assert.deepEqual(diff([], { [guide]: 'g2' }), { error: 'localEdit', at: [guide] })
  assert.deepEqual(plan([], { [guide]: 'g2' }, receipt(desired(['a', 'b']).filter(({ path }) => path !== guide))), { ...empty, release: [A, B] })
})

test('the preview keeps no link to its input', () => {
  const want = desired(['a', 'b'], 'g2'), result = diff(want, { [A]: 'absent' })
  assert.ok(!result.error)
  const saved = structuredClone(result)
  for (const file of want) file.owners.push('later')
  assert.deepEqual(result, saved)
})

test('a missing file is put back or forgotten', () => {
  assert.deepEqual(plan(desired(['a', 'b']), { [A]: 'absent' }), { ...empty, stage: [[A, null]], keep: [B, guide] })
  assert.deepEqual(plan([], { [A]: 'absent' }), { ...empty, release: [B, guide] })
})

test('another client, an unread path and an unsafe path stop the preview', () => {
  const input = { client: 'codex', desired: desired(['b']), installed: receipt(), target: { client: 'codex', files: files() } }
  assert.equal(diffTarget({ ...input, client: 'claude' }).error, 'otherClient')
  assert.equal(diffTarget({ ...input, installed: { ...receipt(), client: 'claude' } }).error, 'otherClient')
  assert.equal(diffTarget({ ...input, target: { client: 'claude', files: files() } }).error, 'otherClient')
  const unread = files()
  unread.delete(guide)
  assert.deepEqual(diffTarget({ ...input, target: { client: 'codex', files: unread } }), { error: 'notRead', at: [guide] })
  const file = desired(['b'])[0]
  for (const path of ['../notes', '/etc/x', 'a/../../x', 'a//b', './a', 'a\\b', '', 'a./b', 'a/con.md', 'NUL']) {
    assert.deepEqual(diff([], { [path]: 'b' }, receipt([{ ...file, path }])), { error: 'invalidPath', at: [path] })
  }
  const upper = { ...file, path: 'Aiur-b/SKILL.md' }
  assert.deepEqual(diff(desired(['b']), { [upper.path]: 'b' }, receipt([upper])), { error: 'pathConflict', at: [upper.path, B] })
})

test('the base digest follows every compared path and its client', () => {
  const base = (changes = {}) => {
    const result = diff(desired(['b']), changes)
    assert.ok(!result.error)
    return result.baseDigest
  }
  assert.equal(base(), base({ unrelated: 'x' }))
  assert.equal(new Set([base(), base({ [guide]: 'mine' }), base({ [guide]: 'link' }), base({ [guide]: 'absent' })]).size, 4)
  const rows: [string, Observed][] = [['a', 'link'], ['b', { sha256: digest('b') }]]
  assert.equal(baseDigest('codex', rows), baseDigest('codex', [...rows].reverse()))
  assert.notEqual(baseDigest('codex', rows), baseDigest('claude', rows))
})

test('bounded: every state of two files keeps user bytes and leaves no wanted file behind', () => {
  // Two paths. Each is wanted, recorded and really there in every combination
  // of three versions, absent, link and other. The rules are stated as effects.
  const none = [undefined, '1', '2'], seen = ['absent', 'link', 'other', '1', '2', '3']
  const states = none.flatMap(want => none.flatMap(had => seen.map(actual => ({ want, had, actual }))))
  const observed = (state: string): Observed => state.length === 1 ? { sha256: state } : state as Observed
  let cases = 0, refused = 0
  for (const x of states) for (const y of states) {
    const rows = [{ path: 'x', ...x }, { path: 'y', ...y }]
    const pick = (field: 'want' | 'had') => rows.flatMap(row => row[field] ? [{ path: row.path, sha256: row[field], owners: ['s'] }] : [])
    const result = diffTarget({ client: 'c', desired: pick('want'), installed: { client: 'c', files: pick('had') },
      target: { client: 'c', files: new Map(rows.map(row => [row.path, observed(row.actual)])) } })
    const about = JSON.stringify(rows), users = (row: typeof rows[0]) => row.actual !== 'absent' && row.actual !== row.had
    cases++
    if (result.error) {
      refused++
      for (const path of result.at) assert.ok(users(rows.find(row => row.path === path)!), 'only a user file can block ' + about)
      continue
    }
    const after = new Map(rows.map(row => [row.path, row.actual]))
    for (const { path, from, sha256 } of result.stage) {
      assert.equal(from ?? 'absent', after.get(path), about)
      after.set(path, sha256)
    }
    for (const { path, sha256 } of result.release) {
      assert.equal(sha256, after.get(path), about)
      after.set(path, 'absent')
    }
    for (const row of rows) {
      if (users(row)) assert.equal(after.get(row.path), row.actual, 'user bytes stay ' + about)
      else assert.equal(after.get(row.path), row.want ?? 'absent', 'managed files reach the wanted state ' + about)
      assert.equal(result.keep.some(file => file.path === row.path), row.want !== undefined && row.want === row.had && row.actual === row.had, about)
      if (row.want && after.get(row.path) !== row.want) assert.ok(result.retain.includes(row.path), 'a difference is always named ' + about)
    }
  }
  assert.equal(cases, 2916)
  assert.ok(refused > 0 && refused < cases)
})
