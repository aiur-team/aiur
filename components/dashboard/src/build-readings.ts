import type { BuildStamp, BuildView } from './build.ts'
import type { Ticket } from './build-board.ts'
import { labelled, node } from './build-dom.ts'

type Pin = { ticket: string, generation: string, run: string, attempt: string, through: number }
type Progress = { percent: number | null, observedMs: number | null, freshness: 'fresh' | 'stale' | 'unknown' }
type Evidence = {
  stamp: BuildStamp
  key: Pin
  expiresAtMs: number
  startedAtMs?: number
  source: {
    position: number
    coverage: 'complete' | 'partial' | 'unavailable'
    freshness: Progress['freshness']
    progress: Progress | null
    phase: 'running' | 'waiting' | null
    exit: number | null
  }
}

/**
 * Current ticket-to-attempt assignments and separately authorized Run Snapshots.
 * Bind each source to this mount. Cap the Build stamp to the earliest evidence expiry.
 * Project only public timing fields. Keep provider data and journal text outside the DOM.
 */
export type RunReads = {
  pin(identity: Readonly<Ticket['identity']>): Pin | null
  read(key: Readonly<Pin>): Evidence | null
}

const count = (n: number) => Number.isSafeInteger(n) && n >= 0
const pinFields = ['ticket','generation','run','attempt','through'] as const

/** @internal */
export function reading(view: BuildView, row: Ticket, runs?: RunReads) {
  if (!runs || row.sec !== 'now' || !view.current()) return
  try {
    const key = runs.pin({ ...row.identity })
    if (!key || key.ticket !== row.id || key.generation !== row.identity.generation ||
        !key.run.trim() || !key.attempt.trim() || !count(key.through) || !view.current()) return
    const proof = runs.read({ ...key })
    if (!proof || !view.accepts(proof.stamp) || !pinFields.every(k => key[k] === proof.key[k]) ||
        !count(proof.expiresAtMs) || proof.expiresAtMs < view.stamp.expiresAtMs) return
    const { source, startedAtMs } = proof, progress = source.progress
    if (source.coverage !== 'complete' || source.freshness !== 'fresh' || source.position !== key.through ||
        !source.phase || source.exit !== null || !progress || progress.freshness !== 'fresh') return
    const { percent, observedMs } = progress
    if (percent === null || !Number.isSafeInteger(percent) || percent < 0 || percent > 100 ||
        observedMs === null || !count(observedMs) || observedMs > view.asOfMs) return
    const elapsed = startedAtMs !== undefined && count(startedAtMs) && startedAtMs <= observedMs
      ? view.asOfMs - startedAtMs : undefined
    return { percent, elapsed, observedMs }
  } catch { return }
}

/** @internal */
export function duration(ms: number) {
  const minutes = Math.floor(ms / 60000)
  if (!minutes) return Math.floor(ms / 1000) + 's'
  return minutes < 60 ? minutes + 'm' : Math.floor(minutes / 60) + 'h ' + minutes % 60 + 'm'
}

/** @internal */
export function meter(value: NonNullable<ReturnType<typeof reading>>) {
  const { percent, observedMs, elapsed } = value
  const label = percent + '%'
  const bar = labelled(node('span', 'bd-bar'), label + ' complete', 'progressbar')
  bar.setAttribute('aria-valuenow', String(percent))
  const fill = node('i')
  fill.style.width = label
  bar.append(fill)
  const progress = node('span', 'lr-pg')
  progress.style.setProperty('--ph',String(Math.round(42 + percent * 1.03)))
  progress.append(bar, node('b','',label))
  progress.title = 'Observed ' + new Date(observedMs).toLocaleString()
  if (elapsed !== undefined) progress.title += ' · ' + duration(elapsed) + ' since start'
  return progress
}

/** @internal */
export function day(end?: number) {
  return end === undefined ? '—' : new Date(end).toLocaleDateString(undefined,{ month: 'short', day: 'numeric' })
}
