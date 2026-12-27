import assert from 'node:assert/strict'
import test from 'node:test'
import { bindOperation } from '../../aiur-sdk/bind.ts'
import { validateOperation } from '../../shared-contracts/src/declaration.ts'
import { resolvePress, type Binding, type Target } from './binding.ts'

const frame = { key: 2, frame: 'draw-1', generation: 7, actor: 'operator', instance: 'I', project: 'A', revision: 'R4' }
const queue = {
  owner: 'group-queue', operation: 'queue.preview', major: 1, effect: 'read',
  inputSchema: { type: 'string' }, resultSchema: { type: 'string' }, errorCodes: ['denied'],
  examples: [{ input: 'A', result: 'A queue' }],
} as const
const displayed: Binding = { ...frame, owner: queue.owner, operation: queue.operation, major: queue.major, effect: queue.effect }
const current: Target = { ...frame, installed: queue, policy: 'allow' }

test('an installed read shows the selected queue, an incompatible replacement cannot inherit its key', async () => {
  const selection = validateOperation(queue)
  assert.ok(typeof selection === 'object' && 'id' in selection)
  const shown: Binding = { ...displayed, operation: selection.id, major: selection.major }
  const reads: string[] = []
  const read = bindOperation(selection, {
    ...selection, parseIn: String, parseOut: String,
    invoke(project: string, scope: { actor: string, instance: string, expectedRevision: string }) {
      reads.push(project)
      if (scope.actor !== 'operator' || scope.instance !== 'I' || scope.expectedRevision !== 'R4') return 'denied'
      return project + ' queue'
    },
  })
  async function press(target: Target, saved = shown, redraw = shown) {
    const result = resolvePress(saved, redraw, target)
    if (typeof result === 'string' || !('intent' in result)) return result
    return read(result.target, result)
  }
  assert.equal(await press(current), 'A queue')
  const changed = { ...queue, major: 2 }
  assert.equal(validateOperation(changed), 'unsupportedMajor')
  assert.equal(await press({ ...current, installed: changed }), 'stale')
  assert.equal(await press({ ...current, installed: null }), 'unavailable')
  assert.equal(await press({ ...current, policy: 'unavailable' }), 'unavailable')
  assert.equal(resolvePress(shown, null, current), 'stale')
  const repainted = { ...shown, frame: 'draw-2' }
  assert.equal(await press({ ...current, frame: repainted.frame }, shown, repainted), 'stale')
  assert.deepEqual(reads, ['A'])
  assert.equal(await press({ ...current, frame: repainted.frame }, repainted, repainted), 'A queue')
  const redraw = { ...shown, frame: 'draw-3', project: 'B' }
  const restored = { ...current, ...redraw }
  assert.equal(await press(restored, shown, redraw), 'stale')
  assert.deepEqual(reads, ['A', 'A'])
  assert.equal(await press(restored, redraw, redraw), 'B queue')
  assert.deepEqual(reads, ['A', 'A', 'B'])
})

test('missing frames, changed connection generation and a late press after switching projects are stale', () => {
  assert.equal(resolvePress(displayed, undefined, current), 'stale')
  assert.equal(resolvePress(displayed, displayed, { ...current, generation: 8 }), 'stale')
  assert.equal(resolvePress(displayed, displayed, { ...current, project: 'B' }), 'stale')
  assert.equal(resolvePress(displayed, displayed, { ...current, revision: 'R5' }), 'stale')
})

test('the saved press must match the display and the owner independently across every changed field', () => {
  const saved = { ...displayed, revision: '9007199254740992' }
  const changed: Binding = {
    key: 3, frame: 'draw-2', generation: 8, actor: 'other', instance: 'II', project: 'B',
    revision: '9007199254740993', owner: 'other-queue', operation: 'queue.pause', major: 2, effect: 'change',
  }
  const fields = Object.keys(changed) as (keyof Binding)[]
  const target: Target = { ...saved, installed: saved, policy: 'allow', reliable: true }
  for (let mask = 1; mask < 2 ** fields.length; mask++) {
    const candidate = { ...saved }
    fields.forEach((field, bit) => {
      if (mask & 2 ** bit) Object.assign(candidate, { [field]: changed[field] })
    })
    assert.equal(resolvePress(saved, candidate, target), 'stale')
    assert.equal(resolvePress(saved, saved, { ...target, ...candidate, installed: candidate }), 'stale')
  }
  assert.deepEqual(resolvePress(saved, saved, target), {
    intent: 'queue.preview', target: 'A', expectedRevision: '9007199254740992',
    actor: 'operator', instance: 'I', owner: 'group-queue', major: 1, effect: 'read',
  })
})

test('only a reliable mutable key with current per-operation permission can return an intent', () => {
  for (const effect of ['change', 'execute', 'delegate'] as const) {
    const saved = { ...displayed, operation: 'queue.pause', effect }
    const target = { ...frame, installed: saved, policy: 'allow' } as const
    assert.equal(resolvePress(saved, saved, target), 'unavailable')
    assert.equal(resolvePress(saved, saved, { ...target, reliable: false }), 'unavailable')
    assert.equal(resolvePress(saved, saved, { ...target, reliable: true, policy: 'unavailable' }), 'unavailable')
    assert.deepEqual(resolvePress(saved, saved, { ...target, reliable: true }), {
      intent: 'queue.pause', target: 'A', expectedRevision: 'R4',
      actor: 'operator', instance: 'I', owner: 'group-queue', major: 1, effect,
    })
  }
})

test('confirmation shows only a trusted, revision-bound link and never grants permission', () => {
  const saved: Binding = { ...displayed, operation: 'queue.pause', effect: 'change' }
  const review = { revision: 'R4', href: '/requests/pause' }
  const target = { ...frame, installed: saved, policy: 'review', reliable: true, review } as const
  assert.deepEqual(resolvePress(saved, saved, target), { reviewRequired: review.href })
  const href = 'https://desk.example/requests/pause'
  assert.deepEqual(resolvePress(saved, saved, { ...target, review: { ...review, href } }), { reviewRequired: href })
  assert.equal(resolvePress(saved, saved, { ...target, revision: 'R5' }), 'stale')
  assert.equal(resolvePress(saved, saved, { ...target, review: { ...review, revision: 'R5' } }), 'stale')
  for (const href of ['', 'javascript:void(0)', '//other', '/\\other', '/a\nb', 'https://user@other', 'https://?']) {
    assert.equal(resolvePress(saved, saved, { ...target, review: { ...review, href } }), 'unavailable', href)
  }
})

test('invalid fields cannot agree their way into an intent', () => {
  for (const patch of [
    { key: -1 }, { key: Number.NaN }, { generation: 0 }, { frame: '' }, { revision: ' ' },
    { actor: '\0' }, { project: '' }, { instance: '' }, { generation: 2 ** 53 },
    { owner: ' ' }, { operation: '' }, { major: 0 }, { major: 1.5 },
  ]) {
    const bad = { ...displayed, ...patch }
    const result = resolvePress(bad, bad, { ...current, ...bad, installed: bad })
    assert.ok(result === 'stale' || result === 'unavailable')
  }
})
