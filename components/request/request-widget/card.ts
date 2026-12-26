// Browser entry point. No Dashboard, global document or service implementation required.
type MaybeAsync<T> = T | Promise<T>
type Answer = { request_id: string, revision: number, choice: string, key: string }
type Acknowledgement = Omit<Answer, 'key'> & { command_id: string, responder: string, receipt: string }

/** Authorized choices, evidence and previews. Any change to the decision requires a new evidence hash and revision. */
export type Preview = {
  request_id: string, revision: number, evidenceHash: string, question: string
  responder: { user: string, executor?: string }
  blocking: boolean, requiredEffect?: { step: string, reason: string }, provisionalOption?: string
  options: readonly string[], recommendation: string, tradeoff: string
  previews: readonly { choice: string, description: string }[]
  command?: { command_id: string, choice: string, responder: string }
}
/** Authenticate each read and submission for one project and actor. Omit submission to offer a read-only preview. */
export interface RequestClient {
  // Bind one project and actor. Authenticate each call, including readback.
  read(id: string): MaybeAsync<Preview | 'forbidden' | 'unavailable'>
  // Omit for read-only previews. The writer must recheck authority and
  // the expected revision atomically. Never use an unguarded write here.
  submit?(answer: Answer): MaybeAsync<Acknowledgement | 'stale' | 'invalid' | 'conflict' | 'forbidden' | 'unavailable'>
  // Independent editor feedback. A note is never included in the Command.
  note?(report: { request_id: string, revision: number, text: string }): MaybeAsync<void>
}

const text = (s?: string) => typeof s === 'string' && s.trim() !== ''

function knownCommand(command: NonNullable<Preview['command']>, responder: Preview['responder']) {
  return text(command.command_id) && text(command.responder) &&
    [responder.user, responder.executor].includes(command.responder)
}

function confirms(reply: Acknowledgement | string, answer: Answer, responder: Preview['responder']): reply is Acknowledgement {
  return !!reply && typeof reply === 'object' &&
    reply.request_id === answer.request_id && reply.revision === answer.revision && reply.choice === answer.choice &&
    text(reply.receipt) && knownCommand(reply, responder)
}

function valid(q: Preview, id: string) {
  return q.request_id === id && text(id) && Number.isSafeInteger(q.revision) && q.revision > 0 &&
    text(q.evidenceHash) && text(q.question) && text(q.responder.user) && text(q.tradeoff) &&
    (q.responder.executor === undefined || text(q.responder.executor)) &&
    (q.command === undefined || (knownCommand(q.command, q.responder) && q.options.includes(q.command.choice))) &&
    Array.isArray(q.options) && Array.isArray(q.previews) &&
    new Set(q.options).size === q.options.length && q.options.includes(q.recommendation) &&
    q.options.length === q.previews.length && q.options.every((option, i) =>
      text(option) && q.previews[i]?.choice === option && text(q.previews[i].description)) &&
    (q.blocking === true ? text(q.requiredEffect?.step) && text(q.requiredEffect?.reason) && q.provisionalOption === undefined
      : q.blocking === false && !q.requiredEffect && q.options.includes(q.provisionalOption!))
}

// Compare what the reviewer actually saw, independent of the host's key order.
function decision(q: Preview) {
  return JSON.stringify([q.request_id, q.revision, q.question, q.evidenceHash, q.responder.user,
    q.responder.executor, q.blocking, q.requiredEffect?.step, q.requiredEffect?.reason, q.provisionalOption,
    q.recommendation, q.tradeoff, q.previews.map(p => [p.choice, p.description])])
}

/**
 * Show a request and recheck its revision and evidence before submitting a confirmed choice.
 * @param root - A new card replaces any prior view. Dispose the card when the account or project changes.
 * @returns A readiness promise, the latest submission for reconciliation and a disposal method.
 */
export function renderRequest(root: HTMLElement, id: string, client: RequestClient) {
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '') => {
    const node = root.ownerDocument.createElement(tag)
    node.textContent = text
    return node
  }
  const button = (text: string) => {
    const b = el('button', text)
    b.type = 'button'
    return b
  }
  const panel = el('section'), status = el('div', 'Loading request…')
  panel.setAttribute('aria-label', 'Request')
  status.setAttribute('role', 'status')
  Object.assign(panel.style, { display: 'grid', gap: '0.8rem', overflowWrap: 'anywhere' })
  panel.append(status)
  root.replaceChildren(panel)
  const active = () => root.contains(panel)
  let submission: (Answer & { receipt?: string }) | undefined
  const revoked = () => {
    panel.replaceChildren(status)
    status.textContent = 'Request unavailable'
  }
  const read = async () => {
    try {
      const q = structuredClone(await client.read(id))
      if (q === 'forbidden') return q
      if (q && typeof q === 'object' && valid(q, id)) return q
    } catch { /* No authorized current view. */ }
  }
  function appendNote(revision: number) {
    if (!client.note) return
    const label = el('label', 'Separate note'), field = el('textarea'), save = button('Send note'), info = el('span')
    info.setAttribute('role', 'status')
    label.append(field)
    panel.append(label, save, info)
    save.onclick = async () => {
      if (!active() || save.disabled || !field.value.trim()) return
      const text = field.value
      save.disabled = true
      try {
        await client.note!({ request_id: id, revision, text })
        if (field.value === text) field.value = ''
        info.textContent = 'Note sent'
      } catch { info.textContent = 'Note not confirmed. Your text is still here.' }
      finally { save.disabled = false }
    }
  }
  const ready = read().then(q => {
    if (!active()) return
    if (!q || q === 'forbidden') return revoked()
    const { revision, requiredEffect, responder } = q
    const owners = [responder.user, responder.executor].filter(Boolean).join(' or ')
    const context = el('small', 'Revision ' + revision + ' · Answer by ' + owners)
    const heading = el('strong', q.question)
    const consequence = el('div', q.command ? 'Answered by ' + q.command.responder : requiredEffect
      ? 'Waiting for this choice · ' + requiredEffect.step + ' — ' + requiredEffect.reason
      : 'Can ship provisionally · ' + q.provisionalOption)
    const choices = el('div')
    Object.assign(choices.style, { display: 'grid', gap: '0.7rem', gridTemplateColumns: 'repeat(auto-fit, minmax(min(12rem, 100%), 1fr))' })
    const confirm = button('Confirm choice')
    const buttons: HTMLButtonElement[] = []
    let selected: string | undefined, locked = !!q.command || !client.submit
    confirm.disabled = true
    for (const { choice, description } of q.previews) {
      const block = el('div'), label = button(choice)
      Object.assign(block.style, { padding: '0.8rem', border: '1px solid currentColor', borderRadius: '0.7rem' })
      Object.assign(label.style, { overflowWrap: 'anywhere', maxWidth: '100%', font: 'inherit' })
      label.disabled = locked
      label.setAttribute('aria-pressed', String(q.command?.choice === choice))
      label.onclick = () => {
        if (locked || !active()) return
        selected = choice
        for (const b of buttons) b.setAttribute('aria-pressed', String(b === label))
        status.textContent = 'Selected ' + choice + ' · Not submitted'
        confirm.disabled = false
      }
      buttons.push(label)
      block.append(label)
      if (choice === q.recommendation) block.append(el('small', ' Recommended'))
      block.append(el('div', description))
      choices.append(block)
    }
    status.textContent = q.command ? 'Recorded choice · ' + q.command.choice : locked ? 'Read-only preview' : 'Choose an option'
    panel.replaceChildren(context, heading, choices, el('div', 'Tradeoff · ' + q.tradeoff), consequence, status)
    if (!locked) panel.append(confirm)
    confirm.onclick = async () => {
      if (locked || !active() || selected === undefined || !client.submit) return
      locked = confirm.disabled = true
      for (const option of buttons) option.disabled = true
      status.textContent = 'Checking current revision…'
      const latest = await read()
      if (!active()) return
      if (latest === 'forbidden') return revoked()
      if (!latest || latest.command || decision(q) !== decision(latest)) {
        status.textContent = 'Stale or unavailable · Reopen the request'
        return
      }
      // A missing reply is ambiguous. Preserve this exact key for host
      // reconciliation and never resend on another click.
      // getRandomValues is also available to a local-network editor over HTTP.
      let key: string
      try {
        const bytes = crypto.getRandomValues(new Uint8Array(16))
        key = Array.from(bytes, n => n.toString(16).padStart(2, '0')).join('')
      } catch {
        status.textContent = 'Choice not sent · Could not create a submission key'
        return
      }
      const answer = { request_id: id, revision, choice: selected, key }
      submission = { ...answer }
      status.textContent = 'Submitting choice…'
      try {
        const reply = structuredClone(await client.submit({ ...answer }))
        if (confirms(reply, answer, responder)) {
          submission.receipt = reply.receipt
          consequence.textContent = 'Answered by ' + reply.responder
          status.textContent = 'Recorded choice · ' + selected
          return
        }
        if (reply === 'forbidden') return revoked()
        if (reply === 'invalid') {
          status.textContent = 'Choice not recorded · Check the available options'
          return
        }
        if (reply === 'stale' || reply === 'conflict') {
          status.textContent = 'Stale choice · Reopen the request'
          return
        }
      } catch { /* The writer may already have committed. */ }
      status.textContent = 'Response unconfirmed · Check the request before retrying'
    }
    appendNote(revision)
  })
  return {
    ready,
    submission() { return submission && { ...submission } },
    dispose() { if (active()) root.replaceChildren() },
  }
}
