import assert from 'node:assert/strict'
import { resolveObjectURL } from 'node:buffer'
import test from 'node:test'
import { bindComposer, type OutgoingMessage } from './bind.ts'
import { bindMedia } from './media.ts'

const scope = { account: 'ann', project: 'garden', thread: 't', attempt: 'worker-1' }
const draft = { scope, draftId: 'd', version: 1, text: 'When?' }
const plain = { ...draft, attachmentIds: [] }
const screenshot = new File(['image'], 'level.png', { type: 'image/png' })

function recorder(final = 'approved') {
  const calls: (string | boolean)[] = []
  const session = {
    setMuted(value: boolean) { calls.push(value) },
    cancel() { calls.push('cancel') },
    stop() {
      calls.push('stop')
      return final
    },
  }
  return { session, calls }
}

test('a simulated recorder honors queued mute and discards provisional words on cancel', async () => {
  const mic = recorder()
  const opening = Promise.withResolvers<typeof mic.session>()
  let say!: (text: string) => void
  const media = bindMedia({
    dictation: {
      start({ onPartial }) {
        say = onPartial
        return opening.promise
      },
    },
  })
  media.update(draft)
  const ready = media.startDictation()
  media.setMuted(true)
  assert.equal(media.compose(draft), null)
  opening.resolve(mic.session)
  assert.equal(await ready, true)
  assert.deepEqual(mic.calls, [true])
  say('muted')
  assert.equal(media.state.text, draft.text)
  media.setMuted(false)
  say('provisional')
  assert.equal(media.state.text, 'When? provisional')
  assert.equal(await media.cancelDictation(), true)
  say('late')
  assert.deepEqual(media.compose(draft), plain)
  assert.deepEqual(mic.calls, [true, false, 'cancel'])
})

test('cancel D1, then open D2 before D1 resolves, retaining only D2 and the typed draft', async () => {
  const first = recorder('wrong')
  const second = recorder('message')
  const pending = Promise.withResolvers<typeof first.session>()
  const partials: ((text: string) => void)[] = []
  const signals: AbortSignal[] = []
  const media = bindMedia({ dictation: {
    start({ onPartial, signal }) {
      partials.push(onPartial)
      signals.push(signal)
      return partials.length === 1 ? pending.promise : second.session
    },
  } })
  media.update(draft)
  const opening = media.startDictation()
  assert.equal(await media.cancelDictation(), true)
  assert.equal(signals[0].aborted, true)
  assert.equal(await media.startDictation(), true)
  partials[1]('preview')
  pending.resolve(first.session)
  assert.equal(await opening, false)
  partials[0]('ignore this')
  assert.deepEqual(first.calls, ['cancel'])
  assert.deepEqual(second.calls, [])
  assert.equal(signals[1].aborted, false)
  assert.equal(media.state.text, 'When? preview')
  assert.equal(await media.stopDictation(), true)
  const saved = { ...draft, text: 'When? message', version: 2 }
  assert.equal(media.state.text, saved.text)
  assert.equal(media.compose(draft), null)
  assert.equal(media.compose(saved), null)
  media.update(saved)
  assert.deepEqual(media.compose(saved), { ...saved, attachmentIds: [] })
  assert.deepEqual(second.calls, ['stop'])
})

test('stop during startup and unmount before permission resolves both release the late microphone', async () => {
  for (const action of ['stop', 'unmount', 'cancel then unmount']) {
    const { session, calls } = recorder()
    const pending = Promise.withResolvers<typeof session>()
    const media = bindMedia({ dictation: { start: () => pending.promise } })
    media.update(draft)
    const opening = media.startDictation()
    if (action === 'stop') await media.stopDictation()
    else {
      if (action === 'cancel then unmount') await media.cancelDictation()
      media.dispose()
      media.dispose()
    }
    pending.resolve(session)
    assert.equal(await opening, false)
    assert.deepEqual(calls, ['cancel'])
    assert.deepEqual(media.compose(draft), action === 'stop' ? plain : null)
    assert.equal(await media.cancelDictation(), false)
  }
})

test('legacy dictation and voice handles missing mute support are released, reported and leave editing usable', async () => {
  for (const hasCancel of [true, false]) {
    const calls: string[] = []
    const handle = {
      stop() { calls.push('stop') },
      ...(hasCancel && { cancel() { calls.push('cancel') } }),
    }
    const media = bindMedia({
      dictation: { start: async () => handle },
      onError(action) { calls.push(action) },
    })
    media.update(draft)
    const ready = media.startDictation()
    media.setMuted(true)
    assert.equal(await ready, false)
    assert.deepEqual(calls, [hasCancel ? 'cancel' : 'stop', 'dictation'])
    assert.deepEqual(media.compose(draft), plain)
    const correction = { ...draft, text: 'Edited', version: 2 }
    media.update(correction)
    assert.equal(media.state.text, 'Edited')
  }
})

test('a correction or another scope discards provisional input, even with identical words and keys', async () => {
  const others = [
    { ...draft, draftId: 'new' }, { ...draft, version: 2 }, { ...draft, version: 2, text: 'corrected' },
    ...['account', 'project', 'thread', 'attempt'].map(field => ({ ...draft, scope: { ...scope, [field]: 'other' } })),
  ]
  for (const next of others) {
    const mic = recorder()
    let partial!: (text: string) => void
    const media = bindMedia({ dictation: {
      start({ onPartial }) {
        partial = onPartial
        return mic.session
      },
    } })
    media.update(draft)
    await media.startDictation()
    partial('provisional')
    media.update(structuredClone(draft))
    assert.equal(media.state.text, 'When? provisional')
    assert.equal(media.compose(next), null)
    media.update(next)
    partial('late')
    assert.equal(media.state.text, next.text)
    assert.deepEqual(mic.calls, ['cancel'])
    assert.equal(media.compose(draft), null)
    assert.deepEqual(media.compose(next), { ...next, attachmentIds: [] })
  }
})

test('a delayed final answer cannot overwrite a later draft or cancel another recording', async () => {
  const finishing = Promise.withResolvers<string>()
  const second = recorder()
  let stops = 0
  const first = {
    ...recorder().session,
    stop() {
      stops++
      return finishing.promise
    },
  }
  const media = bindMedia({ dictation: { start: () => stops ? second.session : first } })
  media.update(draft)
  await media.startDictation()
  const stopping = media.stopDictation()
  const corrected = { ...draft, version: 2, text: 'Corrected' }
  media.update(corrected)
  await media.startDictation()
  finishing.resolve('obsolete')
  assert.equal(await stopping, false)
  assert.equal(stops, 1)
  assert.equal(media.state.text, corrected.text)
  assert.deepEqual(second.calls, [])
  media.dispose()
  assert.deepEqual(second.calls, ['cancel'])
})

function preview(id: string) {
  const url = URL.createObjectURL(screenshot)
  let released = 0
  return {
    id, url,
    release() {
      released++
      URL.revokeObjectURL(url)
    },
    get releases() { return released },
  }
}

test('replacing a screenshot in the same slot cancels its upload and releases only the superseded preview', async () => {
  const old = preview('shot/1')
  const fresh = preview('shot/2')
  const signals: AbortSignal[] = []
  const original = Promise.withResolvers<typeof old>()
  const media = bindMedia({
    upload(file, { signal }) {
      assert.equal(file, screenshot)
      signals.push(signal)
      return signals.length === 1 ? original.promise : fresh
    },
  })
  media.update(draft)
  const first = media.attach('shot', screenshot)
  assert.equal(media.compose(draft), null)
  assert.equal(await media.attach('shot', screenshot), true)
  assert.equal(signals[0].aborted, true)
  assert.equal(signals[1].aborted, false)
  original.resolve(old)
  assert.equal(await first, false)
  assert.deepEqual(media.compose(draft), { ...plain, attachmentIds: ['shot/2'] })
  assert.equal(old.releases, 1)
  assert.equal(resolveObjectURL(old.url), undefined)
  assert.equal(resolveObjectURL(fresh.url)?.size, screenshot.size)
  assert.equal(media.removeAttachment('shot'), true)
  assert.equal(media.removeAttachment('shot'), false)
  assert.deepEqual(media.compose(draft), plain)
  media.dispose()
  assert.equal(fresh.releases, 1)
  assert.equal(resolveObjectURL(fresh.url), undefined)
})

test('dispose or a draft switch releases ready and late previews, isolating identical slot names', async () => {
  for (const change of ['unmount', 'account', 'project', 'thread', 'attempt', 'draft']) {
    const late = preview('late')
    const ready = preview('ready')
    const next = { ...draft, ...(change === 'draft' ? { draftId: 'new' } : { scope: { ...scope, [change]: 'other' } }) }
    const upload = Promise.withResolvers<typeof late>()
    const signals: AbortSignal[] = []
    const media = bindMedia({
      upload(file, { signal, target }) {
        assert.deepEqual(target, { scope, draftId: draft.draftId, version: draft.version })
        signals.push(signal)
        return signals.length === 1 ? ready : upload.promise
      },
    })
    media.update(draft)
    await media.attach('a', screenshot)
    const pending = media.attach('b', screenshot)
    if (change === 'unmount') media.dispose()
    media.update(next)
    assert.deepEqual(signals.map(signal => signal.aborted), [true, true])
    assert.equal(ready.releases, 1)
    upload.resolve(late)
    assert.equal(await pending, false)
    assert.equal(late.releases, 1)
    assert.equal(media.compose(draft), null)
    assert.deepEqual(media.compose(next), change === 'unmount' ? null : { ...next, attachmentIds: [] })
  }
})

test('upload refusal and provider failure free local previews without publishing or blocking typed text', async () => {
  for (const refusal of [false, 'throw', 'invalid']) {
    const notices: string[] = []
    let cleared = 0
    const media = bindMedia({
      async upload(file, { signal }) {
        signal.addEventListener('abort', () => { cleared++ })
        if (refusal === 'throw') throw Error('private')
        return refusal === false ? false : { id: '', release() { cleared++ } }
      },
      onError(action) { notices.push(action) },
    })
    media.update(draft)
    assert.equal(await media.attach('shot', screenshot), false)
    assert.equal(cleared, refusal === 'invalid' ? 2 : 1)
    assert.deepEqual(notices, ['upload'])
    assert.deepEqual(media.compose(draft), plain)
  }
})

class Input extends EventTarget {
  value = ''
  edit(text: string) {
    this.value = text
    this.dispatchEvent(new Event('input'))
  }
}

test('the real composer keeps a screenshot through edits and a refused send until the retry is accepted', async () => {
  const input = new Input()
  const removed = preview('removed')
  const kept = preview('kept')
  const initial = Promise.withResolvers<typeof removed>()
  const sent: (OutgoingMessage & { attachmentIds: string[] })[] = []
  let uploads = 0
  const media = bindMedia({ upload: () => ++uploads === 1 ? initial.promise : kept })
  const composer = bindComposer({
    input, scope, drafts: new Map(),
    onState({ draftId, version, text }) { media.update({ scope, draftId, version, text }) },
    async onSend(message) {
      const outgoing = media.compose(message)
      if (outgoing) sent.push(outgoing)
      if (sent.length === 2) return { status: 'accepted', draftId: message.draftId, version: message.version, messageId: 'm' }
      return { status: 'refused' }
    },
  })
  input.edit('ticket question')
  const pending = media.attach('shot', screenshot)
  media.removeAttachment('shot')
  initial.resolve(removed)
  assert.equal(await pending, false)
  await media.attach('keep', screenshot)
  input.edit('ticket question, edited')
  assert.equal(sent.length, 0)
  const { draftId, version } = composer.state
  assert.deepEqual(await composer.send(), { status: 'refused' })
  assert.deepEqual(sent, [{ scope, draftId, version, text: input.value, attachmentIds: ['kept'] }])
  assert.equal(input.value, 'ticket question, edited')
  assert.deepEqual([removed.releases, kept.releases], [1, 0])
  assert.deepEqual(media.compose({ ...composer.state, scope })?.attachmentIds, ['kept'])
  assert.deepEqual(await composer.send(), { status: 'accepted', messageId: 'm' })
  assert.deepEqual(sent[1], { scope, draftId, version: version + 1, text: 'ticket question, edited', attachmentIds: ['kept'] })
  assert.equal(uploads, 2)
  assert.equal(input.value, '')
  assert.deepEqual([removed.releases, kept.releases], [1, 1])
  assert.deepEqual(media.compose({ ...composer.state, scope })?.attachmentIds, [])
  media.dispose()
  composer.dispose()
})

test('a rejected stop releases its own recorder even after a second recording has started', async () => {
  for (const replacement of [false, true]) {
    const failed = Promise.withResolvers<string>()
    const signals: AbortSignal[] = []
    const errors: string[] = []
    const first = recorder()
    const second = recorder()
    const media = bindMedia({
      dictation: {
        start({ signal }) {
          signals.push(signal)
          return signals.length === 1 ? { ...first.session, stop: () => failed.promise } : second.session
        },
      },
      onError(action) { errors.push(action) },
    })
    media.update(draft)
    await media.startDictation()
    const stop = media.stopDictation()
    if (replacement) {
      media.update({ ...draft, version: 2 })
      assert.equal(await media.startDictation(), true)
    }
    failed.reject(Error('stop failed'))
    assert.equal(await stop, false)
    assert.equal(signals[0].aborted, true)
    assert.deepEqual(first.calls, ['cancel'])
    assert.deepEqual(errors, replacement ? [] : ['dictation'])
    assert.equal(media.state.text, draft.text)
    assert.deepEqual(second.calls, [])
    assert.equal(media.state.dictation, replacement ? 'recording' : 'idle')
    media.dispose()
  }
})

test('a muted finish discards all returned words even if a partial arrived before mute', async () => {
  let speak!: (value: string) => void
  const mic = recorder('must not be used')
  const media = bindMedia({
    dictation: {
      start({ onPartial }) {
        speak = onPartial
        return mic.session
      },
    },
  })
  media.update(draft)
  await media.startDictation()
  speak('before mute')
  media.setMuted(true)
  speak('during mute')
  await media.stopDictation()
  assert.deepEqual(mic.calls, [true, 'stop'])
  assert.deepEqual(media.compose(draft), plain)
  assert.equal(media.state.text, draft.text)
})

test('the real composer must save dictated words at a new version with the same selected screenshot', async () => {
  const input = new Input()
  const photo = preview('shot/5')
  const sent: (OutgoingMessage & { attachmentIds: string[] })[] = []
  const media = bindMedia({ upload: () => photo, dictation: { start: () => recorder('Monday').session } })
  const composer = bindComposer({
    input, scope, drafts: new Map(),
    onState(state) { media.update({ ...state, scope }) },
    async onSend(message) {
      const composed = media.compose(message)
      if (!composed) return false
      sent.push(composed)
      return { status: 'accepted', draftId: message.draftId, version: message.version, messageId: 'm' }
    },
  })
  input.edit('Meet on')
  await media.attach('photo', screenshot)
  const original = { ...composer.state, scope }
  await media.startDictation()
  await media.stopDictation()
  assert.equal(media.state.text, 'Meet on Monday')
  media.update(original)
  assert.equal(media.compose(original), null)
  const sameKey = { ...original, text: media.state.text }
  media.update(sameKey)
  assert.equal(media.compose(sameKey), null)
  assert.deepEqual(await composer.send(), { status: 'refused' })
  assert.deepEqual(sent, [])
  assert.equal(media.state.text, 'Meet on Monday')
  assert.equal(media.compose({ ...composer.state, scope }), null)
  input.edit(media.state.text)
  const saved = { ...composer.state, scope }
  assert.ok(saved.version > original.version)
  assert.equal(photo.releases, 0)
  media.update(original)
  assert.equal(media.compose(original), null)
  assert.deepEqual(await composer.send(), { status: 'accepted', messageId: 'm' })
  assert.deepEqual(sent, [{
    scope, draftId: saved.draftId, version: saved.version, text: 'Meet on Monday', attachmentIds: [photo.id],
  }])
  assert.equal(photo.releases, 1)
  media.dispose()
  composer.dispose()
})

test('a text edit ends the recorder but preserves a selected upload and rejects its removed or replaced completion', async () => {
  for (const action of ['keep', 'remove', 'replace']) {
    const image = preview('shot/1')
    const next = preview('shot/2')
    const mic = recorder()
    const active = Promise.withResolvers<typeof image>()
    const signals: AbortSignal[] = []
    const media = bindMedia({
      dictation: { start: () => mic.session },
      upload(file, { signal }) {
        signals.push(signal)
        return signals.length === 1 ? active.promise : next
      },
    })
    media.update(draft)
    const added = media.attach('photo', screenshot)
    await media.startDictation()
    const edited = { ...draft, text: 'Corrected', version: 2 }
    media.update(edited)
    assert.deepEqual(mic.calls, ['cancel'])
    assert.equal(media.compose(edited), null)
    assert.equal(signals[0].aborted, false)
    if (action === 'remove') media.removeAttachment('photo')
    if (action === 'replace') await media.attach('photo', screenshot)
    active.resolve(image)
    assert.equal(await added, action === 'keep')
    assert.equal(signals[0].aborted, action !== 'keep')
    const expected = action === 'remove' ? [] : [action === 'keep' ? image.id : next.id]
    assert.deepEqual(media.compose(edited), { ...edited, attachmentIds: expected })
    assert.equal(image.releases, Number(action !== 'keep'))
    media.dispose()
    assert.equal(image.releases, 1)
    if (action !== 'replace') next.release()
    assert.equal(next.releases, 1)
  }
})

test('every ordering of seven startup, completion, cancellation and teardown events', async () => {
  const events = ['mute', 'ready', 'remove', 'uploaded', 'cancel', 'finish', 'unmount'] as const
  type Step = typeof events[number]
  let cases = 0
  async function replay(order: Step[]) {
    cases++
    const mic = recorder()
    const pending = Promise.withResolvers<typeof mic.session>()
    let releases = 0
    const attachment = { id: 'shot/1', release() { releases++ } }
    const uploading = Promise.withResolvers<typeof attachment>()
    const media = bindMedia({ dictation: { start: () => pending.promise }, upload: () => uploading.promise })
    media.update(draft)
    const adding = media.attach('shot', screenshot)
    const opening = media.startDictation()
    const seen = new Set<Step>()
    const firstStop = order.find(step => step === 'cancel' || step === 'unmount' || step === 'finish')!
    const started = order.indexOf('ready') < order.indexOf(firstStop)
    const dictated = started && firstStop === 'finish' && order.indexOf('finish') < order.indexOf('mute')
    for (const step of order) {
      switch (step) {
        case 'mute':
          media.setMuted(true)
          break
        case 'ready':
          pending.resolve(mic.session)
          await opening
          break
        case 'remove':
          media.removeAttachment('shot')
          break
        case 'uploaded':
          uploading.resolve(attachment)
          await adding
          break
        case 'cancel':
          await media.cancelDictation()
          break
        case 'finish':
          await media.stopDictation()
          break
        case 'unmount':
          media.dispose()
          break
      }
      seen.add(step)
      const stopped = seen.has(firstStop)
      const removed = seen.has('unmount') || seen.has('remove')
      assert.equal(mic.calls.filter(call => call === 'cancel' || call === 'stop').length, Number(seen.has('ready') && stopped))
      assert.equal(releases, Number(removed && seen.has('uploaded')))
      if (!stopped && seen.has('ready')) assert.equal(mic.calls.includes(true), seen.has('mute'))
      if (removed) assert.deepEqual(media.state.attachments, [])
      const message = media.compose(draft)
      const unsaved = dictated && seen.has('finish')
      if (!seen.has('unmount')) assert.equal(media.state.text, unsaved ? 'When? approved' : draft.text)
      if (!stopped || unsaved || seen.has('unmount') || !removed && !seen.has('uploaded')) assert.equal(message, null)
      else {
        assert.equal(message?.text, draft.text)
        assert.deepEqual(message?.attachmentIds, removed ? [] : [attachment.id])
      }
    }
  }
  async function visit(order: Step[]) {
    if (order.length === events.length) return replay(order)
    for (const step of events) if (!order.includes(step)) await visit([...order, step])
  }
  await visit([])
  assert.equal(cases, 5040)
})

test('a host mutation cannot redirect an acquired attachment or expose extra account data', async () => {
  const exposed = { ...scope, secret: 'credential' }
  const original = { ...draft, scope: exposed }
  const result = { id: 'original' }
  let received: unknown
  const media = bindMedia({
    upload(file, options) {
      received = options.target
      return result
    },
  })
  media.update(original)
  await media.attach('image', screenshot)
  result.id = 'mutated'
  exposed.account = 'other'
  assert.deepEqual(received, { scope, draftId: 'd', version: 1 })
  assert.deepEqual(media.compose(draft), { ...plain, attachmentIds: ['original'] })
  assert.equal(media.compose(original), null)
})

test('typed input works when optional controls are absent or refuse startup', async () => {
  const unsupported = bindMedia()
  unsupported.update(draft)
  assert.equal(await unsupported.startDictation(), false)
  assert.equal(await unsupported.attach('screenshot', screenshot), false)
  assert.deepEqual(unsupported.compose(draft), plain)
  for (const failure of ['open', 'mute', 'stop']) {
    const errors: string[] = []
    const media = bindMedia({
      dictation: {
        async start({ onPartial }) {
          if (failure === 'open') throw Error('denied')
          return {
            setMuted() { if (failure === 'mute') throw Error('permission lost') },
            stop() {
              onPartial('late')
              throw Error('offline')
            },
            cancel() {},
          }
        },
      },
      onError(action) { errors.push(action) },
    })
    media.update(draft)
    const ready = media.startDictation()
    if (failure === 'mute') media.setMuted(true)
    await ready
    if (failure === 'stop') await media.stopDictation()
    assert.deepEqual(media.compose(draft), plain)
    assert.deepEqual(errors, ['dictation'])
  }
})

test('an upgraded stop-only adapter can mute before startup and cancel a corrected preview without sending', async () => {
  let partial!: (text: string) => void
  let stopped = 0
  const muted: boolean[] = []
  const ending = Promise.withResolvers<string>()
  const visible: string[] = []
  const media = bindMedia({
    dictation: {
      async start({ onPartial }) {
        partial = onPartial
        return {
          setMuted(value) { muted.push(value) },
          stop() {
            stopped++
            return ending.promise
          },
        }
      },
    },
    onChange() { visible.push(media.state.text) },
  })
  media.update(draft)
  const ready = media.startDictation()
  media.setMuted(true)
  await ready
  media.setMuted(false)
  partial('listen')
  partial('listening')
  assert.equal(visible.at(-1), 'When? listening')
  const cancelled = media.cancelDictation()
  assert.equal(visible.at(-1), draft.text)
  partial('after cancellation')
  ending.resolve('approved')
  assert.equal(await cancelled, true)
  assert.deepEqual(muted, [true, false])
  assert.equal(stopped, 1)
  assert.deepEqual(media.compose(draft), plain)
})

test('an invalid draft releases previously enabled media and cannot receive new callbacks', async () => {
  const mic = recorder()
  const media = bindMedia({ dictation: { start: () => mic.session } })
  media.update(draft)
  await media.startDictation()
  for (const changed of [
    { version: 0 }, { version: NaN }, { draftId: '' }, { scope: { ...scope, account: '' } },
    { scope: { ...scope, attempt: '' } },
  ]) {
    const invalid = { ...draft, ...changed }
    media.update(invalid)
    assert.equal(media.compose(invalid), null)
    assert.equal(media.compose(draft), null)
    assert.equal(await media.startDictation(), false)
  }
  assert.deepEqual(mic.calls, ['cancel'])
})

test('the composer saves the corrected final words as an ordinary edit, with zero automatic sends', async () => {
  const input = new Input()
  const sent: OutgoingMessage[] = []
  const media = bindMedia({ dictation: { start: () => recorder('monday').session } })
  const composer = bindComposer({
    input, scope, drafts: new Map(),
    onState({ draftId, version, text }) { media.update({ scope, draftId, version, text }) },
    async onSend(message) {
      sent.push(message)
      return false
    },
  })
  input.edit('Meet on')
  await media.startDictation()
  await media.stopDictation()
  assert.equal(media.state.text, 'Meet on monday')
  input.edit(media.state.text.replace('monday', 'Tuesday'))
  assert.equal(sent.length, 0)
  await composer.send()
  assert.deepEqual(sent.map(message => message.text), ['Meet on Tuesday'])
  assert.equal(input.value, 'Meet on Tuesday')
  media.dispose()
  composer.dispose()
})
