import assert from 'node:assert/strict'
import test from 'node:test'
import { bindComposer, type SavedDraft } from '../../conversation-widget/src/bind.ts'
import { bindMedia } from '../../conversation-widget/src/media.ts'
import { finishRecording, type RecognitionEvent, type Recording } from '../src/recording.ts'
import { applySegment, type Transcript } from '../src/segment.ts'

// Simulated capture, clock and normalized provider callbacks. Keep queued events deliverable after release.
function recognizer(session: string, legacy?: 'stop' | 'cancel') {
  let state: Transcript = { session, next: 1, committed: [], preview: null }
  let partial: (text: string) => void
  let final: ((event: RecognitionEvent) => void) | undefined
  const permission = new AbortController()
  const calls = { capturing: false, muted: false, flushes: 0 }
  const recording: Recording = {
    get state() { return state },
    permission: permission.signal,
    listen(receive) { final = receive },
    flush() { calls.flushes++ },
  }

  function word(seq: number, kind: 'preview' | 'commit', text: string, segment = '1') {
    const event = { session, segment, seq, kind, text }
    if (final) return final(event)
    const out = applySegment(state, event)
    assert.ok(typeof out !== 'string')
    state = out.state
    const words = state.committed.map(item => item.text)
    if (state.preview) words.push(state.preview.text)
    partial(words.join(' '))
  }

  function start(receive: (text: string) => void) {
    partial = receive
    calls.capturing = true
    const release = () => { calls.capturing = false }
    if (legacy === 'stop') return { stop: release }
    if (legacy === 'cancel') return { stop: release, cancel: release }
    return {
      setMuted(muted: boolean) { calls.muted = muted },
      cancel: release,
      async stop() {
        release()
        const result = await finishRecording(recording, { now: () => 0, after: () => () => {} })
        if (result.status !== 'settled') throw new Error(result.status)
        return result.state.committed.map(item => item.text).join(' ')
      },
    }
  }

  return {
    calls, start, word, permission,
    flushed() { assert.ok(final); final({ session, kind: 'flushed' }) },
  }
}

// Simulate the text control and host storage. Both draft and recording lifetimes use their real bindings.
function dictateIntoDraft() {
  const input = Object.assign(new EventTarget(), { value: '' })
  const drafts = new Map<string, SavedDraft>()
  const sends: string[] = []
  const errors: string[] = []
  let mic: ReturnType<typeof recognizer>
  const media = bindMedia({
    dictation: {
      start({ onPartial, signal }) {
        const owner = mic
        owner.permission.signal.addEventListener('abort', () => {
          if (owner !== mic || media.state.dictation === 'idle') return
          errors.push('denied')
          void media.cancelDictation()
        }, { signal, once: true })
        return mic.start(onPartial)
      },
    },
    onError: action => errors.push(action),
  })

  let composer: ReturnType<typeof bindComposer>
  function open(thread: string) {
    composer?.dispose()
    const scope = { account: 'dev', project: 'garden', thread }
    composer = bindComposer({
      input, drafts, scope,
      onState: draft => media.update({ ...draft, scope }),
      async onSend(message) { sends.push(message.text); return false },
    })
  }
  open('A')
  return {
    open, media, sends, errors,
    get text() { return media.state.text },
    get saved() { return composer.state },
    edit(text: string) {
      input.value = text
      input.dispatchEvent(new Event('input'))
    },
    record(next: typeof mic) {
      mic = next
      return media.startDictation()
    },
    send: () => composer.send(),
  }
}

test('a native correction survives additional words and a late commit', async () => {
  const page = dictateIntoDraft()
  const mic = recognizer('native')
  page.edit('Build')
  assert.equal(await page.record(mic), true)
  mic.word(1, 'preview', 'Oak')
  assert.equal(page.text, 'Build Oak')
  page.edit('Build Elm')
  mic.word(2, 'preview', 'Oak Grove')
  mic.word(3, 'commit', 'Oak')
  assert.equal(page.text, 'Build Elm')
  assert.equal(mic.calls.capturing, false)
  assert.deepEqual(page.sends, [])
})

test('reopen A after a correction, a switch to B and a delayed native result for A', async () => {
  const page = dictateIntoDraft()
  const a = recognizer('native-A')
  page.edit('Build')
  assert.ok(await page.record(a))
  a.word(1, 'preview', 'Oak')
  assert.equal(page.text, 'Build Oak')
  page.edit('Build Elm')
  const edited = page.saved
  page.open('B')
  page.edit('B only')
  const b = recognizer('native-B')
  assert.ok(await page.record(b))
  a.word(2, 'commit', 'Oak')
  assert.equal(page.text, 'B only')
  b.word(1, 'preview', 'Birch')
  assert.equal(page.text, 'B only Birch')
  page.open('A')
  assert.equal(page.text, 'Build Elm')
  assert.deepEqual(page.saved, edited)
  page.open('B')
  assert.equal(page.text, 'B only')
  assert.equal(a.calls.capturing || b.calls.capturing, false)
  assert.deepEqual(page.sends, [])
})

test('a reconnect replay of committed segment 1 cannot restore the manually corrected name', async () => {
  const page = dictateIntoDraft()
  const mic = recognizer('native')
  page.edit('Build')
  assert.ok(await page.record(mic))
  mic.word(1, 'commit', 'Oak')
  assert.equal(page.text, 'Build Oak')
  page.edit('Build Elm')
  mic.word(2, 'commit', 'Oak')
  assert.equal(await page.media.stopDictation(), false)
  assert.equal(page.text, 'Build Elm')
  assert.equal(page.saved.text, 'Build Elm')
  assert.deepEqual(page.sends, [])
})

test('normalized Scribe final stays provisional and two stops flush once, even across a manual edit', async () => {
  for (const edit of [false, true]) {
    const page = dictateIntoDraft()
    const mic = recognizer('scribe')
    page.edit('Build')
    assert.ok(await page.record(mic))
    mic.word(1, 'preview', 'Oa') // partial_transcript
    mic.word(2, 'preview', 'Oak') // final_transcript
    assert.equal(page.text, 'Build Oak')
    assert.equal(page.saved.text, 'Build')
    const done = page.media.stopDictation()
    assert.equal(await page.media.stopDictation(), false)
    if (edit) page.edit('Build Elm')
    mic.word(3, 'commit', 'Ash') // committed_transcript
    mic.flushed()
    mic.flushed()
    assert.equal(await done, !edit)
    assert.deepEqual(mic.calls, { capturing: false, muted: false, flushes: 1 })
    assert.equal(page.text, edit ? 'Build Elm' : 'Build Ash')
    if (!edit) page.edit(page.text)
    page.open('A')
    assert.equal(page.saved.text, edit ? 'Build Elm' : 'Build Ash')
    assert.deepEqual(page.sends, [])
  }
})

test('revocation closes capture, surfaces denial and keeps ordinary input available', async () => {
  for (const stopping of [false, true]) {
    const page = dictateIntoDraft()
    const mic = recognizer('native')
    page.edit('Typed')
    assert.ok(await page.record(mic))
    mic.word(1, 'preview', 'Oak')
    const pending = stopping && page.media.stopDictation()
    mic.permission.abort()
    assert.equal(await pending, false)
    assert.equal(mic.calls.capturing, false)
    assert.equal(page.media.state.dictation, 'idle')
    assert.deepEqual(page.errors, ['denied'])
    assert.equal(page.text, 'Typed')
    page.edit('Typed after denial')
    mic.word(2, 'commit', 'Oak')
    assert.equal(page.text, 'Typed after denial')
    assert.deepEqual(page.sends, [])
  }
})

test('queued mute rejects both legacy sessions and reaches an upgraded recognizer before use', async () => {
  for (const legacy of ['stop', 'cancel', undefined] as const) {
    const page = dictateIntoDraft()
    const mic = recognizer('native', legacy)
    page.edit('Build')
    const opening = page.record(mic)
    assert.ok(page.media.setMuted(true))
    assert.equal(await opening, !legacy)
    assert.equal(mic.calls.muted, !legacy)
    mic.word(1, 'preview', 'Oak')
    assert.equal(page.text, 'Build')
    if (!legacy) {
      page.media.setMuted(false)
      mic.word(2, 'preview', 'Elm')
      assert.equal(page.text, 'Build Elm')
      assert.ok(await page.media.cancelDictation())
    }
    page.edit('Plain text')
    mic.word(legacy ? 2 : 3, 'commit', 'Oak')
    assert.equal(page.text, 'Plain text')
    assert.equal(mic.calls.capturing, false)
    assert.deepEqual(page.errors, legacy ? ['dictation'] : [])
    assert.deepEqual(page.sends, [])
  }
})

test('only an explicit send reaches the submit spy', async () => {
  const page = dictateIntoDraft()
  page.edit('Build Elm')
  assert.deepEqual(page.sends, [])
  await page.send()
  assert.deepEqual(page.sends, ['Build Elm'])
})

test('a manual replacement, including deletion, wins across 24 final callback schedules', async () => {
  for (const edited of ['Build Elm', 'Build', '']) for (const switchThread of [false, true]) {
    for (const stop of [false, true]) for (const late of ['preview', 'commit'] as const) {
      const page = dictateIntoDraft()
      const mic = recognizer('native-A')
      page.edit('Build')
      assert.ok(await page.record(mic))
      mic.word(1, 'preview', 'Oak')
      const pending = stop && page.media.stopDictation()
      page.edit(edited)
      if (switchThread) {
        page.open('B')
        page.edit('B only')
      }
      mic.word(2, late, 'Oak')
      if (stop) mic.flushed()
      assert.equal(await pending, false)
      assert.equal(page.text, switchThread ? 'B only' : edited)
      page.open('A')
      assert.equal(page.text, edited)
      assert.equal(mic.calls.capturing, false)
      assert.deepEqual(page.sends, [])
    }
  }
})
