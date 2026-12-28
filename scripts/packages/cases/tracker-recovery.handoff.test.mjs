import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { deserialize, serialize } from 'node:v8'
import { admitCall, settleCall } from '@aiur/github-access/admission'
import { githubTracker } from '@aiur/group-tracker/github'
import { linearTracker } from '@aiur/group-tracker/linear'
import { inspectTarget, recoverUpdate, savePage, updateTarget, viewPage } from '@aiur/group-tracker/recovery'

const project = { provider: 'github', instance: 'github.com', project: 'o/r' }
const issue = { ...project, nativeId: '7', fields: ['title'] }
const other = { provider: 'linear', instance: 'org-1', project: 'P',
  nativeId: '00000000-0000-4000-8000-000000000001', fields: ['title'] }
const viewer = { ...project, account: 'one' }
const pause = 'aiur:paused'
const change = { do: 'remove label', label: pause }
const label = { nativeId: '7', label: pause, expectedRevision: '9' }
const intent = { ...viewer, ...label, key: 'resume', grant: 1, revision: 'r1', generation: 'created' }
const disconnected = 81

function initialize(file) {
  const db = new DatabaseSync(file)
  try {
    db.exec('create table records (id text primary key, data blob not null)')
    const put = db.prepare('insert into records values (?, ?)')
    put.run('journal', serialize({ operations: new Map(), pages: [] }))
    put.run('quota', serialize({ cooldownUntilMs: 0, windows: {}, debits: [] }))
    put.run('remote', serialize({ reads: [], sends: [], labels: [pause, 'aiur:blocked'], linear: [] }))
  } finally { db.close() }
}

function transact(file, id, change) {
  const db = new DatabaseSync(file, { timeout: 2000 })
  try {
    db.exec('begin immediate')
    const record = deserialize(db.prepare('select data from records where id = ?').get(id).data)
    const result = change(record)
    db.prepare('update records set data = ? where id = ?').run(serialize(record), id)
    db.exec('commit')
    return result
  } finally { db.close() }
}

// The conditional endpoint sees writes immediately. Issue reads lag until the snapshot catches up.
function reply(data, path) {
  data.reads.push(path)
  if (path === 'repos/o/r/issues/7') {
    const labels = data.visible ? data.labels : [pause, 'aiur:blocked']
    return { status: 200, etag: data.reopened ? 'r3' : data.visible ? 'r2' : 'r1',
      body: { number: 7, repository_url: 'https://api.github.com/repos/o/r', title: 'Task', state: 'open', labels } }
  }
  assert.equal(path, 'repos/o/r/issues/7/events?per_page=100&page=1')
  const body = [{ id: 9, event: 'labeled', label: { name: pause } }]
  if (data.visible) body.push({ id: 10, event: 'unlabeled', label: { name: pause } })
  if (data.reopened) body.push({ id: 11, event: 'closed' }, { id: 12, event: 'reopened' },
    { id: 13, event: 'labeled', label: { name: pause } })
  return { status: 200, body }
}

function observer(file, mode, stopAfterSend = false) {
  const remote = fn => transact(file, 'remote', fn)
  const journal = fn => transact(file, 'journal', fn)
  const budget = { transact: (ref, decide) => transact(file, ref, state => decide(state, 100)) }
  const limits = { actorPerHour: 80, idlePerHour: 0, keepForForeground: 0 }
  const deferred = []
  function upstream(kind, action) {
    const op = crypto.randomUUID()
    const call = { quotaRef: 'quota', actor: 'tracker', op, pool: 'core', units: 1, background: false, limits }
    const admission = admitCall(call, budget)
    if (admission.kind === 'deferred') {
      deferred.push(...admission.causes.map(item => item.cause))
      throw new Error('Read deferred')
    }
    assert.equal(admission.kind, 'admitted')
    const reply = remote(action)
    if (kind === 'send' && stopAfterSend) process.exit(disconnected)
    assert.equal(settleCall({ ...call, hints: { limited: false, remaining: 99, resetAtMs: 1000 } }, budget).kind, 'settled')
    return reply
  }
  const tracker = githubTracker({
    host: 'github.com', repo: 'o/r',
    async get(path) { return upstream('read', data => reply(data, path)) },
    guarded: {
      ...(mode === 'journal' && { journaled: true }),
      controls: [pause], authorized: () => true,
      async removeLabel(edit) {
        if (mode === 'journal' && stopAfterSend) {
          const saved = journal(records => records.operations.get('resume'))
          assert.equal(saved.state, 'sent')
          assert.deepEqual(saved.edit, intent)
        }
        return upstream('send', data => {
          data.sends.push(edit)
          if (!data.labels.includes(pause) || data.reopened || edit.expectedRevision !== '9') return 'stale'
          assert.equal(edit.path, 'repos/o/r/issues/7/labels/aiur%3Apaused')
          if (mode === 'journal') assert.deepEqual(edit.intent, intent)
          data.labels = data.labels.filter(name => name !== edit.label)
          data.accepted = { edit: edit.intent, receipt: 'R9' }
          return { receipt: 'R9', revision: 'r2' }
        })
      },
    },
  })
  const github = { ...tracker, async receipt({ key }) {
    return upstream('read', data => {
      data.reads.push('receipt/' + key)
      return data.ack
    })
  } }
  const linear = { fetchPage: linearTracker({
    organizationId: 'org-1', projectId: 'P', states: { Y: 'open' },
    async query({ variables }) {
      remote(data => data.linear.push(variables.id))
      const page = { nodes: [], pageInfo: { hasNextPage: false } }
      return { data: { organization: { id: 'org-1' }, issue: {
        id: variables.id, title: 'Other work', updatedAt: 't1', project: { id: 'P' },
        state: { id: 'Y', type: 'unstarted' }, labels: page, inverseRelations: page,
      } } }
    },
  }) }
  const desk = {
    account: () => 'one', grant: () => 1, transact: journal,
    adapter: provider => ({ github, linear })[provider],
  }
  return { desk, github, remote, limits, deferred, restart: () => observer(file, mode).desk, snapshot: () => remote(state => state),
    debits: () => transact(file, 'quota', state => state.debits) }
}

async function inspect(desk, request) {
  const seen = await inspectTarget(desk, request)
  assert.equal(seen.kind, 'ok')
  return seen
}

if (process.argv[2] === 'submit') {
  const { github, desk } = observer(process.argv[3], process.argv[4], true)
  if (process.argv[4] === 'legacy') await github.removeControl(label)
  else {
    const proposed = await updateTarget(desk, await inspect(desk, other), change, 'unrelated')
    assert.equal(proposed.kind, 'proposal')
    const seen = await inspect(desk, issue)
    const page = { ...viewer, grant: 1, snapshot: 'one', observedAtMs: 50 }
    assert.equal(savePage(desk, { ...page, number: 1, rows: [seen.ticket], more: true }), 'saved')
    assert.equal(savePage(desk, { ...page, number: 2, rows: [], more: false }), 'saved')
    await updateTarget(desk, seen, change, 'resume')
  }
  assert.fail('sender returned from the interrupted call')
}

function interrupt(root, mode) {
  const file = join(root, mode + '.sqlite')
  initialize(file)
  const child = spawnSync(process.execPath, [import.meta.filename, 'submit', file, mode],
    { timeout: 5000, encoding: 'utf8', env: {} })
  assert.equal(child.status, disconnected, child.stderr)
  const next = observer(file, mode)
  assert.equal(next.snapshot().sends.length, 1)
  assert.deepEqual(next.snapshot().labels, ['aiur:blocked'])
  assert.equal(next.debits().at(-1).settled, false)
  return next
}

function dashboard({ desk, snapshot, debits }, replacement) {
  const before = snapshot(), charged = debits()
  const first = viewPage(desk, viewer)
  assert.equal(first.kind, 'ok')
  assert.equal(first.observedAtMs, 50)
  assert.equal(first.rows[0].revision, 'r1')
  assert.ok(first.next)
  assert.deepEqual(viewPage(desk, viewer, first.next).rows, [])
  assert.deepEqual(viewPage(replacement, viewer, first.next), { kind: 'denied' })
  assert.deepEqual(viewPage(replacement, viewer), { kind: 'unavailable' })
  assert.deepEqual(snapshot(), before)
  assert.deepEqual(debits(), charged)
}

test('tracker recovers across process exit without resending a conditional GitHub edit', async t => {
  const root = mkdtempSync(join(tmpdir(), 'tracker-recovery-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const legacy = interrupt(root, 'legacy')
  assert.equal((await legacy.github.removeControl(label)).kind, 'stale')
  assert.equal(legacy.snapshot().sends.length, 2, 'the adapter alone lost its in-memory barrier')
  const offer = await updateTarget(legacy.desk, await inspect(legacy.desk, issue), change, 'offer')
  assert.equal(offer.kind, 'proposal', 'a label-only guard cannot protect a journaled edit')
  assert.equal(legacy.snapshot().sends.length, 2)

  const next = interrupt(root, 'journal')
  const { desk, remote, snapshot, debits } = next
  const replacement = { ...desk, grant: () => 2 }
  assert.deepEqual(snapshot().accepted, { edit: intent, receipt: 'R9' })
  const before = snapshot()
  assert.deepEqual(await recoverUpdate(replacement, 'resume'), { kind: 'inaccessible' })
  assert.deepEqual(snapshot(), before)
  const seen = await inspect(desk, issue)
  const result = { key: 'resume', target: seen.ticket.ref }
  const pending = { ...result, kind: 'uncertain' }
  assert.deepEqual(await recoverUpdate(desk, 'resume'), pending)
  assert.deepEqual(await updateTarget(desk, seen, change, 'resume'), pending)
  assert.deepEqual(await updateTarget(desk, seen, change, 'duplicate'), pending)
  assert.deepEqual(await updateTarget(replacement, await inspect(replacement, issue), change, 'new'), { kind: 'busy' })

  remote(data => {
    data.visible = true
    data.ack = { edit: { ...intent, grant: 2 }, receipt: 'unrelated' }
  })
  assert.deepEqual(await recoverUpdate(desk, 'resume'), { ...result, kind: 'moved' })
  remote(data => { data.ack = data.accepted })
  const confirmed = { ...result, kind: 'changed', receipt: 'R9' }
  assert.deepEqual(await recoverUpdate(desk, 'resume'), confirmed)
  remote(data => { delete data.ack })
  assert.deepEqual(await recoverUpdate(next.restart(), 'resume'), confirmed)
  assert.deepEqual(await recoverUpdate(replacement, 'resume'), { kind: 'inaccessible' })
  remote(data => {
    data.reopened = true
    data.labels.push(pause)
  })
  assert.deepEqual(await recoverUpdate(desk, 'resume'), { ...result, kind: 'stale' })

  const final = snapshot()
  const charges = debits()
  assert.deepEqual(final.labels, ['aiur:blocked', pause])
  assert.equal(final.sends.length, 1)
  assert.equal(charges.length, final.reads.length + 1)
  assert.equal(charges.filter(call => !call.settled).length, 1)
  next.limits.actorPerHour = charges.length
  assert.deepEqual(await inspectTarget(desk, issue), { kind: 'inaccessible' })
  assert.deepEqual(next.deferred, ['actor'])
  assert.deepEqual(snapshot(), final)
  dashboard(next, replacement)
  assert.equal((await recoverUpdate(desk, 'unrelated')).kind, 'proposal')
  assert.deepEqual(next.deferred, ['actor'])
  assert.deepEqual(debits(), charges)
  assert.deepEqual(snapshot(), { ...final, linear: [...final.linear, other.nativeId] })
})
