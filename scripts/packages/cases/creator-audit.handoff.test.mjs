import assert from 'node:assert/strict'
import test from 'node:test'
import { deserialize, serialize } from 'node:v8'
import { auditChecks, runCheck } from '@aiur/group-triggers/audit'
import { windowStart } from '@aiur/group-triggers/plan'
import { followStream } from '@aiur/incident-alerts/coverage'
import { commitNotice } from '@aiur/incident-alerts/notices'
import { readOpen } from '@aiur/incident-alerts/open'

const HOUR = 3_600_000, DAY = 24 * HOUR, monday = Date.UTC(2026, 11, 21), project = 'orchard', check = 'daily review'
const stream = { project, origin: 'triggers', topic: check }

test('a second host tells Incident Alerts once about each lost or changed daily check after the coordinating session ended', async () => {
  // Only these bytes survive a host. Time, logins, sources and the paging service are local fixtures.
  let journal = serialize({ checks: new Map([[check, { period: 'daily', firstUtcMs: monday, withinMs: 6 * HOUR, sources: ['requests', 'holds'], runs: [], looks: new Map(), clockMs: 0 }]]) })
  let alerts = serialize({ episodes: new Map(), seen: new Map(), notices: new Map(), deployments: new Map(), heard: new Map(), refused: new Map(), checkpoints: new Map() })
  let ms = monday, items = [{ id: 'Tim waits', digest: 'secret-1', by: 'Mia' }], serial = 0, loseReply = ''
  const logins = { executor: { access: 'write' }, timer: { access: 'write' }, 'watch-1': { access: 'read', independent: true }, 'watch-2': { access: 'read', independent: true } }
  const sent = [], calls = [], receipts = new Map(), at = (day, hour = 1) => { ms = monday + day * DAY + hour * HOUR }
  /** The right is read before the bytes. */
  const checks = login => ({ transact(asked, decide) {
    const { access, independent = false } = asked === project && logins[login] || { access: 'denied' }, now = { ms, access, caller: login, grant: '1', independent }
    if (access === 'denied') return decide({ checks: new Map() }, now)
    const state = deserialize(journal), answer = decide(state, now)
    journal = serialize(state)
    return answer
  } })
  const allowed = login => ['read', 'write'].includes(logins[login]?.access)
  /** The alerts of the project. Each step reads the right before the bytes. */
  const owner = login => ({ transact(decide) {
    if (!allowed(login)) throw Error('denied')
    const state = deserialize(alerts), answer = decide(state, asked => asked === project && allowed(login))
    alerts = serialize(state)
    return answer
  } })
  /** One saved notice. The first step needs the right. Later the host settles only the claim on this notice, also if the right ended, else nobody could send it again. */
  function claim(login, noticeKey) {
    let entered = false
    return { transact(decide) {
      if (!entered && !allowed(login)) throw Error('denied')
      entered = true
      const state = deserialize(alerts), answer = decide({ notices: new Map([...state.notices].filter(([key]) => key === noticeKey)) }, undefined)
      alerts = serialize(state)
      afterStep()
      return answer
    } }
  }
  let afterStep = () => {}
  /** The present right counts at each step, and again inside the send and the lookup. */
  const delivery = login => ({
    allowed: notice => notice.project === project && allowed(login),
    async send(notice) {
      if (!allowed(login)) throw Error('denied')
      calls.push(login + ' send')
      sent.push(notice)
      receipts.set(notice.noticeKey, 'page-' + sent.length)
      if (loseReply === notice.code) { loseReply = ''; delete logins[login]; throw Error('reply lost') }
      return { noticeKey: notice.noticeKey, receipt: receipts.get(notice.noticeKey) }
    },
    async lookup({ noticeKey }) {
      if (!allowed(login)) throw Error('denied')
      calls.push(login + ' lookup')
      return receipts.has(noticeKey) ? { noticeKey, receipt: receipts.get(noticeKey) } : null
    },
  })
  const read = async () => ['requests', 'holds'].map(name => ({ project, name, readMs: ms, items: name === 'holds' ? items : [] }))
  const run = async (login, reader = read) => { const answer = await runCheck({ project, check, windowUtcMs: windowStart('daily', ms), run: 'run-' + ++serial }, checks(login), reader); return answer.receipt?.result ?? answer.kind }

  /** Each window after its deadline is one position of a stream. Incident Alerts keeps its place and every notice. */
  async function watch(login) {
    const rows = new Map()
    const windows = { read({ after, limit }) {
      const page = auditChecks({ project, check, after: after?.sequence ?? 0, limit }, checks(login))
      if (page.kind !== 'audit') throw Error(page.kind)
      for (const row of page.windows) rows.set(row.key, row)
      return { streamGeneration: 'first', through: (after?.sequence ?? 0) + page.windows.length, events: page.windows.map(({ key }) => ({ eventId: key, ref: key })) }
    } }
    function incident(ref) {
      const { result, runs, windowUtcMs } = rows.get(ref), last = runs.at(-1), changed = result === 'changed' && last.found > 0
      if (!changed && !['missed', 'failed', 'incomplete'].includes(result)) return null
      // Every changed list is its own incident. Lost checks of one kind join the open one.
      return { kind: 'failure', resource: changed ? check + ' ' + last.evidence : check, code: changed ? 'findings-changed' : 'check-' + result, run: new Date(windowUtcMs).toISOString(),
        owner: 'operator', nextAction: changed ? 'Read the findings' : 'Run the check and look for what it missed', evidenceRef: ref }
    }
    if (!allowed(login)) return 'denied'
    // First save every notice, then send each one that is not confirmed.
    const { stopped } = await followStream(stream, windows, incident, owner(login))
    if (!allowed(login)) return 'denied'
    const waiting = owner(login).transact(({ notices }) => [...notices].filter(([, { status }]) => status !== 'confirmed').map(([key]) => key))
    for (const noticeKey of waiting) {
      if (!allowed(login)) return 'denied'
      await commitNotice({ noticeKey }, claim(login, noticeKey), delivery(login))
    }
    // The right can end during the last notice, too.
    return allowed(login) ? stopped : 'denied'
  }
  const told = () => sent.map(({ code }) => code)
  const open = () => readOpen({ projects: [project], after: null, limit: 50 }, { read: select => select(deserialize(alerts)), allowed: asked => asked === project }).rows.map(({ code, affectedRuns }) => [code, affectedRuns])

  at(0)
  assert.equal(await run('executor'), 'changed')
  // The coordinating session ends. Tuesday has no run, and the reply of its page is lost with the first watcher.
  delete logins.executor
  assert.equal(await run('executor'), 'denied')
  at(1, 7)
  loseReply = 'check-missed'
  // The right ends with the lost reply of the last notice, so the answer is not "end".
  assert.equal(await watch('watch-1'), 'denied')
  assert.deepEqual([told(), [...deserialize(alerts).notices.values()].map(({ status }) => status)], [['findings-changed', 'check-missed'], ['confirmed', 'pending']])
  // A removed login and one that is listed as denied get nothing. They read no alert, and they look for no receipt if the right ends after the claim.
  const ends = [() => { delete logins['watch-1'] }, () => { logins['watch-1'] = { access: 'denied', independent: true } }]
  const endAfterClaim = end => { let steps = 0; afterStep = () => { if (++steps === 2) end() } }
  for (const end of ends) {
    end()
    const before = [alerts, calls.length]
    assert.deepEqual([await watch('watch-1'), alerts, calls.length], ['denied', ...before])
    logins['watch-1'] = { access: 'read', independent: true }
    endAfterClaim(end)
    assert.deepEqual([await watch('watch-1'), calls.length, [...deserialize(alerts).notices.values()].at(-1).status], ['denied', before[1], 'pending'])
    afterStep = () => {}
  }
  // Another host finds the same receipt and sends nothing again.
  assert.equal(await watch('watch-2'), 'end')
  assert.deepEqual([sent.length, [...deserialize(alerts).notices.values()].map(({ receipt }) => receipt)], [2, ['page-1', 'page-2']])

  // Wednesday is unchanged. On Thursday a source is missing, on Friday the read fails, and on Saturday there is something new.
  at(2)
  assert.equal(await run('timer'), 'unchanged')
  at(3)
  assert.equal(await run('timer', async () => (await read()).slice(1)), 'incomplete')
  at(4)
  assert.equal(await run('timer', async () => { throw Error('Tim is private') }), 'failed')
  at(5)
  items = [...items, { id: 'Lee waits', digest: 'secret-2', by: 'Mia' }]
  assert.equal(await run('timer'), 'changed')
  at(5, 7)
  // The first host loses its right after it claimed a notice and before the send. It sends nothing, and the notice waits.
  for (const end of ends) {
    logins['watch-1'] = { access: 'read', independent: true }
    endAfterClaim(end)
    assert.deepEqual([await watch('watch-1'), sent.length, [...deserialize(alerts).notices.values()].map(({ status }) => status)], ['denied', 2, ['confirmed', 'confirmed', 'saved', 'saved', 'saved']])
    afterStep = () => {}
  }
  // Two other hosts resume at the same time, and one of them again.
  logins['watch-3'] = { access: 'read', independent: true }
  assert.deepEqual(await Promise.all([watch('watch-3'), watch('watch-2')]), ['end', 'end'])
  assert.equal(await watch('watch-2'), 'end')
  const wanted = ['findings-changed', 'check-missed', 'check-incomplete', 'check-failed', 'findings-changed']
  assert.deepEqual([told(), calls.filter(call => call.startsWith('watch-1'))], [wanted, ['watch-1 send', 'watch-1 send']])
  // Sunday is missed, too. It joins the open incident, and the first missed day is still in the list.
  at(6, 7)
  assert.equal(await watch('watch-3'), 'end')
  assert.deepEqual([told(), open()], [wanted, [['findings-changed', 1], ['check-missed', 2], ['check-incomplete', 1], ['check-failed', 1], ['findings-changed', 1]]])
  // One single notice waits, and the right ends after its claim. The host answers "denied", and the next one sends it once.
  at(7)
  items = [...items, { id: 'Ann waits', digest: 'secret-3', by: 'Mia' }]
  assert.equal(await run('timer'), 'changed')
  at(7, 7)
  endAfterClaim(() => { delete logins['watch-3'] })
  assert.deepEqual([await watch('watch-3'), sent.length, [...deserialize(alerts).notices.values()].at(-1).status], ['denied', 5, 'saved'])
  afterStep = () => {}
  wanted.push('findings-changed')
  assert.deepEqual([await watch('watch-2'), await watch('watch-2'), told(), [...deserialize(alerts).notices.values()].at(-1).status], ['end', 'end', wanted, 'confirmed'])
  const audit = auditChecks({ project, check }, checks('watch-2'))
  assert.deepEqual(audit.windows.map(({ result }) => result), ['changed', 'missed', 'unchanged', 'incomplete', 'failed', 'changed', 'missed', 'changed'])
  assert.doesNotMatch(Buffer.concat([journal, alerts]).toString('latin1') + JSON.stringify([sent, audit]), /Tim|Lee|Ann|Mia|secret/)

  // Without a right nobody reads the journal or the alerts. Both are broken here, so a read would throw another error.
  const kept = [journal, alerts]
  journal = alerts = Buffer.from('broken')
  assert.equal(await watch('watch-1'), 'denied')
  assert.deepEqual([auditChecks({ project, check }, checks('watch-1')), await run('watch-1')], [{ kind: 'denied' }, 'denied'])
  assert.throws(() => auditChecks({ project, check }, checks('watch-2')))
  ;[journal, alerts] = kept
  assert.deepEqual(told(), wanted)
})
