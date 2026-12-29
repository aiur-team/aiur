// node --test components/group-runner/examples/delegate.test.mts
// Real npm install, SQLite, interrupted caller, second client and subject test.
// The session owner, permissions, observation channel and provider are fixtures.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { appendFileSync, chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync,
  renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { isDeepStrictEqual } from 'node:util'
import type { Binding, Provider, Saved, Store } from '../src/public-session.ts'
import type { Receipt, Recovery } from '../src/recovery.ts'

const hash = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex')
const read = (file: string) => JSON.parse(readFileSync(file, 'utf8'))
const write = (file: string, data: unknown) => writeFileSync(file, JSON.stringify(data))
const subject = "import {test} from 'node:test'; import assert from 'node:assert/strict'; test('trim',()=>assert.equal(' x','x'))"

// The fixture owns one exclusive thread and one submission. The reader attests to coverage from its start.
type Intent = { binding: Binding, threadId: string, clientId: string }
type History = {
  account: string, threadId: string, exclusive: boolean, fromStart: boolean, nextCursor: string | null
  turns: { id: string, itemsView: string, items: { type: string, id: string, clientId?: string }[] }[]
}

function originalTurn(intent: Intent, record: Receipt, turnId: string | undefined, history?: History) {
  if (!history || !isDeepStrictEqual(intent.binding, record.binding) || history.account !== intent.binding.account ||
      !intent.threadId || history.threadId !== intent.threadId || record.session !== intent.threadId ||
      history.exclusive !== true || history.fromStart !== true || history.nextCursor !== null ||
      record.turn !== 1 || !turnId || history.turns.length !== 1) return false
  const [turn] = history.turns
  if (turn.id !== turnId || turn.itemsView !== 'full') return false
  const [input, ...rest] = turn.items
  return !!input?.id && input.type === 'userMessage' && !!intent.clientId && input.clientId === intent.clientId &&
    !rest.some(item => item.type === 'userMessage')
}

// Only the parent test loads the packer. The isolated client gets every
// Runner operation from the installed package.
async function client(action: string) {
  const pkg = '@aiur/group-runner/'
  const runner = { ...await import(pkg + 'attempt'), ...await import(pkg + 'session'), ...await import(pkg + 'recovery') }
  assert.ok(!('retireSession' in runner))
  const { reproduceFailure } = await import('./delegate.mjs')
  const path = (name: string) => join(process.argv[4], name)
  const reservations = new DatabaseSync(path('attempts.db'), { readOnly: action !== 'start' })
  // Clients run one at a time. This file is not a concurrent session store.
  const sessions: Store = {
    transact(attempt, decide) {
      const saved: Saved | undefined = existsSync(path('saved')) ? read(path('saved')) : undefined
      if (saved) assert.equal(saved.binding.attempt, attempt)
      const { result, save } = decide(saved)
      if (save) write(path('saved'), save)
      return result
    },
  }
  let permitted = true, inspected = false
  let example: History | undefined
  let cancellations = 0
  function respond(value: unknown) {
    // Recovery catches provider errors. Check side effects after it returns.
    assert.equal(cancellations, 0, 'lookup cannot cancel')
    console.log(JSON.stringify(value))
  }
  const recovery: Recovery = {
    reservations, sessions,
    access() {
      const grant = action === 'status' || !permitted ? 'status' : 'result'
      if (inspected && action === 'late-revoke') permitted = false
      return grant
    },
    async cancel() { cancellations++; assert.fail('lookup cannot cancel') },
    async lookup(binding, _, access) {
      if (action === 'offline') return
      const { turnId, ...record }: Receipt & { turnId?: string } = read(path('receipt'))
      assert.deepEqual(record.binding, binding)
      if (record.turn || existsSync(path('intent'))) {
        const history = example ?? read(path('history'))
        if (!originalTurn(read(path('intent')), record, turnId, history)) return
      }
      if (access === 'status') {
        delete record.outputDigest
        delete record.answerRef
        delete record.outcome
      }
      return record
    },
  }
  if (action === 'launch-status') {
    const reader: Recovery = { ...recovery, access: () => 'status' }
    respond(await runner.recoverAttempt(process.argv[5], 0, reader))
    return
  }
  const job = read(path('job'))
  if (action === 'histories') {
    const cases: Record<string, History> = read(path('cases'))
    for (const [name, candidate] of Object.entries(cases)) {
      example = candidate
      assert.equal(await runner.recoverAttempt(job.key, 0, recovery), 'uncertain', name)
    }
    respond(Object.keys(cases))
    return
  }
  if (action !== 'start') {
    const result = await reproduceFailure(runner, job, { kind: 'recover', recovery,
      observe() {
        if (action === 'revoked') permitted = false
        inspected = true
        appendFileSync(path('reads'), '1')
        return read(path('observation'))
      },
    })
    respond(result)
    return
  }
  const payload = () => {
    const row = reservations.prepare('SELECT binding FROM attempts WHERE key=?').get(job.key)
    const [inputHash, revision, deadlineMs, limitRef] = JSON.parse(String(row?.binding))
    return { inputHash, revision, deadlineMs, limitRef }
  }
  let opened: Binding
  const provider: Provider = {
    async open(binding) {
      opened = binding
      appendFileSync(path('starts'), '1')
      if (job.loseOpen) {
        write(path('receipt'), { binding, ...payload(), disposition: 'Started', session: 'accepted', turn: 0, events: [] })
        process.exit(73)
      }
      return 'original'
    },
    async find() { assert.fail('no second session') },
    async restrict(session, rules) {
      const effort = job.lowerEffort ? 'low' : 'high'
      return { session, role: opened.role, model: opened.model, effort, revision: job.revision, ...rules }
    },
    async receipts() { return [] },
    async deliver() { assert.fail('no skills in this synthetic example') },
    async turn(session, input) {
      const clientId = randomUUID()
      write(path('intent'), { binding: opened, threadId: session, clientId } satisfies Intent)
      appendFileSync(path('turns'), '1')
      const turnId = randomUUID()
      write(path('accepted'), { account: opened.account, threadId: session, exclusive: true, fromStart: true, nextCursor: null,
        turns: [{ id: turnId, itemsView: 'full', items: [{ type: 'userMessage', id: randomUUID(), clientId }] }],
      } satisfies History)
      assert.ok(input.remainingMs > 0 && input.remainingMs <= 30_000)
      // The fixture agent can see the task, never the expected file bytes.
      assert.doesNotMatch(input.prompt, /trim: failed/)
      const run = spawnSync(process.execPath, ['--test', '--test-reporter=tap', 'trim.test.mjs'], {
        cwd: path('work'), encoding: 'utf8', timeout: input.remainingMs,
      })
      const name = /^not ok 1 - (\w+)$/m.exec(run.stdout)?.[1]
      assert.equal(name, 'trim', run.stdout + run.stderr)
      assert.equal(run.status, 1)
      const report = name + ': failed\n'
      writeFileSync(path('work/report.txt'), report, { flag: 'wx', mode: 0o600 })
      const answerRef = 'answer-' + opened.attempt
      const publication = { attempt: opened.attempt, turn: 1, answerRef, digest: hash(readFileSync(path('work/report.txt'))) }
      const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: path('work'), encoding: 'utf8', timeout: 3000 })
      assert.equal(head.status, 0)
      write(path('observation'), { attempt: opened.attempt, turn: 1, ...payload(), revision: head.stdout.trim(),
        test: name, subjectExit: run.status, finishedMs: Date.now(), snapshot: path('work'), publication })
      write(path('receipt'), { binding: opened, session, turn: 1, turnId, ...payload(),
        disposition: 'Terminal', exit: 0, outcome: 'answer', answerRef, outputDigest: hash(report),
        events: [] } satisfies Receipt & { turnId: string })
      process.exit(74) // accepted, caller lost before the reply reached Runner
    },
  }
  const result = await reproduceFailure(runner, job, { kind: 'start', recovery, provider })
  respond(result)
}

if (process.argv[2] === 'fixture-client') {
  await client(process.argv[3])
} else test('offline consumer recovers one lost turn and independently verifies the whole task', { timeout: 60_000 }, async t => {
  const { pack } = await import('../../../scripts/packages/pack.mts')
  const { consumerRoot, install } = await import('../../../scripts/packages/isolated.mts')
  const root = consumerRoot()
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const bundles = pack(mkdtempSync(join(root, 'pack-')), ['group-runner'])
  assert.deepEqual(bundles.map(b => b.owner.manifest.name), ['@aiur/group-runner'])
  const app = install(root, bundles)
  t.diagnostic('@aiur/group-runner ' + bundles[0].size + ' bytes ' + bundles[0].integrity)
  const path = (name: string) => join(app, name)
  mkdirSync(path('start'))
  mkdirSync(path('work'))
  const env = { PATH: process.env.PATH, HOME: root, TMPDIR: root }
  function invoke(cwd: string, bin: string, args: string[], exit = 0) {
    const result = spawnSync(bin, args, { cwd, env, encoding: 'utf8', timeout: 20_000 })
    assert.ifError(result.error)
    assert.equal(result.status, exit, result.stdout + result.stderr)
    return result.stdout
  }
  for (const [source, file] of [['./delegate.mts', 'delegate.mjs'], ['./delegate.test.mts', 'client.mjs']]) {
    writeFileSync(path(file), stripTypeScriptTypes(readFileSync(new URL(source, import.meta.url), 'utf8')))
  }
  // B is an empty working directory. Only the installed client, independent
  // records and the now quiescent fixture workspace are shared.
  const second = join(root, 'second')
  mkdirSync(second)
  const call = (action: string, exit = 0, ...args: string[]) => {
    const start = action === 'start'
    const permissions = ['--permission', '--allow-fs-read=' + app, '--allow-fs-write=' + (start ? app : path('reads'))]
    if (start) permissions.push('--allow-child-process')
    return invoke(start ? app : second, process.execPath,
      [...permissions, path('client.mjs'), 'fixture-client', action, app, ...args], exit)
  }
  const recover = () => JSON.parse(call('recover'))
  const git = (...args: string[]) => invoke(path('work'), 'git', args)
  git('init', '--quiet', '--template=')
  writeFileSync(path('work/trim.test.mjs'), subject)
  git('add', 'trim.test.mjs')
  git('-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'subject')
  const revision = git('rev-parse', 'HEAD').trim()
  writeFileSync(path('work/untracked'), 'preserve this')
  cpSync(path('work'), path('start'), { recursive: true })
  const job = { key: 'one', baseline: path('start'), revision, deadlineMs: Date.now() + 30_000,
    route: 'local', account: 'fixture', model: 'test', effort: 'high', role: 'worker', limitRef: 'test-only' }
  for (const patch of [{ deadlineMs: Date.now() - 1 }, { deadlineMs: job.deadlineMs + 0.5 },
    { generation: 'g1' }, { funding: 'unbound' }, { key: 'x\0y' }, { key: '\ud800' }, { route: ' ' }, { effort: ' ' }]) {
    write(path('job'), { ...job, ...patch })
    assert.equal(JSON.parse(call('start')).kind, 'unverified')
  }
  assert.ok(!existsSync(path('starts')))
  const empty = new DatabaseSync(path('attempts.db'), { readOnly: true })
  try { assert.equal(empty.prepare("SELECT name FROM sqlite_master WHERE name='attempts'").get(), undefined) }
  finally { empty.close() }
  write(path('job'), { ...job, key: 'downgrade', lowerEffort: true })
  assert.equal(JSON.parse(call('start')).reason, 'unsupported')
  assert.equal(read(path('saved')).binding.effort, 'high')
  assert.ok(!existsSync(path('turns')))
  rmSync(path('saved'))
  rmSync(path('starts'))
  const lost = { ...job, effort: undefined, key: 'lost', loseOpen: true }
  write(path('job'), lost)
  call('start', 73)
  const admission = read(path('saved'))
  assert.equal(admission.session, undefined)
  assert.equal(recover().kind, 'unverified')
  // B has the original key and the shared owners. A never saved a provider handle.
  rmSync(path('job'))
  const status = () => JSON.parse(call('launch-status', 0, lost.key))
  const started = { attempt: admission.binding.attempt, disposition: 'Started', events: [] }
  assert.deepEqual(status(), started)
  renameSync(path('receipt'), path('unavailable'))
  assert.equal(status(), 'uncertain')
  write(path('job'), lost)
  assert.deepEqual(JSON.parse(call('start')), { kind: 'recover', attempt: started.attempt, reason: 'already admitted' })
  rmSync(path('job'))
  renameSync(path('unavailable'), path('receipt'))
  assert.deepEqual(status(), started)
  assert.deepEqual(read(path('saved')), admission)
  rmSync(path('saved'))
  assert.equal(status(), 'uncertain') // A receipt alone cannot replace the shared binding.
  assert.equal(readFileSync(path('starts'), 'utf8'), '1')
  assert.ok(!existsSync(path('turns')))
  // A fresh isolated task, with its own session store.
  rmSync(path('starts'))
  write(path('job'), job)
  call('start', 74)
  const receipt = read(path('receipt'))
  assert.equal(receipt.binding.effort, 'high')
  assert.deepEqual(recover(), { kind: 'unverified' }, 'missing history cannot tie the accepted turn to the original input')
  const turnStatus = () => JSON.parse(call('launch-status', 0, job.key))
  assert.equal(turnStatus(), 'uncertain')
  writeFileSync(path('history'), '{"turns":[')
  assert.equal(turnStatus(), 'uncertain', 'truncated history must not terminate the reader')
  const intent: Intent = read(path('intent')), accepted: History = read(path('accepted'))
  assert.deepEqual(intent.binding, receipt.binding)
  const [turn] = accepted.turns, [first] = turn.items
  assert.equal(turn.id, receipt.turnId)
  assert.equal(first.clientId, intent.clientId)
  assert.notEqual(first.id, first.clientId)
  const other = { ...first, id: 'other', clientId: 'another' }
  const steering = [other, first]
  assert(steering.some(item => item.clientId === intent.clientId), 'a label search would wrongly confirm a steering input')
  const one = (patch: Partial<typeof turn>) => ({ ...accepted, turns: [{ ...turn, ...patch }] })
  const cases: Record<string, History> = {
    empty: { ...accepted, turns: [] },
    fallback: { ...accepted, threadId: 'replacement' },
    account: { ...accepted, account: 'different' },
    shared: { ...accepted, exclusive: false },
    tail: { ...accepted, fromStart: false },
    page: { ...accepted, nextCursor: 'more' },
    summary: one({ itemsView: 'summary' }),
    unloaded: one({ itemsView: 'notLoaded', items: [] }),
    differentTurn: one({ id: 'other' }),
    laterTurn: { ...accepted, turns: [turn, { ...turn, id: 'other' }] },
    missing: one({ items: [] }),
    differentInput: one({ items: [other] }),
    noLabel: one({ items: [{ ...first, clientId: undefined }] }),
    noIdentity: one({ items: [{ ...first, id: '' }] }),
    output: one({ items: [{ ...first, type: 'agentMessage' }] }),
    steering: one({ items: steering }),
    duplicate: one({ items: [first, { ...first, id: 'second' }] }),
    extraInput: one({ items: [first, other] }),
  }
  write(path('cases'), cases)
  assert.deepEqual(JSON.parse(call('histories')), Object.keys(cases))
  t.diagnostic(Object.keys(cases).length + ' incomplete or conflicting histories remained uncertain in one offline reader')
  assert.ok(!existsSync(path('reads')))
  // History becomes available after the reply was lost. Neither the key nor the original deadline changes.
  renameSync(path('accepted'), path('history'))
  assert.deepEqual(turnStatus(), { attempt: receipt.binding.attempt, disposition: 'Terminal', events: [] })
  write(path('intent'), { ...intent, binding: { ...intent.binding, role: 'other' } })
  assert.equal(turnStatus(), 'uncertain')
  write(path('intent'), intent)
  write(path('receipt'), { ...receipt, turnId: undefined })
  assert.equal(turnStatus(), 'uncertain')
  write(path('receipt'), receipt)
  assert.equal(JSON.parse(call('start')).kind, 'recover')
  assert.equal(JSON.parse(call('offline')).kind, 'unverified')
  assert.equal(JSON.parse(call('status')).kind, 'unverified')
  assert.ok(!existsSync(path('reads')))
  const result = { kind: 'verified', attempt: receipt.binding.attempt, digest: hash('trim: failed\n') }
  assert.deepEqual(recover(), result)
  assert.deepEqual(recover(), result)
  assert.equal(readFileSync(path('reads'), 'utf8'), '11')
  assert.equal(JSON.parse(call('revoked')).kind, 'unverified')
  assert.equal(JSON.parse(call('late-revoke')).kind, 'unverified')
  const refuse = () => assert.equal(recover().kind, 'unverified')
  for (const patch of [{ key: 'wrong' }, { model: 'new' }, { deadlineMs: job.deadlineMs + 1 },
    { effort: 'low' }, { effort: undefined }, { generation: 'g1' }, { funding: 'unbound' }]) {
    write(path('job'), { ...job, ...patch })
    refuse()
  }
  write(path('job'), job)
  for (const patch of [{ turn: 2 }, { revision: 'other' }, { exit: 1 }, { exit: undefined },
    { outcome: 'turn-exception' }, { session: 'other' }, { disposition: 'Started', exit: undefined },
    { outputDigest: hash('wrong') }]) {
    write(path('receipt'), { ...receipt, ...patch })
    refuse()
  }
  write(path('receipt'), receipt)
  const observation = read(path('observation'))
  const { publication } = observation
  for (const proof of [undefined, { ...publication, attempt: 'another' }, { ...publication, turn: 2 },
    { ...publication, answerRef: 'earlier' }, { ...publication, digest: hash('wrong') }]) {
    write(path('observation'), { ...observation, publication: proof })
    refuse()
    assert.equal(read(path('receipt')).exit, 0)
  }
  for (const patch of [{ attempt: 'another' }, { turn: 2 }, { revision: 'old' }, { subjectExit: 0 },
    { test: 'unrelated' }, { test: undefined }, { finishedMs: job.deadlineMs + 1 }]) {
    write(path('observation'), { ...observation, ...patch })
    refuse()
  }
  write(path('observation'), { ...observation, deadlineMs: job.deadlineMs + 1 })
  write(path('job'), { ...job, deadlineMs: job.deadlineMs + 1 })
  refuse() // changing both the observer and the job cannot extend a saved reservation
  write(path('job'), job)
  write(path('observation'), observation)
  const saved = read(path('saved'))
  rmSync(path('saved'))
  refuse()
  assert.equal(JSON.parse(call('start')).kind, 'recover')
  write(path('saved'), saved)
  for (const name of ['trim.test.mjs', 'untracked', '.git/HEAD', '.git/config', 'extra']) {
    writeFileSync(path('work/' + name), 'changed')
    refuse()
    assert.equal(readFileSync(path('work/' + name), 'utf8'), 'changed')
    if (name === 'extra') rmSync(path('work/extra'))
    else copyFileSync(path('start/' + name), path('work/' + name))
  }
  chmodSync(path('work/untracked'), 0o755)
  refuse()
  copyFileSync(path('start/untracked'), path('work/untracked'))
  assert.deepEqual(recover(), result)
  const output = path('work/report.txt')
  chmodSync(output, 0o700)
  refuse()
  chmodSync(output, 0o600)
  for (const wrong of ['trim: passed\n', 'trim: failed\r\n']) {
    writeFileSync(output, wrong)
    write(path('receipt'), { ...receipt, outputDigest: hash(wrong) })
    write(path('observation'), { ...observation, publication: { ...publication, digest: hash(wrong) } })
    refuse()
  }
  write(path('observation'), observation)
  write(path('receipt'), receipt)
  rmSync(output)
  refuse()
  writeFileSync(path('elsewhere'), 'trim: failed\n')
  symlinkSync('../elsewhere', output)
  refuse()
  assert.equal(readFileSync(path('starts'), 'utf8'), '1')
  assert.equal(readFileSync(path('turns'), 'utf8'), '1')
  t.diagnostic('one start per key, no retry, repeatable authorized reads. Provider recovery remains unverified live.')
})
