// The next action for one ticket, from one set of facts.
export type Step = { id: string, pausedBy?: string, untilMs?: number,
  enumerated?: boolean, needs?: readonly { id: string, delivered: boolean | null }[], asks?: readonly { id: string, answered: boolean }[] }
// step is the step that a finding belongs to. Absent, or not in the list of steps, means that nobody knows it.
export type Pull = { id: string, head: string, base: string, state: 'checks' | 'review' | 'ready' | 'merged'
  finding?: { id: string, head: string, base: string, handled: boolean, step?: string } }
// proof says what the owner of the evidence verified: that the listed pull requests landed, or that nothing had to change. A list with a merge in it proves neither.
export type Facts = { ticket: string, generation: number, atMs: number, complete: boolean, closed: boolean | null, launched: boolean
  attempt: 'none' | 'queued' | 'unknown' | 'running' | 'waiting' | 'stopped', owner: 'free' | 'self' | 'other' | 'unknown', labels: readonly string[]
  steps: readonly Step[], pulls: readonly Pull[], children: readonly (boolean | null)[], cancelled: boolean, proof: 'merged' | 'noChange' | null
  ready: boolean, automatic: boolean, granted: boolean, offeredElsewhere: boolean }
export type Next = { phase: 'open' | 'in_progress' | 'closed' | null, delivered: boolean | null, pauses: string[], blockers: string[], runnable: string[]
  action: 'start' | 'attach' | 'requestReview' | 'repair' | 'close' | 'none', key?: string }
export type Weaker = 'omitted coverage is empty' | 'time ends every hold' | 'unknown means delivered' | 'one hold is enough' | 'a gap is fine' | 'start again beside a pull request' | 'an uncertain attempt is over' |
  'old findings count' | 'one landed pull request is enough' | 'closed means delivered' | 'a held step holds all' | 'an unknown need stops the ticket' | 'a held step stops the pull request' |
  'a paused step still gets a repair' | 'an unknown relation is independent' | 'a name that is not listed is independent' | 'one paused step stops every repair' | 'a landing beats a cancellation' |
  'a listed merge is a proof'

/** Show every hold and every free step, and name at most one operation with its key. */
export function decide(f: Facts, weaker?: Weaker): Next {
  const pauses: string[] = [], blockers: string[] = [], free: string[] = []
  const ids = f.steps.map(step => step.id)
  const identity = f.ticket.trim() && Number.isSafeInteger(f.generation) && f.generation > 0 && Number.isFinite(f.atMs) && new Set(ids).size === ids.length && ids.every(id => id.trim())
  let known = Boolean(identity) && f.complete && f.closed !== null && f.owner !== 'unknown' && f.attempt !== 'unknown' && !f.children.includes(null)
  const patient = weaker === 'time ends every hold' && f.atMs >= 100
  const controls = f.labels.filter(name => /^[A-Za-z:]+$/.test(name)).map(name => name.toLowerCase())
  if (controls.includes('aiur:paused') && !patient) pauses.push('ticket: aiur:paused')
  if (controls.includes('aiur:blocked') && !patient && !(weaker === 'one hold is enough' && pauses.length)) blockers.push('ticket: aiur:blocked')
  const held = pauses.length + blockers.length > 0
  for (const step of [...f.steps].sort((a, b) => a.id < b.id ? -1 : 1)) {
    const before = pauses.length + blockers.length
    if (step.pausedBy) pauses.push(step.id + ': ' + step.pausedBy)
    if (step.untilMs !== undefined && !(f.atMs >= step.untilMs)) blockers.push(step.id + ': wait')
    if ((!step.enumerated || !step.needs) && weaker !== 'omitted coverage is empty') blockers.push(step.id + ': unread needs')
    for (const need of step.needs ?? []) if (need.delivered !== true && !(need.delivered === null && weaker === 'unknown means delivered')) {
      blockers.push(step.id + ': needs ' + need.id)
      // An unknown need holds its own step, like a missing one.
      if (need.delivered === null && weaker === 'an unknown need stops the ticket') known = false
    }
    for (const ask of step.asks ?? []) if (!ask.answered) blockers.push(step.id + ': asks ' + ask.id)
    if (!held && before === pauses.length + blockers.length) free.push(step.id)
  }
  if (weaker === 'a held step holds all' && pauses.length + blockers.length) free.length = 0
  const open = f.pulls.filter(pull => pull.state !== 'merged')
  const landed = f.pulls.length > 0 && (weaker === 'one landed pull request is enough' ? open.length < f.pulls.length : !open.length)
  // A proof that nothing had to change contradicts every pull request, also a merged one. Somebody must settle that first.
  const proven = f.proof === 'noChange' ? !f.pulls.length : f.proof === 'merged' && landed
  const finished = known && (!f.cancelled || weaker === 'a landing beats a cancellation') && !f.steps.length && f.children.every(child => child === true) && (proven || (weaker === 'a listed merge is a proof' && landed))
  const phase = f.closed === null ? null : f.closed ? 'closed' : f.launched ? 'in_progress' : 'open'
  const delivered = !f.closed ? null : f.cancelled ? false : finished || weaker === 'closed means delivered' ? true : null
  const to = (action: Next['action'], ...about: string[]): Next =>
    ({ phase, delivered, pauses, blockers, runnable: free, action, ...(action !== 'none' && { key: JSON.stringify([f.ticket, f.generation, action, ...about]) }) })

  if (f.closed !== false || held || !f.granted || f.owner === 'other') return to('none')
  if (!known && !(weaker === 'a gap is fine') && !(weaker === 'an uncertain attempt is over' && f.attempt === 'unknown')) return to('none')
  if (f.attempt === 'queued') return to('none')
  if (f.steps.length && !free.length && weaker === 'a held step stops the pull request') return to('none')
  if (open.length && weaker !== 'start again beside a pull request') {
    if (f.owner !== 'self' || !f.launched) return to('none')
    const current = (p: Pull) => p.finding && !p.finding.handled && (weaker === 'old findings count' || p.finding.head === p.head)
    const rows = [...open].sort((a, b) => a.id < b.id ? -1 : 1), paused = f.steps.filter(step => step.pausedBy).map(step => step.id)
    // A pause stops the repair of its own step, and of a finding whose step nobody knows. A name that is not listed proves nothing.
    const stopped = ({ finding }: Pull) => paused.length > 0 && (weaker === 'one paused step stops every repair' ||
      (ids.includes(finding?.step ?? '') ? paused.includes(finding!.step!) && weaker !== 'a paused step still gets a repair'
        : weaker !== 'an unknown relation is independent' && !(weaker === 'a name that is not listed is independent' && finding?.step)))
    const repairs = rows.filter(pull => current(pull) && pull.finding!.base === pull.base && !stopped(pull))
    const broken = repairs.find(pull => free.includes(pull.finding!.step ?? '')) ?? repairs[0]
    if (broken && f.attempt === 'waiting') return to('repair', broken.id, broken.base, broken.head, broken.finding!.id)
    const ready = rows.find(pull => pull.state === 'ready' && !current(pull))
    return ready ? to('requestReview', ready.id, ready.base, ready.head) : to('none')
  }
  if (f.attempt === 'running' || f.attempt === 'waiting') return f.launched && f.owner === 'self' && free.length ? to('attach', free[0]) : to('none')
  if (finished) return to('close')
  const prior = f.launched || f.attempt === 'stopped' || f.pulls.length > 0 || f.proof !== null || f.cancelled
  if ((prior && weaker !== 'start again beside a pull request') || !f.automatic || !f.ready || f.offeredElsewhere || !free.length) return to('none')
  return to('start', free[0])
}

// One free ticket with one free step.
export const plain: Facts = { ticket: 'R/1', generation: 1, atMs: 100, complete: true, closed: false, launched: false, attempt: 'none', owner: 'free', labels: [], steps: [{ id: 'build', enumerated: true, needs: [] }],
  pulls: [], children: [], cancelled: false, proof: null, ready: true, automatic: true, granted: true, offeredElsewhere: false }
