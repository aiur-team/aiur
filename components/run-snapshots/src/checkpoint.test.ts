import assert from 'node:assert/strict'
import test from 'node:test'
import { snapshot, type RunEvent } from './snapshot.ts'
import { resumeProjection, type Checkpoint, type ProjectionQuery, type RunSource } from './checkpoint.ts'

const x = { project: 'game', run: '42', attempt: 'X' }
const ask: ProjectionQuery = {
  ...x, schema: 'v2', accessGeneration: 'grant-1', through: 8, asOfMs: 100, maxAgeMs: 100,
}
function row(position: number, seq: number, kind: string, change: Partial<RunEvent> = {}): RunEvent {
  return { scope: x, source: 'runner', epoch: 'e1', position, seq, revision: 1, kind, occurredMs: position * 10, ...change }
}
const journal: RunSource = {
  scope: x, accessGeneration: 'grant-1', position: 8, validatedMs: 90,
  events: [
    row(1, 1, 'start'), row(2, 1, 'start', { scope: { ...x, attempt: 'Y' } }),
    row(3, 2, 'progress', { percent: 60, step: 'build' }), row(5, 3, 'wait', { reason: 'review' }),
    row(6, 2, 'progress', { percent: 40, step: 'build', revision: 2 }), row(7, 4, 'resume'),
  ],
  ends: [{ scope: x, source: 'runner', epoch: 'e1', position: 8, throughSeq: 4 }],
  terminal: { scope: x, position: 8, exit: 0 },
}

async function read(query = ask, source: RunSource | null = journal, saved: Checkpoint | null = null) {
  const result = await resumeProjection(query, source, saved)
  assert.ok(typeof result === 'object', String(result))
  return result
}

test('The caller cannot read position 8 through 6, online or after disconnecting', async () => {
  const { checkpoint } = await read()
  const earlier = { ...ask, through: 6 }
  const replayed = await read(earlier, journal, checkpoint)
  assert.deepEqual([replayed.from, replayed.view.phase, replayed.view.exit], ['replay', 'waiting', null])
  assert.equal(await resumeProjection(earlier, null, checkpoint), 'unavailable')
})

test('A saved position 5 stays dated and partial until the missing tail can be read', async () => {
  const { checkpoint } = await read({ ...ask, through: 5 })
  const { from, view } = await read(ask, null, checkpoint)
  assert.deepEqual([from, view.position, view.phase, view.exit, view.coverage, view.freshness],
    ['dated', 5, 'waiting', null, 'partial', 'stale'])
  assert.deepEqual([view.progress?.percent, view.progress?.freshness], [60, 'stale'])
  assert.ok(view.reasons.some(reason => reason.includes('5') && reason.includes('8')))
  const restored = await read(ask, journal, checkpoint)
  assert.equal(restored.from, 'checkpoint')
  assert.deepEqual(restored.view, snapshot({ ...journal, ...ask }))
  assert.deepEqual([restored.view.progress?.percent, restored.view.exit, restored.view.coverage], [40, 0, 'complete'])
})

test('STAB-22 · a late callback for ticket 42 must not leak across projects, runs or attempts', async () => {
  const { checkpoint } = await read({ ...ask, through: 5 })
  assert.deepEqual(checkpoint.events.map(event => event.position), [1, 3, 5])
  assert.equal(checkpoint.terminal, null)
  assert.deepEqual(checkpoint.ends, [])
  for (const other of [{ project: 'app' }, { run: '43' }, { attempt: 'Y' }]) {
    const switched = { ...ask, ...other }
    assert.equal(await resumeProjection(switched, null, checkpoint), 'unavailable')
    assert.equal(await resumeProjection(switched, journal, checkpoint), 'wrong-scope')
    const next: RunSource = { ...journal, scope: { ...x, ...other }, events: [], ends: [], terminal: null }
    const { view, from } = await read(switched, next, checkpoint)
    assert.deepEqual([from, view.phase, view.exit, view.coverage], ['replay', null, null, 'unavailable'])
  }
  assert.equal(await resumeProjection({ ...ask, project: '' }, null, checkpoint), 'wrong-scope')
})

test('A new schema or permission generation requires an authorized replay, even at the same position', async () => {
  const { checkpoint } = await read()
  for (const query of [{ ...ask, schema: 'v3' }, { ...ask, accessGeneration: 'grant-2' }]) {
    assert.equal(await resumeProjection(query, null, checkpoint), 'unavailable')
    const source = { ...journal, accessGeneration: query.accessGeneration }
    const rebuilt = await read(query, source, checkpoint)
    assert.deepEqual(rebuilt.view, snapshot({ ...source, ...query }))
    assert.deepEqual([rebuilt.from, rebuilt.checkpoint.schema, rebuilt.checkpoint.accessGeneration],
      ['replay', query.schema, query.accessGeneration])
  }
  assert.equal(await resumeProjection({ ...ask, accessGeneration: 'grant-2' }, journal, checkpoint), 'unavailable')
})

test('An altered checkpoint cannot supply an old phase, exit, validation time or access', async () => {
  const { checkpoint } = await read()
  const damaged = [
    { prefixDigest: 'other' }, { position: 7 }, { validatedMs: 50 },
    { events: checkpoint.events.slice(1) }, { ends: [] }, { terminal: { ...journal.terminal!, exit: 1 } },
  ]
  for (const damage of damaged) {
    const saved = { ...checkpoint, ...damage }
    assert.equal(await resumeProjection(ask, null, saved), 'unavailable')
    const rebuilt = await read(ask, journal, saved)
    assert.equal(rebuilt.from, 'replay')
    assert.deepEqual(rebuilt.view, snapshot({ ...journal, ...ask }))
  }
  const grant = { accessGeneration: 'grant-2' }
  assert.equal(await resumeProjection({ ...ask, ...grant }, null, { ...checkpoint, ...grant }), 'unavailable')
})

test('Changed source bytes force a replay, including superseded events and corrected end marks', async () => {
  const { checkpoint } = await read()
  const events = journal.events.map(row => row.position === 3 ? { ...row, percent: 70 } : row)
  const ends = journal.ends!.map(end => ({ ...end, throughSeq: 7 }))
  const terminal = { ...journal.terminal!, exit: 1 }
  for (const change of [{ events }, { ends }, { terminal }]) {
    const source = { ...journal, ...change }
    const rebuilt = await read(ask, source, checkpoint)
    assert.equal(rebuilt.from, 'replay')
    assert.deepEqual(rebuilt.view, snapshot({ ...source, ...ask }))
    assert.notEqual(rebuilt.checkpoint.prefixDigest, checkpoint.prefixDigest)
  }
  const cut = { ...ask, through: 3 }
  const early = await read(cut)
  const changed = await read(cut, { ...journal, events }, early.checkpoint)
  assert.deepEqual([early.view.progress?.percent, changed.view.progress?.percent], [60, 70])
})

test('Offline evidence keeps its validation date and stays partial even if the saved stream was complete', async () => {
  const { checkpoint } = await read()
  const restored = await read({ ...ask, asOfMs: 105 }, null, checkpoint)
  const { view } = restored
  assert.deepEqual([view.position, view.coverage, view.exit, view.verified], [8, 'partial', 0, null])
  assert.deepEqual([view.ageMs, view.freshness, view.progress?.ageMs, view.progress?.freshness],
    [35, 'stale', 45, 'stale'])
  assert.deepEqual(restored.checkpoint, checkpoint)
  assert.equal(restored.checkpoint.validatedMs, 90)
  assert.equal(restored.checkpoint.accessGeneration, 'grant-1')
  const next = await read({ ...ask, maxAgeMs: 35 }, { ...journal, validatedMs: 99 }, checkpoint)
  assert.deepEqual([next.from, next.view.freshness, next.view.progress?.freshness, next.checkpoint.validatedMs],
    ['checkpoint', 'fresh', 'stale', 99])
})

test('Rolling the clock back before validation invalidates both ages despite older event times', async () => {
  const { checkpoint } = await read()
  const back = { ...ask, asOfMs: 80 }
  for (const source of [null, journal, { ...journal, validatedMs: 75 }]) {
    const { view } = await read(back, source, checkpoint)
    assert.deepEqual([view.ageMs, view.freshness, view.progress?.ageMs, view.progress?.freshness],
      [null, 'unknown', null, 'unknown'])
    assert.equal(view.exit, 0)
  }
})

test('No missing, uncommitted or invalid position advances the reader', async () => {
  assert.equal(await resumeProjection(ask, null), 'unavailable')
  assert.equal(await resumeProjection({ ...ask, through: 9 }, journal), 'bad-position')
  for (const position of [-1, 1.5, NaN, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(await resumeProjection({ ...ask, through: position }, journal), 'bad-position')
    assert.equal(await resumeProjection(ask, { ...journal, position }), 'bad-position')
    const terminal = { ...journal.terminal!, position }
    assert.equal(await resumeProjection(ask, { ...journal, terminal }), 'bad-position')
  }
})

test('A caller changing the journal while a digest is pending cannot alter that read', async () => {
  const source = structuredClone(journal)
  const pending = read(ask, source)
  source.terminal!.exit = 1
  source.events[0].scope.attempt = 'Y'
  const result = await pending
  assert.deepEqual(result.view, snapshot({ ...journal, ...ask }))
  assert.equal(result.checkpoint.scope.attempt, 'X')
  assert.equal(result.checkpoint.terminal?.exit, 0)
})

test('Every saved cut and reconnect position of the corrected journal agrees with the original reader', async () => {
  let compared = 0
  for (let position = 0; position <= 8; position++) {
    const { checkpoint } = await read({ ...ask, through: position })
    for (let through = 0; through <= 8; through++) {
      const query = { ...ask, through }
      const next = await read(query, journal, checkpoint)
      assert.equal(next.from, position <= through ? 'checkpoint' : 'replay')
      assert.deepEqual(next.view, snapshot({ ...journal, ...query }))
      const offline = await resumeProjection(query, null, checkpoint)
      if (position > through) assert.equal(offline, 'unavailable')
      else {
        assert.ok(typeof offline === 'object')
        assert.equal(offline.view.position, position)
        assert.notEqual(offline.view.freshness, 'fresh')
        assert.equal(offline.view.exit, position === 8 ? 0 : null)
      }
      compared++
    }
  }
  assert.equal(compared, 81)
})

test('Invalid percentages cannot alias null estimates in a saved prefix', async () => {
  const before = { ...journal, events: [row(2, 1, 'progress', { step: 'test', percent: null })] }
  const { checkpoint } = await read(ask, before)
  const after = { ...journal, events: [row(2, 1, 'progress', { step: 'test', percent: NaN })] }
  const reset = await read(ask, after, checkpoint)
  assert.equal(reset.from, 'replay')
  assert.deepEqual(reset.view, snapshot({ ...ask, ...after }))
  assert.equal(reset.view.progress, null)
})

test('Interleaved pages keep the same gaps and reason order after reconnecting', async () => {
  const events = [row(7, 2, 'start', { source: 'host' }), row(1, 1, 'start')]
  const source = { ...journal, events }
  const { checkpoint } = await read({ ...ask, through: 4 }, source)
  const resumed = await read(ask, source, checkpoint)
  assert.deepEqual(resumed.view, snapshot({ ...ask, ...source }))
})
