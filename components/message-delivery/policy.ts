const modes = ['mute', 'async', 'sync', 'steer'] as const
type Mode = typeof modes[number]
type Action = 'none' | 'ping' | 'wake' | 'queue' | 'steer' | 'nextTurn'

/** Preview one listener’s delivery options. Set selfMinimum to allow the listener to lower chat attention. */
export type Preview = {
  settings: { channel: string, listener: string, mode: Mode, locked: boolean, revision: number, selfMinimum?: Mode }
  channel: string
  listener: string
  actor: 'owner' | 'self'
  requested: Mode
  target: 'active' | 'idle' | 'pull'
  adapter: { verified: boolean, ping: boolean, wake: boolean, queue: boolean, steer: boolean }
  addressed: boolean
  fromAgent: boolean | null
  // Separately authorized event preference, never inferred from chat text.
  attention?: 'off' | 'queued' | 'immediate'
}

function route(target: Preview['target'], adapter: Preview['adapter'], attention?: Preview['attention']):
  { action: Action, reason: string, unverified?: true } | undefined {
  if (attention === 'off') return { action: 'none', reason: 'quiet' }
  if (target !== 'idle' && target !== 'active') return { action: 'none', reason: 'explicit read only' }
  if (adapter.verified !== true) return { action: 'none', reason: 'unverified adapter', unverified: true }
  if (attention === undefined) return
  if (attention === 'queued' && adapter.queue) return { action: 'queue', reason: 'next independent turn' }
  if (attention === 'immediate' && adapter.wake && (target === 'idle' || adapter.queue)) {
    return { action: target === 'idle' ? 'wake' : 'nextTurn', reason: 'next safe boundary' }
  }
  return { action: 'none', reason: 'unsupported event attention' }
}

/** Preview event attention for an authorized watch independently of any chat channel. */
export function previewAttention(attention: NonNullable<Preview['attention']>, target: Preview['target'], adapter: Preview['adapter']) {
  const decision = route(target, adapter, attention)
  if (!decision) return
  const effective = attention === 'off' || decision.action !== 'none' ? attention : null
  return { effective, reason: decision.reason }
}

/**
 * Choose a chat or event delivery action without sending anything.
 * @returns The requested and effective modes, action, settings revision and reason.
 */
export function previewMode(input: Preview) {
  const { settings, actor, requested, adapter, target, addressed, fromAgent, attention } = input
  function result(action: Action, reason: string, effective: Mode | null = requested) {
    return { requested, effective, revision: settings.revision, reason, action,
      wake: action === 'wake' || action === 'ping' }
  }
  if (!input.channel || !input.listener || input.channel !== settings.channel ||
      input.listener !== settings.listener || (actor !== 'owner' && actor !== 'self')) {
    return result('none', 'outside listener scope', null)
  }
  if (!modes.includes(requested) || !modes.includes(settings.mode)) return result('none', 'unknown mode', null)
  if (actor === 'self' && requested !== settings.mode) {
    const { mode, locked, selfMinimum } = settings
    if (locked !== false) return result('none', 'owner lock', mode)
    if (modes.indexOf(requested) > modes.indexOf(mode)) return result('none', 'cannot increase attention', mode)
    if (!selfMinimum || !modes.includes(selfMinimum)) return result('none', 'self adjustment disabled', mode)
    if (modes.indexOf(requested) < modes.indexOf(selfMinimum)) return result('none', 'below owner minimum', mode)
  }
  const decision = route(target, adapter, attention === undefined && requested === 'mute' ? 'off' : attention)
  if (decision) return result(decision.action, decision.reason, decision.unverified ? null : requested)

  if (typeof fromAgent !== 'boolean' || typeof addressed !== 'boolean') {
    return result('none', 'unknown sender or addressing')
  }
  if (requested === 'async') {
    if (!addressed || target === 'active') return result('none', 'explicit read')
    return adapter.ping ? result('ping', 'content-free nudge') : result('none', 'unsupported ping', null)
  }
  if (target === 'active') {
    if (requested === 'steer' && adapter.steer) return result('steer', 'supported tool boundary')
    return adapter.queue ? result('queue', 'turn boundary', 'sync') : result('none', 'unsupported queue', null)
  }
  // Without steer support, the Sync rules apply.
  const effective = requested === 'steer' && !adapter.steer ? 'sync' : requested
  if (effective === 'sync' && fromAgent && !addressed) return result('none', 'agent broadcast', effective)
  return adapter.wake ? result('wake', 'eligible idle listener', effective) : result('none', 'unsupported wake', null)
}
