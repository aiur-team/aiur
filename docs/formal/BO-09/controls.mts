// The holds of one ticket. pause and block count their revisions, so a release can name one.
export type Holds = { pause: { revision: number, on: boolean }, block: { revision: number, on: boolean }
  other: boolean, receipts: Readonly<Record<string, string>>, granted: boolean }
export const controls = { p1: ['pause', 0], p2: ['pause', 0], r1: ['resume', 1], r2: ['resume', 2], b1: ['block', 0], b2: ['block', 0], u1: ['unblock', 1], u2: ['unblock', 2] } as const
export type Key = keyof typeof controls
export type Control = { do: 'control', key: Key, ticket: 'T' | 'U' }
export type WeakerControl = 'resume any pause' | 'unblock any block' | 'resume clears all' | 'apply a key twice' | 'key without the ticket' | 'controls need no grant'
export const free: Holds = { pause: { revision: 0, on: false }, block: { revision: 0, on: false }, other: false, receipts: {}, granted: true }

/** One control with its key. A known key gets its first answer again and changes nothing. */
export function applyControl(s: Holds, a: Control, weaker?: WeakerControl): { answer: string, change: Partial<Holds> } {
  const to = (answer: string, change: Partial<Holds> = {}) => ({ answer, change })
  const [kind, expected] = controls[a.key], first = s.receipts[a.key]
  if (a.ticket === 'U') return first && weaker === 'key without the ticket' ? to(first) : to('paused U', { other: true })
  if (first && weaker !== 'apply a key twice') return to(first)
  if (!s.granted && weaker !== 'controls need no grant') return to('denied')
  const done = (answer: string, change: Partial<Holds>) => to(answer, { ...change, receipts: { ...s.receipts, [a.key]: answer } })
  if (kind === 'pause') return s.pause.revision === 2 ? to('full') : done('paused ' + (s.pause.revision + 1), { pause: { revision: s.pause.revision + 1, on: true } })
  if (kind === 'block') return s.block.revision === 2 ? to('full') : done('blocked ' + (s.block.revision + 1), { block: { revision: s.block.revision + 1, on: true } })
  if (kind === 'unblock') return s.block.on && (s.block.revision === expected || weaker === 'unblock any block') ? done('unblocked', { block: { ...s.block, on: false } }) : to('stale')
  if (!s.pause.on || (s.pause.revision !== expected && weaker !== 'resume any pause')) return to('stale')
  return done('resumed', { pause: { ...s.pause, on: false }, ...(weaker === 'resume clears all' && { block: { ...s.block, on: false } }) })
}

// Written from the promises, on the holds as they really are. It never calls applyControl.
export function brokenControl(before: Holds, a: { do: string, key?: string, ticket?: string }, after: Holds) {
  if (before.pause.on && !after.pause.on && !(a.do === 'control' && a.key === 'r' + before.pause.revision)) return 'newer pause cleared'
  if (before.block.on && !after.block.on && !(a.do === 'control' && a.key === 'u' + before.block.revision)) return 'blocker erased'
  if (a.do === 'control' && a.ticket === 'T') {
    const changed = after.pause.revision !== before.pause.revision || after.pause.on !== before.pause.on || after.block.on !== before.block.on || after.block.revision !== before.block.revision
    if (changed && before.receipts[a.key!]) return 'applied twice'
    if (changed && !before.granted) return 'control without a grant'
  }
  if (a.do === 'control' && a.ticket === 'U' && !after.other) return 'receipt of another ticket'
}
