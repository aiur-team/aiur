import assert from 'node:assert/strict'
import test from 'node:test'
import { bindComposer, type ChatScope, type ComposerOptions, type ComposerState, type OutgoingMessage, type SavedDraft, type SendReply } from './bind.ts'

const A: ChatScope = { account: 'ann', project: 'garden', thread: 't1' }, B: ChatScope = { ...A, thread: 't2' }
/** A simulated text input. Setting value from code fires no event, as in a browser. */
class Input extends EventTarget {
  value = ''
  adapters?: object = { upload: () => {} }
  type(text: string) { this.value = text; this.dispatchEvent(new Event('input')) }
}
type Sent = { message: OutgoingMessage, reply(answer: SendReply): Promise<void>, fail(): Promise<void> }
const accept = ({ draftId, version }: OutgoingMessage, messageId = 'm1'): SendReply => ({ status: 'accepted', draftId, version, messageId })
const settle = () => new Promise(setImmediate)

/** A simulated page with one input, private storage and a chat owner that answers when the test says so. */
function page(more: Partial<ComposerOptions> = {}) {
  const input = new Input(), sent: Sent[] = [], asked: object[] = [], states: ComposerState[] = []
  let drafts = new Map<string, SavedDraft>(), answer: SendReply | Error = { status: 'uncertain' }
  const bind = (scope: ChatScope) => bindComposer({
    input, scope, drafts,
    onSend(message) {
      const { promise, resolve, reject } = Promise.withResolvers<SendReply>()
      sent.push({ message, reply: async value => { resolve(value); await settle() }, fail: async () => { reject(Error('connection lost')); await settle() } })
      return promise
    },
    async lookup(key) { asked.push(key); if (answer instanceof Error) throw answer; return answer },
    onState: state => states.push(state), ...more,
  })
  return { input, sent, asked, states, bind, owner: (next: typeof answer) => { answer = next },
    restart: () => { drafts = structuredClone(drafts) }, saved: () => [...drafts.values()] }
}

test('a late answer for thread A clears only its own draft, and draft 2 in B stays', async () => {
  const { input, sent, bind } = page()
  const first = bind(A)
  input.type('draft 1')
  const sending = first.send()
  await settle()
  assert.deepEqual(sent[0].message, { draftId: first.state.draftId, version: 2, scope: A, text: 'draft 1' })
  first.dispose()
  const second = bind(B)
  assert.equal(input.value, '')
  input.type('draft 2')
  await sent[0].reply(accept(sent[0].message))
  assert.deepEqual(await sending, { status: 'accepted', messageId: 'm1' })
  assert.deepEqual([input.value, second.state.text], ['draft 2', 'draft 2'])
  second.dispose()
  assert.equal(bind(A).state.text, '')
  assert.equal(input.value, '')
})

test('a refusal, a false answer and a lost reply keep the words in A', async () => {
  for (const answer of [{ status: 'refused' }, { status: 'denied' }, false, { status: 'uncertain' }, undefined, {}, 'lost'] as const) {
    const { input, sent, bind } = page(), composer = bind(A)
    input.type('draft 1')
    const sending = composer.send()
    await settle()
    composer.dispose()
    bind(B)
    input.type('draft 2')
    await (answer === 'lost' ? sent[0].fail() : sent[0].reply(answer as SendReply))
    const refused = answer === false || (typeof answer === 'object' && 'status' in answer && answer.status !== 'uncertain')
    assert.deepEqual(await sending, { status: refused ? 'refused' : 'unknown' }, JSON.stringify(answer))
    assert.equal(input.value, 'draft 2')
    const back = bind(A)
    assert.equal(input.value, 'draft 1')
    // Only an unclear outcome is still open.
    assert.deepEqual(back.state.unsettled, refused ? null : { draftId: sent[0].message.draftId, version: 2 })
    assert.equal(sent.length, 1)
  }
})

test('retyping the same words makes a new draft that the old answer cannot clear', async () => {
  const { input, sent, bind } = page(), composer = bind(A)
  input.type('OK')
  const sending = composer.send()
  await settle()
  input.type('')
  input.type('OK')
  await sent[0].reply(accept(sent[0].message))
  assert.equal((await sending).status, 'accepted')
  assert.deepEqual([input.value, composer.state.text, composer.state.unsettled], ['OK', 'OK', null])
  // It is sent only when the person asks for it, under its own version.
  assert.equal(sent.length, 1)
  void composer.send()
  await settle()
  assert.deepEqual([sent.length, sent[1].message.text], [2, 'OK'])
  assert.notEqual(sent[1].message.version, sent[0].message.version)
})

test('after a lost reply and a restart the owner is asked first, and nothing is sent again', async () => {
  const { input, sent, asked, bind, restart, owner } = page()
  const first = bind(A)
  input.type('ship it')
  void first.send()
  await settle()
  const { message } = sent[0]
  first.dispose()
  restart()
  // Another account has a thread with the same ID and the same words.
  const other = bind({ ...A, account: 'bo' })
  assert.equal(input.value, '')
  input.type('ship it')
  await sent[0].reply(accept(message))
  assert.deepEqual([input.value, other.state.unsettled], ['ship it', null])
  other.dispose()

  // The answer came to the closed page, so this page does not know it yet. Opening the thread sends and asks nothing.
  const back = bind(A)
  assert.deepEqual([input.value, back.state.unsettled, asked, sent.length], ['ship it', { draftId: message.draftId, version: message.version }, [], 1])
  assert.deepEqual(await back.send(), { status: 'unknown' })
  assert.deepEqual(asked, [{ draftId: message.draftId, version: message.version, scope: A }])
  owner(Error('offline'))
  assert.deepEqual(await back.send(), { status: 'unknown' })
  assert.deepEqual([input.value, sent.length], ['ship it', 1])
  // The owner of the chat knows it now.
  owner(accept(message, 'm7'))
  assert.deepEqual(await back.send(), { status: 'accepted', messageId: 'm7' })
  assert.deepEqual([input.value, back.state.unsettled, sent.length], ['', null, 1])
})

test('new words wait until the earlier outcome is known, and then go out once', async () => {
  const { input, sent, bind, owner } = page(), composer = bind(A)
  input.type('one')
  void composer.send()
  await settle()
  input.type('two')
  assert.deepEqual(await composer.send(), { status: 'waiting' })
  await sent[0].fail()
  assert.deepEqual(await composer.send(), { status: 'waiting' })
  assert.deepEqual([input.value, sent.length], ['two', 1])
  // A receipt for other words settles nothing.
  for (const wrong of [{ version: 9 }, { draftId: 'x' }, { messageId: ' ' }]) {
    owner({ ...Object(accept(sent[0].message)), ...wrong })
    assert.deepEqual(await composer.send(), { status: 'waiting' })
  }
  owner(accept(sent[0].message))
  const second = composer.send()
  await settle()
  assert.deepEqual(sent.map(({ message }) => message.text), ['one', 'two'])
  await sent[1].reply(accept(sent[1].message, 'm2'))
  assert.deepEqual([await second, input.value], [{ status: 'accepted', messageId: 'm2' }, ''])
})

test('a refused draft goes out again only on request and under a new version', async () => {
  const { input, sent, bind, owner } = page(), composer = bind(A)
  input.type('try this')
  void composer.send()
  await settle()
  await sent[0].reply({ status: 'refused' })
  assert.equal(sent.length, 1)
  void composer.send()
  await settle()
  assert.deepEqual([sent[1].message.text, sent[1].message.version], ['try this', sent[0].message.version + 1])
  // The second reply is lost, and the owner says later that it was refused.
  await sent[1].fail()
  owner({ status: 'refused' })
  void composer.send()
  await settle()
  assert.deepEqual(sent.map(({ message }) => message.version), [2, 3, 4])
})

test('a lookup that is not allowed or fails is no refusal, so nothing goes out again', async () => {
  const { input, sent, bind, owner } = page(), composer = bind(A)
  input.type('one')
  void composer.send()
  await settle()
  await sent[0].fail()
  for (const answer of [{ status: 'denied' }, false, undefined, null, {}, { status: 'missing' }] as SendReply[]) {
    owner(answer)
    assert.deepEqual([await composer.send(), sent.length], [{ status: 'unknown' }, 1], JSON.stringify(answer))
  }
  assert.equal(composer.state.unsettled?.version, sent[0].message.version)
})

test('an edit that was not saved never sends the older words', async () => {
  const drafts = new Map<string, SavedDraft>()
  let full = false, listener = () => {}
  // This input calls its listener directly, so the test sees the error that a browser would only report.
  const input = { value: '', addEventListener(_: 'input', next: () => void) { listener = next }, removeEventListener() {}, type(text: string) { input.value = text; listener() } }
  const { sent, bind } = page({ input, drafts: { get: id => drafts.get(id), set(id, draft) { if (full) throw Error('quota'); drafts.set(id, draft) } } }), composer = bind(A)
  input.type('old words')
  full = true
  assert.throws(() => input.type('new words'), /quota/)
  await assert.rejects(composer.send(), /quota/)
  assert.deepEqual([sent.length, input.value], [0, 'new words'])
  full = false
  void composer.send()
  await settle()
  assert.deepEqual(sent.map(({ message }) => message.text), ['new words'])
  // The answer comes while longer words are only in the input.
  full = true
  assert.throws(() => input.type('new words and more'), /quota/)
  full = false
  await sent[0].reply(accept(sent[0].message))
  assert.equal(input.value, 'new words and more')
  void composer.send()
  await settle()
  assert.equal(sent[1].message.text, 'new words and more')
  await sent[1].reply(accept(sent[1].message))
  assert.equal(input.value, '')
})

test('words typed while the owner is asked are not sent by the earlier click', async () => {
  const lookup = Promise.withResolvers<SendReply>()
  const { input, sent, bind } = page({ lookup: () => lookup.promise }), composer = bind(A)
  input.type('one')
  void composer.send()
  await settle()
  await sent[0].fail()
  const click = composer.send()
  input.type('one and a half')
  lookup.resolve({ status: 'refused' })
  assert.deepEqual([await click, sent.length, input.value, composer.state.unsettled], [{ status: 'waiting' }, 1, 'one and a half', null])
})

test('a composer that closes while the owner is asked sends nothing', async () => {
  const lookup = Promise.withResolvers<SendReply>()
  const { input, sent, bind } = page({ lookup: () => lookup.promise }), composer = bind(A)
  input.type('one')
  void composer.send()
  await settle()
  await sent[0].fail()
  const click = composer.send()
  composer.dispose()
  lookup.resolve({ status: 'refused' })
  assert.deepEqual([await click, sent.length], [{ status: 'closed' }, 1])
  // The answer still counts when the thread is opened again.
  assert.deepEqual([bind(A).state.unsettled, input.value], [null, 'one'])
})

test('a transfer to another worker keeps the draft with the first one', async () => {
  const { input, sent, bind } = page(), first = { ...A, attempt: 'a1' }
  const before = bind(first)
  input.type('Please stop')
  before.dispose()
  const after = bind({ ...A, attempt: 'a2' })
  assert.deepEqual([input.value, await after.send(), sent.length], ['', { status: 'missing' }, 0])
  after.dispose()
  const back = bind(first)
  assert.equal(input.value, 'Please stop')
  void back.send()
  await settle()
  assert.deepEqual(sent[0].message.scope, first)
})

test('one click is one send, an empty draft and a closed composer send nothing', async () => {
  const { input, sent, bind, states } = page(), composer = bind(A)
  assert.deepEqual(input.adapters, {})
  assert.deepEqual(await composer.send(), { status: 'missing' })
  input.type('  \n ')
  assert.deepEqual(await composer.send(), { status: 'missing' })
  input.type('  go ')
  const [first, second] = [composer.send(), composer.send()]
  assert.deepEqual(await second, { status: 'waiting' })
  assert.deepEqual([sent.length, sent[0].message.text, states.at(-1)!.sending, input.value], [1, 'go', true, '  go '])
  await sent[0].reply(accept(sent[0].message))
  await first
  assert.deepEqual([states.at(-1)!.sending, states.at(-1)!.text], [false, ''])
  composer.dispose()
  composer.dispose()
  const seen = states.length
  input.type('late')
  assert.deepEqual([await composer.send(), sent.length, states.length], [{ status: 'closed' }, 1, seen])
})

test('two open composers of one thread show one draft', async () => {
  const drafts = new Map<string, SavedDraft>(), left = page({ drafts }), right = page({ drafts }), one = left.bind(A), two = right.bind(A)
  left.input.type('shared')
  assert.equal(right.input.value, 'shared')
  void one.send()
  await settle()
  // The other panel knows that this version is on its way.
  assert.deepEqual([await two.send(), right.sent.length], [{ status: 'unknown' }, 0])
  await left.sent[0].reply(accept(left.sent[0].message))
  assert.deepEqual([left.input.value, right.input.value, two.state.unsettled], ['', '', null])
})

test('a second panel with another thread does not hear about this one', () => {
  const drafts = new Map<string, SavedDraft>(), left = page({ drafts }), right = page({ drafts })
  left.bind(A)
  right.bind(B)
  const seen = right.states.length
  left.input.type('only here')
  assert.deepEqual([right.states.length, right.input.value], [seen, ''])
})

test('a full storage stops the send, and a damaged or incomplete entry never sends', async () => {
  const drafts = new Map<string, SavedDraft>()
  const { input, sent, bind } = page({ drafts: { get: id => drafts.get(id), set(id, draft) { if (draft.sent) throw Error('quota'); drafts.set(id, draft) } } }), composer = bind(A)
  input.type('keep me')
  await assert.rejects(composer.send(), /quota/)
  assert.deepEqual([sent.length, input.value, composer.state.sending, composer.state.unsettled], [0, 'keep me', false, null])
  for (const broken of [{ draftId: '', version: 1, text: 'x' }, { draftId: 'd', version: 0, text: 'x' }, { draftId: 'd', version: 1 }]) {
    const other = page({ drafts: new Map([[JSON.stringify(['ann', 'garden', 't1', null]), broken as SavedDraft]]) })
    assert.deepEqual([other.bind(A).state.text, other.input.value], ['', ''])
  }
  for (const wrong of [{ account: '' }, { project: ' ' }, { thread: undefined }, { attempt: '' }]) assert.throws(() => page().bind({ ...A, ...wrong } as ChatScope), /incomplete chat scope/)
  // Without a lookup an unknown outcome stays unknown.
  const mute = page({ lookup: undefined }), silent = mute.bind(A)
  mute.input.type('hello')
  void silent.send()
  await settle()
  await mute.sent[0].fail()
  assert.deepEqual([await silent.send(), mute.sent.length], [{ status: 'unknown' }, 1])
})

type Bind = typeof bindComposer
/** Every history of six steps over two accounts with the same thread. The checks follow the words, not the code. */
async function histories(bindWith: Bind) {
  const steps = ['type', 'send', 'accept', 'refuse', 'lose', 'switch', 'restart'] as const, faults = new Set<string>()
  let count = 0, published = 0
  function* replay(code: number) {
    let drafts = new Map<string, SavedDraft>(), turn = 0, words = 0, active!: ReturnType<Bind>
    const input = new Input(), open: { text: string, message: OutgoingMessage, resolve(answer: SendReply): void }[] = [], known = new Map<string, SendReply>(), typed = [new Map<string, string>(), new Map<string, string>()]
    const keyOf = ({ draftId, version }: { draftId: string, version: number }) => draftId + '/' + version, sentKeys = new Set<string>(), done = new Set<string>()
    const show = () => { active?.dispose(); active = bindWith({ input, drafts, scope: { ...A, account: 'account ' + turn },
      onSend: message => { if (sentKeys.has(keyOf(message))) faults.add('sent twice'); sentKeys.add(keyOf(message)); if (message.scope.account !== 'account ' + turn) faults.add('wrong account')
        return new Promise(resolve => open.push({ text: message.text, message, resolve })) },
      lookup: async key => known.get(keyOf(key)) ?? { status: 'uncertain' } }) }
    show()
    for (let i = 0, rest = code; i < 7; i++, rest = Math.floor(rest / steps.length)) {
      // At the end look at the other account too.
      const step = i < 6 ? steps[rest % steps.length] : 'switch'
      if (step === 'type') { const text = 'words ' + ++words; input.type(text); typed[turn].clear(); typed[turn].set(text, text) }
      if (step === 'send') void active.send()
      if (step === 'switch') { turn = 1 - turn; show() }
      if (step === 'restart') { drafts = structuredClone(drafts); show() }
      if (['accept', 'refuse', 'lose'].includes(step) && open.length) {
        const { message, text, resolve } = open.shift()!, answer: SendReply = step === 'accept' ? accept(message, 'm' + ++published) : { status: step === 'refuse' ? 'refused' : 'uncertain' }
        if (step !== 'lose') known.set(keyOf(message), answer)
        if (step === 'accept') done.add(text)
        resolve(answer)
      }
      yield
      // The newest words of this account are in the input until they were published.
      const [mine] = typed[turn].keys()
      if (mine && !done.has(mine) && input.value !== mine) faults.add('words lost')
      if (input.value && input.value !== mine) faults.add('words of another draft')
    }
    count++
  }

  // Histories own separate inputs, stores and replies. Share only the wait between an action and its check.
  const total = steps.length ** 6, batchSize = 32
  for (let first = 0; first < total; first += batchSize) {
    const batch = Array.from({ length: Math.min(batchSize, total - first) }, (_, i) => replay(first + i))
    while (true) {
      const finished = batch.map(history => history.next().done)
      if (finished.every(Boolean)) break
      for (let tick = 0; tick < 12; tick++) await null
    }
  }
  return { count, published, faults: [...faults].sort() }
}

test('bounded: no history of six steps loses unpublished words, sends one version twice or mixes two accounts', async () => {
  const { count, published, faults } = await histories(bindComposer)
  assert.deepEqual([count, faults, published > 3000], [7 ** 6, [], true])
})

test('negative control: a composer that compares text and tries again fails the same histories', async () => {
  // The direct path of the old controller: one draft for the page, cleared when the text is still equal, and an error allows a new try.
  const direct: Bind = ({ input, scope, onSend }) => ({
    get state(): never { throw Error('not used') }, dispose() {},
    async send() {
      const text = input.value, key = { draftId: 'page', version: 1 }
      if (!text) return { status: 'missing' }
      await onSend({ ...key, scope, text })
      if (input.value === text) input.value = ''
      return { status: 'accepted', messageId: 'm' }
    },
  })
  const { count, faults } = await histories(direct)
  assert.equal(count, 7 ** 6)
  assert.deepEqual(faults, ['sent twice', 'words lost', 'words of another draft'])
})
