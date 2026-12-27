// Question → authenticated answer → ticket eligibility. In-memory host, no notifications sent.
import assert from 'node:assert/strict'
import test from 'node:test'
import { request, type Authority, type Project } from './request-service/open.ts'
import { request as answers, type ResponseAuthority } from './request-service/respond.ts'
import { decide } from '../group-tickets/src/decide.ts'

test('Only the current approval releases the blocked step. Other work can continue.', () => {
  const project: Project = { history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [] }
  const writer: Authority = { transact: (_, apply) => apply(project, 'writer', 100) }
  const reader = (id: string): ResponseAuthority => ({
    transact: (_, apply) => apply(project, { kind: 'user', id }),
  })
  const signOff = { request_id: 'preview', blocking: true, requiredEffect: { step: 'prototype', reason: 'needs sign-off' } }
  const ask = (revision: number) => request.open(writer, {
    ...signOff, revision, key: 'ask/' + revision, evidenceHash: 'image/' + revision,
    question: 'Approve this preview?', options: ['yes', 'revise'], responder: { user: 'creator' },
  })
  function next(independent = false) {
    // The ticket retains the requirement even when its current approval cannot be read.
    const question = request.read(writer, signOff.request_id)
    const current = typeof question === 'object' ? question : undefined
    const { request_id, blocking, requiredEffect } = current ?? signOff
    assert.ok(requiredEffect)
    const approval = { id: request_id, required: blocking, answered: current?.command?.choice === 'yes' }
    const enumerated = { prerequisiteCoverage: 'complete', prerequisites: [] } as const
    const step = { ...enumerated, id: requiredEffect.step, requests: [approval] }
    return decide({ ref: 'T', scope: 'example', revision: 'ticket-1', generation: '1', atMs: 100,
      evidence: { complete: true, closed: false, confirmedLaunch: false, attempt: 'none', owner: 'free',
        ready: true, automatic: true, granted: true, competingOffer: false, labels: [], children: [], prs: [],
        proof: null, steps: independent ? [step, { ...enumerated, id: 'audio' }] : [step] } })
  }
  const response = { request_id: 'preview', revision: 1, key: 'answer/1', choice: 'yes' }
  const owner = reader('creator')
  const opened = ask(1)
  assert.equal(typeof opened, 'object')
  assert.equal(next().action, 'none')
  assert.deepEqual(next(true).runnable, ['audio'])
  assert.equal(answers.respond(reader('visitor'), response), 'forbidden')
  assert.deepEqual(next().blockers, [{ step: 'prototype', reason: 'request:preview' }])
  const command = answers.respond(owner, response)
  assert.equal(typeof command, 'object')
  assert.deepEqual(answers.respond(owner, response), command)
  assert.equal(project.notifications.size, 2)
  assert.equal(next().action, 'start')
  project.gaps.push('missing page')
  assert.equal(next().action, 'none')
  assert.deepEqual(next(true).runnable, ['audio'])
  assert.deepEqual(ask(1), opened)
  assert.deepEqual(answers.respond(owner, response), command)
  assert.equal(answers.respond(reader('visitor'), response), 'forbidden')
  assert.equal(next().action, 'none')
  project.gaps.length = 0
  assert.deepEqual(next().runnable, ['prototype'])
  assert.equal(project.notifications.size, 2)
  assert.equal(typeof ask(2), 'object')
  assert.deepEqual(answers.respond(owner, response), command)
  assert.equal(next().action, 'none')
  const list = request.list(writer, { limit: 10 })
  assert.ok(typeof list === 'object')
  assert.deepEqual(list.items.map(item => item.revision), [2])
  const revision = answers.respond(owner, { ...response, key: 'revise/2', revision: 2, choice: 'revise' })
  assert.ok(typeof revision === 'object' && revision.choice === 'revise')
  assert.equal(next().action, 'none')
  assert.deepEqual(next(true).runnable, ['audio'])
})
