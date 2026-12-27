import assert from 'node:assert/strict'
import test from 'node:test'
import { bindComposer, type SavedDraft } from '../../conversation-widget/src/bind.ts'
import { bindMedia } from '../../conversation-widget/src/media.ts'
import { readExchange, type JournalRow, type Source } from '../../conversations/history.ts'
import { request as questions, type Authority, type Project } from '../../request/request-service/open.ts'
import { request, type ResponseAuthority } from '../../request/request-service/respond.ts'
import { speak, type AudioSink, type SpeechSource } from '../../speech-synthesis/src/speak.ts'
import { applySegment, type Transcript } from '../../speech-transcription/src/segment.ts'
import { submitConfirmedTurn, type TurnHost } from '../src/submit.ts'
import { advanceTurn, type Draft, type Turn, type TurnEvent, type VerifiedActor } from '../src/turn.ts'

// The turn, composer, recorder, speech, history and Request code is real.
// The host, microphone, speaker, provider and storage are simulated.
const owner = { actor: 'user', account: 'A', project: 'garden' }
const client: VerifiedActor = { ...owner, permitted: true, origin: 'client', serviceAvailable: true }
// Both answers fit the same revision, so the Request owner alone cannot tell an old confirmation from a new one.
const oak: Draft = { turnId: 'T', version: 1, text: 'Use Oak', target: 'Oak', choice: 'Oak',
  requestId: 'R', requestRev: 1, evidenceHash: 'preview-1' }
const elm: Draft = { ...oak, version: 2, text: 'Use Elm', target: 'Elm', choice: 'Elm' }
const elmKey = JSON.stringify(['voice', 'A', 'garden', 'user', 'T', 2])
const elmResponse = { request_id: 'R', revision: 1, choice: 'Elm', key: elmKey }
const thread: Source = { project: 'garden', repository: 'app', ticket: 'T1', account: 'A', run: 'r', attempt: '1', session: 'S' }
const still = { now: () => 0, after: () => () => {} }

function requestOwner(saved?: Project) {
  const project: Project = saved ?? { history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [] }
  const authority: Authority = { transact: (_, decide) => decide(project, 'agent', 1) }
  const actor = { kind: 'user', id: owner.actor } as const
  const writer: ResponseAuthority = { transact: (_, decide) => decide(project, actor) }
  const reader: Authority = { transact: (permission, decide) => permission === 'request:read'
    ? decide(project, actor.id, 2, actor) : 'forbidden' }
  const authorized = (scope: Turn['owner']) =>
    scope.account === owner.account && scope.project === owner.project && scope.actor === owner.actor
  const submissions: unknown[] = []
  const line = { replies: true, reads: true, during: async () => {} }
  const service: NonNullable<TurnHost['service']> = {
    async respond(scope, input) {
      if (!authorized(scope)) return 'forbidden'
      submissions.push(input)
      await line.during()
      const command = request.respond(writer, input)
      if (typeof command === 'string') return command
      if (!line.replies) throw Error('reply lost after the commit')
      return { owner, key: input.key, submission: 'matched', command }
    },
    async lookup(scope, { request_id, revision, choice, key }) {
      if (!authorized(scope)) return 'forbidden'
      if (!line.reads) throw Error('offline')
      const current = questions.read(reader, request_id, revision, { choice, key })
      if (typeof current === 'string') return current
      if (!current.command || !current.submission) return null
      return { owner, key, submission: current.submission,
        command: { ...current.command, request_id: current.request_id, revision: current.revision } }
    },
  }
  function ask(revision: number) {
    const receipt = questions.open(authority, { request_id: 'R', revision, key: 'ask-' + revision, question: 'Which repository?',
      options: ['Oak', 'Elm'], evidenceHash: 'preview-' + revision, responder: { user: 'user' }, blocking: false, provisionalOption: 'Oak' })
    assert.ok(typeof receipt === 'object')
  }
  function read(revision = 1) {
    const saved = questions.read(authority, 'R', revision)
    assert.ok(typeof saved === 'object')
    return saved
  }
  if (!saved) {
    ask(1)
    project.notifications.clear()
  }
  return { project, writer, service, submissions, line, ask, read }
}

// The speaker plays one sample per frame at once. The provider holds the second frame until release.
function audioPorts() {
  const heard: string[] = []
  const first = Promise.withResolvers<void>(), held = Promise.withResolvers<void>()
  const port = { refuseStop: false, broken: false }
  const speaker: AudioSink = {
    kind: 'speaker', stopTimeoutMs: 1, supports: () => true, drain: async () => {},
    abort: async () => !port.refuseStop,
    write(id, frame) {
      if (port.broken) throw Error('device lost')
      heard.push(id + ' ' + frame[0])
      first.resolve()
    },
  }
  const source: SpeechSource = {
    supports: () => true,
    async *stream() {
      yield Uint8Array.of(1, 0)
      await held.promise
      yield Uint8Array.of(2, 0)
    },
  }
  return { heard, speaker, source, port, first: first.promise, finish: held.resolve }
}

type Disk = { turn: string | null, drafts: Map<string, SavedDraft>, journal: JournalRow[] }

function openConversation(disk: Disk, service: TurnHost['service'], audio: { source: SpeechSource, speaker?: AudioSink }) {
  const row = (position: number, entry: Pick<JournalRow, 'role' | 'excerpt' | 'recorded' | 'cause'>) =>
    disk.journal.push({ source: thread, position, visibility: 'visible', ...entry })
  if (!disk.journal.length) row(1, { role: 'assistant', excerpt: 'Which repository?' })
  const load = (): Turn | null => disk.turn && JSON.parse(disk.turn)
  let playback: { stop: AbortController, result: ReturnType<typeof speak> } | undefined
  const played: Awaited<ReturnType<typeof speak>>[] = []

  // Follow only the effect of an accepted event. Read a new preview aloud, or stop the current one.
  function event(input: TurnEvent, actor = client) {
    const next = advanceTurn(load(), input, actor)
    if (typeof next === 'string') return next
    disk.turn = JSON.stringify(next.state)
    if (next.effect === 'stop') playback?.stop.abort()
    if (next.effect === 'preview') {
      const { turnId, version, text } = next.state.draft, stop = new AbortController()
      const words = { id: turnId + version, text, voice: 'fixture', maxBytes: 8, timeoutMs: 1000 }
      const result = speak(words, audio.source, audio.speaker, stop.signal, still)
      void result.then(outcome => played.push(outcome))
      playback = { stop, result }
    }
    return next.effect
  }

  const input = Object.assign(new EventTarget(), { value: '' }), chat: string[] = []
  let transcript: Transcript = { session: 'mic', next: 0, committed: [], preview: null }
  let partial = (_: string) => {}
  const media = bindMedia({ dictation: { start: ({ onPartial }) => {
    partial = onPartial
    return { setMuted() {}, cancel() {}, stop: () => transcript.committed.map(item => item.text).join(' ') }
  } } })
  const scope = { account: 'A', project: 'garden', thread: 'S' }
  const composer = bindComposer({ input, scope, drafts: disk.drafts,
    onState: draft => media.update({ ...draft, scope }),
    async onSend({ text, draftId, version }) {
      chat.push(text)
      return { status: 'accepted', messageId: 'm' + chat.length, draftId, version }
    } })
  function type(text: string) {
    input.value = text
    input.dispatchEvent(new Event('input'))
  }

  // The host may only show the owner's receipt, once for each operation.
  async function decide(step: Parameters<typeof submitConfirmedTurn>[0], change: Partial<VerifiedActor> = {}, port: typeof service | null = service) {
    const result = await submitConfirmedTurn(step, {
      actor: () => ({ ...client, gesture: 'confirm', ...change }),
      async load() { return load()! },
      async save(expected, pending) {
        if (disk.turn !== JSON.stringify(expected)) return false
        disk.turn = JSON.stringify(pending)
        return true
      },
      service: port ?? undefined,
    })
    const turn = load()!
    if (typeof result === 'object' && result.status === 'accepted' && turn.phase === 'pending' &&
        !disk.journal.some(entry => entry.cause === turn.operationId)) {
      row(disk.journal.length + 1, { role: 'user', excerpt: turn.draft.text, recorded: result.command.command_id, cause: turn.operationId })
    }
    return result
  }

  function history() {
    const saved = { source: thread, revision: 'v1', grant: 'reader' }
    const page = readExchange({ source: thread, limit: 10 }, { grant: () => saved, load: () => ({ scope: saved, complete: true, rows: disk.journal }) })
    assert.ok(typeof page === 'object')
    assert.deepEqual(page.gaps, [])
    return page.entries
  }

  return {
    event, type, decide, history, composer, chat, played, media,
    get turn() { return load() },
    get playback() { return playback },
    hear(kind: 'preview' | 'commit', text: string, segment = '1') {
      const next = applySegment(transcript, { session: 'mic', segment, seq: transcript.next, kind, text })
      if (typeof next === 'string') return next
      transcript = next.state
      partial([...transcript.committed, ...(transcript.preview ? [transcript.preview] : [])].map(item => item.text).join(' '))
    },
    lateWords: () => partial('Use Oak'),
    /** Save the words in the composer as the next version of the draft. */
    correct() {
      const { draft } = load()!, { text } = composer.state, name = text.split(' ').at(-1)!
      return event({ kind: 'correct', from: draft, to: { ...draft, version: draft.version + 1, text, target: name, choice: name } })
    },
    close() { composer.dispose(); media.dispose(); playback?.stop.abort() },
  }
}
type Conversation = ReturnType<typeof openConversation>

const late = {
  confirmation: async (page: Conversation) => page.decide({ kind: 'confirm', draft: oak }),
  // Numbered as the next version, so only its base shows that it is old.
  spokenDraft: async (page: Conversation) => page.event({ kind: 'correct', from: oak, to: { ...oak, version: 3 } }),
  newDraft: async (page: Conversation) => page.event({ kind: 'draft', draft: oak }),
  interruption: async (page: Conversation) => page.event({ kind: 'interrupt', turnId: 'T', version: 1 }),
}
type Late = keyof typeof late | 'playbackEnd' | 'words'
type Moment = 'before confirming' | 'while sending' | 'after reopening'
type Script = {
  words: 'typed' | 'spoken', output: 'removed' | 'broken', replies: boolean, reopenedSpeaker: boolean
  at: Partial<Record<Late, Moment>>
}

/** Interrupt Oak, correct to Elm without audio, confirm once, then reopen the same conversation. */
async function interruptAndConfirm({ words, output, replies, reopenedSpeaker, at }: Script) {
  const decision = requestOwner(), audio = audioPorts()
  const disk: Disk = { turn: null, drafts: new Map(), journal: [] }
  const ports = { source: audio.source, speaker: audio.speaker as AudioSink | undefined }
  const page = openConversation(disk, decision.service, ports)
  const refused: unknown[] = []
  async function deliver(moment: Moment, current: Conversation) {
    for (const kind of Object.keys(at) as Late[]) {
      if (at[kind] !== moment) continue
      if (kind === 'playbackEnd') audio.finish()
      else if (kind === 'words') page.lateWords()
      else refused.push(await late[kind](current))
    }
    await new Promise(resolve => setImmediate(resolve))
  }

  assert.equal(page.event({ kind: 'draft', draft: oak }), 'preview')
  await audio.first
  assert.equal(await page.media.startDictation(), true)
  assert.equal(page.event({ kind: 'interrupt', turnId: 'T', version: 1 }), 'stop')
  const stopped = await page.playback!.result

  // A preview is not a commit, so the recognizer or the person can still replace Oak.
  page.hear('preview', 'Use Oak')
  assert.equal(page.media.state.text, 'Use Oak')
  if (words === 'typed') page.type('Use Elm')
  else {
    page.hear('commit', 'Use Elm')
    assert.equal(await page.media.stopDictation(), true)
    page.type(page.media.state.text)
  }
  if (output === 'removed') ports.speaker = undefined
  else audio.port.broken = true
  assert.equal(page.correct(), 'preview')
  const silent = await page.playback!.result
  assert.deepEqual(page.turn, { owner, draft: elm, phase: 'editing' })
  await deliver('before confirming', page)

  decision.line.replies = decision.line.reads = replies
  decision.line.during = () => deliver('while sending', page)
  const sent = await page.decide({ kind: 'confirm', draft: elm })
  const pending = disk.turn
  assert.equal(page.event({ kind: 'correct', from: elm, to: { ...oak, version: 3 } }), 'stale')
  page.type('Check Birch next')
  page.close()

  // Rebuild both sides from their own saved state.
  const saved: Disk = { turn: disk.turn, drafts: new Map(JSON.parse(JSON.stringify([...disk.drafts]))), journal: JSON.parse(JSON.stringify(disk.journal)) }
  const restored = requestOwner(structuredClone(decision.project))
  // The new device works, so silence after reopening is a choice and not another failure.
  audio.port.broken = false
  const reopened = openConversation(saved, restored.service, {
    source: audio.source, ...(reopenedSpeaker && { speaker: { ...audio.speaker } }),
  })
  await deliver('after reopening', reopened)
  const shown = [await reopened.decide({ kind: 'recover' }), await reopened.decide({ kind: 'recover' })]
  assert.deepEqual(restored.submissions, [])
  assert.deepEqual(restored.project, decision.project)
  audio.finish()
  await new Promise(resolve => setImmediate(resolve))
  const result = {
    heard: audio.heard, stopped, silent, sent, shown, refused, submissions: decision.submissions, command: decision.read().command,
    notifications: decision.project.notifications.size, transcript: reopened.history(), chat: [...page.chat, ...reopened.chat],
    text: reopened.composer.state.text, untouched: saved.turn === pending, reopenedPlayback: reopened.playback,
  }
  reopened.close()
  return result
}

test('interrupt Oak, type Elm without audio, lose the reply and reopen to one receipt', async () => {
  const result = await interruptAndConfirm({ words: 'typed', output: 'removed', replies: false, reopenedSpeaker: false, at: {
    confirmation: 'before confirming', spokenDraft: 'after reopening', playbackEnd: 'after reopening' } })
  assert.deepEqual(result.heard, ['T1 1'])
  assert.deepEqual(result.stopped, { outcome: 'cancelled', bytes: 2, upstream: 'unknown', local: 'silent' })
  assert.equal(result.silent.outcome, 'unsupported')
  assert.deepEqual(result.refused, ['stale', 'stale'])
  assert.equal(result.sent, 'unknown')
  assert.deepEqual(result.submissions, [elmResponse])
  assert.equal(result.command?.choice, 'Elm')
  const accepted = { status: 'accepted', command: { ...result.command, request_id: 'R', revision: 1 } }
  assert.deepEqual(result.shown, [accepted, accepted])
  assert.deepEqual(result.transcript, [
    { position: 1, role: 'assistant', excerpt: 'Which repository?' },
    { position: 2, role: 'user', excerpt: 'Use Elm', recorded: result.command?.command_id, cause: elmKey },
  ])
  assert.deepEqual([result.text, result.chat], ['Check Birch next', []])
})

test('typed and spoken corrections reach the same decision in every placement of six late events', async () => {
  const kinds: Late[] = ['confirmation', 'spokenDraft', 'newDraft', 'interruption', 'playbackEnd', 'words']
  const moments: Moment[] = ['before confirming', 'while sending', 'after reopening']
  let runs = 0
  for (let code = 0; code < 3 ** kinds.length; code++) {
    const at = Object.fromEntries(kinds.map((kind, i) => [kind, moments[Math.floor(code / 3 ** i) % 3]]))
    // Alternate the ports so that each placement also meets different failures.
    const output = code % 2 ? 'removed' : 'broken', replies = code % 4 < 2, reopenedSpeaker = code % 8 < 4
    const seen = []
    for (const words of ['typed', 'spoken'] as const) {
      const { command, shown, sent, transcript, silent, ...rest } = await interruptAndConfirm({ words, output, replies, reopenedSpeaker, at })
      const accepted = { status: 'accepted', command: { ...command, request_id: 'R', revision: 1 } }
      assert.deepEqual(shown, [accepted, accepted])
      assert.deepEqual(sent, replies ? accepted : 'unknown')
      assert.deepEqual(transcript.map(entry => [entry.excerpt, entry.recorded, entry.cause]),
        [['Which repository?', undefined, undefined], ['Use Elm', command!.command_id, elmKey]])
      assert.equal(silent.outcome, output === 'removed' ? 'unsupported' : 'failed')
      seen.push({ ...rest, choice: command!.choice, responder: command!.responder })
      runs++
    }
    const expected = {
      heard: ['T1 1'], stopped: { outcome: 'cancelled', bytes: 2, upstream: 'unknown', local: 'silent' },
      refused: ['stale', 'stale', 'stale', 'stale'], submissions: [elmResponse], notifications: 1, chat: [],
      text: 'Check Birch next', untouched: true, reopenedPlayback: undefined, choice: 'Elm', responder: 'user',
    }
    assert.deepEqual(seen, [expected, expected])
  }
  assert.equal(runs, 1458)
})

test('direct path: the Request owner alone would record the old answer, so the turn must refuse it', () => {
  const { writer, read } = requestOwner()
  const old = request.respond(writer, { ...elmResponse, choice: 'Oak', key: 'old button' })
  assert.ok(typeof old === 'object')
  assert.equal(read().command?.choice, 'Oak')
  assert.equal(request.respond(writer, elmResponse), 'conflict')
})

test('a speaker that will not stop, or no decision service, leaves the words editable and sends nothing', async () => {
  const decision = requestOwner(), audio = audioPorts()
  audio.port.refuseStop = true
  const disk: Disk = { turn: null, drafts: new Map(), journal: [] }
  const page = openConversation(disk, decision.service, audio)
  page.event({ kind: 'draft', draft: oak })
  await audio.first
  page.event({ kind: 'interrupt', turnId: 'T', version: 1 })
  assert.deepEqual(await page.playback!.result, { outcome: 'failed', bytes: 2, upstream: 'unknown', local: 'unknown' })
  page.type('Use Elm')
  page.correct()
  // Unknown silence may not be played over.
  assert.equal((await page.playback!.result).outcome, 'unsupported')
  assert.equal(await page.decide({ kind: 'confirm', draft: elm }, {}, null), 'offline')
  page.type('Use Birch')
  assert.equal(page.correct(), 'stop')
  page.type('Use Elm')
  page.correct()
  assert.equal(await page.decide({ kind: 'confirm', draft: elm }), 'stale')
  assert.deepEqual(decision.submissions, [])
  const fourth = { ...elm, version: 4 }
  assert.deepEqual(page.turn, { owner, draft: fourth, phase: 'editing' })
  const result = await page.decide({ kind: 'confirm', draft: fourth })
  assert.ok(typeof result === 'object' && result.status === 'accepted')
  audio.finish()
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(audio.heard, ['T1 1'])
  assert.equal(decision.submissions.length, 1)
  page.close()
})

test('a spoken yes in the chat or a gesture for the old preview or project records nothing', async () => {
  const decision = requestOwner(), audio = audioPorts()
  const disk: Disk = { turn: null, drafts: new Map(), journal: [] }
  const page = openConversation(disk, decision.service, audio)
  page.event({ kind: 'draft', draft: oak })
  await audio.first
  assert.equal(await page.media.startDictation(), true)
  page.hear('commit', 'Use Oak')
  await page.media.stopDictation()
  page.type(page.media.state.text)
  assert.equal((await page.composer.send()).status, 'accepted')
  assert.deepEqual(page.chat, ['Use Oak'])
  for (const change of [{ origin: 'provider' }, { origin: 'passive' }, { gesture: undefined }, { project: 'forest' }] as const) {
    assert.equal(await page.decide({ kind: 'confirm', draft: oak }, change), 'denied')
  }

  // The preview changes while Oak is still being read. Its new evidence needs a new review.
  decision.ask(2)
  const current: Draft = { ...oak, version: 2, requestRev: 2, evidenceHash: 'preview-2' }
  assert.equal(page.event({ kind: 'correct', from: oak, to: current }), 'stop')
  assert.equal((await page.playback!.result).local, 'silent')
  for (const draft of [oak, { ...current, evidenceHash: 'preview-1' }, { ...current, requestRev: 1 }]) {
    assert.equal(await page.decide({ kind: 'confirm', draft }), 'stale')
  }
  assert.equal(await page.decide({ kind: 'confirm', draft: current }, { project: 'forest' }), 'denied')
  assert.deepEqual([decision.submissions, page.history().length], [[], 1])

  const result = await page.decide({ kind: 'confirm', draft: current })
  assert.ok(typeof result === 'object' && result.status === 'accepted')
  assert.equal(decision.read(1).command, undefined)
  const { evidenceHash, command } = decision.read(2)
  assert.deepEqual([evidenceHash, command?.receipt], ['preview-2', result.command.receipt])
  assert.deepEqual(page.history().map(entry => entry.recorded), [undefined, result.command.command_id])
  assert.equal(decision.submissions.length, 1)
  page.close()
})
