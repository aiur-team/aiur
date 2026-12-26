import { previewMode, type Preview } from './policy.ts'

type Mode = Preview['requested']
type Action = ReturnType<typeof previewMode>['action']
// One message for one exact target. It carries a digest and never the text.
export type Scope = {
  source: string, messageId: string, digest: string, channel: string
  recipient: string, account: string, session: string, targetAttempt: string
}
export type Message = Scope & { addressed: boolean, fromAgent: boolean, settingsRevision: number }
export type Current = Pick<Preview, 'settings' | 'target' | 'adapter'> & {
  account: string, session: string, attempt: string, listening: boolean
}
export interface Ports {
  // Read the authority for this recipient. Null means unknown.
  current(message: Message): Promise<Current | null>
  // Compare revision, account, session and attempt again as part of the send. A ping carries no text.
  // refused promises that nothing was sent. Anything unclear must throw or return neither field.
  dispatch(message: Message, action: Action): Promise<{ queued?: Scope, refused?: string }>
  // Authenticated provider records only. Terminal output or a transcript match is not a turn.
  evidence(message: Message): Promise<{ queued: readonly Scope[], turns: readonly (Scope & { turn: string })[] }>
}
type View = { requested: Mode | null, effective: Mode | null, reason: string, wake: boolean }
// sending is saved before the send, so a lost reply can never look unsent.
type State = 'held' | 'sending' | 'pinged' | 'queued' | 'consumed'
export type Saved = { message: Message, state: State, view: View, turn?: string }
// Durable and atomic for each key, across every caller. A throw saves nothing.
export interface Store {
  update<T>(key: string, change: (saved: Saved | undefined) => { save?: Saved, result: T }): T
}
// consumed proves one turn read the message. It never means the worker accepted a task.
export type Delivery =
  | { kind: 'receipt', receipt: 'held' | 'queued' | 'consumed' | 'unknown', turn?: string } & View
  | { kind: 'stale' | 'unavailable' | 'conflict', reason: string }

const scope = ['source', 'messageId', 'digest', 'channel', 'recipient', 'account', 'session', 'targetAttempt'] as const
const receipts = { held: 'held', sending: 'unknown', pinged: 'held', queued: 'queued', consumed: 'consumed' } as const
const stop = (kind: Exclude<Delivery['kind'], 'receipt'>, reason: string) => ({ kind, reason }) as const

function show({ state, view, turn }: Saved): Delivery {
  return { kind: 'receipt', ...view, receipt: receipts[state], ...(turn ? { turn } : {}) }
}

export async function deliver(message: Message, ports: Ports, store: Store): Promise<Delivery> {
  if (scope.some(name => !message[name]?.trim()) || typeof message.addressed !== 'boolean' || typeof message.fromAgent !== 'boolean')
    return stop('unavailable', 'Incomplete message identity')
  const key = JSON.stringify([message.source, message.messageId, message.channel, message.recipient])
  const matches = (other: Scope) => scope.every(name => other[name] === message[name])
  // Move forward only from the listed states. Another caller may already know more.
  const advance = (from: readonly State[], next: Partial<Saved>) => store.update(key, saved => {
    if (!saved) throw new Error('Receipt lost')
    if (!from.includes(saved.state)) return { result: { saved, moved: false } }
    const save = { ...saved, ...next }
    return { save, result: { saved: save, moved: true } }
  })

  try {
    const { saved, known } = store.update(key, old => {
      if (old) return { result: { saved: old, known: true } }
      const save: Saved = { message: { ...message }, state: 'held', view: { requested: null, effective: null, reason: 'not sent', wake: false } }
      return { save, result: { saved: save, known: false } }
    })
    // A replacement session or sibling is another target, so it cannot reuse this message.
    if (!matches(saved.message) || saved.message.addressed !== message.addressed || saved.message.fromAgent !== message.fromAgent)
      return stop('conflict', 'This message is bound to other content or another target')
    if (saved.state === 'consumed') return show(saved)

    if (known) {
      const found = await ports.evidence(message).catch(() => null)
      const turns = new Set(found?.turns.filter(row => matches(row) && row.turn?.trim()).map(row => row.turn))
      if (turns.size > 1) return show({ ...saved, state: 'sending', view: { ...saved.view, reason: 'more than one turn claims it' } })
      if (turns.size) return show(advance(['held', 'sending', 'pinged', 'queued'], { state: 'consumed', turn: [...turns][0] }).saved)
      if (saved.state !== 'held' && saved.state !== 'sending') return show(saved)
      if (found?.queued.some(matches)) return show(advance(['held', 'sending'], { state: saved.view.wake && saved.view.effective === 'async' ? 'pinged' : 'queued' }).saved)
      if (saved.state === 'sending') return show(saved)
      if (!found) return stop('unavailable', 'Cannot check whether it was already read')
    }

    const now = await ports.current(message).catch(() => null)
    if (!now) return stop('unavailable', 'Cannot read the current target')
    if (now.account !== message.account || now.session !== message.session || now.attempt !== message.targetAttempt)
      return stop('stale', 'The target attempt or session changed')
    if (now.listening !== true) return stop('unavailable', 'The listener stopped')
    const { action, requested, effective, reason, wake } = previewMode({
      settings: now.settings, target: now.target, adapter: now.adapter, channel: message.channel, listener: message.recipient,
      actor: 'self', requested: now.settings.mode, addressed: message.addressed, fromAgent: message.fromAgent })
    if (effective === null) return stop('unavailable', reason)
    const view = { requested, effective, reason, wake }
    if (action === 'none') return show(advance(['held'], { view }).saved)
    if (now.settings.revision !== message.settingsRevision) return stop('stale', 'Listener settings changed')

    const mine = advance(['held'], { state: 'sending', view })
    if (!mine.moved) return show(mine.saved)
    const reply = await ports.dispatch(message, action).catch(() => null)
    if (reply?.refused && !reply.queued) {
      advance(['sending'], { state: 'held', view: { ...view, reason: reply.refused, wake: false } })
      return stop('stale', reply.refused)
    }
    if (!reply?.queued || reply.refused || !matches(reply.queued)) return show(mine.saved)
    return show(advance(['sending'], { state: action === 'ping' ? 'pinged' : 'queued' }).saved)
  } catch { return stop('unavailable', 'Could not save the receipt. Retry only with the same message') }
}
