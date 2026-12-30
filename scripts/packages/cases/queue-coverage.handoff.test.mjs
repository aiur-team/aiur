import assert from 'node:assert/strict'
import test from 'node:test'
import { deserialize, serialize } from 'node:v8'
import { readQueueGroups } from '@aiur/group-queue/queue'
import { readWorkCoverage } from '@aiur/group-queue/coverage'
import { auditChecks, runCheck } from '@aiur/group-triggers/audit'

test('a restarted daily check preserves Queue findings through lost pages and only clears after a complete read', async () => {
  const hour = 3_600_000, day = 24 * hour, firstUtcMs = 4 * day
  const project = 'orchard', queue = 'main', check = 'daily coverage', sources = ['queue coverage']
  const promise = { period: 'daily', firstUtcMs, withinMs: 6 * hour, sources, runs: [], looks: new Map(), clockMs: 0 }
  let bytes = serialize({ checks: new Map([[check, promise]]) })
  let ms = firstUtcMs, login = 'first timer', lost = true, reads = 0
  const store = { transact(asked, decide) {
    assert.equal(asked, project)
    const state = deserialize(bytes)
    const result = decide(state, { ms, access: 'write', caller: login, grant: login, independent: false })
    bytes = serialize(state)
    if (lost && result.kind === 'saved') { lost = false; throw Error('lost reply') }
    return result
  } }

  // The host owns these facts. Queue has a separate binding for each key at its current revision.
  const head = { queue, order: ['apple', 'private', 'pear'], revision: 'initial', holds: ['pear'],
    projects: { apple: project, pear: project, plum: project, private: 'other' },
    weights: { orchard: 1, other: 1 }, weeklyBps: {}, accounts: [] }
  const generations = { apple: 'first', pear: 'first', plum: 'first' }
  const current = work => ({ work, generation: 'first', membership: 'original' })
  const apple = { ...current('apple'), state: 'eligible', eligibleSinceMs: 0, progressMs: null }
  const plum = { ...current('plum'), state: 'blocked', reason: 'private dependency', reviewAtMs: null }
  const pear = { ...current('pear'), state: 'held', reason: 'private review', reviewAtMs: firstUtcMs + 7 * day }
  const items = [apple, plum, pear]
  let complete = true, allowed = true, workRevision = 'opened'
  async function scan(index, run = 'first') {
    const windowUtcMs = firstUtcMs + index * day
    ms = windowUtcMs + hour
    return runCheck({ project, check, windowUtcMs, run }, store, async names => {
      assert.deepEqual(names, sources)
      reads++
      const page = () => ({ queue, project, revision: head.revision, workRevision, grant: login, readMs: ms })
      const report = readWorkCoverage({ queue, project, fromMs: ms }, {
        current: () => allowed ? { ...page(), nowMs: ms, expiresAtMs: windowUtcMs + day } : null,
        order() {
          const groups = readQueueGroups({ project, queue, expected: head.revision },
            { allowed: key => allowed && key === queue, read: () => head })
          if (typeof groups === 'string') return null
          const holds = head.holds.filter(key => head.projects[key] === project)
          const bindings = [...new Set([...groups.order, ...holds])].map(work => ({ work, generation: generations[work] }))
          return { ...page(), ...groups, complete, holds, bindings }
        },
        tracked: () => ({ ...page(), complete: true, items }),
      })
      if (report.kind === 'denied') return []
      return [report.reading]
    })
  }

  await assert.rejects(scan(0), /lost reply/)
  login = 'replacement timer'
  const retry = await scan(0)
  assert.equal(retry.kind, 'already saved')
  assert.equal(reads, 1)
  assert.deepEqual([retry.receipt.result, retry.receipt.found], ['changed', 2])
  head.order.reverse()
  head.revision = 'reordered'
  items.reverse()
  workRevision = 'comment'
  assert.equal((await scan(1)).receipt.result, 'unchanged')
  complete = false
  assert.deepEqual((await scan(2)).receipt.gap, sources)
  complete = true
  assert.equal((await scan(2)).receipt.result, 'incomplete')
  allowed = false
  assert.equal((await scan(2, 'no access')).receipt.result, 'incomplete')
  allowed = true
  login = 'new grant'
  workRevision = 'reopened'
  pear.generation = 'second'
  assert.equal((await scan(2, 'old queue binding')).receipt.result, 'incomplete')
  generations.pear = 'second'
  head.revision = 'reconciled'
  assert.equal((await scan(2, 'complete retry')).receipt.result, 'unchanged')

  head.order.push('plum')
  head.revision = 'restored'
  plum.membership = 'added'
  apple.progressMs = firstUtcMs + 3 * day
  workRevision = 'advanced'
  const clear = await scan(3)
  assert.deepEqual([clear.receipt.result, clear.receipt.found], ['changed', 0])
  assert.equal((await scan(4)).receipt.result, 'unchanged')
  ms += 6 * hour
  const audit = auditChecks({ project, check }, store)
  assert.equal(audit.kind, 'audit')
  const runs = audit.windows.flatMap(window => window.runs)
  assert.deepEqual(runs.filter(row => row.result === 'changed' && row.found), [retry.receipt])
  assert.doesNotMatch(JSON.stringify(runs), /apple|pear|plum|private/)
})
