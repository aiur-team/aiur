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

const project = 'demo', opener = 'designer', creator = { kind: 'user', id: 'creator' }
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
  const reader = { project, transact: (_, decide) => transact(s => decide(s, opener, 1)) }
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
  const notice = (request_id, revision, { receipt }) => ({ request_id, revision, receipt })
  assert.deepEqual([...committed.notifications.values()].at(-1), notice('layout', 1, replies[0]))
  // The opener missed the notice. A fresh reader still finds the work under that name, not the reviewer's.
  const fresh = connect(file)
  t.after(() => fresh.db.close())
  const work = () => request.revisions(fresh.reader, { limit: 20 }).items.map(x => [x.request_id, x.command_id, x.step, x.author])
  assert.deepEqual(work(), [['layout', replies[0].command_id, 'mock', opener]])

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

  // An answer and its replacement can commit in either order. Neither may touch the new revision.
  async function prepare(id) {
    await send('open', ask(1, id))
    const { optionsHash } = request.read(host.reader, id)
    return { id, first: { ...input, request_id: id, key: id, optionsHash }, before: host.load() }
  }
  async function verify({ id, first, before }, answer, opened) {
    const after = host.load(), [old, replacement] = after.history.get(id)
    const added = [notice(id, 2, opened)]
    if (answer === 'stale') assert.equal(old.reviewCommand, undefined)
    else {
      const { request_id, revision, ...command } = answer
      assert.deepEqual([request_id, revision, command.review], [id, 1, kept])
      assert.deepEqual(old.reviewCommand, command)
      added.unshift(notice(id, 1, answer))
    }
    // The journal keeps commit order. Exactly these receipts follow the ones that were there before.
    assert.deepEqual([...after.notifications], [...before.notifications, ...added.map(row => [row.receipt, row])])
    assert.deepEqual([...after.receipts.values()], [...before.receipts.values(), ...added])
    assert.deepEqual(replacement.receipt, opened)
    assert.equal(replacement.reviewCommand, undefined)
    assert.deepEqual(work().filter(([request]) => request === id), [])
    assert.deepEqual(await send('review', first), answer)
    assert.deepEqual(host.load(), after)
  }

  // Force each order once, so no fault depends on who wins a race.
  const answered = await prepare('answered-first')
  const accepted = await send('review', answered.first)
  await verify(answered, accepted, await send('open', ask(2, answered.id)))
  // Nobody answered this revision before its replacement. Its first answer is stale, not a retry or a duplicate.
  const unanswered = await prepare('replaced-first')
  const replaced = await send('open', ask(2, unanswered.id)), journal = host.load()
  assert.equal(await send('review', { ...unanswered.first, key: 'first-late-answer' }), 'stale')
  assert.deepEqual(host.load(), journal)
  await verify(unanswered, 'stale', replaced)

  const seen = { answered: 0, stale: 0 }
  for (const id of ['race-1', 'race-2', 'race-3']) {
    const ready = await prepare(id)
    const [answer, opened] = await race([['review', ready.first], ['open', ask(2, id)]])
    await verify(ready, answer, opened)
    seen[answer === 'stale' ? 'stale' : 'answered']++
  }
  t.diagnostic('race orders ' + JSON.stringify(seen))
})
