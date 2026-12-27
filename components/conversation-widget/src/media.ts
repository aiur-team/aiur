import type { OutgoingMessage } from './bind.ts'

type Target = Omit<OutgoingMessage, 'text'>
type Context = { target: Target, signal: AbortSignal }
type Session = { setMuted?(muted: boolean): void, stop(): unknown, cancel?(): unknown }
type Attachment = { id: string, release?(): unknown }
type Upload = { controller: AbortController, attachment?: Attachment }
type Options = {
  dictation?: { start(options: Context & { onPartial(text: string): void }): Session | Promise<Session> }
  upload?(file: File, context: Context): Attachment | false | Promise<Attachment | false>
  onError?(action: 'dictation' | 'upload'): void
  onChange?(): void
}
type Recording = {
  controller: AbortController, muted: boolean, partial: string, stopping: boolean, session?: Session
}

function sameDraft(a: Target, b: Target) {
  return a.draftId === b.draftId &&
    a.scope.account === b.scope.account && a.scope.project === b.scope.project &&
    a.scope.thread === b.scope.thread && a.scope.attempt === b.scope.attempt
}

function target({ scope, draftId, version }: OutgoingMessage): Target {
  const { account, project, thread, attempt } = scope
  const chat = Object.freeze({ account, project, thread, ...(attempt !== undefined && { attempt }) })
  return Object.freeze({ draftId, version, scope: chat })
}

const named = (value: unknown) => typeof value === 'string' && value.trim() !== ''
function valid(draft: OutgoingMessage) {
  const scope = draft?.scope
  return scope && [scope.account, scope.project, scope.thread, draft.draftId].every(named) &&
    (scope.attempt === undefined || named(scope.attempt)) && typeof draft.text === 'string' &&
    Number.isSafeInteger(draft.version) && draft.version > 0
}

const append = (typed: string, words: string) => typed + (typed && words && !/\s$/.test(typed) ? ' ' : '') + words

/**
 * Keep one mounted composer's optional media separate from its saved text. Nothing sends automatically.
 * @param options - The host supplies an independent handle per acquisition. Honor abort during startup
 * and uploads. Provide synchronous mute and a stop that closes capture and omits muted speech.
 * Stopping while muted discards the entire result. A failed stop aborts and requests cancel.
 * Release frees only the local preview. Resolve versioned IDs and recheck access at send time.
 * @returns Call update from the composer's onState with the current scope and draft, compose in
 * onSend and dispose on unmount. Save confirmed or corrected words through the ordinary input before
 * sending. Give each edit a newer version. Selected files stay with that draft. Provider errors go to onError.
 */
export function bindMedia({ dictation, onError, onChange, upload }: Options = {}) {
  const uploads = new Map<string, Upload>()
  let current: OutgoingMessage | undefined
  let text = ''
  let closed = false
  let recording: Recording | undefined

  async function revoke(task: Upload) {
    task.controller.abort()
    try {
      await task.attachment?.release?.()
    } catch {
      onError?.('upload')
    }
  }

  /** Abort a pending upload or discard its ready preview. */
  function removeAttachment(slot: string) {
    const task = uploads.get(slot)
    if (!task) return false
    uploads.delete(slot)
    void revoke(task)
    onChange?.()
    return true
  }

  /** Replace this slot and return whether its own upload became ready. */
  async function attach(slot: string, file: File) {
    if (!current || !upload || !named(slot)) return false
    const owner = target(current)
    const task: Upload = { controller: new AbortController() }
    const selected = () => !!current && sameDraft(owner, current) && uploads.get(slot) === task
    const old = uploads.get(slot)
    uploads.set(slot, task)
    if (old) void revoke(old)
    onChange?.()
    if (!selected()) return false
    try {
      const result = await upload(file, { signal: task.controller.signal, target: target(current) })
      if (result) task.attachment = { id: result.id, release: result.release?.bind(result) }
    } catch {
      // A rejected upload follows the same cleanup path as a refusal.
    }
    if (!selected()) {
      await revoke(task)
      return false
    }
    if (!named(task.attachment?.id)) {
      removeAttachment(slot)
      onError?.('upload')
      return false
    }
    onChange?.()
    return selected()
  }

  function reset() {
    const prior = [...uploads.values()]
    uploads.clear()
    void cancelDictation()
    for (const task of prior) void revoke(task)
  }

  async function release(session: Session) {
    try {
      if (session.cancel) await session.cancel()
      else await session.stop()
    } catch {
      onError?.('dictation')
    }
  }

  /** Discard provisional words immediately. True means a local session ended. */
  async function cancelDictation() {
    const task = recording
    if (!task) return false
    recording = undefined
    task.controller.abort()
    const cleanup = task.session && !task.stopping ? release(task.session) : undefined
    if (!closed) onChange?.()
    await cleanup
    return true
  }

  /** Remember mute during startup and ignore partial transcripts while muted. */
  function setMuted(muted: boolean) {
    const task = recording
    if (!task || task.stopping) return false
    task.muted = muted
    if (muted) task.partial = ''
    try {
      task.session?.setMuted?.(muted)
    } catch {
      void cancelDictation()
      onError?.('dictation')
      return false
    }
    onChange?.()
    return true
  }

  /** Open a recorder for this revision. An obsolete recorder is released on arrival. */
  async function startDictation() {
    if (!current || !dictation || recording) return false
    const task: Recording = { controller: new AbortController(), muted: false, partial: '', stopping: false }
    recording = task
    onChange?.()
    if (recording !== task) return false
    let session: Session
    try {
      session = await dictation.start({
        target: target(current), signal: task.controller.signal,
        onPartial(value) {
          if (recording !== task || !task.session || task.muted || task.stopping || typeof value !== 'string') return
          task.partial = value.trim()
          onChange?.()
        },
      })
    } catch {
      if (recording === task) {
        await cancelDictation()
        onError?.('dictation')
      }
      return false
    }
    if (recording !== task) {
      await release(session)
      return false
    }
    task.session = session
    if (typeof session?.setMuted !== 'function' || typeof session.stop !== 'function') {
      await cancelDictation()
      onError?.('dictation')
      return false
    }
    if (task.muted) return setMuted(true)
    onChange?.()
    return true
  }

  /** Stop and preview final words for the host to save. During startup, stop cancels instead. */
  async function stopDictation() {
    const task = recording
    if (!task || task.stopping) return false
    if (!task.session) return cancelDictation()
    task.stopping = true
    onChange?.()
    let result: unknown
    try {
      result = await task.session.stop()
    } catch {
      task.controller.abort()
      const cleanup = task.session.cancel ? release(task.session) : undefined
      if (recording === task) {
        recording = undefined
        onChange?.()
        onError?.('dictation')
      }
      await cleanup
      return false
    }
    if (recording !== task) return false
    recording = undefined
    if (!task.muted && typeof result === 'string') text = append(text, result.trim())
    onChange?.()
    return true
  }

  /** Text edits cancel provisional speech. Only a new draft or scope drops selected files. */
  function update(draft: OutgoingMessage) {
    if (closed) return
    const next = valid(draft) ? { ...target(draft), text: draft.text } : undefined
    if (current && next && sameDraft(current, next)) {
      if (next.version < current.version || next.version === current.version && next.text === current.text) return
      // A refused send advances the key without saving any pending dictation.
      if (next.text !== current.text) text = next.text
      if (next.version > current.version) current = next
      void cancelDictation()
    } else {
      current = next
      text = next?.text ?? ''
      reset()
    }
    onChange?.()
  }

  /** Return null while words are unsaved, media is pending or the caller's key is stale. */
  function compose(draft: OutgoingMessage) {
    if (!current || !valid(draft) || !sameDraft(current, draft) || current.version !== draft.version ||
        recording || text !== current.text || current.text.trim() !== draft.text.trim()) return null
    const attachmentIds: string[] = []
    for (const { attachment } of uploads.values()) {
      if (!attachment) return null
      attachmentIds.push(attachment.id)
    }
    return { ...current, text: current.text.trim(), attachmentIds }
  }

  /** Permanently detach the draft and release pending and acquired resources. */
  function dispose() {
    closed = true
    current = undefined
    text = ''
    reset()
  }

  return {
    update, startDictation, setMuted, stopDictation, cancelDictation, compose, dispose, attach, removeAttachment,
    /** Display text may contain provisional words. Only compose prepares a message. */
    get state() {
      const phase = !recording ? 'idle' : recording.stopping ? 'stopping' : recording.session ? 'recording' : 'starting'
      return {
        text: append(text, recording?.partial ?? ''), muted: recording?.muted ?? false,
        dictation: phase, attachments: [...uploads].map(([slot, task]) => ({ slot, id: task.attachment?.id })),
      } as const
    },
  }
}
