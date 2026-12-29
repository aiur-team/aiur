/** One conversation of one account. attempt names the worker for a direct chat, so a transfer never gets this draft. */
export type ChatScope = { account: string, project: string, thread: string, attempt?: string }
/** Identity of the submitted words. Equal text with another version is another draft. */
export type DraftKey = { draftId: string, version: number }
/** What the host sends. It must check the target and the permission again, and use the key to recognize a repeat. */
export type OutgoingMessage = DraftKey & { scope: ChatScope, text: string }
/**
 * The chat owner's answer for one key. accepted needs the ID of the published message. refused means that it was
 * surely not published. A record that cannot be found is uncertain, because the message can still be on its way.
 */
export type SendReply = { status: 'accepted', draftId: string, version: number, messageId: string } | { status: 'refused' | 'denied' | 'uncertain' } | false
/** waiting: an earlier version has no answer yet, so nothing was sent now. closed: this binding was disposed. */
export type SendOutcome = { status: 'accepted', messageId: string } | { status: 'missing' | 'refused' | 'unknown' | 'waiting' | 'closed' }

/** Saved by the host in private storage. sent stays until the chat owner answers for that key. */
export type SavedDraft = DraftKey & { text: string, sent?: DraftKey }
/** Synchronous storage for one browser profile, such as a Map or a wrapper around sessionStorage. */
export type Drafts = { get(id: string): SavedDraft | undefined, set(id: string, draft: SavedDraft): unknown }
/** A textarea or an `aiur-composer` element. Only text is supported here, so its other inputs are hidden. */
export type TextInput = {
  value: string, adapters?: object
  addEventListener(type: 'input', listener: () => void): void
  removeEventListener(type: 'input', listener: () => void): void
}
/** For the panel's own controls and words. unsettled is a version whose outcome nobody knows yet. */
export type ComposerState = DraftKey & { text: string, sending: boolean, unsettled: DraftKey | null }

/** Host adapters for one mounted composer. */
export type ComposerOptions = {
  input: TextInput, scope: ChatScope, drafts: Drafts
  onSend(message: OutgoingMessage): Promise<SendReply>
  /** Ask the chat owner about a key that was sent before. It must not send anything. */
  lookup?(key: DraftKey & { scope: ChatScope }): Promise<SendReply>
  onState?(state: ComposerState): void
}

const named = (value: unknown): value is string => typeof value === 'string' && value.trim() !== ''
const isKey = (key: DraftKey | undefined) => named(key?.draftId) && Number.isSafeInteger(key.version) && key.version > 0
const same = (a: DraftKey | undefined, b: DraftKey) => a?.draftId === b.draftId && a.version === b.version
const fresh = (): SavedDraft => ({ draftId: crypto.randomUUID(), version: 1, text: '' })

// Every open composer of one storage. An answer can arrive after its own composer was closed.
const open = new WeakMap<Drafts, Set<(id: string) => void>>()

function load(drafts: Drafts, id: string): SavedDraft {
  const saved = drafts.get(id)
  if (!isKey(saved) || typeof saved!.text !== 'string') return fresh()
  const { draftId, version, text, sent } = saved!
  return { draftId, version, text, ...(isKey(sent) && { sent: { draftId: sent!.draftId, version: sent!.version } }) }
}

/**
 * Only an answer for exactly this key counts as accepted. Anything unclear, also an error, stays unknown.
 * refusals: which answers prove that the message was not published.
 */
async function ask(request: () => Promise<SendReply>, key: DraftKey, ...refusals: (string | false)[]): Promise<SendOutcome> {
  try {
    const reply = await request()
    if (reply && reply.status === 'accepted') return same(reply, key) && named(reply.messageId) ? { status: 'accepted', messageId: reply.messageId } : { status: 'unknown' }
    return { status: refusals.includes(reply && reply.status) ? 'refused' : 'unknown' }
  } catch {
    return { status: 'unknown' }
  }
}

/** Save an answer for its own scope and version, whatever the page shows now. */
function settle(drafts: Drafts, id: string, key: DraftKey, outcome: SendOutcome) {
  const saved = load(drafts, id), { sent, ...draft } = saved
  if (outcome.status !== 'accepted' && outcome.status !== 'refused' || !same(sent, key)) return
  // Words typed after the send are a newer version and stay. A refused draft
  // gets a new version too, so sending it again is a new operation.
  drafts.set(id, !same(draft, key) ? draft : outcome.status === 'accepted' ? fresh() : { ...draft, version: draft.version + 1 })
  for (const refresh of open.get(drafts) ?? []) refresh(id)
}

/**
 * Keep one text input and its saved draft together, and clear only the version that the chat owner accepted.
 * A message is sent only by a call of send. After an unknown outcome, send first asks the chat owner and never repeats it blindly.
 * To show another thread, dispose this binding and bind the input again.
 */
export function bindComposer({ input, scope, drafts, onSend, lookup, onState }: ComposerOptions) {
  const { account, project, thread, attempt } = scope
  if (![account, project, thread].every(named) || (attempt !== undefined && !named(attempt))) throw new TypeError('incomplete chat scope')
  const target = Object.freeze({ account, project, thread, ...(attempt !== undefined && { attempt }) })
  const id = JSON.stringify([account, project, thread, attempt ?? null])
  let sending = false, closed = false, unsaved = false

  const state = (): ComposerState => {
    const { draftId, version, text, sent } = load(drafts, id)
    return { draftId, version, text, sending, unsettled: sent ?? null }
  }
  const show = () => { if (!closed) onState?.(state()) }
  const refresh = (changed: string) => {
    if (changed !== id) return
    const { text } = load(drafts, id)
    // Words that did not fit into the storage are only in the input. The next send saves them first.
    if (input.value !== text && !unsaved) input.value = text
    show()
  }
  // Every edit is a new version, also when the same words are typed again.
  const edited = () => {
    const draft = load(drafts, id)
    unsaved = true
    drafts.set(id, { ...draft, version: draft.version + 1, text: input.value })
    unsaved = false
    for (const other of open.get(drafts)!) other(id)
  }

  async function submit(): Promise<SendOutcome> {
    let draft = load(drafts, id)
    if (draft.sent) {
      const { sent } = draft, newer = !same(sent, draft)
      // A refused question is no answer about the message, so only an exact "refused" settles it.
      const earlier = await ask(async () => lookup?.({ ...sent, scope: target }) ?? { status: 'uncertain' }, sent, 'refused')
      const untouched = same(load(drafts, id), draft)
      settle(drafts, id, sent, earlier)
      if (closed) return { status: 'closed' }
      if (earlier.status === 'unknown') return { status: newer ? 'waiting' : 'unknown' }
      // The words in the input were the ones already published.
      if (!newer && earlier.status === 'accepted') return earlier
      // Send only the words that were there when the person asked for it.
      draft = load(drafts, id)
      if (!untouched || draft.sent) return { status: 'waiting' }
    }
    const text = draft.text.trim(), key = { draftId: draft.draftId, version: draft.version }
    if (!text) return { status: 'missing' }
    // Save the key first. After a crash the outcome is unknown, not unsent.
    drafts.set(id, { ...draft, sent: key })
    show()
    const outcome = await ask(() => onSend({ ...key, scope: target, text }), key, 'refused', 'denied', false)
    settle(drafts, id, key, outcome)
    return outcome
  }

  /** Send the current words once, on an explicit action of the person. */
  async function send(): Promise<SendOutcome> {
    if (closed) return { status: 'closed' }
    if (sending) return { status: 'waiting' }
    sending = true
    show()
    try {
      // An edit that could not be saved must not send the older words in its place.
      if (input.value !== load(drafts, id).text) edited()
      return await submit()
    } finally {
      sending = false
      show()
    }
  }

  /** Stop following the input. The draft and an unanswered send stay saved, and a late answer still settles them. */
  function dispose() {
    closed = true
    input.removeEventListener('input', edited)
    open.get(drafts)?.delete(refresh)
  }

  if ('adapters' in input) input.adapters = {}
  if (!isKey(drafts.get(id))) drafts.set(id, load(drafts, id))
  if (!open.has(drafts)) open.set(drafts, new Set())
  open.get(drafts)!.add(refresh)
  input.addEventListener('input', edited)
  refresh(id)
  return { get state() { return state() }, send, dispose }
}
