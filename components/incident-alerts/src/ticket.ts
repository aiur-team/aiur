import type { NoticeState } from './notices.ts'

/**
 * Read one episode from an authorized Alerts snapshot. Only a confirmed open cause offers a
 * request for Intake. Its one need points back to this episode, never to a particular failure.
 * Keep evidence private and read again for current counts. This neither files nor closes a ticket.
 * @param episode - The opaque opening ID returned by commitObservation.
 * @returns A request only while open. A missing or inconsistent opening is unavailable.
 */
export function incidentTicket(project: string, episode: string, state: Readonly<NoticeState>) {
  const unavailable = { kind: 'unavailable' } as const
  const opening = state.notices.get(episode)?.notice
  if (!opening || opening.kind !== 'opening' || opening.project !== project ||
      opening.episode !== episode || opening.noticeKey !== episode) return unavailable
  const { incident, resource, code } = opening
  if (incident !== JSON.stringify([project, resource, code]) ||
      (code !== null && (typeof code !== 'string' || !code.trim()))) return unavailable
  const current = state.episodes.get(incident)?.find(row => row.id === episode)
  if (!current || state.seen.get(episode)?.episode !== current) return unavailable

  const evidence: { event: string, run: string | null, evidenceRef: string }[] = []
  for (const [event, row] of state.seen) {
    if (row.episode !== current) continue
    // recordSignal retains [resource, code, run, evidenceRef]. Recovery and deployment have six fields.
    let fact: unknown
    try { fact = JSON.parse(row.content) } catch { return unavailable }
    if (!Array.isArray(fact)) return unavailable
    if (fact.length === 6) continue
    if (fact.length !== 4) return unavailable
    const [target, cause, run, evidenceRef] = fact
    if (target !== resource || cause !== code || (run !== null && typeof run !== 'string') ||
        typeof evidenceRef !== 'string' || !evidenceRef.trim()) return unavailable
    evidence.push({ event, run, evidenceRef })
  }
  if (!evidence.some(row => row.event === episode && row.evidenceRef === opening.evidenceRef)) return unavailable
  // A shared resource alone cannot establish that these events have a common cause.
  if (code === null) return { kind: 'unconfirmed', evidence } as const
  const detail = { project, episode, resource, code, affectedRuns: current.runs.size, evidence }
  if (!current.active) return { kind: 'recovered', ...detail } as const
  const workKey = JSON.stringify(['incident', episode])
  const request = { project, workKey, consumer: 'incident-alerts', needs: [workKey] }
  return { kind: 'open', ...detail, request } as const
}
