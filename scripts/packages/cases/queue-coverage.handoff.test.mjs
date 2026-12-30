import assert from 'node:assert/strict'
import test from 'node:test'
import { deserialize, serialize } from 'node:v8'
import { readQueueGroups } from '@aiur/group-queue/queue'
import { coverageCheck } from '@aiur/group-queue/coverage'
import { auditChecks, runCheck } from '@aiur/group-triggers/audit'

test('a restarted daily check preserves Queue findings through lost pages and only clears after a complete read', async () => {
  await checkIdentity()
  const hour = 3_600_000, day = 24 * hour, firstUtcMs = 4 * day
  const project = 'orchard', queue = 'main', sources = ['queue coverage']
  const bound = coverageCheck({ project, queue }, 'daily coverage'), { check } = bound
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
      const report = bound.read(ms, {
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

async function checkIdentity() {
  const project = 'orchard', registration = 'daily', day = 86_400_000
  const firstUtcMs = 10 * day, withinMs = day / 2, sources = ['queue coverage']
  const question = (queue, idleMs) => coverageCheck({ project, queue, idleMs }, registration)
  const main = question('main'), other = question('other'), slower = question('main', 20 * day)
  const create = () => ({ period: 'daily', firstUtcMs, withinMs, sources, runs: [], looks: new Map(), clockMs: 0 })
  let bytes = serialize({ checks: new Map([main, other, slower].map(q => [q.check, create()])) })
  let ms = firstUtcMs, reads = 0, lose = true, allowed = true, revokeDuringRead = false
  let grant = 1
  const permit = value => { allowed = value; grant++ }
  const store = (scope, watching = false) => ({ transact(asked, decide) {
    const valid = (allowed || scope.check === other.check) && asked === scope.project && asked === project
    if (!valid) return decide({ checks: new Map() }, { access: 'denied' })
    const journal = deserialize(bytes)
    const checks = new Map([[scope.check, journal.checks.get(scope.check)]])
    const now = watching ? { caller: 'observer', access: 'read' } : { caller: 'timer', access: 'write' }
    const result = decide({ checks }, { ...now, ms, grant: String(grant), independent: watching })
    bytes = serialize(journal)
    if (lose && result.kind === 'saved') { lose = false; throw Error('lost reply') }
    return result
  } })
  async function run(scope, index = 0, registered = scope) {
    const windowUtcMs = firstUtcMs + index * day
    ms = windowUtcMs + day / 4
    const request = { project: registered.project, check: registered.check, windowUtcMs, run: 'wake' }
    return runCheck(request, store(registered), async () => {
      reads++
      const empty = scope === other && index === 1
      const page = { queue: scope.queue, project, grant: String(grant), readMs: ms, complete: true,
        revision: empty ? 'empty order' : 'order', workRevision: empty ? 'empty items' : 'items' }
      const binding = { work: 'private key', generation: 'first' }
      const item = { ...binding, membership: 'original', state: 'eligible',
        eligibleSinceMs: scope.queue === 'main' ? 0 : firstUtcMs, progressMs: null }
      const result = scope.read(ms, {
        current: () => ({ ...page, nowMs: ms, expiresAtMs: ms + day }),
        order: () => ({ ...page, order: empty ? [] : [item.work], holds: [], bindings: empty ? [] : [binding] }),
        tracked: () => ({ ...page, items: empty ? [] : [item] }),
      })
      if (revokeDuringRead) permit(false)
      if (revokeDuringRead === 'restore') permit(true)
      return [result.reading]
    })
  }
  await assert.rejects(run(main), /lost reply/)
  // A caller reusing the original name for a second queue sees the wrong receipt without reading any page.
  const mistaken = await run(other, 0, main)
  assert.equal(mistaken.kind, 'already saved')
  assert.equal(mistaken.receipt.found, 1)
  assert.equal(reads, 1)
  const differentQueue = await run(other)
  assert.equal(differentQueue.kind, 'saved')
  assert.equal(differentQueue.receipt.found, 0)
  assert.equal((await run(slower)).receipt.found, 0)
  permit(false)
  assert.equal((await run(main)).kind, 'denied')
  assert.equal((await run(other)).receipt.found, 0)
  permit(true)
  const retry = await run(question('main', 2 * day))
  assert.equal(retry.kind, 'already saved')
  assert.equal(retry.receipt.found, 1)
  assert.equal(reads, 3)
  const attempts = () => deserialize(bytes).checks.get(main.check).runs.length
  for (const mode of ['revoke', 'restore']) {
    revokeDuringRead = mode
    assert.equal((await run(main, 1)).kind, 'denied')
    assert.equal(attempts(), 1)
    if (!allowed) permit(true)
  }
  revokeDuringRead = false
  const empty = await run(other, 1)
  assert.deepEqual([empty.kind, empty.receipt.result, empty.receipt.found], ['saved', 'unchanged', 0])
  const recovered = await run(main, 1)
  assert.deepEqual([recovered.kind, recovered.receipt.result], ['saved', 'unchanged'])
  ms = firstUtcMs + 3 * day
  const history = auditChecks({ project, check: main.check }, store(main, true))
  assert.equal(history.kind, 'audit')
  assert.deepEqual(history.windows.map(w => w.result), ['changed', 'unchanged', 'missed'])
  assert.equal(history.windows[1].runs.length, 1)
  assert.doesNotMatch(JSON.stringify(history), /private key|main|other/)
}
