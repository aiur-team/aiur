// A consumer of the settings package. It resolves and explains with the real
// functions. The workers, their messages and the clock are simulated.
import assert from 'node:assert/strict'
import test from 'node:test'
import { explainSetting, type Bound } from '../explain.ts'
import { resolveSettings, type Input, type Owner } from '../resolve.ts'

type Boot = { project: string, run: string, worker: string, boot: string }
// issue counts what was sent to this boot. Without it, a late answer for an
// earlier use of the same settings would look current.
type Sent = { issue: number, revision: string }
type Ack = Boot & Sent
// confirmed is the last proven answer. It stays visible while a new one is pending.
type Row = Boot & { sent: Sent, confirmed?: { boot: string } & Sent }

const parts = ['project', 'run', 'worker', 'boot'] as const
// Accept an answer only from this exact boot, for exactly what it was sent last.
export function confirmSettings(row: Row, ack: Ack): Row {
  const { boot, issue, revision } = ack
  const matches = parts.every(part => ack[part] === row[part]) && issue === row.sent.issue && revision === row.sent.revision
  return matches ? { ...row, confirmed: { boot, issue, revision } } : row
}
const isConfirmed = ({ boot, sent, confirmed }: Row) => confirmed?.boot === boot && confirmed.issue === sent.issue
// A new boot starts its own count. The same settings are not sent twice to one
// boot. Another project, run or worker may use the same boot name, so its row
// says nothing about this one.
function send(row: Row | undefined, { project, run, worker, boot }: Boot, revision: string): Row {
  const own = row?.project === project && row.run === run && row.worker === worker ? row : undefined, again = own?.boot === boot
  if (own && again && own.sent.revision === revision) return own
  return { project, run, worker, boot, sent: { issue: own && again ? own.sent.issue + 1 : 1, revision }, confirmed: own?.confirmed }
}
const answer = ({ project, run, worker, boot, sent }: Row): Ack => ({ project, run, worker, boot, ...sent })

const slots = (value: unknown) => Number.isSafeInteger(value) && Number(value) > 0
const workspace = (idle = 24, revision = 'w1'): Owner => ({ id: 'workspace', revision, fields: {
  slots: { default: 1, valid: slots }, idle_hours: { default: idle, valid: slots } } })
const review: Owner = { id: 'review', revision: 'v1', fields: { required: { default: true, valid: value => typeof value === 'boolean', last: 'project' } } }
const cap = (max: number): Bound => ({ key: 'workspace.slots', by: 'machine', revision: 'm' + max, max })
const to = (worker: string, boot = '1'): Boot => ({ project: 'garden', run: 'r', worker, boot })

function host(projectSlots = 2) {
  type Refused = { revision: string, error: string, key: string, layer: string }
  const now = { ms: 100, owners: [workspace(), review], bounds: [cap(4)], projectSlots, file: 'file-7', run: undefined as Input['run'], refused: undefined as Refused | undefined }
  const resolve = (slots: unknown, file: string, run = now.run) => resolveSettings({ project: 'garden', owners: now.owners, activeRun: 'r', nowMs: now.ms, run,
    profile: { revision: 'p1', values: {} }, projectValues: { revision: file, values: { workspace: { slots } } } })
  // Keep the settings in use when a new file is refused, and remember why.
  function reload(slots: unknown, file: string) {
    const result = resolve(slots, file)
    now.refused = result.error === undefined ? undefined : { revision: file, error: result.error, key: result.key, layer: result.layer }
    if (now.refused) return false
    now.projectSlots = slots as number
    now.file = file
    return true
  }
  const settings = () => {
    const result = resolve(now.projectSlots, now.file)
    assert.ok(result.error === undefined)
    return result
  }
  const explain = (key: string) => explainSetting({ key, settings: settings(), bounds: now.bounds, sensitive: [] })
  // Read the limit again at each start. A worker may still use its old number,
  // so the lower of the two counts until it confirms the settings of right now.
  function mayStart(row: Row, running: number, lastSlots: number) {
    const wanted = explain('workspace.slots')
    if (wanted.error) return false
    const current = isConfirmed(row) && row.sent.revision === settings().revision
    return running < (current ? Number(wanted.value) : Math.min(Number(wanted.value), lastSlots))
  }
  return { now, resolve, reload, settings, explain, mayStart }
}
const override = (value: number, expiresMs: number) => ({ id: 'r', project: 'garden', revision: 'pref-1', expiresMs, values: { workspace: { slots: value } } })

test('A confirms r2, B returns after the override ends and confirms r3', () => {
  const h = host()
  const r1 = h.settings().revision
  let a = send(undefined, to('A'), r1), b = send(undefined, to('B'), r1)
  a = confirmSettings(a, answer(a))
  b = confirmSettings(b, answer(b))

  h.now.run = override(3, 200)
  const r2 = h.settings().revision
  a = send(a, to('A'), r2)
  const late = answer(send(b, to('B'), r2))
  a = confirmSettings(a, answer(a))
  assert.deepEqual([isConfirmed(a), a.confirmed?.revision, b.confirmed?.revision], [true, r2, r1])

  // B was away. The override has ended and the project file has changed.
  h.now.ms = 200
  h.now.projectSlots = 4
  const r3 = h.settings().revision
  assert.equal(new Set([r1, r2, r3]).size, 3)
  b = send(b, to('B'), r3)
  assert.deepEqual([isConfirmed(b), b.confirmed?.revision], [false, r1])
  b = confirmSettings(b, answer(b))
  assert.deepEqual([isConfirmed(b), b.confirmed?.revision], [true, r3])
  assert.equal(confirmSettings(b, late), b)
  // A is asked again too. Its earlier answer does not carry over.
  assert.equal(isConfirmed(send(a, to('A'), r3)), false)
})

test('a restart with a changed default waits for its own answer under the current cap', () => {
  const h = host(4)
  let row = send(undefined, to('A', 'old'), h.settings().revision)
  const old = answer(row)
  row = confirmSettings(row, old)
  assert.equal(h.mayStart(row, 3, 4), true)

  // Same project, run, name and file. Only the boot and one default differ.
  h.now.owners = [workspace(48, 'w2'), review]
  row = send(row, to('A', 'new'), h.settings().revision)
  assert.notEqual(row.sent.revision, old.revision)
  assert.equal(confirmSettings(row, old), row)
  assert.deepEqual([isConfirmed(row), row.confirmed?.revision], [false, old.revision])
  assert.equal(h.mayStart(row, 1, 2), true, 'an old lower number still counts')
  assert.equal(h.mayStart(row, 2, 2), false)

  // The machine limit drops while the answer is pending. It applies at once.
  h.now.bounds = [cap(3)]
  assert.equal(h.mayStart(row, 0, 4), false)
  assert.equal(h.explain('workspace.slots').error, 'exceedsLimit')
  h.now.projectSlots = 3
  row = confirmSettings(send(row, to('A', 'new'), h.settings().revision), { ...answer(row), issue: 2, revision: h.settings().revision })
  assert.deepEqual([isConfirmed(row), h.mayStart(row, 2, 1), h.mayStart(row, 3, 9)], [true, true, false])
})

test('a higher number counts only after the worker confirms it', () => {
  const h = host(1)
  let row = send(undefined, to('A'), h.settings().revision)
  row = confirmSettings(row, answer(row))
  assert.deepEqual([h.mayStart(row, 0, 1), h.mayStart(row, 1, 1)], [true, false])
  // The file now says 4. Nothing was sent yet, and the worker still uses 1.
  h.now.projectSlots = 4
  assert.deepEqual([isConfirmed(row), h.mayStart(row, 1, 1)], [true, false])
  row = send(row, to('A'), h.settings().revision)
  assert.equal(h.mayStart(row, 1, 1), false)
  row = confirmSettings(row, answer(row))
  assert.deepEqual([h.mayStart(row, 3, 1), h.mayStart(row, 4, 1)], [true, false])
})

test('a row of another project, run or worker is not reused for the same boot name', () => {
  const revision = host().settings().revision, first = send(undefined, to('A'), revision), row = confirmSettings(first, answer(first))
  for (const part of ['project', 'run', 'worker']) {
    const next = send(row, { ...to('A'), [part]: 'other' }, revision)
    assert.deepEqual([next.sent.issue, next.confirmed, isConfirmed(next)], [1, undefined, false], part)
    assert.equal(next[part as 'project'], 'other')
  }
})

test('a refused reload is shown beside the last confirmed value, and the lower limit already counts', () => {
  const h = host(4)
  let row = send(undefined, to('B'), h.settings().revision)
  const first = answer(row)
  row = confirmSettings(row, first)
  assert.equal(h.mayStart(row, 3, 4), true)

  // The machine limit falls to two while a broken file arrives.
  h.now.bounds = [cap(2)]
  for (const slots of ['four', null, 2.5, { max: 2 }]) {
    assert.equal(h.reload(slots, 'file-8'), false)
    assert.deepEqual(h.now.refused, { revision: 'file-8', error: 'invalidValue', key: 'workspace.slots', layer: 'project' })
  }
  // B still runs four, and the page says so. Four of file-7 is above the limit of right now.
  assert.deepEqual([isConfirmed(row), row.confirmed], [true, { boot: '1', issue: 1, revision: first.revision }])
  const kept = h.explain('workspace.slots')
  assert.equal(kept.error, 'exceedsLimit')
  assert.deepEqual([kept.value, kept.revision, kept.limits], [4, 'file-7', [{ kind: 'max', by: 'machine', revision: 'm2', value: 2 }]])
  assert.deepEqual([0, 1, 2, 3].map(running => h.mayStart(row, running, 4)), [false, false, false, false])
  // The confirmation alone would admit a third.
  assert.equal(isConfirmed(row) && 2 < Number(kept.value), true)

  // Back under a new boot, B is pending. Neither its old answer nor the refused file helps.
  row = send(row, to('B', '2'), h.settings().revision)
  assert.equal(confirmSettings(row, first), row)
  assert.deepEqual([isConfirmed(row), row.confirmed?.boot, h.mayStart(row, 1, 4)], [false, '1', false])

  // A valid file replaces both. Two may run at once, the third waits, also after the new answer.
  assert.equal(h.reload(2, 'file-9'), true)
  const replaced = h.explain('workspace.slots')
  assert.ok(replaced.error === undefined)
  assert.deepEqual([h.now.refused, replaced.value, replaced.revision], [undefined, 2, 'file-9'])
  row = send(row, to('B', '2'), h.settings().revision)
  assert.deepEqual([isConfirmed(row), h.mayStart(row, 1, 4), h.mayStart(row, 2, 4)], [false, true, false])
  assert.equal(confirmSettings(row, first), row)
  row = confirmSettings(row, answer(row))
  assert.deepEqual([isConfirmed(row), h.mayStart(row, 1, 4), h.mayStart(row, 2, 4)], [true, true, false])
})

test('a refused reload leaves the preference, its source and the required review as they were', () => {
  const h = host()
  h.now.run = override(1, 200)
  const shown = () => (['workspace.slots', 'review.required'] as const).map(key => {
    const { error, value, layer, revision } = { value: undefined, layer: undefined, revision: undefined, ...h.explain(key) }
    return [error, value, layer, revision]
  })
  const before = shown(), revision = h.settings().revision
  assert.deepEqual(before, [[undefined, 1, 'run', 'pref-1'], [undefined, true, 'default', 'v1']])
  assert.equal(h.reload('four', 'file-8'), false)
  assert.deepEqual([shown(), h.settings().revision], [before, revision])
  // A preference still cannot remove the review.
  const { error, key, layer } = h.resolve(2, 'file-7', { ...override(1, 200), values: { review: { required: false } } }) as { error: string, key: string, layer: string }
  assert.deepEqual([error, key, layer], ['lockedKey', 'review.required', 'run'])
  h.now.ms = 200
  assert.deepEqual(shown()[0], [undefined, 2, 'project', 'file-7'])
})

test('after a reconnect the preference shows its source and the review stays required', () => {
  const h = host()
  h.now.run = override(3, 200)
  const before = h.explain('workspace.slots')
  assert.ok(before.error === undefined)
  assert.deepEqual([before.value, before.layer, before.revision], [3, 'run', 'pref-1'])
  h.now.ms = 200
  const after = h.explain('workspace.slots'), required = h.explain('review.required')
  assert.ok(after.error === undefined && required.error === undefined)
  assert.deepEqual([after.value, after.layer, after.revision], [2, 'project', 'file-7'])
  assert.deepEqual([required.value, required.layer], [true, 'default'])
})

test('any other sender or a build that reads the settings differently stays pending', () => {
  const row = send(undefined, to('A'), host().settings().revision), good = answer(row)
  assert.equal(isConfirmed(confirmSettings(row, good)), true)
  for (const part of ['project', 'run', 'worker', 'boot', 'revision']) assert.equal(confirmSettings(row, { ...good, [part]: 'other' }), row, part)
  for (const issue of [0, 2]) assert.equal(confirmSettings(row, { ...good, issue }), row)
  // Asking again for the same settings keeps the answer.
  assert.equal(send(row, to('A'), row.sent.revision), row)
})

test('bounded: every history of six steps confirms only what the worker really runs', () => {
  // Steps: ask for settings x or y, restart, let the worker apply what it was
  // sent last, or deliver any earlier answer again. A worker never goes back to
  // an older issue, and each restart has a new boot name.
  type State = { row: Row, boots: number, runs?: Ack, acks: Ack[] }
  function explore(accept: typeof confirmSettings, limit = 6) {
    let histories = 0, wrong = 0, confirmed = 0
    function step({ row, boots, runs, acks }: State, depth: number) {
      histories++
      if (isConfirmed(row)) {
        confirmed++
        // The reference: this boot is alive and runs exactly these settings.
        if (runs?.boot !== row.boot || runs.revision !== row.sent.revision) wrong++
      }
      if (depth === limit) return
      for (const revision of ['x', 'y']) step({ row: send(row, row, revision), boots, runs, acks }, depth + 1)
      step({ row: send(row, to('A', String(boots + 1)), row.sent.revision), boots: boots + 1, runs: undefined, acks }, depth + 1)
      const applied = answer(row)
      step({ row, boots, runs: applied, acks: [...acks, applied] }, depth + 1)
      for (const ack of acks) step({ row: accept(row, ack), boots, runs, acks }, depth + 1)
    }
    step({ row: send(undefined, to('A'), 'x'), boots: 1, acks: [] }, 0)
    return { histories, wrong, confirmed }
  }
  const result = explore(confirmSettings)
  assert.deepEqual([result.wrong, result.confirmed > 0], [0, true])
  assert.equal(result.histories, 12867)
  // Wrong versions that skip one part are caught by the same histories.
  const without = (part: 'boot' | 'issue' | 'both') => explore((row, ack) => confirmSettings(row, { ...ack,
    ...(part === 'issue' ? { issue: row.sent.issue } : { boot: row.boot }), ...(part === 'both' ? { issue: row.sent.issue } : {}) })).wrong
  for (const part of ['boot', 'issue', 'both'] as const) assert.ok(without(part) > 0, part)
})
