import assert from 'node:assert/strict'
import test from 'node:test'
import { reviewCard } from '../request-widget/review.ts'
import { request, type Project, type Question, type Authority } from './open.ts'
import { request as answers, type ResponseAuthority, type Responder } from './respond.ts'
import type { Review } from './review.ts'

const cards = [{ id: 'one', label: 'Option A' }, { id: 'two', label: 'Option B' }]
const question = {
  request_id: 'layout', key: 'open', revision: 1, question: 'What should change?', options: [],
  review: { mode: 'single' as const, cards }, evidenceHash: 'mock-v1', responder: { user: 'creator', executor: 'exec' },
  blocking: true, requiredEffect: { step: 'mock', reason: 'First review' },
}
const no = { likes: [], dislikes: cards.map(({ id }) => ({ id, reason: 'No' })), reviewAgain: false }
const picks = { likes: [{ id: 'two', note: 'Clear' }, { id: 'one' }], primary: 'two', dislikes: [], reviewAgain: false }

function host() {
  const state: Project = { history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [] }
  const signer: Responder = { id: 'creator', kind: 'user' }
  const read: Authority & { project: string } = {
    project: 'game', transact: (_, apply) => apply(state, signer.id, 100, signer),
  }
  const write: ResponseAuthority & { project: string } = {
    project: 'game', transact: (_, apply) => apply(state, signer),
  }
  return { state, read, write }
}

test('never silently downgrade a review to a recommended option', () => {
  const { state, read } = host()
  const mixed = { ...question, options: cards.map(c => c.id) }
  assert.equal(request.open(read, mixed), 'invalid')
  const { review, ...scalar } = mixed
  for (const extension of [review, { mode: 'single' }, { cards }, { labels: ['A', 'B'] }]) {
    assert.equal(request.open(read, { ...scalar, ...extension }), 'invalid')
  }
  assert.equal(state.receipts.size, 0)
})

test('an explicit empty selection survives a lost reply with no fallback choice or approval', () => {
  for (const review of [no, { ...no, dislikes: [], notes: 'Start over' }, { ...no, dislikes: [] }]) {
    const { state, read, write } = host()
    const opened = request.open(read, question)
    assert.ok(typeof opened === 'object')
    const shown = request.read(read, 'layout')
    assert.ok(typeof shown === 'object')
    assert.deepEqual(shown.review, question.review)
    const id = { request_id: 'layout', revision: 1, key: 'response' }
    assert.equal(answers.respond(write, { ...id, choice: 'one' }), 'invalid')
    const answer = { ...id, optionsHash: shown.optionsHash, review }
    const command = answers.review(write, answer)
    assert.ok(typeof command === 'object')
    assert.ok(!('choice' in command) && !('primary' in command.review))
    assert.deepEqual(command.review, review)
    assert.deepEqual(answers.review(write, { ...answer, review: { ...review, dislikes: review.dislikes.toReversed() } }), command)
    const later = request.read(read, 'layout', 1, { key: id.key, optionsHash: shown.optionsHash, review })
    assert.ok(typeof later === 'object' && !later.command)
    assert.equal(later.submission, 'matched')
    assert.deepEqual(later.reviewCommand?.review, review)
    assert.equal(state.notifications.size, 2)
    assert.equal(state.receipts.size, 2)
  }
})

function prepared(mode: 'single' | 'multiple' = 'single') {
  const env = host()
  const input: Question = { ...question, review: { mode, cards } }
  const opened = request.open(env.read, input)
  assert.ok(typeof opened === 'object')
  const card = request.read(env.read, 'layout')
  assert.ok(typeof card === 'object')
  const pinned = { request_id: 'layout', revision: 1, optionsHash: card.optionsHash, key: 'decide' }
  return { ...env, input, pinned }
}

test('host callbacks cannot turn a scalar revision request into an approval', () => {
  const { read, write } = host()
  const { review, ...scalar } = question
  assert.equal(typeof request.open(read, { ...scalar, options: ['revise', 'approve'] }), 'object')
  const form = { request_id: 'layout', revision: 1, choice: 'revise', key: 'answer' }
  const retry = { ...form }
  const saved = answers.respond({ ...write, transact(permission, decide) {
    form.choice = 'approve'
    return write.transact(permission, decide)
  } }, form)
  assert.ok(typeof saved === 'object')
  assert.equal(saved.choice, 'revise')
  assert.deepEqual(answers.respond(write, retry), saved)
  assert.equal(answers.respond(write, form), 'conflict')
})

test('the submitted verdict and nested ratings belong to the original form', () => {
  const { write, pinned } = prepared()
  const form = { ...pinned, review: { ...structuredClone(picks), verdict: 'revise' as 'revise' | 'approve' } }
  const retry = structuredClone(form)
  const stale = { ...form, optionsHash: 'previous deck' }
  assert.equal(answers.review({ ...write, transact(permission, decide) {
    stale.optionsHash = pinned.optionsHash
    return write.transact(permission, decide)
  } }, stale), 'stale')
  const saved = answers.review({ ...write, transact(permission, decide) {
    form.review.verdict = 'approve'
    form.review.likes[0].note = 'Changed'
    return write.transact(permission, decide)
  } }, form)
  assert.ok(typeof saved === 'object')
  assert.equal(saved.review.verdict, 'revise')
  assert.equal(saved.review.likes.find(card => card.id === 'two')?.note, 'Clear')
  assert.deepEqual(answers.review(write, retry), saved)
  assert.equal(answers.review(write, form), 'conflict')
})

test('opening and reading bind the cards and receipt query before the host callback', () => {
  const { read, write } = host()
  const deck = structuredClone(question)
  const opened = request.open({ ...read, transact(permission, decide) {
    deck.review.cards[0].label = 'A different design'
    return read.transact(permission, decide)
  } }, deck)
  assert.ok(typeof opened === 'object')
  const shown = request.read(read, 'layout')
  assert.ok(typeof shown === 'object')
  assert.deepEqual(shown.review, question.review)
  const query = { key: 'decision', optionsHash: shown.optionsHash, review: structuredClone(picks) }
  assert.equal(typeof answers.review(write, { ...query, request_id: 'layout', revision: 1 }), 'object')
  const result = request.read({ ...read, transact(permission, decide) {
    query.review.likes[0].note = 'Unsaved change'
    return read.transact(permission, decide)
  } }, 'layout', 1, query)
  assert.ok(typeof result === 'object')
  assert.equal(result.submission, 'matched')
})

test('bind both review modes, card order, labels, scope and evidence to the actual display', () => {
  const { input, read, write, state, pinned } = prepared()
  for (const review of [
    { mode: 'single', cards: cards.toReversed() }, { mode: 'multiple', cards },
    { mode: 'single', cards: [cards[0], { ...cards[1], label: 'New label' }] },
  ] as const) {
    assert.equal(request.open(read, { ...input, review }), 'conflict')
    const other = host()
    assert.equal(typeof request.open(other.read, { ...input, review }), 'object')
    assert.equal(answers.review(other.write, { ...pinned, review: picks }), 'stale')
  }
  const second = host()
  assert.equal(typeof request.open({ ...second.read, project: 'other' }, input), 'object')
  assert.equal(answers.review({ ...second.write, project: 'other' }, { ...pinned, review: picks }), 'stale')
  assert.equal(request.read({ ...read, project: 'other' }, 'layout'), 'unavailable')
  assert.equal(answers.review({ ...write, project: 'other' }, { ...pinned, review: picks }), 'unavailable')
  const entry = state.history.get('layout')![0]
  entry.input.evidenceHash = 'different mock'
  assert.equal(request.read(read, 'layout'), 'unavailable')
  assert.equal(answers.review(write, { ...pinned, review: picks }), 'unavailable')
  assert.equal(state.notifications.size, 1)
})

test('refuse ambiguous decks, contradictory answers and accidental extra fields', () => {
  const { read, write, state, input, pinned } = prepared()
  const next = { ...input, revision: 2, key: 'second' }
  for (const deck of [[], [cards[0], cards[0]], [{ id: '', label: 'Blank ID' }], [{ id: '1', label: ' ' }]]) {
    assert.equal(request.open(read, { ...next, review: { mode: 'single', cards: deck } }), 'invalid')
  }
  assert.equal(request.open(read, { ...next, blocking: false, provisionalOption: 'one' }), 'invalid')
  for (const review of [
    { ...no, dislikes: [{ id: 'other' }] }, { ...picks, likes: [{ id: 'two' }, { id: 'two' }] },
    { ...no, primary: 'one' }, { ...picks, primary: 'other' }, { ...picks, primary: undefined },
    { ...picks, dislikes: [{ id: 'one' }] }, { ...picks, choice: 'one' },
    { ...no, verdict: 'approve' as const }, { ...picks, reviewAgain: true, verdict: 'approve' as const },
    { ...no, dislikes: [{ id: 'one', reason: ' ' }] }, { ...no, likes: [{ id: 'two', note: '' }] },
  ]) assert.equal(answers.review(write, { ...pinned, review }), 'invalid')
  const mixed = { ...pinned, choice: 'one', review: picks }
  assert.equal(answers.review(write, mixed), 'invalid')
  assert.equal(answers.respond(write, mixed), 'invalid')
  assert.equal(state.receipts.size, 1)
})

test('the original executor cannot prove or repeat a submission after delegation ends', () => {
  const { state, pinned } = prepared()
  const signer = { kind: 'executor' as const, id: 'exec', delegated: true }
  const write: ResponseAuthority = { project: 'game', transact: (_, apply) => apply(state, signer) }
  const read: Authority = { project: 'game', transact: (_, apply) => apply(state, signer.id, 100, signer) }
  const query = { key: pinned.key, optionsHash: pinned.optionsHash, review: picks }
  const submit = () => answers.review(write, { ...pinned, review: picks })
  const lookup = () => {
    const row = request.read(read, pinned.request_id, pinned.revision, query)
    assert.ok(typeof row === 'object')
    return row.submission
  }
  const receipt = submit()
  assert.ok(typeof receipt === 'object')
  const before = structuredClone(state)
  assert.equal(lookup(), 'matched')
  signer.delegated = false
  assert.equal(submit(), 'forbidden')
  assert.equal(lookup(), 'unknown')
  signer.delegated = true
  assert.deepEqual(submit(), receipt)
  assert.deepEqual(state, before)
})

test('one command and one notification survive ordering, access changes and supersession', () => {
  const { state, read, write, input, pinned } = prepared('multiple')
  const review = { ...picks, notes: 'Use these', verdict: 'approve' as const }
  const sent = { ...pinned, review }
  const saved = answers.review(write, sent)
  assert.ok(typeof saved === 'object')
  assert.deepEqual(saved.review.likes, picks.likes.toReversed())
  assert.equal(saved.review.primary, 'two')
  const before = structuredClone(state)
  assert.deepEqual(answers.review(write, { ...pinned, review: { ...review, likes: picks.likes.toReversed() } }), saved)
  for (const changed of [
    { ...review, notes: 'Different' }, { ...review, primary: 'one' }, { ...review, likes: [{ id: 'two' }] },
    { ...review, likes: [{ id: 'two', note: 'Sharper' }, { id: 'one' }] },
    { ...review, verdict: 'revise' as const },
  ]) assert.equal(answers.review(write, { ...pinned, review: changed }), 'conflict')
  const exec = (delegated: boolean): ResponseAuthority => ({
    project: read.project, transact: (_, apply) => apply(state, { id: 'exec', kind: 'executor', delegated }),
  })
  assert.equal(answers.review(exec(true), sent), 'conflict')
  assert.equal(answers.review(exec(false), sent), 'forbidden')
  assert.equal(answers.review({ ...write, transact: () => 'forbidden' }, sent), 'forbidden')
  assert.deepEqual(state, before)
  const check = { optionsHash: pinned.optionsHash, key: pinned.key, review }
  const lookup = (match: typeof check) => {
    const row = request.read(read, 'layout', 1, match)
    assert.ok(typeof row === 'object')
    return row.submission
  }
  assert.equal(lookup({ ...check, key: 'other' }), 'unknown')
  assert.equal(lookup({ ...check, review: { ...review, primary: 'one' } }), 'unknown')
  assert.equal(lookup(check), 'matched')
  assert.deepEqual(request.list(read, { limit: 1 }), { items: [], coverage: { complete: true, gaps: [] } })
  const legacy = { transact: read.transact }
  const page = request.list(legacy, { limit: 1 })
  assert.ok(typeof page === 'object' && page.items.length === 1)
  assert.equal(request.read(legacy, 'layout'), 'unavailable')
  assert.equal(typeof request.open(read, { ...input, key: 'replace', revision: 2, evidenceHash: 'mock-v2' }), 'object')
  assert.equal(answers.review(write, { ...sent, key: 'new' }), 'stale')
  assert.deepEqual(answers.review(write, sent), saved)
  assert.equal(lookup(check), 'matched')
  assert.equal(state.receipts.size, 3)
})

test('request changes explicitly without picking a card, preserving every reason', () => {
  const { write, read, pinned } = prepared('multiple')
  const review = { ...no, verdict: 'revise' as const, notes: 'Retry', reviewAgain: true }
  const command = answers.review(write, { ...pinned, review })
  assert.ok(typeof command === 'object')
  const work = request.revisions(read, { limit: 1 })
  assert.ok(typeof work === 'object')
  assert.deepEqual(work.items.map(x => x.command_id), [command.command_id])
  for (const changed of [{ ...review, reviewAgain: false }, { ...review, dislikes: [{ id: 'two', reason: 'Dull' }] }]) {
    assert.equal(answers.review(write, { ...pinned, review: changed }), 'conflict')
  }
})

test('a request to review again reaches its author without a verdict, even after the notice is lost', () => {
  const { state, write, read } = host()
  const opener: typeof read = { project: 'game', transact: (_, apply) => apply(state, 'designer', 100) }
  const opened = request.open(opener, { ...question, review: { mode: 'multiple', cards } })
  const shown = request.read(read, 'layout')
  assert.ok(typeof opened === 'object' && typeof shown === 'object')
  const review = { ...no, notes: 'Show me more', reviewAgain: true }
  const work = (viewer = opener) => {
    const page = request.revisions(viewer, { limit: 5 })
    assert.ok(typeof page === 'object')
    return page.items
  }
  const prompts = () => {
    const page = request.list(read, { limit: 5 })
    assert.ok(typeof page === 'object')
    return page.items.length
  }
  assert.deepEqual([work(), prompts()], [[], 1])
  const command = answers.review(write, { request_id: 'layout', revision: 1, key: 'decide', optionsHash: shown.optionsHash, review })
  assert.ok(typeof command === 'object')
  // One notice for the opening and one for the answer. The creator is not asked again.
  assert.deepEqual([...state.notifications.values()], [opened, { request_id: 'layout', revision: 1, receipt: command.receipt }])
  assert.equal(prompts(), 0)
  state.notifications.clear()
  const before = structuredClone(state)
  const [{ reference, ...item }, ...rest] = work()
  assert.deepEqual(rest, [])
  assert.match(reference, /^[0-9a-f]{64}$/)
  assert.deepEqual(item, { request_id: 'layout', revision: 1, author: 'designer', command_id: command.command_id,
    evidenceHash: 'mock-v1', step: 'mock' })
  assert.equal(command.responder, 'creator')
  // The listing stays project-wide. Every authorized reader sees the same opener.
  assert.deepEqual(work(read), work())
  assert.equal('verdict' in command.review, false)
  assert.deepEqual([state, prompts()], [before, 0])
  assert.doesNotMatch(JSON.stringify(work()), /Show me more|decide/)
  const entry = state.history.get('layout')![0]
  entry.input.evidenceHash = 'swapped mock'
  assert.deepEqual(work(), [])
})

test('only an explicit request to look again pages through author work', () => {
  const { state, read, write } = host()
  const answersById: Record<string, Review | undefined> = {
    a: { ...no, reviewAgain: true }, b: { ...no, notes: 'Hmm' }, c: { ...picks, reviewAgain: true },
    d: undefined, e: { ...no, verdict: 'revise' }, f: { ...picks, verdict: 'approve' }, g: { ...no, dislikes: [], reviewAgain: true },
  }
  for (const [request_id, review] of Object.entries(answersById)) {
    assert.equal(typeof request.open(read, { ...question, request_id, key: 'open-' + request_id }), 'object')
    const shown = request.read(read, request_id)
    assert.ok(typeof shown === 'object')
    if (review) assert.equal(typeof answers.review(write, { request_id, revision: 1, key: 'to-' + request_id,
      optionsHash: shown.optionsHash, review }), 'object')
  }
  const before = structuredClone(state), seen: string[] = []
  let cursor: string | undefined
  do {
    const page = request.revisions(read, { limit: 1, cursor })
    assert.ok(typeof page === 'object' && page.items.length === 1)
    assert.equal(page.after, cursor)
    seen.push(page.items[0].request_id)
    cursor = page.next
  } while (cursor)
  assert.deepEqual(seen, ['a', 'c', 'e', 'g'])
  assert.deepEqual(state, before)
})

test('a lost or damaged blocking answer leaves every page of author work partial', () => {
  const setup = () => {
    const { state, read, write } = host()
    const ask = (request_id: string, revision = 1) =>
      request.open(read, { ...question, request_id, revision, key: `open-${request_id}-${revision}` })
    for (const request_id of ['a', 'b', 'c']) {
      assert.equal(typeof ask(request_id), 'object')
      const shown = request.read(read, request_id)
      assert.ok(typeof shown === 'object')
      assert.equal(typeof answers.review(write, { request_id, revision: 1, key: 'to-' + request_id,
        optionsHash: shown.optionsHash, review: { ...no, reviewAgain: true } }), 'object')
    }
    const pages = (reader = read) => [{ limit: 5 }, { limit: 1 }, { limit: 1, cursor: 'b' }].map(query => {
      const page = request.revisions(reader, query)
      return typeof page === 'string' ? page : [page.items.map(x => x.request_id).join(''), page.coverage]
    })
    return { state, read, write, ask, pages, row: state.history.get('b')![0] }
  }
  const whole = { complete: true, gaps: [] }, partial = { complete: false, gaps: [] }
  const { review, ...scalar } = question
  const choices = { ...scalar, request_id: 'b', key: 'choices', revision: 2, options: ['approve', 'revise'] }
  const choice = { request_id: 'b', revision: 2, choice: 'revise', key: 'choice' }

  const damage: Record<string, (env: ReturnType<typeof setup>) => void> = {
    'answer lost': ({ row }) => { delete row.reviewCommand },
    'answer lost, only its notice left': ({ row, state }) => {
      delete row.reviewCommand
      for (const [key, { receipt, request_id }] of state.receipts) {
        if (request_id === 'b' && receipt !== row.receipt.receipt) state.receipts.delete(key)
      }
    },
    'choices changed': ({ row }) => { row.input.review = { mode: 'single', cards: cards.toReversed() } },
    'choices lost': ({ row }) => { delete row.input.review },
    'rating names no card': ({ row }) => { row.reviewCommand!.review = { ...no, dislikes: [{ id: 'other' }], reviewAgain: true } },
    'scalar answer lost': ({ read, write, state }) => {
      assert.equal(typeof request.open(read, choices), 'object')
      assert.equal(typeof answers.respond(write, choice), 'object')
      delete state.history.get('b')![1].command
    },
  }
  for (const [name, apply] of Object.entries(damage)) {
    const env = setup()
    assert.deepEqual(env.pages(), [['abc', whole], ['a', whole], ['c', whole]])
    apply(env)
    const before = structuredClone(env.state)
    assert.deepEqual(env.pages(), [['ac', partial], ['a', partial], ['c', partial]], name)
    assert.deepEqual(env.state, before)
    assert.deepEqual(env.pages({ ...env.read, transact: () => 'forbidden' }), Array(3).fill('forbidden'))
    // Missing history can hide whole rows, so it still refuses the list.
    env.state.gaps.push('missing page')
    assert.deepEqual(env.pages(), Array(3).fill('unavailable'))
    env.state.gaps.pop()
    // The unanswered replacement is ordinary open work, not a gap.
    assert.equal(typeof env.ask('b', env.state.history.get('b')!.length + 1), 'object')
    assert.deepEqual(env.pages(), [['ac', whole], ['a', whole], ['c', whole]], name)
  }

  const { state, read, write, pages } = setup()
  const { requiredEffect, ...optional } = choices
  assert.equal(typeof request.open(read, { ...optional, blocking: false, provisionalOption: 'approve' }), 'object')
  assert.equal(typeof answers.respond(write, choice), 'object')
  delete state.history.get('b')![1].command
  assert.deepEqual(pages(), [['ac', whole], ['a', whole], ['c', whole]])
  const changes = request.changes(read, { limit: 5 })
  assert.ok(typeof changes === 'object' && !changes.coverage.complete)
})

test('a saved choice that does not match its own options gives no work and leaves every page partial', () => {
  type Row = Project['history'] extends Map<string, (infer T)[]> ? T : never
  const setup = (options: string[], choice?: string) => {
    const { state, read, write } = host()
    const { review, ...scalar } = question
    const ask = (request_id: string, input: Partial<Question> = {}) => assert.equal(typeof request.open(read,
      { ...scalar, request_id, key: ['open', request_id, input.revision ?? 1].join(), options: ['publish', 'revise'], ...input }), 'object')
    const answer = (request_id: string, choice: string, revision = 1) => assert.equal(typeof answers.respond(write,
      { request_id, revision, choice, key: ['to', request_id, revision].join() }), 'object')
    // A is a choice, C a review. Both owe work and stay intact.
    ask('a')
    answer('a', 'revise')
    ask('b', { options })
    if (choice) answer('b', choice)
    ask('c', { options: [], review })
    const shown = request.read(read, 'c')
    assert.ok(typeof shown === 'object')
    assert.equal(typeof answers.review(write, { request_id: 'c', revision: 1, key: 'to-c',
      optionsHash: shown.optionsHash, review: { ...no, reviewAgain: true } }), 'object')
    const pages = (reader = read) => [{ limit: 5 }, { limit: 1 }, { limit: 1, cursor: 'b' }, { limit: 1, cursor: 'c' }].map(query => {
      const page = request.revisions(reader, query)
      return typeof page === 'string' ? page : [page.items.map(x => x.request_id).join(''), page.coverage.complete]
    })
    return { state, read, ask, answer, pages, row: state.history.get('b')![0] }
  }
  const listed = (ids: string, complete: boolean) => [[ids, complete], ['a', complete], ['c', complete], ['', complete]]

  // Ordinary states stay complete, with work only for an offered revise.
  assert.deepEqual(setup(['publish', 'hold'], 'hold').pages(), listed('ac', true))
  assert.deepEqual(setup(['publish', 'revise'], 'revise').pages(), listed('abc', true))
  assert.deepEqual(setup(['publish', 'revise']).pages(), listed('ac', true))

  const hold = ['publish', 'hold'], revise = ['publish', 'revise']
  const damage: [string, string[], string, (row: Row) => void][] = [
    ['another choice', hold, 'hold', row => { row.command!.choice = 'other' }],
    ['a revise that was never offered', hold, 'hold', row => { row.command!.choice = 'revise' }],
    ['a choice that was lost', hold, 'hold', row => { delete (row.command as Partial<NonNullable<Row['command']>>).choice }],
    ['a changed list that still has the choice', hold, 'hold', row => { row.input.options = ['hold', 'delete'] }],
    ['a list that gained revise', hold, 'hold', row => { row.input.options = [...hold, 'revise']; row.command!.choice = 'revise' }],
    ['another order under a real revise', revise, 'revise', row => { row.input.options = revise.toReversed() }],
    ['another hash under a real revise', revise, 'revise', row => { row.optionsHash = 'a'.repeat(64) }],
    ['an entry that cannot be hashed', revise, 'revise', row => { row.input.options = ['revise', 1n as never] }],
    ['no list', revise, 'revise', row => { row.input.options = { length: 2 } as never }],
    ['a lost list', revise, 'revise', row => { delete (row.input as Partial<Question>).options }],
  ]
  for (const [name, options, choice, apply] of damage) {
    const env = setup(options, choice)
    assert.deepEqual(env.pages(), listed(choice === 'revise' ? 'abc' : 'ac', true), name)
    apply(env.row)
    const before = structuredClone(env.state)
    assert.deepEqual(env.pages(), listed('ac', false), name)
    assert.deepEqual(env.state, before, name)
    assert.deepEqual(env.pages({ ...env.read, transact: () => 'forbidden' }), Array(4).fill('forbidden'))
    // A new revision is the way out. Open, it is ordinary waiting. Answered, its own options count.
    env.ask('b', { revision: 2 })
    assert.deepEqual(env.pages(), listed('ac', true), name)
    env.answer('b', 'revise', 2)
    assert.deepEqual(env.pages(), listed('abc', true), name)
    assert.deepEqual(env.state.history.get('b')![0], before.history.get('b')![0], name)
  }

  // A provisional choice blocks nobody, so its damage stays with request.changes.
  const env = setup(hold)
  env.ask('b', { revision: 2, options: hold, blocking: false, provisionalOption: 'hold', requiredEffect: undefined })
  env.answer('b', 'publish', 2)
  env.state.history.get('b')![1].command!.choice = 'revise'
  assert.deepEqual(env.pages(), listed('ac', true))
  const changes = request.changes(env.read, { limit: 5 })
  assert.ok(typeof changes === 'object' && !changes.coverage.complete)
})

test('revoked access hides the request to review again and a new revision retires it', () => {
  const { state, read, write, input, pinned } = prepared('multiple')
  const review = { ...no, reviewAgain: true }
  const ids = (reader = read) => {
    const page = request.revisions(reader, { limit: 5 })
    return typeof page === 'string' ? page : page.items.map(x => [x.request_id, x.revision])
  }
  const sent = { ...pinned, review }
  assert.equal(typeof answers.review(write, sent), 'object')
  assert.deepEqual(ids(), [['layout', 1]])
  assert.equal(ids({ ...read, transact: () => 'forbidden' }), 'forbidden')
  assert.deepEqual(ids({ ...read, project: 'other' }), [])
  state.gaps.push('missing page')
  assert.equal(ids(), 'unavailable')
  state.gaps.pop()

  // The saved answer cannot gain a verdict. The replacement carries the next decision.
  const approve = { ...picks, verdict: 'approve' as const }
  assert.equal(answers.review(write, { ...sent, key: 'later', review: approve }), 'conflict')
  assert.deepEqual(ids(), [['layout', 1]])
  assert.equal(typeof request.open(read, { ...input, key: 'replace', revision: 2, evidenceHash: 'mock-v2' }), 'object')
  assert.deepEqual(ids(), [])
  assert.equal(typeof answers.review(write, sent), 'object')
  assert.equal(answers.review(write, { ...sent, key: 'late' }), 'stale')
  assert.deepEqual(ids(), [])
  const next = request.read(read, 'layout')
  assert.ok(typeof next === 'object')
  assert.equal(typeof answers.review(write, { ...sent, key: 'second', revision: 2, optionsHash: next.optionsHash, review: approve }), 'object')
  assert.deepEqual(ids(), [])
})

test('the standalone widget round trips selected and empty judgments through one owner', () => {
  for (const review of [no, picks, { ...no, dislikes: [], notes: 'Later', reviewAgain: true }]) {
    const { read, write } = prepared()
    const first = request.read(read, 'layout')
    assert.ok(typeof first === 'object')
    const open = reviewCard(first)
    assert.ok(open?.submission && !open.answer)
    assert.equal(open.cards.some(card => card.primary), false)
    const input = open.submission('key', review)
    const result = answers.review(write, input)
    assert.ok(typeof result === 'object')
    const again = request.read(read, 'layout', 1, { key: 'key', review, optionsHash: first.optionsHash })
    assert.ok(typeof again === 'object' && again.reviewCommand)
    const saved = reviewCard(again)
    assert.ok(saved?.answer && !saved.submission)
    assert.equal(again.submission, 'matched')
    assert.deepEqual(saved.answer.review, result.review)
    assert.deepEqual(saved.cards.filter(c => c.primary).map(c => c.id), review === picks ? ['two'] : [])
    assert.equal(saved.cards[1].rating?.like, review === picks ? true : review === no ? false : undefined)
    assert.equal(reviewCard({ ...again, optionsHash: 'old' }), undefined)
    assert.equal(reviewCard({ ...again, command: { choice: 'one' } }), undefined)
  }
})

test('only an explicit approval names options: the favorite in single mode, every liked one in multiple mode', () => {
  const deck = ['first', 'second', 'third', 'fourth'].map(id => ({ id, label: 'Same name' }))
  const judged = { likes: [{ id: 'first' }, { id: 'second' }], dislikes: [{ id: 'third' }], primary: 'second', reviewAgain: false }
  const { primary, ...open } = judged, approve = { ...judged, verdict: 'approve' as const }
  for (const [mode, review, expected] of [
    ['single', approve, ['second']], ['multiple', approve, ['first', 'second']],
    ['multiple', { ...open, verdict: 'approve' }, ['first', 'second']],
    ...(['single', 'multiple'] as const).flatMap(mode => [
      [mode, judged, undefined], [mode, { ...judged, verdict: 'revise' }, undefined], [mode, { ...judged, reviewAgain: true }, undefined],
      [mode, { likes: [], dislikes: [], reviewAgain: false }, undefined],
    ] as const),
  ] as const) {
    const { read, write, state } = host(), input = { ...question, review: { mode, cards: deck } }, name = mode + ' ' + JSON.stringify(review)
    assert.equal(typeof request.open(read, input), 'object')
    const first = request.read(read, 'layout')
    assert.ok(typeof first === 'object')
    const draft = reviewCard(first)
    assert.ok(draft?.submission && draft.approvedIds === undefined)
    // The reply is lost. The retry names the same ratings in another order.
    const sent = draft.submission('key', review), retry = { ...sent, review: { ...review, likes: review.likes.toReversed() } }
    const command = answers.review(write, sent)
    assert.deepEqual(answers.review(write, retry), command, name)
    const before = structuredClone(state)
    assert.deepEqual([before.receipts.size, before.notifications.size], [2, 2])
    const show = () => {
      const row = request.read(read, 'layout', 1, { key: 'key', review: retry.review, optionsHash: first.optionsHash })
      assert.ok(typeof row === 'object' && row.submission === 'matched')
      return reviewCard(row)!
    }
    const shown = show(), mine = shown.approvedIds
    assert.deepEqual([mine], [expected], name)
    // A caller that changes its copy changes neither the cards, the answer nor the next read.
    const same = structuredClone({ cards: shown.cards, answer: shown.answer })
    mine?.splice(0, 9, 'fourth')
    assert.deepEqual({ cards: shown.cards, answer: shown.answer }, same)
    assert.deepEqual(show().approvedIds, expected, name)
    assert.deepEqual(state, before)
    // An approval stays with its own revision.
    assert.equal(typeof request.open(read, { ...input, revision: 2, key: 'open-2' }), 'object')
    const next = request.read(read, 'layout')
    assert.ok(typeof next === 'object' && next.revision === 2)
    const fresh = reviewCard(next)
    assert.ok(fresh && fresh.approvedIds === undefined)
  }
})

test('approved options follow the cards, also in a row whose likes have another order', () => {
  const deck = ['a', 'b', 'c'].map(id => ({ id, label: id })), { read, write } = host()
  assert.equal(typeof request.open(read, { ...question, review: { mode: 'multiple', cards: deck } }), 'object')
  const open = request.read(read, 'layout')
  assert.ok(typeof open === 'object')
  const review = { likes: [{ id: 'c' }, { id: 'a' }], dislikes: [], reviewAgain: false, verdict: 'approve' as const }
  assert.equal(typeof answers.review(write, { request_id: 'layout', revision: 1, optionsHash: open.optionsHash, key: 'key', review }), 'object')
  const row = request.read(read, 'layout')
  assert.ok(typeof row === 'object' && row.reviewCommand)
  // The service saves card order, so this row puts the sent order back.
  assert.deepEqual(reviewCard({ ...row, reviewCommand: { ...row.reviewCommand, review } })?.approvedIds, ['a', 'c'])
})

test('an old widget defers on unsupported or incomplete owner data', () => {
  const { read, write } = prepared()
  const open = request.read(read, 'layout')
  assert.ok(typeof open === 'object')
  const draft = reviewCard(open)?.submission?.('sent', no)
  assert.ok(draft)
  assert.ok(typeof answers.review(write, draft) === 'object')
  const saved = request.read(read, 'layout')
  assert.ok(typeof saved === 'object' && saved.reviewCommand)
  const command = saved.reviewCommand
  for (const row of [null, { ...open, question: '' }, { ...open, review: { mode: 'single', cards: [null] } },
    { ...saved, reviewCommand: { ...command, receipt: '' } },
    ...[{ likes: [null] }, { dislikes: [null] }, { verdict: 'approve' }, { verdict: 'new-type' }].map(fields =>
      ({ ...saved, reviewCommand: { ...command, review: { ...no, ...fields } } })),
  ]) assert.equal(reviewCard(row as typeof saved), undefined)
})
