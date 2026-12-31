import assert from 'node:assert/strict'
import test from 'node:test'
import { request, type Authority, type Project, type Question } from './open.ts'
import { request as answers, type Responder } from './respond.ts'

// Disposable single writer shared by the simulated clients. The response
// owner supplies Command evidence separately from opening a question.
function fixture() {
  const projects = new Map<string, Project>()
  const client = (project: string, write = true): Authority => ({
    transact(permission, decide) {
      if (!write && permission === 'request:open') return 'forbidden'
      const draft: Project = structuredClone(projects.get(project) ?? {
        history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [],
      })
      const result = decide(draft, write ? 'editor' : 'reader', 100)
      projects.set(project, draft)
      return result
    },
  })
  return { client, projects }
}

const layout: Question = {
  request_id: 'R-15', revision: 1, key: 'layout-1', question: 'Which layout?',
  options: ['compact', 'wide'], evidenceHash: 'preview-1', responder: { user: 'owner' },
  blocking: false, provisionalOption: 'compact',
}
const art: Question = {
  request_id: 'art', key: 'art-1', revision: 1, question: 'Publish artwork?',
  options: ['publish', 'hold'], responder: { user: 'owner' }, evidenceHash: 'image-1',
  blocking: true, requiredEffect: { step: 'art publication', reason: 'reserved by owner' },
}

function recorded() {
  const { client, projects } = fixture()
  const author = client('P')
  const signer = { kind: 'executor', id: 'owner', delegated: true } as const
  const responder = { user: signer.id, executor: signer.id }
  const { request_id, revision } = layout
  const query = { choice: 'compact', key: 'private-key' }
  request.open(author, { ...layout, responder })
  const journal = projects.get('P')!
  const command = answers.respond({ transact: (_, decide) => decide(journal, signer) },
    { request_id, revision, ...query })
  assert.ok(typeof command === 'object')
  const saved = structuredClone(journal)
  const reader = (as?: Responder, id: string = signer.id): Authority => ({
    transact(permission, read) {
      assert.equal(permission, 'request:read')
      return read(saved, id, 200, as)
    },
  })
  return { saved, journal, command, signer, reader, query, request_id, revision }
}

test('only the original authorized submission matches after the reader is replaced', () => {
  const { saved, journal, command, signer, reader, query, request_id, revision } = recorded()
  const shown = request.read(reader(), request_id, revision)
  assert.ok(typeof shown === 'object' && shown.command)
  assert.equal(shown.command.receipt, command.receipt)
  assert.equal('submission' in shown, false)
  const seen = (host: Authority, check = query) => request.read(host, request_id, revision, check)
  const matched = seen(reader(signer))
  assert.deepEqual(matched, { ...shown, submission: 'matched' })
  const unknown = { ...shown, submission: 'unknown' }
  for (const who of [reader(), reader(signer, 'visitor'), reader({ ...signer, delegated: false }),
    reader({ kind: 'user', id: signer.id })]) assert.deepEqual(seen(who), unknown)
  assert.deepEqual(seen(reader(signer), { ...query, key: 'other' }), unknown)
  assert.deepEqual(seen(reader(signer), { ...query, choice: 'wide' }), unknown)
  const widened = { ...query, approveRelease: true }
  assert.deepEqual(seen(reader(signer), widened), unknown)
  assert.deepEqual(request.read(reader(signer), request_id, undefined, query), unknown)
  assert.equal(seen({ transact: () => 'forbidden' }), 'forbidden')
  assert.equal(JSON.stringify(matched).includes(query.key), false)
  assert.deepEqual(saved, journal)
})

test('a receipt has to belong to this request and revision in the same readable project', () => {
  const { saved, journal, signer, reader, query, request_id, revision } = recorded()
  const read = () => request.read(reader(signer), request_id, revision, query)
  const entry = saved.history.get(request_id)![0]
  const other = { ...layout, revision: 2, key: 'new-mock', evidenceHash: 'new' }
  assert.ok(typeof request.open({ transact: (_, apply) => apply(saved, 'editor', 300) }, other) === 'object')
  const current = request.read(reader(signer), request_id, 2, query)
  assert.ok(typeof current === 'object' && !current.command && current.submission === 'unknown')
  const old = read()
  assert.ok(typeof old === 'object' && old.submission === 'matched' && old.evidenceHash === layout.evidenceHash)
  const [index, receipt] = [...journal.receipts].find(([, value]) => value.receipt === entry.command!.receipt)!
  for (const change of [{ request_id: 'elsewhere' }, { revision: 2 }, { receipt: 'other' }]) {
    saved.receipts.set(index, { ...receipt, ...change })
    const result = read()
    assert.ok(typeof result === 'object' && result.submission === 'unknown')
  }
  saved.receipts.delete(index)
  const missing = read()
  assert.ok(typeof missing === 'object' && missing.submission === 'unknown')
  const command = entry.command!
  saved.receipts.set(index, { ...receipt, receipt: '' })
  entry.command = { ...command, receipt: '' }
  const blank = read()
  assert.ok(typeof blank === 'object' && blank.submission === 'unknown')
  entry.command = command
  saved.receipts.set(index, receipt)
  saved.gaps.push('missing history')
  assert.equal(read(), 'unavailable')
})

test('a restored receipt cannot prove an answer against missing or inconsistent evidence', () => {
  for (const damage of ['evidence', 'options digest', 'choice removed', 'options changed', 'command', 'responder']) {
    const { saved, signer, reader, query, request_id, revision } = recorded()
    const entry = saved.history.get(request_id)![0]
    if (damage === 'evidence') entry.input.evidenceHash = ' '
    if (damage === 'options digest') entry.optionsHash = ''
    if (damage === 'choice removed') entry.input.options = ['wide']
    if (damage === 'options changed') entry.input.options = [...entry.input.options, 'extra']
    if (damage === 'command') entry.command!.command_id = ''
    if (damage === 'responder') Reflect.deleteProperty(entry.input, 'responder')
    const result = request.read(reader(signer), request_id, revision, query)
    assert.ok(typeof result === 'object' && result.submission === 'unknown', damage)
  }
})

test('R-15 retries once, binds the entire decision and rejects revision gaps', () => {
  const { client, projects } = fixture()
  const a = client('P')
  const b = client('P', false)
  assert.equal(request.open(b, layout), 'forbidden')
  const receipt = request.open(a, layout)
  assert.equal(typeof receipt, 'object')
  assert.deepEqual(request.open(a, structuredClone(layout)), receipt)
  assert.equal(request.open(a, { ...layout, blocking: true }), 'conflict')
  assert.equal(request.open(a, { ...layout, options: ['wide', 'compact'] }), 'conflict')
  assert.equal(request.open(a, { ...layout, evidenceHash: 'other' }), 'conflict')
  assert.equal(request.open(a, { ...layout, revision: 3, key: 'three' }), 'stale')
  assert.equal(projects.get('P')!.notifications.size, 1)
  projects.get('P')!.notifications.clear()
  assert.deepEqual(request.open(a, layout), receipt)
  assert.equal(projects.get('P')!.notifications.size, 0)
  assert.equal(request.open(a, { ...art, requiredEffect: undefined }), 'invalid')
  request.open(a, art)
  const optional = request.read(b, 'R-15')
  const required = request.read(b, 'art')
  assert.ok(typeof optional === 'object' && typeof required === 'object')
  assert.equal(optional.provisionalOption, 'compact')
  assert.equal(optional.blocking, false)
  assert.deepEqual(required.requiredEffect, art.requiredEffect)
  assert.deepEqual(required.responder, art.responder)
  assert.ok(!Object.hasOwn(optional, 'command'))
  assert.ok(!Object.hasOwn(required, 'command'))
})

test('missing project history withholds latest and pinned decisions but preserves receipts and scoped discovery', () => {
  const { client, projects } = fixture()
  const writer = client('P'), reader = client('P', false)
  const receipt = request.open(writer, layout)
  assert.ok(typeof receipt === 'object')
  request.open(writer, art)
  request.open(client('Q'), layout)
  projects.get('P')!.history.get(layout.request_id)![0].command = {
    command_id: 'ok', choice: 'compact', responder: 'owner', receipt: 'answer',
  }
  const answered = request.read(reader, layout.request_id)
  assert.ok(typeof answered === 'object' && answered.command?.choice === 'compact')
  projects.get('P')!.gaps.push('missing page')
  const denied: Authority = { transact: () => 'forbidden' }
  for (const revision of [undefined, 1]) {
    assert.equal(request.read(denied, layout.request_id, revision), 'forbidden')
    assert.equal(request.read(reader, layout.request_id, revision), 'unavailable')
    assert.equal(typeof request.read(client('Q', false), layout.request_id, revision), 'object')
  }
  assert.deepEqual(request.open(writer, layout), receipt)
  assert.equal(request.open(writer, { ...layout, key: 'two', revision: 2 }), 'unavailable')
  const page = request.list(reader, { limit: 1 })
  assert.ok(typeof page === 'object')
  assert.deepEqual(page.coverage, { complete: false, gaps: ['missing page'] })
  assert.deepEqual(page.items, [{ request_id: 'art', revision: 1, createdMs: 100 }])
  projects.get('P')!.gaps.length = 0
  assert.deepEqual(request.read(reader, layout.request_id, 1), answered)
  assert.equal(projects.get('P')!.notifications.size, 2)
})

test('a retry over JSON recovers the receipt when optional fields were undefined', () => {
  const { client, projects } = fixture()
  const a = client('P')
  const input = { ...art, provisionalOption: undefined, responder: { user: 'owner', executor: undefined } }
  const receipt = request.open(a, input)
  assert.equal(typeof receipt, 'object')
  assert.deepEqual(request.open(a, JSON.parse(JSON.stringify(input))), receipt)
  // A host may also store the history as JSON.
  const entry = projects.get('P')!.history.get('art')![0]
  entry.input = JSON.parse(JSON.stringify(entry.input))
  assert.deepEqual(request.open(a, input), receipt)
  assert.equal(projects.get('P')!.notifications.size, 1)
})

test('unknown fields are not stored or shown to readers', () => {
  const { client } = fixture()
  const a = client('P')
  const extra = { ...art, submission: 'matched', responder: { ...art.responder, note: 'x' },
    requiredEffect: { ...art.requiredEffect!, note: 'x' } }
  assert.equal(typeof request.open(a, extra), 'object')
  const shown = request.read(a, 'art')
  assert.ok(typeof shown === 'object')
  assert.equal('submission' in shown, false)
  assert.deepEqual(shown.responder, art.responder)
  assert.deepEqual(shown.requiredEffect, art.requiredEffect)
})

test('malformed input is invalid and never throws or opens a Request', () => {
  const { client, projects } = fixture()
  const a = client('P')
  const bad: unknown[] = [null, undefined, 'text', {}]
  for (const responder of [undefined, null, 'owner', {}, { user: 'owner', executor: null }]) {
    bad.push({ ...layout, responder })
  }
  for (const requiredEffect of [undefined, null, 'step', {}]) bad.push({ ...art, requiredEffect })
  bad.push({ ...layout, requiredEffect: null }, { ...layout, options: null },
    { ...layout, provisionalOption: null }, { ...art, provisionalOption: null })
  for (const input of bad) assert.equal(request.open(a, input as Question), 'invalid')
  assert.equal(projects.get('P')!.history.size, 0)
})

test('a fresh reader discovers only current unresolved P revisions after host loss', () => {
  const { client, projects } = fixture()
  {
    const a = client('P')
    request.open(a, layout)
    request.open(a, art)
    request.open(a, { ...layout, request_id: 'done', key: 'done' })
    request.open(client('Q'), { ...layout, request_id: 'private' })
    const p = projects.get('P')!
    const approval = { command_id: 'ok', choice: 'compact', responder: 'owner', receipt: 'receipt' }
    p.history.get('done')![0].command = approval
    p.history.get('R-15')![0].command = approval
    request.open(a, { ...layout, revision: 2, key: 'two', evidenceHash: 'preview-2' })
  }
  const b = client('P', false)
  assert.equal(request.read(b, 'private'), 'unavailable')
  const page = request.list(b, { unresolved: true, limit: 1 })
  assert.ok(typeof page === 'object' && page.next)
  const tail = request.list(b, { limit: 1, cursor: page.next })
  assert.ok(typeof tail === 'object')
  assert.deepEqual([...page.items, ...tail.items], [
    { request_id: 'R-15', revision: 2, createdMs: 100 },
    { request_id: 'art', revision: 1, createdMs: 100 },
  ])
  assert.ok(!Object.hasOwn(tail, 'next'))
  const latest = request.read(b, 'R-15')
  assert.ok(typeof latest === 'object')
  assert.equal(latest.command, undefined)
  projects.get('P')!.gaps.push('missing page')
  const partial = request.list(b, { limit: 1 })
  assert.ok(typeof partial === 'object')
  assert.deepEqual(partial.coverage, { complete: false, gaps: ['missing page'] })
})

test('only explicit blocking changes create revision work, scoped to one project and exact evidence', () => {
  const { client, projects } = fixture()
  const writer = { project: 'P', ...client('P') }
  const page = (cursor?: string, project = 'P') => request.revisions({ ...client(project), project }, { limit: 1, cursor })
  for (const request_id of ['A', 'B', 'C', 'D']) {
    const blocking = request_id !== 'A'
    const choice = request_id === 'D' ? 'revise later' : 'revise'
    const result = request.open(writer, { ...(blocking ? art : layout), request_id,
      key: 'ask' + request_id, options: ['compact', choice] })
    assert.ok(typeof result === 'object')
    const reply = answers.respond({ transact: (_, decide) => decide(projects.get('P')!, { kind: 'user', id: 'owner' }) },
      { request_id, revision: 1, choice, key: 'reply' + request_id })
    assert.ok(typeof reply === 'object')
  }
  const first = page()
  assert.ok(typeof first === 'object' && first.next === 'B' && first.items.length === 1)
  const last = page(first.next)
  assert.ok(typeof last === 'object' && last.after === 'B' && !Object.hasOwn(last, 'next'))
  assert.deepEqual(last.items.map(item => item.request_id), ['C'])
  assert.ok(!JSON.stringify(first).includes('askB'))
  const initial = first.items[0]
  const owner = projects.get('P')!
  projects.set('Q', structuredClone(owner))
  const copy = page(undefined, 'Q')
  assert.ok(typeof copy === 'object')
  assert.notEqual(initial.reference, copy.items[0].reference)
  for (const change of ['author', 'receipt', 'command', 'evidence', 'step']) {
    const journal = structuredClone(owner)
    const entry = journal.history.get('B')![0]
    if (change === 'author') entry.actor = 'new'
    if (change === 'receipt') entry.command!.receipt = 'other'
    if (change === 'command') entry.command!.command_id = 'other'
    if (change === 'evidence') entry.input.evidenceHash = 'other'
    if (change === 'step') entry.input.requiredEffect!.step = 'other'
    projects.set('P', journal)
    const changed = page()
    assert.ok(typeof changed === 'object')
    assert.notEqual(changed.items[0].reference, initial.reference)
  }
  projects.set('P', owner)
  owner.gaps.push('missing')
  assert.equal(page(), 'unavailable')
  assert.equal(page(undefined, ''), 'invalid')
})

function answered(ids: readonly string[], choice = 'wide', project = 'P') {
  const { client, projects } = fixture()
  for (const request_id of ids) {
    assert.ok(typeof request.open(client(project), { ...layout, request_id, key: request_id }) === 'object')
    assert.ok(typeof answers.respond({ transact: (_, decide) => decide(projects.get(project)!, { kind: 'user', id: 'owner' }) },
      { request_id, revision: 1, choice, key: 'reply-' + request_id }) === 'object')
  }
  const changes = (query = { limit: 10 } as Parameters<typeof request.changes>[1], write = true) =>
    request.changes({ ...client(project, write), project }, query)
  return { client, projects, changes, saved: projects.get(project)! }
}

function rows(result: ReturnType<typeof request.changes>) {
  assert.ok(typeof result === 'object', String(result))
  return result
}

test('a changed provisional answer is found without its notice, and the same answer is not', () => {
  const { projects, changes, saved } = answered(['R-15'])
  saved.notifications.clear()
  const before = structuredClone(saved)
  const page = rows(changes({ limit: 10 }, false))
  const { command_id } = saved.history.get('R-15')![0].command!
  const { reference, ...item } = page.items[0]
  assert.match(reference, /^[0-9a-f]{64}$/)
  assert.deepEqual(item, { request_id: 'R-15', revision: 1, command_id, evidenceHash: 'preview-1', choice: 'wide' })
  assert.deepEqual(page, { project: 'P', items: page.items, total: 1, coverage: { complete: true } })
  assert.deepEqual(projects.get('P'), before)
  const same = rows(answered(['R-15'], 'compact').changes())
  assert.deepEqual(same, { project: 'P', items: [], total: 0, coverage: { complete: true } })
})

test('an answer accepted from the delegated Executor counts like one from the user', () => {
  const { client, projects } = fixture()
  const { request_id, revision } = layout
  request.open(client('P'), { ...layout, responder: { user: 'owner', executor: 'helper' } })
  const command = answers.respond({ transact: (_, decide) => decide(projects.get('P')!, { kind: 'executor', id: 'helper', delegated: true }) },
    { request_id, revision, choice: 'wide', key: 'reply' })
  assert.ok(typeof command === 'object' && command.responder === 'helper')
  const page = rows(request.changes({ ...client('P'), project: 'P' }, { limit: 1 }))
  assert.deepEqual([page.items[0]?.command_id, page.coverage.complete], [command.command_id, true])
})

test('only the newest revision can hold a current change', () => {
  const { client, projects, changes } = answered(['R-15'])
  const next = { ...layout, revision: 2, key: 'two', evidenceHash: 'preview-2' }
  assert.ok(typeof request.open(client('P'), next) === 'object')
  assert.deepEqual(rows(changes()), { project: 'P', items: [], total: 0, coverage: { complete: true } })
  const past = request.read(client('P'), 'R-15', 1)
  assert.ok(typeof past === 'object' && past.command?.choice === 'wide' && past.provisionalOption === 'compact')
  assert.equal(projects.get('P')!.history.get('R-15')!.length, 2)
})

test('blocking questions and whole reviews stay with their own readers', () => {
  const { client, projects, changes } = answered(['R-15'])
  const author = { ...client('P'), project: 'P' }
  request.open(author, art)
  request.open(author, { ...art, request_id: 'review', key: 'review', options: [],
    review: { mode: 'multiple', cards: [{ id: 'a', label: 'A' }] } })
  assert.ok(typeof answers.respond({ transact: (_, decide) => decide(projects.get('P')!, { kind: 'user', id: 'owner' }) },
    { request_id: 'art', revision: 1, choice: 'hold', key: 'art' }) === 'object')
  request.open(author, { ...layout, request_id: 'open', key: 'open' })
  const page = rows(changes())
  assert.deepEqual([page.items.map(item => item.request_id), page.coverage.complete], [['R-15'], true])
})

test('doubtful evidence is left out and makes coverage partial while good rows stay', () => {
  type Row = NonNullable<ReturnType<Project['history']['get']>>[number]
  const damage: Record<string, (row: Row, project: Project) => void> = {
    'answer lost': row => { delete row.command },
    'only the receipt left': (row, project) => {
      for (const [key, value] of project.notifications) {
        if (value.receipt === row.command!.receipt) project.notifications.delete(key)
      }
      delete row.command
    },
    'receipt without a revision': (row, project) => {
      for (const map of [project.receipts, project.notifications]) {
        for (const value of map.values()) if (value.receipt === row.command!.receipt) Reflect.deleteProperty(value, 'revision')
      }
      delete row.command
    },
    'receipt for revision 0': (row, project) => { project.receipts.set('zero', { ...row.receipt, revision: 0 }) },
    'receipt for half a revision': (row, project) => { project.notifications.set('half', { ...row.receipt, revision: 0.5 }) },
    'only the notice left': (row, project) => {
      for (const [key, value] of project.receipts) if (value.receipt === row.command!.receipt) project.receipts.delete(key)
      delete row.command
    },
    'receipts blank': (row, project) => {
      for (const map of [project.receipts, project.notifications]) {
        for (const [key, value] of map) if (value.receipt === row.command!.receipt) map.set(key, { ...value, receipt: '' })
      }
      row.command!.receipt = ''
    },
    'nobody named': row => {
      Reflect.deleteProperty(row.command!, 'responder')
      Reflect.deleteProperty(row.input, 'responder')
    },
    'answer null': row => { Object.assign(row, { command: null }) },
    'answer blank': row => { row.command!.command_id = ' ' },
    'choice not offered': row => { row.command!.choice = 'other' },
    'responder not named': row => { row.command!.responder = 'visitor' },
    'answer receipt gone': (row, project) => {
      for (const [key, value] of project.receipts) if (value.receipt === row.command!.receipt) project.receipts.delete(key)
    },
    'second answer receipt': (row, project) => {
      project.receipts.set('other', { ...row.receipt, receipt: 'other' })
    },
    'second answer notice': (row, project) => {
      project.notifications.set('other', { ...row.receipt, receipt: 'other' })
    },
    'both kinds of answer': row => { Object.assign(row, { reviewCommand: {} }) },
    'nonblocking review': row => { row.input.review = { mode: 'single', cards: [{ id: 'a', label: 'A' }] } },
    'evidence blank': row => { row.input.evidenceHash = '' },
    'options changed': row => { row.input.options = ['compact', 'wide', 'extra'] },
    'options missing': row => { Reflect.deleteProperty(row.input, 'options') },
    'provisional missing': row => { delete row.input.provisionalOption },
    'provisional not offered': row => { row.input.provisionalOption = 'other' },
    'blocking with a provisional option': row => { row.input.blocking = true },
    'blocking with both': row => {
      Object.assign(row.input, { blocking: true, requiredEffect: { step: 'ship', reason: 'sign-off' } })
    },
    'blocking without an effect': row => {
      row.input.blocking = true
      delete row.input.provisionalOption
    },
    'blocking without a step': row => {
      Object.assign(row.input, { blocking: true, requiredEffect: { step: ' ', reason: 'sign-off' } })
      delete row.input.provisionalOption
    },
    'blocking without a reason': row => {
      Object.assign(row.input, { blocking: true, requiredEffect: { step: 'ship', reason: ' ' } })
      delete row.input.provisionalOption
    },
    'kind unknown': row => { Reflect.deleteProperty(row.input, 'blocking') },
    'named effect': row => { row.input.requiredEffect = { step: 'ship', reason: 'sign-off' } },
    'question missing': row => { Reflect.deleteProperty(row, 'input') },
    'other request': row => { row.input.request_id = 'elsewhere' },
    'other revision': row => { row.input.revision = 7 },
    'newer revision lost': (row, project) => {
      project.receipts.set('next', { ...row.receipt, revision: 2, receipt: 'next' })
    },
    'newer notice only': (row, project) => {
      project.notifications.set('next', { ...row.receipt, revision: 2, receipt: 'next' })
    },
    'request lost': (_, project) => { project.history.delete('doubtful') },
    'no history': (_, project) => { project.history.set('doubtful', []) },
  }
  for (const [name, change] of Object.entries(damage)) {
    const { changes, saved } = answered(['doubtful', 'good'])
    change(saved.history.get('doubtful')![0], saved)
    const page = rows(changes())
    assert.deepEqual([page.items.map(item => item.request_id), page.total], [['good'], 1], name)
    assert.deepEqual(page.coverage, { complete: false }, name)
    assert.ok(!JSON.stringify(page).includes('doubtful'), name)
  }
  for (const map of ['receipts', 'notifications'] as const) {
    const { changes, saved } = answered(['good'])
    Object.assign(saved, { [map]: new Map([...saved[map], ['none', null]]) })
    const page = rows(changes())
    assert.deepEqual([page.items.length, page.coverage], [1, { complete: false }], map)
  }
  const { changes, saved } = answered(['good'])
  saved.gaps.push('lost page of secret-request')
  const page = rows(changes())
  assert.deepEqual([page.items.length, page.coverage], [1, { complete: false }])
  assert.ok(!JSON.stringify(page).includes('secret'))
})

test('a page cut, a cursor or a doubtful row further on never looks like the whole answer', () => {
  const { projects, changes } = answered(['A', 'B', 'C'])
  const first = rows(changes({ limit: 2 }))
  assert.deepEqual([first.items.map(item => item.request_id), first.next, first.total], [['A', 'B'], 'B', 3])
  const last = rows(changes({ limit: 2, cursor: first.next }))
  assert.deepEqual([last.items.map(item => item.request_id), last.after, last.total], [['C'], 'B', 3])
  assert.ok(!Object.hasOwn(last, 'next'))
  const beyond = rows(changes({ limit: 2, cursor: 'Z' }))
  assert.deepEqual([beyond.items, beyond.after, beyond.total], [[], 'Z', 3])
  delete projects.get('P')!.history.get('C')![0].command
  assert.deepEqual(rows(changes({ limit: 1 })).coverage, { complete: false })
  assert.deepEqual(rows(changes({ limit: 1, cursor: 'C' })).coverage, { complete: false })
  for (const query of [{ limit: 0 }, { limit: 1.5 }, { limit: 1, cursor: ' ' }]) assert.equal(changes(query), 'invalid')
})

test('pages can miss a change while the count agrees, and one uncut page cannot', () => {
  const { client, projects, changes } = answered(['B', 'C', 'D'])
  const ids = (page: ReturnType<typeof rows>) => page.items.map(item => item.request_id)
  const first = rows(changes({ limit: 2 }))
  assert.deepEqual([ids(first), first.total], [['B', 'C'], 3])
  request.open(client('P'), { ...layout, request_id: 'B', key: 'B2', revision: 2 })
  request.open(client('P'), { ...layout, request_id: 'A', key: 'A' })
  answers.respond({ transact: (_, decide) => decide(projects.get('P')!, { kind: 'user', id: 'owner' }) },
    { request_id: 'A', revision: 1, choice: 'wide', key: 'reply-A' })
  const last = rows(changes({ limit: 2, cursor: first.next }))
  assert.deepEqual([ids(last), last.next, last.total], [['D'], undefined, 3])
  assert.equal(last.after, 'C')
  const whole = rows(changes({ limit: 10 }))
  assert.deepEqual([ids(whole), whole.next, whole.after, whole.coverage.complete], [['A', 'C', 'D'], undefined, undefined, true])
  for (const [request_id, revision] of [['A', 2], ['B', 3], ['C', 2], ['D', 2]] as const) {
    assert.ok(typeof request.open(client('P'), { ...layout, request_id, revision, key: request_id + revision }) === 'object')
  }
  const retired = rows(changes({ limit: 2, cursor: first.next }))
  assert.deepEqual([ids(retired), retired.after, retired.total], [[], 'C', 0])
  assert.equal(changes({ limit: retired.total }), 'invalid')
  assert.deepEqual(rows(changes()), { project: 'P', items: [], total: 0, coverage: { complete: true } })
})

test('one Request ID in two projects gives two references, and a refused reader learns nothing', () => {
  const left = answered(['R-15'], 'wide', 'P'), right = answered(['R-15'], 'compact', 'Q')
  const item = rows(left.changes()).items[0]
  assert.deepEqual(rows(right.changes()).items, [])
  const copy = structuredClone(left.saved)
  const other = rows(request.changes({ project: 'Q', transact: (_, read) => read(copy, 'reader', 1) }, { limit: 1 }))
  assert.notEqual(other.items[0].reference, item.reference)
  assert.deepEqual(rows(left.changes()).items[0], item)
  for (const change of ['command_id', 'receipt'] as const) {
    const journal = structuredClone(left.saved), command = journal.history.get('R-15')![0].command!
    const old = command[change]
    command[change] = 'other'
    if (change === 'receipt') for (const map of [journal.receipts, journal.notifications]) {
      for (const [key, value] of map) if (value.receipt === old) map.set(key, { ...value, receipt: 'other' })
    }
    const changed = rows(request.changes({ project: 'P', transact: (_, read) => read(journal, 'reader', 1) }, { limit: 1 }))
    assert.notEqual(changed.items[0].reference, item.reference, change)
  }
  assert.equal(request.changes({ project: 'P', transact: () => 'forbidden' }, { limit: 1 }), 'forbidden')
  assert.equal(request.changes({ project: '', transact: () => assert.fail() }, { limit: 1 }), 'invalid')
})
