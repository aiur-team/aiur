type Segment = Readonly<{ segment: string, text: string }>
/** Committed speech and the current revisable preview for one recognition session. */
export type Transcript = Readonly<{
  session: string
  next: number
  committed: readonly Segment[]
  preview: Segment | null
}>

/**
 * An ordered preview or authoritative commit. Revisable words stay in preview even if the provider calls
 * them final.
 */
export type TranscriptEvent = Segment & {
  session: string
  seq: number
  kind: 'preview' | 'commit'
}

/** Apply one ordered segment. Return newly committed text once or identify a stale session, conflict or gap. */
export function applySegment(state: Transcript, event: TranscriptEvent):
  { state: Transcript, appended?: string } | 'stale' | 'conflict' | 'gap' {
  if (event.session !== state.session) return 'stale'
  const { seq, segment, text, kind } = event
  if (!segment || !event.session || typeof text !== 'string' ||
      !Number.isSafeInteger(seq) || seq < 0 || !Number.isSafeInteger(seq + 1) ||
      (kind !== 'preview' && kind !== 'commit')) return 'conflict'
  if (seq > state.next) return 'gap'

  const prior = state.committed.find(item => item.segment === segment)
  if (prior && kind === 'commit' && prior.text !== text) return 'conflict'
  if (seq < state.next) return 'stale'

  const next = seq + 1
  // A duplicate at a new stream position consumes that position only.
  if (prior) {
    if (kind === 'preview') return 'conflict'
    return { state: { ...state, next } }
  }

  const item = { segment, text }
  if (kind === 'preview') {
    if (state.preview && state.preview.segment !== segment) return 'conflict'
    return { state: { ...state, next, preview: item } }
  }
  return {
    state: {
      ...state, next, committed: [...state.committed, item],
      preview: state.preview?.segment === segment ? null : state.preview,
    },
    appended: text,
  }
}
