// One question, answered from a terminal and from the widget, on hosts that come and go.
// The Request service and the widget are real. The terminal, the HTTP port, the page and the identities are simulated.
// A SQLite file stands in for the shared authority. No notification is sent and no browser is used.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { deserialize, serialize } from 'node:v8'
import { request as questions, type Authority, type Project, type Question } from '../request-service/open.ts'
import { request as answers, type Response, type ResponseAuthority } from '../request-service/respond.ts'
import { renderRequest, type RequestClient } from '../request-widget/card.ts'

type Caller = { project: string, user: string }

/** The shared authority for one signed-in caller. The file knows who belongs to which project. */
function connect(file: string, { project, user }: Caller) {
  function transact<T>(decide: (saved: Project) => T): T | 'forbidden' | 'unavailable' {
    if (!existsSync(file)) return 'unavailable'
    const db = new DatabaseSync(file, { timeout: 5000 })
    try {
      db.exec('begin immediate')
      if (!db.prepare('select 1 from members where project = ? and user = ?').get(project, user)) return 'forbidden'
      const saved = deserialize(db.prepare('select state from projects where id = ?').get(project)!.state as Uint8Array) as Project
      const result = decide(saved)
      db.prepare('update projects set state = ? where id = ?').run(serialize(saved), project)
      db.exec('commit')
      return result
    } finally { db.close() } // This also rolls back what was not committed.
  }
  const signer = { kind: 'user', id: user } as const
  const reads: Authority = { transact: (_, decide) => transact(saved => decide(saved, user, 100, signer)) }
  const writes: ResponseAuthority = { transact: (_, decide) => transact(saved => decide(saved, signer)) }
  return { reads, writes }
}

type Step = { id: string, request?: string }
/**
 * Decide what a workflow may do after a restart, only by reading. A step waits for its own request and for nothing else.
 * A plan that links a step to the question of another step is out of date, and gets no decision from it.
 * `changed` names answers that differ from the choice that shipped provisionally, with one stable key each.
 */
function resumeReview(reads: Authority, steps: readonly Step[]) {
  const runnable: string[] = [], waiting: { step: string, reason: string }[] = [], decisions: object[] = [], changed: { key: string, choice: string }[] = []
  for (const { id, request } of steps) {
    if (request === undefined) { runnable.push(id); continue }
    const question = questions.read(reads, request)
    if (typeof question === 'string') { waiting.push({ step: id, reason: question }); continue }
    const { revision, command, evidenceHash, blocking, provisionalOption, requiredEffect } = question
    // An answer releases only the step that its question names.
    if (blocking && requiredEffect?.step !== id) { waiting.push({ step: id, reason: 'question for ' + requiredEffect?.step }); continue }
    if (command) decisions.push({ request, revision, evidenceHash, ...command })
    if (!blocking && command && command.choice !== provisionalOption) changed.push({ key: JSON.stringify([request, revision]), choice: command.choice })
    if (!blocking || command?.choice === 'approve') runnable.push(id)
    else waiting.push({ step: id, reason: command ? 'answered: ' + command.choice : 'open' })
  }
  return { runnable, waiting, decisions, changed }
}

function setup(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'request-host-')), file = join(root, 'shared.sqlite')
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const db = new DatabaseSync(file), empty: Project = { history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [] }
  db.exec('create table members (project text, user text); create table projects (id text primary key, state blob not null)')
  for (const id of ['P', 'Q']) db.prepare('insert into projects values (?, ?)').run(id, serialize(empty))
  for (const [project, user] of [['P', 'writer'], ['P', 'creator'], ['Q', 'writer'], ['Q', 'guest']]) db.prepare('insert into members values (?, ?)').run(project, user)
  db.close()
  const as = (user: string, project = 'P') => connect(file, { project, user })
  function open(revision = 1, change: Partial<Question> = {}, project = 'P') {
    const receipt = questions.open(as('writer', project).reads, { request_id: 'design', revision, key: 'ask-' + (change.request_id ?? '') + revision, question: 'Ship this design?', evidenceHash: 'image-' + revision,
      options: ['approve', 'revise'], responder: { user: 'creator' }, blocking: true, requiredEffect: { step: 'publish', reason: 'needs sign-off' }, ...change })
    assert.equal(typeof receipt, 'object')
  }
  /** Notices are one per opened revision and one per Command, so they count every write. */
  const notices = () => as('creator').reads.transact('request:read', saved => saved.notifications.size)
  const resume = (user = 'creator', project = 'P', steps: Step[] = [{ id: 'publish', request: 'design' }, { id: 'audio' }]) => resumeReview(as(user, project).reads, steps)
  const stillOpen = () => {
    const list = questions.list(as('creator').reads, { limit: 10 })
    assert.ok(typeof list === 'object')
    return list.items.map(({ request_id, revision }) => [request_id, revision])
  }
  return { root, file, as, open, notices, resume, stillOpen }
}

/** The terminal command of one host in its own process. `lost` kills it after the commit and before it prints. */
function terminal(host: string, file: string, action: 'respond' | 'show', input: object, { user = 'creator', project = 'P', lost = false } = {}) {
  const from = (path: string) => JSON.stringify(new URL(path, import.meta.url).href)
  // The child gets the code of connect, not this file, or it would start the tests again.
  const source = `import { existsSync } from 'node:fs'; import { DatabaseSync } from 'node:sqlite'; import { deserialize, serialize } from 'node:v8'
    import { request as questions } from ${from('../request-service/open.ts')}; import { request as answers } from ${from('../request-service/respond.ts')}
    ${connect.toString()}
    const [file, caller, action, input, lost] = JSON.parse(process.argv[1]), { reads, writes } = connect(file, caller)
    const reply = action === 'respond' ? answers.respond(writes, input) : questions.read(reads, input.request_id, input.revision, input.answer)
    if (lost) process.kill(process.pid, 'SIGKILL')
    console.log(JSON.stringify(reply))`
  const { stdout, stderr, signal } = spawnSync(process.execPath, ['--input-type=module', '--eval', source, JSON.stringify([file, { project, user }, action, input, lost])],
    { cwd: host, encoding: 'utf8', timeout: 10_000 })
  assert.equal(signal, lost ? 'SIGKILL' : null, stderr)
  return lost ? undefined : JSON.parse(stdout)
}

/** Only what the widget uses of a page. */
class Element {
  tag: string
  constructor(tag = 'main') { this.tag = tag }
  ownerDocument = { createElement: (tag: string) => new Element(tag) }
  children: Element[] = []
  style = {}
  textContent = ''
  disabled = false
  onclick?: () => void | Promise<void>
  setAttribute() {}
  append(...nodes: Element[]) { this.children.push(...nodes) }
  replaceChildren(...nodes: Element[]) { this.children = nodes }
  contains(node: Element): boolean { return node === this || this.children.some(child => child.contains(node)) }
  all(): Element[] { return [this, ...this.children.flatMap(child => child.all())] }
}

/** One open widget with its own page and HTTP port. `port` can delay, lose or replace a reply. */
async function widget({ as }: ReturnType<typeof setup>, port: (send: () => ReturnType<typeof answers.respond>) => ReturnType<NonNullable<RequestClient['submit']>> = send => send(), id = 'design') {
  const page = new Element(), { reads, writes } = as('creator'), sent: Response[] = []
  const card = renderRequest(page as unknown as HTMLElement, id, {
    read(id) {
      const question = questions.read(reads, id)
      if (typeof question === 'string') return question === 'forbidden' ? question : 'unavailable'
      return { ...question, recommendation: 'approve', tradeoff: 'A later change costs a day', previews: question.options.map(choice => ({ choice, description: 'Shows ' + choice })) }
    },
    submit(answer) { sent.push(answer); return port(() => answers.respond(writes, answer)) },
  })
  await card.ready
  const button = (label: string) => page.all().find(node => node.tag === 'button' && node.textContent === label)!
  return { card, sent, says: (text: string) => page.all().some(node => node.textContent.includes(text)),
    async confirm(choice: string) { await button(choice).onclick!(); await button('Confirm choice').onclick!() } }
}

test('a choice confirmed in the widget survives a lost reply, and the terminal recovers its one receipt', async t => {
  const world = setup(t), { root, file, open, notices, resume } = world
  open()
  assert.deepEqual(resume(), { runnable: ['audio'], waiting: [{ step: 'publish', reason: 'open' }], decisions: [], changed: [] })
  const first = await widget(world, send => { send(); throw new Error('connection lost') })
  await first.confirm('approve')
  assert.ok(first.says('Response unconfirmed'))
  const answer = first.card.submission()!
  const saved = resume().decisions
  // The service starts again on a host without files. The same key gives the original receipt, any number of times.
  const host = join(root, 'b')
  mkdirSync(host)
  const reply = terminal(host, file, 'respond', answer)
  assert.deepEqual(terminal(host, file, 'respond', answer), reply)
  assert.deepEqual(saved, [{ request: 'design', revision: 1, evidenceHash: 'image-1', choice: 'approve', responder: 'creator', command_id: reply.command_id, receipt: reply.receipt }])
  const { request_id, revision, ...sent } = answer
  assert.equal(terminal(host, file, 'show', { request_id, revision, answer: sent }).submission, 'matched')
  // Another choice under this key, or a second answer, changes nothing.
  assert.equal(terminal(host, file, 'respond', { ...answer, choice: 'revise' }), 'conflict')
  assert.equal(terminal(host, file, 'respond', { ...answer, key: 'other' }), 'conflict')
  assert.deepEqual([notices(), resume().runnable], [2, ['publish', 'audio']])
})

test('after host A and its disk are gone, an empty host B reads who chose what, on which evidence', t => {
  const { root, file, open, notices, resume } = setup(t), a = join(root, 'a'), b = join(root, 'b')
  open()
  open(1, { evidenceHash: 'image-of-Q' }, 'Q')
  for (const host of [a, b]) mkdirSync(host)
  assert.equal(terminal(a, file, 'respond', { request_id: 'design', revision: 1, choice: 'approve', key: 'k' }, { lost: true }), undefined)
  rmSync(a, { recursive: true })
  const { command, evidenceHash, revision } = terminal(b, file, 'show', { request_id: 'design' })
  assert.deepEqual([command.choice, command.responder, revision, evidenceHash], ['approve', 'creator', 1, 'image-1'])
  assert.deepEqual([readdirSync(b), notices()], [[], 2])
  // Q has a request with the same name. Its people see their own, and nobody reads across.
  assert.equal(terminal(b, file, 'show', { request_id: 'design' }, { user: 'guest' }), 'forbidden')
  assert.deepEqual(resume('guest').waiting, [{ step: 'publish', reason: 'forbidden' }])
  assert.equal(terminal(b, file, 'show', { request_id: 'design' }, { user: 'guest', project: 'Q' }).evidenceHash, 'image-of-Q')
  assert.deepEqual(resume('guest', 'Q').waiting, [{ step: 'publish', reason: 'open' }])
})

test('without the history the dependent step waits, other work runs and nothing is sent again', t => {
  const { root, file, as, open, notices, resume } = setup(t)
  open()
  assert.equal(typeof answers.respond(as('creator').writes, { request_id: 'design', revision: 1, choice: 'approve', key: 'k' }), 'object')
  const lost = { runnable: ['audio'], waiting: [{ step: 'publish', reason: 'unavailable' }], decisions: [], changed: [] }
  renameSync(file, join(root, 'away'))
  for (let i = 0; i < 3; i++) assert.deepEqual(resume(), lost)
  assert.equal(existsSync(file), false, 'no empty authority takes its place')
  assert.equal(questions.list(as('creator').reads, { limit: 10 }), 'unavailable', 'an unreadable list is not an empty one')
  renameSync(join(root, 'away'), file)
  // A known hole in the history is not an answer either.
  as('writer').reads.transact('request:open', saved => { saved.gaps.push('page 2') })
  assert.deepEqual(resume(), lost)
  as('writer').reads.transact('request:open', saved => { saved.gaps.length = 0 })
  assert.deepEqual([resume().runnable, notices()], [['publish', 'audio'], 2])
})

test('a widget from before a revision cannot answer it, and the open decision stays in the list', async t => {
  const world = setup(t), { open, notices, resume, stillOpen } = world
  open()
  const old = await widget(world)
  open(2)
  await old.confirm('approve')
  assert.ok(old.says('Stale or unavailable'))
  assert.deepEqual([old.sent, old.card.submission(), stillOpen()], [[], undefined, [['design', 2]]])
  // The next revision arrives after the widget checked and before the writer decides.
  const current = await widget(world, send => { open(3); return send() })
  await current.confirm('approve')
  assert.ok(current.says('Stale choice'))
  assert.deepEqual([current.sent.length, notices(), stillOpen()], [1, 3, [['design', 3]]])
  assert.deepEqual(resume().waiting, [{ step: 'publish', reason: 'open' }])
  await (await widget(world)).confirm('approve')
  assert.deepEqual([resume().runnable, stillOpen()], [['publish', 'audio'], []])
})

test('two presenters that confirm together record one choice, and both can see which', async t => {
  const world = setup(t), { open, notices, resume } = world
  open()
  // Hold both replies until both presenters have passed their last check.
  let ready = 0
  const { promise, resolve } = Promise.withResolvers<void>()
  const together = async (send: () => ReturnType<typeof answers.respond>) => { if (++ready === 2) resolve(); await promise; return send() }
  const [left, right] = [await widget(world, together), await widget(world, together)]
  await Promise.all([left.confirm('approve'), right.confirm('revise')])
  const winners = [left, right].filter(one => one.says('Recorded choice'))
  assert.equal(winners.length, 1)
  assert.equal([left, right].filter(one => one.says('Stale choice · Reopen the request')).length, 1)
  const [decision] = resume().decisions as { choice: string, receipt: string }[]
  assert.deepEqual([decision.choice, decision.receipt], [winners[0].sent[0].choice, winners[0].card.submission()!.receipt])
  for (let i = 0; i < 2; i++) assert.ok((await widget(world)).says('Recorded choice · ' + decision.choice))
  assert.equal(notices(), 2)
})

test('a terminal that returns after a revision gets its old receipt, which releases nothing', t => {
  const { root, file, open, notices, resume, stillOpen } = setup(t), answer = { request_id: 'design', revision: 1, choice: 'approve', key: 'k' }
  open()
  terminal(root, file, 'respond', answer, { lost: true })
  assert.deepEqual(resume().runnable, ['publish', 'audio'])
  // The new export has the same bytes. It is a new question all the same.
  open(2, { evidenceHash: 'image-1' })
  const receipt = terminal(root, file, 'respond', answer)
  assert.deepEqual([receipt.revision, receipt.choice], [1, 'approve'])
  assert.deepEqual([resume().waiting, stillOpen()], [[{ step: 'publish', reason: 'open' }], [['design', 2]]])
  assert.equal(terminal(root, file, 'respond', { ...answer, key: 'late' }), 'stale')
  assert.equal(terminal(root, file, 'respond', { ...answer, revision: 2 }), 'conflict', 'one key belongs to one answer')
  assert.deepEqual([notices(), stillOpen()], [3, [['design', 2]]])
})

test('an answer that asks for changes keeps its step waiting, and one approval releases one step', t => {
  const { as, open, resume, stillOpen } = setup(t), { writes } = as('creator')
  const steps = [{ id: 'publish', request: 'design' }, { id: 'credits', request: 'names' }, { id: 'audio' }]
  open()
  open(1, { request_id: 'names', requiredEffect: { step: 'credits', reason: 'needs names' } })
  answers.respond(writes, { request_id: 'design', revision: 1, choice: 'revise', key: 'a' })
  answers.respond(writes, { request_id: 'names', revision: 1, choice: 'approve', key: 'b' })
  const { runnable, waiting } = resume('creator', 'P', steps)
  assert.deepEqual([runnable, waiting], [['credits', 'audio'], [{ step: 'publish', reason: 'answered: revise' }]])
  assert.deepEqual(resume('creator', 'P', steps).changed, [], 'nothing shipped before the answer')
  open(2)
  assert.deepEqual([resume('creator', 'P', steps).waiting, stillOpen()], [[{ step: 'publish', reason: 'open' }], [['design', 2]]])
  answers.respond(writes, { request_id: 'design', revision: 2, choice: 'approve', key: 'c' })
  assert.deepEqual(resume('creator', 'P', steps).runnable, ['publish', 'credits', 'audio'])
})

test('an approval never releases another step that an old plan links to it', t => {
  const { as, open, resume } = setup(t)
  open()
  const old = [{ id: 'delete assets', request: 'design' }, { id: 'publish', request: 'design' }]
  const wait = { step: 'delete assets', reason: 'question for publish' }
  assert.deepEqual(resume('creator', 'P', old).waiting, [wait, { step: 'publish', reason: 'open' }])
  answers.respond(as('creator').writes, { request_id: 'design', revision: 1, choice: 'approve', key: 'a' })
  const { runnable, waiting, decisions } = resume('creator', 'P', old)
  assert.deepEqual([runnable, waiting, decisions.length], [['publish'], [wait], 1])
  // A new revision can move the question to another step. The old step then waits, even after the approval.
  open(2, { requiredEffect: { step: 'delete assets', reason: 'needs sign-off' } })
  answers.respond(as('creator').writes, { request_id: 'design', revision: 2, choice: 'approve', key: 'b' })
  assert.deepEqual([resume('creator', 'P', old).runnable, resume().waiting], [['delete assets'], [{ step: 'publish', reason: 'question for delete assets' }]])
})

test('after a provisional delivery the same answer creates nothing, and another answer creates one follow-up', t => {
  const { as, open, resume } = setup(t), { writes } = as('creator'), intake = new Map<string, string>()
  const steps = [{ id: 'label', request: 'label' }, { id: 'color', request: 'color' }]
  for (const { id } of steps) open(1, { request_id: id, blocking: false, requiredEffect: undefined, provisionalOption: 'approve' })
  const deliver = () => { for (const { key, choice } of resume('creator', 'P', steps).changed) intake.set(key, choice) }
  deliver()
  assert.deepEqual([intake.size, resume('creator', 'P', steps).runnable], [0, ['label', 'color']], 'an open question holds nothing')
  answers.respond(writes, { request_id: 'label', revision: 1, choice: 'approve', key: 'a' })
  answers.respond(writes, { request_id: 'color', revision: 1, choice: 'revise', key: 'b' })
  for (let i = 0; i < 3; i++) deliver()
  assert.deepEqual([...intake], [['["color",1]', 'revise']])
})

test('a lost revise reply leaves one author task and no unanswered question until B2', async t => {
  const world = setup(t)
  const { root, file, open, as, notices, stillOpen } = world
  const pending = (actor = 'writer', project = 'P') => questions.revisions({ project, ...as(actor, project).reads }, { limit: 5 })
  const ask = (request_id: string, revision: number) => open(revision, { request_id, evidenceHash: 'same' })
  const a = { request_id: 'A', revision: 1, key: 'a', choice: 'approve' }
  const b = { request_id: 'B', revision: 1, key: 'b', choice: 'revise' }
  const empty = { project: 'P', items: [], coverage: { complete: true, gaps: [] } }
  ask('A', 1)
  ask('B', 1)
  assert.equal(typeof terminal(root, file, 'respond', a), 'object')
  assert.deepEqual([stillOpen(), pending()], [[['B', 1]], empty])
  const hostA = join(root, 'A'), hostB = join(root, 'B')
  for (const host of [hostA, hostB]) mkdirSync(host)
  terminal(hostA, file, 'respond', b, { lost: true })
  rmSync(hostA, { recursive: true })
  const saved = pending()
  assert.ok(typeof saved === 'object')
  const command = terminal(hostB, file, 'respond', b)
  assert.ok((await widget(world, undefined, 'B')).says('Recorded choice · revise'))
  assert.deepEqual([stillOpen(), notices(), pending()], [[], 4, saved])
  assert.deepEqual(saved.items, [{ reference: saved.items[0].reference, author: 'writer', command_id: command.command_id,
    request_id: 'B', revision: 1, evidenceHash: 'same', step: 'publish' }])
  assert.equal(pending('guest'), 'forbidden')
  assert.deepEqual(pending('writer', 'Q'), { ...empty, project: 'Q' })
  ask('B', 2)
  assert.deepEqual(terminal(root, file, 'respond', b), command, 'the old receipt still belongs to B1')
  assert.equal(terminal(root, file, 'respond', { ...b, key: 'late', choice: 'approve' }), 'stale')
  assert.deepEqual([stillOpen(), pending(), notices()], [[['B', 2]], empty, 5])
  const replacement = await widget(world, undefined, 'B')
  assert.ok(replacement.says('Revision 2'))
  await replacement.confirm('approve')
  assert.ok(replacement.says('Recorded choice · approve'))
  assert.deepEqual([stillOpen(), pending(), notices()], [[], empty, 6])
})
