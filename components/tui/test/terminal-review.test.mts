import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import test from 'node:test'
import { MessageChannel } from 'node:worker_threads'
import { request, type Authority, type Project } from '../../request/request-service/open.ts'
import { request as decisions, type ResponseAuthority } from '../../request/request-service/respond.ts'

const plan = [
  'Build Order r7',
  'repo-a/420  wave 1',
  'repo-b/42  wave 1',
  'repo-a/42  wave 2  waits for repo-a/7',
  'repo-a/7  wave 1',
].join('\n') + '\n'
const mark = { account: 'owner', revision: 'r7', ticket: 'repo-a/42' }
const pending = { request_id: 'layout', revision: 1, choice: 'compact', key: 'k3' }

function pager() {
  const less = ['/usr/bin/less', '/bin/less'].find(existsSync)
  const path = less ?? ['/usr/bin/more', '/bin/more'].find(existsSync)
  if (!path) return plan
  const result = spawnSync(path, less ? ['-j1'] : [], {
    input: plan, encoding: 'utf8', timeout: 5_000, env: { LESSHISTFILE: '-', LESSSECURE: '1', MORESECURE: '1' },
  })
  assert.equal(result.status, 0, result.stderr)
  assert.equal(result.stdout, plan)
  return result.stdout
}

function selection(view: string, account: string) {
  const [title, ...rows] = view.split('\n')
  if (account !== mark.account || title !== 'Build Order ' + mark.revision) return
  const matches = rows.filter(row => row.split(/\s+/, 1)[0] === mark.ticket)
  if (matches.length === 1) return matches[0]
}

function project() {
  let saved: Project = { history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [] }
  let sends = 0
  const opener: Authority = { transact: (_, decide) => decide(saved, 'author', 10) }
  const opened = request.open(opener, {
    request_id: 'layout', revision: 1, key: 'ask', question: 'Which layout?', options: ['compact', 'wide'],
    responder: { user: 'owner' }, evidenceHash: 'mock-1', blocking: true,
    requiredEffect: { step: 'prototype', reason: 'choose a layout' },
  })
  assert.equal(typeof opened, 'object')

  function connect(id: string) {
    const signer = { kind: 'user', id } as const
    const reader: Authority = { transact(permission, decide) {
      assert.equal(permission, 'request:read')
      return id === mark.account ? decide(saved, id, 20, signer) : 'forbidden'
    } }
    const writer: ResponseAuthority = { transact(permission, decide) {
      assert.equal(permission, 'request:respond')
      sends++
      return decide(saved, signer)
    } }
    return { reader, writer }
  }
  return { connect, restart() { saved = structuredClone(saved) }, saved: () => saved, sends: () => sends }
}

function receipt(reader: Authority, key = pending.key) {
  const result = request.read(reader, pending.request_id, pending.revision, { key, choice: pending.choice })
  if (typeof result === 'object' && result.submission === 'matched') return result.command
}

test('closing a disconnected Request returns to the saved row and reconciles k3 without another send', async () => {
  const terminal = project()
  const sessions = new Map([['worker', { ticket: mark.ticket, status: 'asleep' }]])
  const before = structuredClone(sessions)
  const { port1: pane, port2: server } = new MessageChannel()
  sessions.set('request', { ticket: mark.ticket, status: 'reading' })
  const row = selection(pager(), 'owner')
  assert.equal(row, 'repo-a/42  wave 2  waits for repo-a/7')

  // Commit the response, then lose the pane before its acknowledgement arrives.
  try {
    const reply = decisions.respond(terminal.connect('owner').writer, pending)
    assert.equal(typeof reply, 'object')
    const replies: unknown[] = []
    pane.on('message', response => replies.push(response))
    const disconnected = once(pane, 'close')
    pane.close()
    await disconnected
    sessions.delete('request')
    server.postMessage(reply)
    assert.deepEqual(replies, [])
  } finally {
    server.close()
    pane.close()
  }
  terminal.restart()
  const after = terminal.saved()
  const command = after.history.get('layout')![0].command
  assert.ok(command?.receipt && command.command_id)
  const snapshot = structuredClone(after)
  const reconnected = terminal.connect('owner')
  assert.deepEqual(receipt(reconnected.reader), command)
  assert.equal(receipt(reconnected.reader, 'another-key'), undefined)
  assert.equal(terminal.sends(), 1)
  assert.deepEqual(terminal.saved(), snapshot)
  assert.equal(selection(pager(), 'owner'), row)
  assert.deepEqual(sessions, before)
})

test('a changed account cannot recover or replay the saved answer', () => {
  const terminal = project()
  decisions.respond(terminal.connect('owner').writer, pending)
  terminal.restart()
  const before = structuredClone(terminal.saved())
  const other = terminal.connect('another')
  assert.equal(receipt(other.reader), undefined)
  assert.equal(decisions.respond(other.writer, pending), 'forbidden')
  assert.equal(selection(plan, 'another'), undefined)
  assert.deepEqual(terminal.saved(), before)
})

test('a stale or duplicate selection does not redirect the operator to a neighboring ticket', () => {
  assert.equal(selection(plan.replace('r7', 'r8'), 'owner'), undefined)
  assert.equal(selection(plan + 'repo-a/42  wave 3\n', 'owner'), undefined)
  assert.equal(selection(plan.replace('repo-a/42 ', 'repo-b/42 '), 'owner'), undefined)
})
