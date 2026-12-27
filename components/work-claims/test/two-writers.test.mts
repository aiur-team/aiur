import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { claim, type Claim } from '../src/claim.ts'
import { commitEffect, type Effect } from '../src/commit.ts'
import { changeHolder } from '../src/transfer.ts'
import { claims, createAuthority, pullRequest, readAuthority, recoverPublication, type Reading } from './two-writers.mts'

const repoId = 'example/game', body = 'The save file is lost on resize.'
const take: Claim = { repoId, workKey: '42', scopes: ['review'], holder: 'A', op: 'take-A', expectedGeneration: '0', ttlMs: 100, action: 'acquire' }
const finding: Effect = { repoId, workKey: '42', scope: 'review', holder: 'A', generation: '1', op: 'finding-7', digest: 'sha-of-body' }

function setup(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'two-writers-')), file = join(dir, 'shared.sqlite'), diskA = join(dir, 'host-a')
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  mkdirSync(diskA)
  writeFileSync(join(diskA, 'outbox.json'), JSON.stringify(finding))
  createAuthority(file, repoId, 0)
  function sql(text: string, ...values: (string | number)[]) {
    const db = new DatabaseSync(file, { timeout: 5000 })
    try { return db.prepare(text).all(...values) } finally { db.close() }
  }
  return {
    dir, file,
    at: (ms: number) => { sql('update clock set ms = ?', ms) },
    comments: () => sql('select op, body from comments order by rowid').map(row => ({ ...row })),
    loseHostA: () => { rmSync(diskA, { recursive: true }) },
    recover: (change: Partial<Effect> = {}, access?: Reading['access']) =>
      recoverPublication({ ...finding, ...change }, repo => readAuthority(file, repo, access)),
  }
}

/** Run code of one worker in its own Node process. It gets the real modules and the path of the authority. */
function worker(file: string, code: string) {
  const from = (path: string) => JSON.stringify(new URL(path, import.meta.url).href)
  const source = `import { claim } from ${from('../src/claim.ts')}; import { commitEffect } from ${from('../src/commit.ts')}
    import { claims, pullRequest } from ${from('./two-writers.mts')}; import { once } from 'node:events'
    const file = ${JSON.stringify(file)}, take = ${JSON.stringify(take)}, finding = ${JSON.stringify(finding)}, body = ${JSON.stringify(body)}
    const say = value => process.stdout.write(JSON.stringify(value) + '\\n'), die = () => process.kill(process.pid, 'SIGKILL')
    ${code}`
  const child = spawn(process.execPath, ['--input-type=module', '--eval', source], { stdio: ['pipe', 'pipe', 'inherit'], timeout: 10_000 })
  // One chunk can hold half a line or several lines, so wait for the line end before parsing.
  let output = ''
  child.stdout.setEncoding('utf8').on('data', (text: string) => { output += text })
  const lines = (): unknown[] => output.split('\n').slice(0, -1).map(line => JSON.parse(line))
  const closed = once(child, 'close').then(([code, signal]) => ({ code, signal, lines: lines() }))
  return { closed, first: async () => { while (!lines().length) await once(child.stdout, 'data') }, go: () => { child.stdin.end('go') } }
}

const publishAndDie = `claim(take, claims(file)); commitEffect(finding, pullRequest(file, body)); die()`

test('a clean second host recovers the one comment of a killed worker', async t => {
  const { file, at, comments, loseHostA, recover } = setup(t)
  assert.deepEqual(await worker(file, publishAndDie).closed, { code: null, signal: 'SIGKILL', lines: [] })
  loseHostA()
  // The receipt is visible while the old claim is live, after it ends and after a new owner took over.
  const receipt = { kind: 'published', receipt: 'finding-7' }
  assert.deepEqual(recover(), { ...receipt, current: '1' })
  at(100)
  assert.deepEqual(recover(), { ...receipt, current: '1' })
  const second = await worker(file, `say(claim({ ...take, holder: 'B', op: 'take-B', expectedGeneration: '1' }, claims(file)))`).closed
  assert.deepEqual(second.lines, [{ generation: '2', expiresAtMs: 200 }])
  for (let i = 0; i < 3; i++) assert.deepEqual(recover(), { ...receipt, current: '2' })
  assert.deepEqual(recover({ digest: 'sha-of-other-text' }), { kind: 'conflict', current: '2' })
  // The old identity can ask again with the right to read. It writes nothing, and it cannot publish something new.
  assert.deepEqual(commitEffect(finding, pullRequest(file, body, 'history')), { id: 'finding-7' })
  assert.equal(commitEffect({ ...finding, op: 'finding-8' }, pullRequest(file, 'late')), 'lost')
  assert.deepEqual(comments(), [{ op: 'finding-7', body }])
  // Control: without the recovery, the new owner posts the same finding under its own key.
  assert.deepEqual(commitEffect({ ...finding, holder: 'B', generation: '2', op: 'again' }, pullRequest(file, body)), { id: 'again' })
  assert.equal(comments().length, 2)
})

test('an unpublished finding may be posted only when the old claim can no longer land', async t => {
  const { file, at, comments, recover } = setup(t)
  // The worker dies after it staged the comment and before the commit.
  const died = await worker(file, `claim(take, claims(file)); const real = pullRequest(file, body)
    commitEffect(finding, { transactEffect: (effect, decide) => real.transactEffect(effect, tx => { decide(tx); die() }) })`).closed
  assert.equal(died.signal, 'SIGKILL')
  assert.deepEqual(comments(), [])
  assert.deepEqual(recover(), { kind: 'uncertain', current: '1' })
  // The time is over, but the authority has not saved that yet. If its clock steps back, the old claim can still land.
  at(100)
  assert.deepEqual(recover(), { kind: 'uncertain', current: '1' })
  assert.equal(commitEffect({ ...finding, op: 'other' }, pullRequest(file, body)), 'lost')
  assert.deepEqual(recover(), { kind: 'notPublished', current: '1' })
  assert.deepEqual(claim({ ...take, holder: 'B', op: 'take-B', expectedGeneration: '1' }, claims(file)), { generation: '2', expiresAtMs: 200 })
  assert.deepEqual(recover(), { kind: 'notPublished', current: '2' })
  const mine = { ...finding, holder: 'B', generation: '2' }
  assert.deepEqual(commitEffect(mine, pullRequest(file, body)), { id: 'finding-7' })
  assert.equal(commitEffect(finding, pullRequest(file, body)), 'conflict')
  assert.deepEqual(recoverPublication(mine, repo => readAuthority(file, repo)), { kind: 'published', receipt: 'finding-7', current: '2' })
  assert.equal(comments().length, 1)
  // Nobody has granted this generation yet, so nobody can say that it will never publish.
  assert.deepEqual(recover({ generation: '3', op: 'x' }), { kind: 'uncertain', current: '2' })
  assert.deepEqual(recover({ workKey: '43', op: 'x' }), { kind: 'uncertain', current: undefined })
})

test('a worker that was paused after its check cannot publish after the transfer', async t => {
  const { file, comments, recover } = setup(t)
  const paused = worker(file, `say(claim(take, claims(file))); await once(process.stdin, 'data')
    say(commitEffect(finding, pullRequest(file, body)))`)
  await paused.first()
  assert.deepEqual(changeHolder({ ...take, action: 'transfer', nextHolder: 'B', op: 'move', expectedGeneration: '1' }, claims(file)),
    { generation: '2', expiresAtMs: 100 })
  assert.deepEqual(recover(), { kind: 'notPublished', current: '2' })
  assert.deepEqual(commitEffect({ ...finding, holder: 'B', generation: '2', op: 'finding-B' }, pullRequest(file, body)), { id: 'finding-B' })
  paused.go()
  assert.deepEqual((await paused.closed).lines, [{ generation: '1', expiresAtMs: 100 }, 'lost'])
  assert.deepEqual(comments(), [{ op: 'finding-B', body }])
})

test('two processes that start together get one claim and one comment', async t => {
  const { file, comments } = setup(t)
  const race = ['A', 'B'].map(holder => worker(file, `say('ready'); await once(process.stdin, 'data')
    const grant = claim({ ...take, holder: '${holder}', op: 'take-${holder}' }, claims(file))
    say(grant); say(commitEffect({ ...finding, holder: '${holder}', op: 'by-${holder}' }, pullRequest(file, body)))`))
  await Promise.all(race.map(one => one.first()))
  for (const one of race) one.go()
  const results = (await Promise.all(race.map(one => one.closed))).map(({ lines }) => lines.slice(1))
  const winner = results.findIndex(([grant]) => typeof grant === 'object')
  assert.deepEqual(results[winner], [{ generation: '1', expiresAtMs: 100 }, { id: 'by-' + 'AB'[winner] }])
  assert.deepEqual(results[1 - winner], ['lost', 'lost'])
  assert.equal(comments().length, 1)
})

test('receipts that cannot be read never count as not published', async t => {
  const { file, at, recover } = setup(t)
  await worker(file, publishAndDie).closed
  at(100)
  assert.deepEqual(claim({ ...take, holder: 'B', op: 'take-B', expectedGeneration: '1' }, claims(file)), { generation: '2', expiresAtMs: 200 })
  // The claim is readable and shows a later generation. Only the receipt lookup fails, and the comment is there.
  class Unreadable extends Map<string, Effect> { get(): never { throw new Error('receipt storage is offline') } }
  for (const receipts of [new Unreadable(), undefined as never])
    assert.deepEqual(recoverPublication(finding, repo => ({ ...readAuthority(file, repo), receipts })), { kind: 'uncertain', current: '2' })
  // The same later generation with readable receipts gives a definite answer either way.
  assert.deepEqual(recover(), { kind: 'published', receipt: 'finding-7', current: '2' })
  assert.deepEqual(recover({ op: 'finding-8' }), { kind: 'notPublished', current: '2' })
})

test('without a readable authority the result stays uncertain and nothing is published', async t => {
  const { dir, file, comments, recover } = setup(t)
  await worker(file, publishAndDie).closed
  assert.deepEqual(recover({}, 'denied'), { kind: 'denied' })
  assert.deepEqual(recover({}, 'unknown'), { kind: 'uncertain', current: undefined })
  // The same names in another project prove nothing here.
  assert.deepEqual(recover({ repoId: 'example/other' }), { kind: 'uncertain', current: undefined })
  assert.equal(commitEffect({ ...finding, repoId: 'example/other' }, pullRequest(file, body)), 'uncertain')
  renameSync(file, join(dir, 'away'))
  const replacement = { ...finding, holder: 'B', generation: '2', op: 'mine' }
  for (let i = 0; i < 2; i++) {
    assert.deepEqual(recover(), { kind: 'uncertain', current: undefined })
    assert.equal(commitEffect(replacement, pullRequest(file, body)), 'uncertain')
  }
  assert.equal(existsSync(file), false)
  // An empty file in its place is not an authority without receipts.
  writeFileSync(file, '')
  assert.deepEqual(recover(), { kind: 'uncertain', current: undefined })
  assert.equal(commitEffect(replacement, pullRequest(file, body)), 'uncertain')
  renameSync(join(dir, 'away'), file)
  const before = readAuthority(file, repoId)
  assert.deepEqual(recover(), { kind: 'published', receipt: 'finding-7', current: '1' })
  assert.deepEqual(readAuthority(file, repoId), before, 'recovery changes nothing')
  assert.equal(comments().length, 1)
})
