import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { inbox } from '@aiur/attention-inbox/inbox'
import { deliver } from '@aiur/message-delivery/receipts'
import { request } from '@aiur/request-service/open'
import { request as answers } from '@aiur/request-service/respond'
import { applyStanding, listWaits } from '@aiur/request-service/waits'

// Simulated project transaction, authenticated clients, current instructions and messaging endpoint.
const project = 'studio', user = 'creator', executor = 'coordinator'
const signer = { kind: 'executor', id: executor, delegated: true }

function studio() {
  const requests = { history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [] }
  const followUps = new Map()
  function ask(object, kind, route = 'reachable', person = user, review) {
    const opened = request.open({ project, transact: (_, run) => run(requests, 'author', 1) }, {
      request_id: object, revision: 1, key: object, question: 'Private context', evidenceHash: 'image',
      options: review ? [] : ['continue', 'change'], ...(review && { review }), blocking: true, requiredEffect: { step: object, reason: 'private reason' },
      responder: { user: person, executor },
    })
    assert.equal(typeof opened, 'object')
    const instruction = {
      kind: 'standing', id: 'layout defaults', project, user: person, executor, object, revision: 1, step: object,
      evidenceHash: 'image', optionsHash: requests.history.get(object)[0].optionsHash, choice: 'continue',
      opening: opened.receipt, expiresMs: 40,
    }
    const facts = { kind, route, instruction, remindAtMs: 10 }
    followUps.set(opened.receipt, facts)
    return facts
  }
  function login(active = true) {
    const host = { transact: (_, run) => active ? run({ project, user, signer, requests, followUps, nowMs: 12 }) : 'forbidden' }
    return {
      answer: choice => answers.respond({
        project, transact: (_, run) => active ? run(requests, { kind: 'user', id: user }) : 'forbidden',
      }, choice),
      read: id => request.read({ project, transact: (_, run) => active ? run(requests, user, 12) : 'forbidden' }, id),
      review: choice => answers.review({
        project, transact: (_, run) => active ? run(requests, { kind: 'user', id: user }) : 'forbidden',
      }, choice),
      list: () => listWaits(host), apply: link => applyStanding(host, link),
      revoke() { active = false },
      ifDue(wanted, send) {
        return host.transact('request:read', scope => {
          const page = listWaits({ transact: (_, read) => read(scope) })
          return due(page, wanted) ? send() : 'unavailable'
        })
      },
      see: () => inbox({ projects: [project], sources: ['requests'], nowMs: 12, limit: 10, order: 'blocking-first' },
        { requests: id => id === project ? listWaits(host) : 'forbidden' }),
    }
  }
  return { login, requests, ask }
}

function due(page, wanted) {
  return page.complete && page.items.find(r => r.reminderDue && r.object === wanted.object &&
    r.revision === wanted.revision && r.project === wanted.project && r.user === wanted.user &&
    r.remindAtMs === wanted.remindAtMs)
}

function endpoint() {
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
        return client.ifDue(row, () => {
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
  return { remind, pings }
}

function recoverReview(keep) {
  const { ask, login, requests } = studio()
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
  const { remind, pings } = endpoint()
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

test('show every wait to its person, apply routine permission once and recheck before a reminder', () => {
  for (const keep of ['receipt', 'notification', 'both']) recoverReview(keep)
  const { ask, login, requests } = studio()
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
  const { remind, pings } = endpoint()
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
  assert.equal(login(false).see(), 'denied')
  assert.equal(login(false).apply(refs.at(-1)), 'forbidden')

  const approval = refs.find(row => row.object === 'approval')
  assert.ok(approval.reminderDue)
  let human
  const reply = () => {
    human = answers.respond({ transact: (_, run) => run(requests, { kind: 'user', id: user }) },
      { request_id: 'approval', revision: 1, key: 'mine', choice: 'change' })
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
  assert.equal(remind(login(false), held), undefined)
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
