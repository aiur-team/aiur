import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { takeCase } from '@aiur/attention-inbox/assignment'
import { inbox } from '@aiur/attention-inbox/inbox'
import { deliver } from '@aiur/message-delivery/receipts'
import { request } from '@aiur/request-service/open'
import { request as answers } from '@aiur/request-service/respond'
import { applyStanding, listChecks, listWaits } from '@aiur/request-service/waits'

// Simulated project transaction, authenticated clients, current instructions and messaging endpoint.
const project = 'studio', user = 'creator', executor = 'coordinator'
const signer = { kind: 'executor', id: executor, delegated: true }

function studio() {
  const requests = { history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [] }
  const followUps = new Map()
  const grant = { respond: true, delegated: true }
  function ask(object, kind, route = 'reachable', person = user, review, revision = 1) {
    const opened = request.open({ project, transact: (_, run) => run(requests, 'author', 1) }, {
      request_id: object, revision, key: object + revision, question: 'Private context', evidenceHash: 'image',
      options: review ? [] : ['continue', 'change'], ...(review && { review }), blocking: true, requiredEffect: { step: object, reason: 'private reason' },
      responder: { user: person, executor },
    })
    assert.equal(typeof opened, 'object')
    const instruction = {
      kind: 'standing', id: 'layout defaults', project, user: person, executor, object, revision, step: object,
      evidenceHash: 'image', optionsHash: requests.history.get(object)[revision - 1].optionsHash, choice: 'continue',
      opening: opened.receipt, expiresMs: 40,
    }
    const facts = { kind, route, instruction, remindAtMs: 10 }
    followUps.set(opened.receipt, facts)
    return facts
  }
  function login({ active = true, readOnly = false } = {}) {
    function allowed(permission) {
      if (!active) return false
      return permission === 'request:read' || (permission === 'request:respond' && !readOnly && grant.respond === true)
    }
    const host = {
      transact(permission, run) {
        if (!allowed(permission)) return 'forbidden'
        const scope = { project, user, requests, followUps, nowMs: 12 }
        if (allowed('request:respond') && grant.delegated === true) scope.signer = signer
        return run(scope)
      },
    }
    const person = {
      project, transact: (permission, run) => allowed(permission) ? run(requests, { kind: 'user', id: user }) : 'forbidden',
    }
    return {
      host,
      canRead: () => allowed('request:read'),
      answer: choice => answers.respond(person, choice),
      read: id => request.read({ project, transact: (permission, run) => allowed(permission) ? run(requests, user, 12) : 'forbidden' }, id),
      review: choice => answers.review(person, choice),
      list: () => listWaits(host), apply: link => applyStanding(host, link),
      revoke() { active = false },
      see: () => inbox({ projects: [project], sources: ['requests'], nowMs: 12, limit: 10, order: 'blocking-first' },
        { requests: id => id === project ? listWaits(host) : 'forbidden' }),
    }
  }
  // One designated host checks every reminder, regardless of which session noticed the wait.
  return { login, requests, followUps, ask, grant, ...endpoint(login().host) }
}

function due(page, wanted) {
  return page.complete && page.items.find(r => r.reminderDue && r.object === wanted.object &&
    r.revision === wanted.revision && r.project === wanted.project && r.user === wanted.user &&
    r.remindAtMs === wanted.remindAtMs)
}

function endpoint(owner) {
  const sender = { allowed: true }
  const records = new Map(), pings = []
  function remind(client, wanted, beforeLock) {
    const row = due(client.list(), wanted)
    if (!row) return
    const messageId = JSON.stringify([project, user, row.object, row.revision, row.remindAtMs])
    const key = {
      source: project, channel: 'requests', messageId, digest: createHash('sha256').update(messageId).digest('hex'),
      recipient: user, account: 'studio', session: 'inbox', targetAttempt: 'original', route: 'native',
      addressed: true, fromAgent: true,
    }
    return deliver({ ...key, operation: 'dispatch', settingsRevision: 1 }, {
      transact(_, input, decide) {
        beforeLock?.()
        return owner.transact('request:read', scope => {
          if (!client.canRead() || sender.allowed !== true) return 'unavailable'
          const current = listWaits({ transact: (_, read) => read(scope) })
          if (!due(current, row)) return 'unavailable'
          const saved = records.get(messageId)
          const step = decide({
            lookup: saved ? 'existing' : 'first', saved, origin: key, current: key, nowMs: 12, readByMs: 20,
            readUntilMs: 30, sendUntilMs: 30, hold: false, event: null, target: 'idle', observations: [],
            settings: { channel: key.channel, listener: key.recipient, revision: 1, mode: 'async', locked: true },
            adapter: { verified: true, ping: true, queue: false, wake: false, steer: false },
          })
          if (step.save) records.set(messageId, structuredClone(step.save))
          if (step.dispatch) pings.push({ action: step.dispatch, id: input.messageId })
          return step.result
        })
      },
    })
  }
  return { remind, pings, sender }
}

function recheckResponseGrant() {
  const { ask, login, requests, grant, remind, pings, sender } = studio()
  ask('layout', 'routine')
  const before = structuredClone(requests)
  const first = login()
  const [plan] = first.list().items
  assert.deepEqual([plan.decision, plan.reminderDue], ['covered', false])
  const viewer = login({ readOnly: true })
  const [local] = viewer.list().items
  assert.deepEqual([local.decision, local.reminderDue], ['delegation required', true])
  assert.equal(viewer.apply(plan), 'forbidden')
  assert.equal(remind(viewer, local), 'unavailable')
  assert.deepEqual(pings, [])

  grant.respond = false
  assert.equal(first.apply(plan), 'forbidden')

  // A stale signer hides the reminder on a host that cannot record the answer.
  const wrong = { transact: (permission, run) => first.host.transact(permission, scope => run({ ...scope, signer })) }
  const [hidden] = listWaits(wrong).items
  assert.deepEqual([hidden.decision, hidden.reminderDue], ['covered', false])
  assert.equal(applyStanding(wrong, hidden), 'forbidden')

  const second = login()
  const [waiting] = second.list().items
  assert.deepEqual([waiting.decision, waiting.reminderDue], ['delegation required', true])
  assert.deepEqual(first.list().items, [waiting])
  assert.deepEqual(second.see().rows.map(row => row.link), [{ project, source: 'requests', object: 'layout', revision: 1 }])
  assert.equal(second.apply(plan), 'forbidden')
  assert.equal(second.answer({ request_id: 'layout', revision: 1, key: 'mine', choice: 'change' }), 'forbidden')
  delete grant.respond
  assert.deepEqual(second.list().items, [waiting])
  assert.equal(second.apply(plan), 'forbidden')

  // Both sessions use the same reminder owner. Read access cannot authorize dispatch.
  grant.respond = false
  assert.equal(remind(first, waiting, () => { sender.allowed = false }), 'unavailable')
  assert.deepEqual(pings, [])
  sender.allowed = true
  const sent = remind(second, waiting)
  assert.equal(sent.receipt, 'held')
  assert.deepEqual(remind(first, waiting), sent)
  assert.deepEqual(pings, [{ action: 'ping', id: JSON.stringify([project, user, 'layout', 1, 10]) }])
  assert.deepEqual(requests, before)

  grant.respond = true
  assert.deepEqual(second.list().items, [plan])
  const saved = second.apply(plan)
  assert.deepEqual([saved.responder, saved.choice], [executor, 'continue'])
  assert.deepEqual(first.apply(plan), saved)
  assert.equal(requests.notifications.size, before.notifications.size + 1)
  assert.ok(requests.notifications.has(saved.receipt))
  assert.deepEqual(first.see().rows, [])
  assert.equal(remind(second, waiting), undefined)
  assert.equal(pings.length, 1)
}

function restoreBeforeDispatch() {
  const { ask, login, requests, grant, remind, pings } = studio()
  ask('layout', 'routine')
  const first = login(), second = login()
  const [plan] = first.list().items
  grant.delegated = false
  assert.equal(first.apply(plan), 'delegation required')
  const [waiting] = second.list().items
  assert.deepEqual([waiting.decision, waiting.reminderDue], ['delegation required', true])
  delete grant.delegated
  assert.deepEqual(first.list().items, [waiting])
  assert.equal(second.apply(plan), 'delegation required')
  assert.equal(remind(first, waiting, () => { grant.delegated = true }), 'unavailable')
  assert.deepEqual(pings, [])
  assert.deepEqual(first.list().items, [plan])

  const human = second.answer({ request_id: 'layout', revision: 1, key: 'mine', choice: 'change' })
  assert.deepEqual([human.responder, human.choice], [user, 'change'])
  assert.equal(first.apply(plan), 'conflict')
  assert.equal(requests.history.get('layout')[0].command.receipt, human.receipt)
  assert.equal(requests.notifications.size, 2)
  assert.deepEqual(first.see().rows, [])
}

function recoverReview(keep) {
  const { ask, login, requests, remind, pings } = studio()
  ask('mock', 'review', 'reachable', user, {
    mode: 'single', cards: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }],
  })
  const author = login()
  const [pending] = author.list().items
  assert.equal(pending.decision, 'review')
  assert.equal(pending.reminderDue, true)
  const choice = {
    request_id: 'mock', key: 'pick', revision: 1, optionsHash: author.read('mock').optionsHash,
    review: { likes: [{ id: 'a' }], dislikes: [], primary: 'a', reviewAgain: false, verdict: 'approve' },
  }
  const saved = author.review(choice)
  assert.equal(saved.review.primary, 'a')
  assert.equal(saved.responder, user)
  author.revoke()
  assert.equal(author.read('mock'), 'forbidden')
  const reader = login()
  assert.deepEqual(reader.review(choice), saved)
  const row = requests.history.get('mock')[0]
  assert.deepEqual(reader.read('mock').reviewCommand, row.reviewCommand)
  assert.deepEqual(reader.see().rows, [])

  assert.ok(requests.notifications.has(saved.receipt))
  const retry = [...requests.receipts].find(([, value]) => value.receipt === saved.receipt)
  assert.ok(retry)
  if (keep === 'receipt') requests.notifications.delete(saved.receipt)
  if (keep === 'notification') requests.receipts.delete(retry[0])
  delete row.reviewCommand
  const before = structuredClone(requests)
  assert.equal(reader.read('mock'), 'unavailable')
  assert.equal(reader.review(choice), 'unavailable')
  assert.equal(reader.review({ ...choice, key: 'fresh' }), 'unavailable')
  assert.equal(reader.list().items[0].decision, 'incomplete')
  assert.equal(reader.apply(pending), 'incomplete')
  assert.deepEqual(reader.see().rows.map(r => r.link.object), ['mock'])
  assert.equal(remind(reader, pending), undefined)
  assert.deepEqual(pings, [])
  assert.deepEqual(requests, before)
}

// The creator stays silent. The host names who checks next: the Inbox handler, or the holder of the follow-up role.
function checkSilentReader() {
  const { ask, login, requests, followUps, pings } = studio()
  ask('layout', 'hold')
  const facts = ask('layout', 'hold', 'unreachable', user, undefined, 2)
  const role = { holder: 'lead' }, link = { project, source: 'requests', object: 'layout', revision: 2 }
  // These cases look alike and come first. None of them may name the checker.
  const others = [{ project: 'another studio' }, { source: 'incidents' }, { object: 'spacing' }, { revision: 1 }].map(part => ({ ...link, ...part }))
  const routes = new Map(others.map((other, i) => [String(i), { link: other, actor: 'stranger', key: 'old', handler: 'stranger', receipt: 'old' + i, replaces: null }]))
  const release = () => { for (const [id, row] of routes) if (row.handler !== 'stranger') routes.delete(id) }
  const before = structuredClone(requests)
  const take = actor => takeCase({ link, key: actor }, { transact: (_, decide) => decide(routes, {
    actor, allowed: () => true, current: { ...link, open: !requests.history.get('layout')[1].command },
  }) })
  function checks(person, nowMs = 12) {
    const same = other => ['project', 'source', 'object', 'revision'].every(part => other[part] === link[part])
    const handler = [...routes.values()].find(row => same(row.link))?.handler
    facts.checker = handler && ![user, executor].includes(handler) ? handler : role.holder
    // Only saved facts reach this read, as after a restart.
    const saved = structuredClone({ requests, followUps })
    return listChecks({ transact: (permission, run) => permission === 'request:read'
      ? run({ project, user: person, nowMs, ...saved }) : 'forbidden' })
  }
  const check = { project, object: 'layout', revision: 2, step: 'layout', responder: user, route: 'unreachable', dueAtMs: 10, due: true }
  const nothing = { complete: true, items: [] }
  assert.equal(login().list().items[0].reminderDue, false)
  assert.deepEqual([checks('lead', 9).items[0].due, checks('lead')], [false, { complete: true, items: [check] }])
  for (const person of ['backup', 'stranger']) assert.deepEqual(checks(person), nothing)

  // A responder who takes the case does not become the one who checks it.
  assert.equal(take(user).handler, user)
  assert.deepEqual(checks('lead').items, [check])
  release()
  assert.equal(take('editor').handler, 'editor')
  assert.deepEqual([checks('editor').items, checks('lead')], [[check], nothing])
  release()
  role.holder = 'backup'
  assert.deepEqual([checks('backup').items, checks('lead')], [[check], nothing])
  role.holder = undefined
  for (const person of ['lead', 'backup']) assert.deepEqual(checks(person), { complete: false, items: [] })
  assert.deepEqual([requests, pings], [before, []])

  role.holder = 'backup'
  const human = login().answer({ request_id: 'layout', revision: 2, key: 'mine', choice: 'change' })
  assert.equal(human.responder, user)
  assert.deepEqual(checks('backup'), nothing)
}

test('show every wait to its person, apply routine permission once and recheck before a reminder', () => {
  recheckResponseGrant()
  restoreBeforeDispatch()
  checkSilentReader()
  for (const keep of ['receipt', 'notification', 'both']) recoverReview(keep)
  const { ask, login, requests, remind, pings } = studio()
  ask('layout', 'routine')
  const spacing = ask('spacing', 'routine')
  ask('approval', 'review')
  ask('funds', 'spending')
  const stopped = ask('held', 'hold', 'unreachable')
  ask('other', 'routine', 'reachable', 'another person')
  const reader = login()
  assert.deepEqual(reader.see().rows.map(r => r.link.object).sort(), ['approval', 'funds', 'held', 'layout', 'spacing'])
  assert.doesNotMatch(JSON.stringify(reader.list()), /[Pp]rivate|another person|image|coordinator/)
  const refs = reader.list().items
  const held = refs.find(row => row.object === 'held')
  assert.equal(remind(reader, held), undefined)
  const before = requests.notifications.size
  const results = refs.map(row => {
    if (row.object !== 'spacing') return reader.apply(row)
    reader.apply(row) // Connection lost after commit. No reply reaches the caller.
  })
  assert.deepEqual(results.map(r => r?.choice ?? r), ['review', 'spending', 'hold', 'continue', undefined])
  assert.equal(requests.notifications.size - before, 2)
  const lost = refs.find(row => row.object === 'spacing')
  const saved = structuredClone(requests.history.get(lost.object)[0].command)
  assert.equal(saved.choice, 'continue')
  assert.ok(requests.notifications.has(saved.receipt))
  reader.revoke()
  assert.equal(reader.apply(lost), 'forbidden')
  const replacement = login()
  const recovered = { ...saved, request_id: lost.object, revision: lost.revision }
  assert.deepEqual(refs.map(replacement.apply), results.map(r => r ?? recovered))
  assert.equal(requests.notifications.size - before, 2)
  assert.deepEqual(replacement.see().rows.map(r => r.link.object).sort(), ['approval', 'funds', 'held'])
  assert.equal(login({ active: false }).see(), 'denied')
  assert.equal(login({ active: false }).apply(refs.at(-1)), 'forbidden')

  const approval = refs.find(row => row.object === 'approval')
  assert.ok(approval.reminderDue)
  let human
  const reply = () => {
    human = login().answer({ request_id: 'approval', revision: 1, key: 'mine', choice: 'change' })
  }
  assert.equal(remind(replacement, approval, reply), 'unavailable')
  const recorded = requests.history.get('approval')[0].command
  assert.deepEqual(human, { ...recorded, request_id: 'approval', revision: 1 })
  assert.equal(human.choice, 'change')
  assert.equal(human.responder, user)
  assert.ok(requests.notifications.has(human.receipt))
  assert.equal(remind(replacement, approval), undefined)
  const gone = login()
  const funds = refs.find(row => row.object === 'funds')
  assert.equal(remind(gone, funds, gone.revoke), 'unavailable')
  assert.equal(gone.list(), 'forbidden')
  stopped.route = 'reachable'
  assert.equal(remind(replacement, held, () => { stopped.route = 'unreachable' }), 'unavailable')
  assert.equal(pings.length, 0)
  stopped.route = 'reachable'
  assert.equal(remind(replacement, held).receipt, 'held')
  assert.equal(remind(login(), held).receipt, 'held')
  assert.equal(remind(login({ active: false }), held), undefined)
  assert.deepEqual(pings.map(p => p.action), ['ping'])
  assert.deepEqual(replacement.see().rows.map(r => r.link.object).sort(), ['funds', 'held'])
  delete requests.history.get('spacing')[0].command
  const retained = structuredClone(requests)
  const second = login()
  assert.equal(second.read(lost.object), 'unavailable')
  assert.equal(second.answer({ request_id: lost.object, revision: 1, key: 'retry', choice: 'change' }), 'unavailable')
  assert.equal(second.apply(lost), 'incomplete')
  spacing.kind = 'hold'
  assert.ok(login().see().rows.some(r => r.link.object === 'spacing'))
  assert.equal(remind(login(), lost), undefined)
  assert.deepEqual(requests, retained)
  requests.gaps.push('history missing')
  assert.equal(replacement.see().gaps[0].kind, 'source')
  assert.equal(remind(replacement, funds), undefined)
  assert.equal(pings.length, 1)
})
