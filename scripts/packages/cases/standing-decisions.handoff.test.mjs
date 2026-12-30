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
  function ask(object, kind, route = 'reachable', person = user) {
    const opened = request.open({ project, transact: (_, run) => run(requests, 'author', 1) }, {
      request_id: object, revision: 1, key: object, question: 'Private context', evidenceHash: 'image',
      options: ['continue', 'change'], blocking: true, requiredEffect: { step: object, reason: 'private reason' },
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
      list: () => listWaits(host), apply: link => applyStanding(host, link),
      see: () => inbox({ projects: [project], sources: ['requests'], nowMs: 12, limit: 10, order: 'blocking-first' },
        { requests: id => id === project ? listWaits(host) : 'forbidden' }),
    }
  }
  return { login, requests, ask }
}

// The listener passes the scheduled reference, never a past authorization. The host checks again under its lock.
function endpoint() {
  const records = new Map(), pings = []
  function remind(client, wanted) {
    const current = client.list()
    if (!current.complete) return
    const row = current.items.find(r => r.object === wanted.object && r.revision === wanted.revision &&
      r.project === wanted.project && r.user === wanted.user && r.remindAtMs === wanted.remindAtMs)
    if (!row?.reminderDue) return
    const messageId = JSON.stringify([project, user, row.object, row.revision, row.remindAtMs])
    const key = {
      source: project, channel: 'requests', messageId, digest: createHash('sha256').update(messageId).digest('hex'),
      recipient: user, account: 'studio', session: 'inbox', targetAttempt: 'original', route: 'native',
      addressed: true, fromAgent: true,
    }
    return deliver({ ...key, operation: 'dispatch', settingsRevision: 1 }, {
      transact(_, input, decide) {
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
      },
    })
  }
  return { remind, pings }
}

test('show every wait to its person, apply routine permission once and recheck before a reminder', () => {
  const { ask, login, requests } = studio()
  ask('layout', 'routine')
  ask('spacing', 'routine')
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
  const results = refs.map(reader.apply)
  assert.deepEqual(results.map(r => r.choice ?? r), ['review', 'spending', 'hold', 'continue', 'continue'])
  assert.equal(requests.notifications.size - before, 2)
  const replacement = login()
  assert.deepEqual(refs.map(replacement.apply), results)
  assert.equal(requests.notifications.size - before, 2)
  assert.deepEqual(replacement.see().rows.map(r => r.link.object).sort(), ['approval', 'funds', 'held'])
  assert.equal(login(false).see(), 'denied')
  assert.equal(login(false).apply(refs.at(-1)), 'forbidden')

  const approval = refs.find(row => row.object === 'approval')
  assert.ok(approval.reminderDue)
  const human = answers.respond({ transact: (_, run) => run(requests, { kind: 'user', id: user }) },
    { request_id: 'approval', revision: 1, key: 'mine', choice: 'change' })
  assert.equal(human.choice, 'change')
  assert.equal(remind(replacement, approval), undefined)
  assert.equal(pings.length, 0)
  stopped.route = 'reachable'
  assert.equal(remind(replacement, held).receipt, 'held')
  assert.equal(remind(login(), held).receipt, 'held')
  assert.equal(remind(login(false), held), undefined)
  assert.deepEqual(pings.map(p => p.action), ['ping'])
  assert.deepEqual(reader.see().rows.map(r => r.link.object).sort(), ['funds', 'held'])
  requests.gaps.push('history missing')
  assert.equal(reader.see().gaps[0].kind, 'source')
  assert.equal(remind(reader, refs.find(row => row.object === 'funds')), undefined)
  assert.equal(pings.length, 1)
})
