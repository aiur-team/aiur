// Host fixture for the widget. Exercise the actual Request writer, without a Dashboard or network.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { request, type Authority, type Project, type Question } from '../request-service/open.ts'
import { request as answers, type ResponseAuthority, type Response } from '../request-service/respond.ts'
import { renderRequest, type RequestClient } from './card.ts'

// Only the DOM operations used here. No HTML parser or browser dependencies.
class Element {
  readonly tag: string
  constructor(tag = 'main') { this.tag = tag }
  ownerDocument = { createElement: (tag: string) => new Element(tag) }
  children: Element[] = []
  attributes = new Map<string, string>()
  setAttribute(name: string, value: string) { this.attributes.set(name, value) }
  append(...nodes: Element[]) { this.children.push(...nodes) }
  replaceChildren(...nodes: Element[]) { this.children = nodes }
  contains(node: Element): boolean { return node === this || this.children.some(c => c.contains(node)) }
  find(tag: string): Element[] {
    return [...(this.tag === tag ? [this] : []), ...this.children.flatMap(c => c.find(tag))]
  }
  text(): string { return [this.textContent, ...this.children.map(c => c.text())].join(' ') }
  style = {}
  textContent = ''
  type = ''
  value = ''
  disabled = false
  onclick?: () => void | Promise<void>
  async click() {
    assert.equal(this.type, 'button', 'never submit an embedding form')
    if (!this.disabled) await this.onclick?.()
  }
  set innerHTML(_markup: string) { assert.fail('Never interpret project data as HTML') }
}

const unsafe = '<img src=x onerror=alert(1)>'
function editor(input: Partial<Question> = {}) {
  const project: Project = { history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [] }
  const host: Authority = { transact: (_, apply) => apply(project, 'editor', 5) }
  const user: ResponseAuthority = { transact: (_, apply) => apply(project, { kind: 'user', id: 'creator' }) }
  function open(revision: number) {
    const result = request.open(host, {
      request_id: 'layout', revision, key: 'show-' + revision, question: 'Choose a layout', evidenceHash: 'art-' + revision,
      responder: { user: 'creator' }, options: ['compact', unsafe], blocking: true,
      requiredEffect: { step: 'Prototype', reason: 'Needs a layout' }, ...input,
    })
    assert.ok(typeof result === 'object')
  }
  open(1)
  const calls: Response[] = [], notes: string[] = []
  function read() {
    const current = request.read(host, 'layout')
    assert.ok(typeof current === 'object')
    return { ...current, recommendation: 'compact', tradeoff: 'Less room for tools',
      previews: [{ choice: 'compact', description: 'Single column' }, { choice: unsafe, description: 'Wide canvas' }] }
  }
  const client: RequestClient = {
    read, submit(command) { calls.push(command); return answers.respond(user, command) },
    note({ text }) { notes.push(text) },
  }
  const root = new Element()
  function mount(ports: RequestClient = client) { return renderRequest(root as unknown as HTMLElement, 'layout', ports) }
  function button(label: string) {
    const found = root.find('button').find(b => b.textContent === label)
    assert.ok(found, label)
    return found
  }
  return { open, root, client, read, mount, button, calls, notes, project }
}

test('two previews and a note leave the Command journal untouched', async () => {
  const e = editor()
  const card = e.mount()
  await card.ready
  for (const text of ['Revision 1', 'creator', 'Prototype', 'Needs a layout', 'Recommended', 'Less room for tools',
    'Single column', 'Wide canvas', unsafe]) assert.ok(e.root.text().includes(text), text)
  assert.equal(e.root.find('img').length, 0)
  assert.ok(e.button('Confirm choice').disabled)
  await e.button('compact').click()
  e.root.find('textarea')[0].value = 'Saving froze'
  await e.button('Send note').click()
  assert.deepEqual(e.notes, ['Saving froze'])
  assert.deepEqual(e.calls, [])
  assert.equal(e.read().command, undefined)
  card.dispose()
  assert.equal(e.root.text(), '')
})

test('a pending note retains later edits and cannot submit an answer', async () => {
  const e = editor()
  const sent = Promise.withResolvers<void>()
  const card = e.mount({ ...e.client, note: async input => {
    e.notes.push(input.text)
    await sent.promise
  } })
  await card.ready
  const field = e.root.find('textarea')[0], save = e.button('Send note')
  field.value = 'Saving froze'
  const pending = save.click()
  field.value = 'On the settings page'
  await save.click()
  sent.resolve()
  await pending
  assert.deepEqual(e.notes, ['Saving froze'])
  assert.equal(field.value, 'On the settings page')
  assert.equal(save.disabled, false)
  assert.equal(card.submission(), undefined)
  assert.equal(e.read().command, undefined)
})

test('only an explicit confirmation writes one current choice, even if clicked twice', async () => {
  const e = editor()
  const card = e.mount()
  await card.ready
  await e.button('compact').click()
  await e.button(unsafe).click()
  const confirm = e.button('Confirm choice')
  await Promise.all([confirm.click(), confirm.click()])
  const command = e.read().command
  assert.equal(command?.choice, unsafe)
  assert.equal(e.calls.length, 1)
  assert.deepEqual(e.calls[0], { request_id: 'layout', choice: unsafe, revision: 1, key: card.submission()?.key })
  assert.equal(card.submission()?.receipt, command?.receipt)
  assert.equal(confirm.disabled, true)
  const second = e.mount()
  await second.ready
  assert.ok(e.root.text().includes('Recorded choice'))
  assert.equal(e.root.find('button').some(b => b.textContent === 'Confirm choice'), false)
  assert.equal(e.calls.length, 1)
})

test('only the receipt for the submitted choice and authorized responder settles the card', async () => {
  for (const change of [{ request_id: 'other' }, { revision: 2 }, { choice: unsafe },
    { responder: 'other' }, { command_id: ' ' }, { receipt: ' ' }]) {
    const e = editor()
    const card = e.mount({ ...e.client, async submit(answer) {
      const reply = await e.client.submit!(answer)
      assert.equal(typeof reply, 'object')
      if (typeof reply === 'string') return reply
      return { ...reply, ...change }
    } })
    await card.ready
    await e.button('compact').click()
    await e.button('Confirm choice').click()
    assert.equal(e.read().command?.choice, 'compact')
    assert.match(e.root.text(), /unconfirmed/i)
    assert.deepEqual(card.submission(), e.calls[0])
    await e.button('Confirm choice').click()
    assert.equal(e.calls.length, 1)
  }
})

test('a newer layout or replaced evidence holds only the decision and preserves independent feedback', async () => {
  for (const change of ['revision', 'art', 'options', 'recommendation', 'responder', 'unreadable']) {
    const e = editor()
    let current: ReturnType<typeof e.read> | 'unavailable' = e.read()
    let fail = true
    const card = e.mount({ ...e.client, read: () => current, note: input => {
      if (fail) { fail = false; throw new Error('offline') }
      e.notes.push(input.text)
    } })
    await card.ready
    await e.button('compact').click()
    const note = e.root.find('textarea')[0]
    note.value = 'Saves lost progress'
    await e.button('Send note').click()
    if (change === 'revision') { e.open(2); current = e.read() }
    if (change === 'art') current.evidenceHash = 'edited'
    if (change === 'options') current.previews[0].description = 'New wide layout'
    if (change === 'recommendation') current.recommendation = unsafe
    if (change === 'responder') current.responder.user = 'somebody else'
    if (change === 'unreadable') current = 'unavailable'
    const confirm = e.button('Confirm choice')
    await confirm.click()
    assert.ok(confirm.disabled)
    assert.match(e.root.text(), /stale|unavailable/i)
    assert.equal(note.value, 'Saves lost progress')
    await e.button('Send note').click()
    assert.deepEqual(e.notes, ['Saves lost progress'])
    assert.deepEqual(e.calls, [], change)
    assert.equal(card.submission(), undefined)
  }
})

test('provisional work can ship without approval and read-only ports offer no confirmation', async () => {
  const e = editor({ blocking: false, requiredEffect: undefined, provisionalOption: 'compact' })
  const card = e.mount({ read: e.client.read })
  await card.ready
  assert.match(e.root.text(), /ship provisionally · compact/)
  assert.equal(e.root.find('button').some(b => b.textContent === 'Confirm choice'), false)
  assert.equal(e.root.find('textarea').length, 0)
  assert.ok(e.button('compact').disabled)
  assert.equal(e.calls.length, 0)
})

test('dispose or replace while rechecking the evidence and no detached control submits', async () => {
  for (const dispose of [true, false]) {
    const e = editor(), gate = Promise.withResolvers<ReturnType<typeof e.read>>()
    let first = true
    const card = e.mount({ ...e.client, read: () => {
      if (!first) return gate.promise
      first = false
      return e.read()
    } })
    await card.ready
    await e.button('compact').click()
    const pending = e.button('Confirm choice').click()
    if (dispose) card.dispose()
    else { await e.mount().ready; card.dispose() }
    gate.resolve(e.read())
    await pending
    assert.equal(e.calls.length, 0)
    if (dispose) assert.equal(e.root.text(), '')
    if (!dispose) assert.match(e.root.text(), /Choose an option/)
  }
})

test('a reply lost after commit preserves the original key. A note cannot retry a submission', async () => {
  const e = editor()
  const card = e.mount({ ...e.client, submit(answer) {
    e.client.submit!(answer)
    throw new Error('connection interrupted')
  } })
  await card.ready
  await e.button('compact').click()
  await e.button('Confirm choice').click()
  assert.match(e.root.text(), /unconfirmed/i)
  assert.deepEqual(card.submission(), e.calls[0])
  await e.button('Confirm choice').click()
  e.root.find('textarea')[0].value = 'Please inspect saving'
  await e.button('Send note').click()
  assert.equal(e.calls.length, 1)
  assert.equal(e.read().command?.choice, 'compact')
  assert.equal(e.notes.length, 1)
})

test('a different responder, revoked access or a newer revision can still win at the writer', async () => {
  for (const outcome of ['lost race', 'conflict', 'forbidden', 'wrong receipt', 'unknown actor']) {
    const e = editor()
    const card = e.mount({ ...e.client, submit(answer) {
      if (outcome === 'forbidden') return 'forbidden'
      if (outcome === 'lost race') e.open(2)
      if (outcome === 'conflict') e.client.submit!({ ...answer, key: 'other', choice: unsafe })
      const reply = e.client.submit!(answer)
      if (typeof reply === 'object') return { ...reply,
        ...(outcome === 'wrong receipt' ? { revision: 6 } : { responder: 'stranger' }) }
      return reply
    } })
    await card.ready
    await e.button('compact').click()
    await e.button('Confirm choice').click()
    assert.doesNotMatch(e.root.text(), /Recorded choice/)
    assert.match(e.root.text(), /unconfirmed|unavailable|stale/i)
    assert.equal(card.submission()?.receipt, undefined)
    if (outcome === 'forbidden') assert.equal(e.root.find('button').length, 0)
    if (outcome === 'conflict') assert.equal(e.read().command?.choice, unsafe)
    if (outcome === 'lost race') assert.equal(e.read().command, undefined)
  }
})

test('malformed or no longer authorized projections never expose decisions', async () => {
  const e = editor()
  for (const bad of [{ ...e.read(), request_id: 'wrong' }, { ...e.read(), options: ['compact'] },
    { ...e.read(), command: { command_id: 'invalid', choice: 'other', responder: 'creator' } }]) {
    await e.mount({ ...e.client, read: () => bad }).ready
    assert.match(e.root.text(), /unavailable/)
    assert.equal(e.root.find('button').length, 0)
  }
  let allowed = true
  await e.mount({ ...e.client, read: () => allowed ? e.read() : 'forbidden' }).ready
  await e.button('compact').click()
  allowed = false
  await e.button('Confirm choice').click()
  assert.doesNotMatch(e.root.text(), /layout|compact/)
  assert.equal(e.calls.length, 0)
})

test('an answer recorded during a preview retires it, even with unchanged evidence', async () => {
  const e = editor()
  const card = e.mount()
  await card.ready
  await e.button(unsafe).click()
  e.client.submit!({ request_id: 'layout', revision: 1, key: 'second tab', choice: 'compact' })
  await e.button('Confirm choice').click()
  assert.match(e.root.text(), /stale/i)
  assert.equal(card.submission(), undefined)
  assert.equal(e.calls.length, 1)
  await e.mount().ready
  assert.match(e.root.text(), /Answered by creator/)
  assert.doesNotMatch(e.root.text(), /Waiting/)
})

test('confirmation works without randomUUID and distinguishes a refusal from a lost reply', async t => {
  t.mock.method(crypto, 'randomUUID', () => { throw new Error('Requires a secure context') })
  const e = editor()
  const card = e.mount({ ...e.client, submit(answer) { e.calls.push(answer); return 'invalid' } })
  await card.ready
  await e.button('compact').click()
  await e.button('Confirm choice').click()
  assert.equal(e.calls.length, 1)
  assert.match(e.calls[0].key, /^[a-f0-9]{32}$/)
  assert.match(e.root.text(), /not recorded/i)
  assert.doesNotMatch(e.root.text(), /unconfirmed/i)
})

test('when a key cannot be created the writer is never called', async t => {
  t.mock.method(crypto, 'getRandomValues', () => { throw new Error('No randomness') })
  const e = editor()
  const card = e.mount()
  await card.ready
  await e.button('compact').click()
  await e.button('Confirm choice').click()
  assert.equal(e.calls.length, 0)
  assert.equal(card.submission(), undefined)
  assert.match(e.root.text(), /not sent/i)
})
