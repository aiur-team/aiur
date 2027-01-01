// A small review panel for a game editor: one chat field with a screenshot and dictation, and an optional Request beside it.
// Copy it into a host and replace the adapters. The two halves share no callback, so words can never answer the Request.
import { renderRequest, type Preview, type RequestClient } from '../../request/request-widget/card.ts'
import { reviewCard } from '../../request/request-widget/review.ts'
import { bindComposer, type ChatScope, type ComposerState, type DraftKey, type Drafts, type OutgoingMessage, type SendReply } from '../src/bind.ts'
import { bindMedia } from '../src/media.ts'

type Media = NonNullable<Parameters<typeof bindMedia>[0]>
type Answer = Parameters<NonNullable<RequestClient['submit']>>[0]
type Read = Awaited<ReturnType<RequestClient['read']>>
/** A whole review as the Request owner returns it. It rates several cards, where a choice picks one option. */
type Review = NonNullable<Parameters<typeof reviewCard>[0]> & Pick<Preview, 'responder'>
/** A choice that was sent and has no confirmation yet, with the picture that the person looked at. */
export type OpenChoice = Answer & { evidenceHash: string }
/** Private storage of one account, such as a Map. */
type Store<T> = { get(id: string): T | undefined, set(id: string, value: T): unknown, delete(id: string): unknown }

/** The Request half. Leave it out when this person has no access to the Request. */
export type ReviewRequest = {
  id: string
  /** A whole review is shown without controls. `submit` is only for a choice. */
  client: Omit<RequestClient, 'read'> & { read(id: string): Read | Review | Promise<Read | Review> }
  choices: Store<readonly OpenChoice[]>
  /** Ask the Request owner about this exact answer. It must not record anything. Anything but a clear match is unknown. */
  confirm(answer: Answer): Promise<'matched' | 'unknown'>
  /** The picture for exactly this evidence hash, or null. Only a blob: or data: address of bytes that the host holds is loaded. */
  picture?(evidenceHash: string): string | null
}
/** What the editor gives to one panel. scope names the account and thread, and every message goes only there. */
export type ReviewHost = {
  scope: ChatScope, drafts: Drafts
  /** The screenshots of a draft that was not accepted yet, by draft ID. They stay with the account that added them. */
  screenshots: Store<readonly { slot: string, file: File }[]>
  send(message: OutgoingMessage & { attachmentIds: string[] }): Promise<SendReply>
  lookup?(key: DraftKey & { scope: ChatScope }): Promise<SendReply>
  dictation?: Media['dictation'], upload?: Media['upload']
  request?: ReviewRequest
}

const isReview = (row: Preview | Review): row is Review => ('review' in row && row.review !== undefined) || ('reviewCommand' in row && row.reviewCommand !== undefined)

/**
 * Show one review thread. Mounting loads the Request and the saved screenshots of this account, and sends no message or choice.
 * @returns `reconnect` after a lost connection or a new preview, and `dispose` before another account or thread is shown.
 */
export function mountReviewThread(root: HTMLElement, host: ReviewHost) {
  const doc = root.ownerDocument, { scope, drafts, screenshots, request } = host
  function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') {
    const node = doc.createElement(tag)
    node.className = className
    node.textContent = text
    return node
  }
  const button = (text: string, className: string, press: () => unknown) => {
    const node = element('button', className, text)
    node.type = 'button'
    node.addEventListener('click', () => { void press() })
    return node
  }
  const panel = element('section', 'review'), slot = element('div', 'review-request'), chat = element('div', 'review-chat')
  const label = element('label', '', 'Message'), input = element('textarea', 'review-text'), heard = element('p', 'review-heard'), files = element('ul', 'review-files'), said = element('p', 'review-status')
  const add = element('label', 'review-add', 'Add a screenshot'), file = element('input', 'review-file')
  panel.setAttribute('aria-label', 'Review')
  said.setAttribute('role', 'status')
  file.type = 'file'
  file.accept = 'image/png,image/jpeg'
  let closed = false, draft: ComposerState | undefined, words = '', visible = '', pressed = ''

  const saved = (draftId = draft?.draftId) => (draftId && screenshots.get(draftId)) || []
  const slots = (draftId?: string) => String(saved(draftId).map(({ slot }) => slot))
  const uploaded = (slot: string) => media.state.attachments.find(one => one.slot === slot)
  /** Is every saved screenshot ready? One that failed is never left out in silence. */
  function whole(draftId: string) { return saved(draftId).every(({ slot }) => !!uploaded(slot)?.id) }
  const tried = new Set<string>()
  /** Keep exactly the saved screenshots, also when another open editor changed them. Each one uploads for itself, and a failed upload waits for "Try again". */
  function match() {
    const wanted = saved()
    for (const { slot } of media.state.attachments) if (!wanted.some(one => one.slot === slot)) media.removeAttachment(slot)
    for (const { slot, file } of wanted) if (!tried.has(slot)) {
      tried.add(slot)
      void media.attach(slot, file)
    }
  }

  function paint() {
    if (closed || !draft) return
    const { text, dictation, muted } = media.state
    heard.textContent = dictation === 'idle' ? '' : 'Heard so far: ' + text
    said.textContent = draft.sending ? 'Sending…' : draft.unsettled ? 'Not confirmed. Press Send to check. It is not sent twice.' : words
    send.disabled = draft.sending || dictation !== 'idle' || !whole(draft.draftId)
    talk.textContent = dictation === 'idle' ? 'Dictate' : 'Stop and use the words'
    cancel.hidden = mute.hidden = dictation === 'idle'
    mute.setAttribute('aria-pressed', String(muted))
    visible = slots()
    files.replaceChildren(...saved().map(one => {
      const row = element('li', '', one.file.name + (uploaded(one.slot)?.id ? '' : uploaded(one.slot) ? ' · loading' : ' · not added'))
      if (!uploaded(one.slot)) row.append(button('Try again', '', () => media.attach(one.slot, one.file)))
      row.append(button('Remove ' + one.file.name, '', () => { keep(saved().filter(({ slot }) => slot !== one.slot)) }))
      return row
    }))
  }
  const refresh = () => { match(); paint() }
  /** Another picture is another version of the draft, as other words are. So every open editor of this draft follows. */
  function keep(next: readonly { slot: string, file: File }[]) {
    if (next.length) screenshots.set(draft!.draftId, next)
    else screenshots.delete(draft!.draftId)
    changed()
    // A full storage can refuse the new version. This editor still shows its own list.
    refresh()
  }
  const changed = () => { input.dispatchEvent(new (doc.defaultView!.Event)('input')) }

  const send = button('Send', 'review-send', async () => {
    const { draftId } = composer.state
    words = ''
    pressed = visible
    const outcome = await composer.send()
    words = { accepted: 'Sent', missing: 'Write a message first', refused: 'Not sent. Your message is still here.', waiting: 'The message before this one is not confirmed yet', unknown: '', closed: '' }[outcome.status]
    // A new draft began, so the pictures of the old one arrived with it.
    if (composer.state.draftId !== draftId) screenshots.delete(draftId)
    paint()
  })
  const talk = button('Dictate', 'review-dictate', async () => {
    if (media.state.dictation === 'idle') return media.startDictation()
    // The words go into the field. The person reads them and presses Send.
    if (await media.stopDictation() && !closed) { input.value = media.state.text; changed() }
  })
  const cancel = button('Cancel dictation', 'review-cancel', () => media.cancelDictation()), mute = button('Mute', 'review-mute', () => media.setMuted(!media.state.muted))
  file.addEventListener('change', () => {
    const [chosen] = file.files ?? []
    file.value = ''
    if (!chosen) return
    keep([...saved(), { slot: crypto.randomUUID(), file: chosen }])
  })

  // The bindings report at once, so every control exists before them.
  const media = bindMedia({ dictation: host.dictation, upload: host.upload, onChange: refresh,
    onError: action => { words = action === 'upload' ? 'The screenshot was not added' : 'Dictation stopped'; paint() } })
  const composer = bindComposer({ input, scope, drafts, lookup: host.lookup,
    onState(state) { draft = state; media.update({ scope, draftId: state.draftId, version: state.version, text: state.text }); refresh() },
    // Nothing left this page yet, so a message that is not complete is surely refused.
    async onSend(message) {
      const ready = media.compose(message)
      // The storage can also change behind this editor. Then the person first sees what is left.
      if (!ready || !whole(message.draftId) || slots(message.draftId) !== pressed) return { status: 'refused' }
      return host.send({ ...ready, attachmentIds: saved(message.draftId).map(({ slot }) => uploaded(slot)!.id!) })
    } })

  // ---- The Request. It knows nothing of the text above, and the chat knows nothing of its choices.
  let card: ReturnType<typeof renderRequest> | undefined
  const choiceId = request && JSON.stringify([scope.account, scope.project, request.id])
  function picture(evidenceHash: string, alt: string) {
    const from = request?.picture?.(evidenceHash)
    if (!from || !/^(?:blob|data):/.test(from)) return element('p', 'review-no-picture', alt + ' is not available here')
    const node = element('img', 'review-picture')
    node.src = from
    node.alt = alt
    return node
  }
  /** What the creator saved, as text. Undefined leaves "Request unavailable" in place. */
  function savedReview(row: Review) {
    const card = reviewCard(row), { user, executor } = row.responder
    if (!card || (card.answer && ![user, executor].includes(card.answer.responder))) return
    const saved = card.answer?.review, list = element('ul')
    for (const { label, primary, rating } of card.cards) {
      const words = rating?.like ? rating.note : rating?.reason
      const item = element('li', '', label + (!saved ? '' : !rating ? ' · Not rated' : !rating.like ? ' · Disliked' : primary ? ' · Liked · Favorite' : ' · Liked'))
      if (words) item.append(element('div', '', (rating?.like ? 'Note: ' : 'Reason: ') + words))
      list.append(item)
    }
    // No answer, an answer without a pick and a pick without a verdict are three different things.
    const status = element('div', '', [
      !saved ? 'Not answered yet' : !saved.likes.length ? 'Answered with no picks' : !saved.verdict && 'No verdict yet',
      saved?.verdict && (saved.verdict === 'approve' ? 'Approved' : 'Changes requested'), saved?.reviewAgain && 'Another review requested',
    ].filter(Boolean).join(' · '))
    status.setAttribute('role', 'status')
    return [element('small', '', 'Revision ' + card.revision + ' · ' + (card.answer ? 'Reviewed by ' + card.answer.responder : 'Review by ' + [user, executor].filter(Boolean).join(' or '))),
      element('strong', '', card.question), element('small', '', card.mode === 'single' ? 'One option can be chosen' : 'Several options can be chosen'),
      list, ...(saved?.notes ? [element('div', '', 'General note: ' + saved.notes)] : []), status]
  }
  async function showRequest() {
    if (!request || closed) return
    const { client, choices } = request, body = element('div'), before = element('div', 'review-choice'), view = element('div', 'review-preview')
    let shown: Preview | Review | undefined, lines: HTMLElement[] | undefined
    const pending = () => choices.get(choiceId!) ?? []
    function settle(key: string) {
      const left = pending().filter(answer => answer.key !== key)
      if (left.length) choices.set(choiceId!, left)
      else choices.delete(choiceId!)
    }
    function hide() {
      shown = undefined
      view.replaceChildren()
      before.replaceChildren()
    }
    async function submit(answer: Answer) {
      if (!client.submit || !shown) return 'unavailable' as const
      const { evidenceHash, responder } = shown
      choices.set(choiceId!, [...pending(), { ...answer, evidenceHash }])
      const reply = await client.submit(answer)
      if (reply === 'forbidden') hide()
      if (typeof reply === 'string') {
        if (['stale', 'conflict', 'invalid', 'forbidden'].includes(reply)) settle(answer.key)
      } else if (reply?.request_id === answer.request_id && reply.revision === answer.revision && reply.choice === answer.choice &&
        [responder.user, responder.executor].includes(reply.responder) &&
        [reply.command_id, reply.receipt, reply.responder].every(value => typeof value === 'string' && value.trim())) settle(answer.key)
      return reply
    }
    slot.replaceChildren(before, view, body)
    const mine = card = renderRequest(body, request.id, {
      async read(id) {
        const question = await Promise.resolve().then(() => client.read(id)).catch(() => 'unavailable' as const)
        // Only the first read is on the screen. The card reads again before it sends, and then a newer picture must not appear under the old buttons.
        if (typeof question === 'string' || question.request_id !== id) hide()
        else if (!shown && body.isConnected) { shown = structuredClone(question); view.replaceChildren(picture(question.evidenceHash, 'Preview of revision ' + question.revision)); lines = isReview(shown) ? savedReview(shown) : undefined }
        // The card knows choices only. It must not offer one for a review, also not for a damaged review with options beside it.
        return typeof question !== 'string' && isReview(question) ? 'unavailable' : question
      },
      // A lost answer makes only its own revision read-only until the owner confirms it.
      get submit() {
        if (client.submit && shown && !pending().some(item => item.revision === shown?.revision)) return submit
      },
    })
    await mine.ready
    // The card says "unavailable" for a review. Put the saved one in its place.
    if (lines) body.firstElementChild?.replaceChildren(...lines)
    for (const { evidenceHash, ...answer } of pending()) {
      if (!shown || card !== mine) return
      const found = await request.confirm(answer).catch(() => 'unknown' as const)
      if (!shown || card !== mine || !body.isConnected) return
      if (found === 'matched') settle(answer.key)
      before.append(element('p', '', 'Your choice “' + answer.choice + '” for revision ' + answer.revision + (found === 'matched' ? ' was recorded' : ' is not confirmed')), picture(evidenceHash, 'What you looked at'))
    }
    if (shown && card === mine && pending().length) before.append(button('Check again', '', reconnect))
  }
  /** Read the Request again. The controls of the older view are gone at once, and a choice is never sent again. */
  function reconnect() {
    card?.dispose()
    card = undefined
    slot.replaceChildren()
    return showRequest()
  }

  label.append(input)
  add.append(file)
  chat.append(label, heard, files, ...(host.upload ? [add] : []), ...(host.dictation ? [talk, mute, cancel] : []), send, said)
  panel.append(slot, chat)
  root.append(panel)
  paint()
  const ready = showRequest()

  return {
    /** The Request was read, or there is none. */
    ready, reconnect,
    /** Remove the panel. The draft, its screenshots and an open choice stay in the private storage of this account. */
    dispose() {
      closed = true
      card?.dispose()
      card = undefined
      composer.dispose()
      media.dispose()
      panel.remove()
    },
  }
}
