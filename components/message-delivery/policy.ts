const modes = ['mute', 'async', 'sync', 'steer'] as const
type Mode = typeof modes[number]
type Action = 'none' | 'ping' | 'wake' | 'queue' | 'steer' | 'nextTurn'

/** Authenticated actor, normalized addressing, listener settings and verified delivery capabilities for one preview. */
export type Preview = {
  settings: { channel: string, listener: string, mode: Mode, locked: boolean, revision: number }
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
  if (actor === 'self' && requested !== settings.mode &&
      (settings.locked || modes.indexOf(requested) > modes.indexOf(settings.mode))) {
    return result('none', settings.locked ? 'owner lock' : 'cannot increase attention', settings.mode)
  }
  if (attention === 'off' || (attention === undefined && requested === 'mute')) {
    return result('none', 'quiet')
  }
  if (target !== 'idle' && target !== 'active') return result('none', 'explicit read only')
  if (adapter.verified !== true) return result('none', 'unverified adapter', null)

  if (attention !== undefined) {
    if (attention === 'queued' && adapter.queue) return result('queue', 'next independent turn')
    if (attention === 'immediate' && adapter.wake && (target === 'idle' || adapter.queue)) {
      return result(target === 'idle' ? 'wake' : 'nextTurn', 'next safe boundary')
    }
    return result('none', 'unsupported event attention')
  }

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
