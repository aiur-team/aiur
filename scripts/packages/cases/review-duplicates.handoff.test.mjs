import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { readGateReview } from '@aiur/group-workflow/review'
import { request } from '@aiur/request-service/open'
import { request as answers } from '@aiur/request-service/respond'

const project = 'demo', creator = { kind: 'user', id: 'creator' }
const ask = (revision, request_id = 'layout') => ({
  request_id, revision, key: request_id + '-' + revision, question: 'Which layout?', options: [],
  review: { mode: 'multiple', cards: ['a', 'b', 'c'].map(id => ({ id, label: 'Mock ' + id })) },
  evidenceHash: 'shot-' + revision, responder: { user: creator.id }, blocking: true,
  requiredEffect: { step: 'mock', reason: 'Choose' },
})

function connect(file) {
  const db = new DatabaseSync(file, { timeout: 20_000 })
  db.exec('CREATE TABLE IF NOT EXISTS state(id INTEGER PRIMARY KEY, body TEXT)')
  const load = () => {
    const saved = JSON.parse(db.prepare('SELECT body FROM state').get()?.body ?? '{"gaps":[]}')
    return { gaps: saved.gaps, ...Object.fromEntries(['history', 'receipts', 'notifications'].map(k => [k, new Map(saved[k])])) }
  }
  const transact = (decide, crash) => {
    db.exec('BEGIN IMMEDIATE')
    const state = load(), result = decide(state)
    const body = JSON.stringify({ ...state, history: [...state.history], receipts: [...state.receipts], notifications: [...state.notifications] })
    db.prepare('INSERT OR REPLACE INTO state VALUES(1,?)').run(body)
    if (crash === 'before') process.kill(process.pid, 'SIGKILL')
    db.exec('COMMIT')
    if (crash === 'after') process.kill(process.pid, 'SIGKILL')
    return result
  }
  const reader = { project, transact: (_, decide) => transact(s => decide(s, creator.id, 1, creator)) }
  const writer = crash => ({ project, transact: (_, decide) => transact(s => decide(s, creator), crash) })
  return { db, load, reader, writer }
}

// The file runs itself as each separate writer. Each says it is ready, then waits for the shared signal.
if (process.argv[2] === 'writer') {
  const { file, op, input, crash } = JSON.parse(process.argv[3]), host = connect(file)
  process.stdout.write('ready\n')
  await new Promise(done => process.stdin.once('data', done))
  const result = op === 'open' ? request.open(host.reader, input) : answers.review(host.writer(crash), input)
  await new Promise(done => process.stdout.write(JSON.stringify(result), done))
  process.exit()
}

test('separate writers keep one whole review through kills, duplicates and a late answer', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'aiur-review-')), file = join(dir, 'requests.db')
  const host = connect(file)
  t.after(() => { host.db.close(); rmSync(dir, { recursive: true }) })
  const send = (op, input, { gate, ...options } = {}) => new Promise((done, fail) => {
    const child = spawn(process.execPath, [import.meta.filename, 'writer', JSON.stringify({ file, op, input, ...options })])
    let out = '', error = '', started = false
    child.stdout.on('data', chunk => {
      out += chunk
      if (started || !out.startsWith('ready\n')) return
      started = true
      if (gate) gate(() => child.stdin.end('go'))
      else child.stdin.end('go')
    })
    child.stderr.on('data', chunk => error += chunk)
    child.on('error', fail)
    child.on('close', (code, signal) => signal === 'SIGKILL' ? done('lost')
      : code ? fail(Error(error)) : done(JSON.parse(out.slice(6))))
  })
  // Release every writer at once, after all have started.
  const race = calls => {
    const waiting = []
    const together = go => { if (waiting.push(go) === calls.length) waiting.forEach(run => run()) }
    return Promise.all(calls.map(([op, input]) => send(op, input, { gate: together })))
  }
  const gate = { project, run: 'r', definition: 'd', step: 'mock' }
  const verdict = (revision, optionsHash) => {
    const review = { request_id: 'layout', revision, evidenceHash: 'shot-' + revision, reviewer: creator.id, optionsHash }
    const shown = readGateReview(gate, { requests: host.reader, current: () => ({ ...gate, version: revision, grant: 'g', ref: 'x', review }) })
    return shown.review?.verdict ?? shown
  }

  assert.equal((await send('open', ask(1))).revision, 1)
  const { optionsHash } = request.read(host.reader, 'layout')
  // Ratings with no selection and no verdict.
  const review = { likes: [], dislikes: [{ id: 'c', reason: 'Too dark' }, { id: 'a' }], notes: 'Keep the map', reviewAgain: true }
  const kept = { ...review, dislikes: [{ id: 'a' }, { id: 'c', reason: 'Too dark' }] }
  const input = { request_id: 'layout', revision: 1, key: 'answer', optionsHash, review }
  assert.equal(await send('review', input, { crash: 'before' }), 'lost')
  assert.equal(host.load().notifications.size, 1)
  assert.equal(await send('review', input, { crash: 'after' }), 'lost')
  const committed = host.load()
  assert.equal(committed.notifications.size, 2)

  const replies = await race(Array.from({ length: 6 }, (_, i) => ['review', { ...input, review: i % 2 ? kept : review }]))
  for (const reply of replies) assert.deepEqual(reply, replies[0])
  assert.deepEqual(replies[0].review, kept)
  assert.deepEqual(host.load(), committed)
  assert.equal(verdict(1, optionsHash), 'pending')
  // The author missed the notice. A fresh reader still finds the work.
  const fresh = connect(file)
  t.after(() => fresh.db.close())
  const work = () => request.revisions(fresh.reader, { limit: 5 }).items.map(x => [x.command_id, x.step])
  assert.deepEqual(work(), [[replies[0].command_id, 'mock']])

  assert.equal((await send('open', ask(2))).revision, 2)
  assert.deepEqual(work(), [])
  const next = request.read(host.reader, 'layout'), before = host.load()
  const approval = { likes: [{ id: 'a' }], dislikes: [], reviewAgain: false, verdict: 'approve' }
  for (const late of [{ ...input, key: 'late', review: approval }, { ...input, key: 'late', revision: 2, review: approval }]) {
    assert.equal(await send('review', late), 'stale')
  }
  assert.deepEqual(host.load(), before)
  assert.equal(next.reviewCommand, undefined)
  assert.equal(verdict(2, next.optionsHash), 'pending')
  assert.equal(verdict(1, optionsHash), 'unavailable')

  // Different judgments compete for one revision, under the same key and another. A key spans the project.
  await send('open', ask(1, 'rival'))
  const rival = { ...input, request_id: 'rival', optionsHash: request.read(host.reader, 'rival').optionsHash }
  const rivals = [review, approval, { ...approval, notes: 'Ship it' }]
  const held = host.load().notifications.size
  const results = await race(rivals.map((review, i) => ['review', { ...rival, key: i === 2 ? 'rival-b' : 'rival-a', review }]))
  const won = results.findIndex(result => typeof result === 'object')
  assert.deepEqual(results.filter((_, i) => i !== won), ['conflict', 'conflict'])
  assert.deepEqual(results[won].review, won ? rivals[won] : kept)
  assert.deepEqual(request.read(host.reader, 'rival').reviewCommand.review, results[won].review)
  assert.equal(host.load().notifications.size, held + 1)
  t.diagnostic('rival winner ' + won)

  // An answer races its replacement. Either order is valid. Neither may touch the new revision.
  const seen = { answered: 0, stale: 0 }
  for (const id of ['race-1', 'race-2', 'race-3']) {
    await send('open', ask(1, id))
    const old = { ...input, request_id: id, key: id, optionsHash: request.read(host.reader, id).optionsHash }
    const start = host.load().notifications.size
    const [answer, opened] = await race([['review', old], ['open', ask(2, id)]])
    assert.equal(opened.revision, 2)
    const after = host.load(), [first, second] = after.history.get(id)
    if (answer === 'stale') assert.equal(first.reviewCommand, undefined)
    else {
      assert.deepEqual([answer.review, first.reviewCommand.review], [kept, kept])
      // Notices keep commit order, so an answer accepted after its replacement is caught.
      const order = [...after.notifications.keys()]
      assert.ok(order.indexOf(answer.receipt) < order.indexOf(opened.receipt), 'accepted after its replacement')
    }
    seen[answer === 'stale' ? 'stale' : 'answered']++
    assert.equal(after.notifications.size, start + (answer === 'stale' ? 1 : 2))
    assert.equal(second.reviewCommand, undefined)
    assert.deepEqual(work().filter(([command]) => command === answer.command_id), [])
    assert.deepEqual(await send('review', old), answer)
    assert.deepEqual(host.load(), after)
  }
  t.diagnostic('race orders ' + JSON.stringify(seen))
})
