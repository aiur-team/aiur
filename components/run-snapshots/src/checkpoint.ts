import { snapshot, type Request, type RunEvent, type Snapshot } from './snapshot.ts'

type Scope = RunEvent['scope']

/** The reader supplies its current permission generation, projection schema and freshness budget. */
export type ProjectionQuery = Omit<Request, 'events' | 'ends' | 'terminal'> & {
  schema: string, accessGeneration: string
}

/** An authorized journal read through a committed position. Validation time is in milliseconds. */
export type RunSource = Pick<Request, 'events' | 'ends'> & {
  scope: Scope, position: number, validatedMs: number, accessGeneration: string
  terminal: (NonNullable<Request['terminal']> & { digest?: string | null }) | null
}

/** Save this envelope in trusted storage. SHA-256 checks the content. The caller authorizes every read. */
export type Checkpoint = RunSource & { schema: string, prefixDigest: string }

/** Only the view goes to a display. Keep the checkpoint with the authorized reader. */
export type Projection = { from: 'replay' | 'checkpoint' | 'dated', view: Snapshot, checkpoint: Checkpoint }

/** An independent host confirmation of this attempt's start for one authorized read through a fixed cut. */
export type StartConfirmation = Pick<ProjectionQuery, 'schema' | 'accessGeneration' | 'through'> & {
  scope: Scope, startConfirmed: true
}

/** No journal position has been recovered. The start establishes neither a phase nor a result. */
export type StartOnly = { from: 'start only', view: Snapshot & { started: true }, checkpoint: null }

const named = (s: string) => typeof s === 'string' && s.trim() !== ''
const counter = (n: number) => Number.isSafeInteger(n) && n >= 0
const same = (a: Scope, b: Scope) => !!a && a.project === b.project && a.run === b.run && a.attempt === b.attempt

type Prefix = Omit<Checkpoint, 'prefixDigest'>

function prefix(source: RunSource, schema: string, position: number, previous?: Checkpoint): Prefix {
  const { scope, accessGeneration, validatedMs, terminal } = source
  const include = (row: { scope: Scope, position: number }) =>
    row.position <= position && same(row.scope, scope)
  // Pages may interleave. The matching digest guarantees the old rows appear in this relative order.
  function collect<T extends { scope: Scope, position: number }>(rows: readonly T[], saved: readonly T[] = []) {
    const visible = rows.filter(include)
    if (!previous) return visible
    let index = 0
    return visible.map(row => row.position <= previous.position ? saved[index++] : row)
  }
  return {
    scope, accessGeneration, validatedMs, schema, position,
    events: collect(source.events, previous?.events),
    ends: collect(source.ends ?? [], previous?.ends),
    terminal: previous?.terminal ?? (terminal && include(terminal) ? terminal : null),
  }
}

async function digest(data: Prefix) {
  const { scope, accessGeneration, validatedMs, schema, position, events, ends, terminal } = data
  // JSON would turn NaN into null, a valid percentage estimate with no number yet.
  const encoded = JSON.stringify([scope, accessGeneration, validatedMs, schema, position, events, ends, terminal],
    (_, value) => typeof value === 'number' && !Number.isFinite(value) ? String(value) : value)
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(encoded))
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('')
}

async function compatible(query: ProjectionQuery, saved: Checkpoint | null) {
  if (!saved || !same(saved.scope, query) || saved.schema !== query.schema ||
      saved.accessGeneration !== query.accessGeneration || !counter(saved.position) ||
      !Number.isSafeInteger(saved.validatedMs) || !named(saved.prefixDigest)) return null
  return saved.prefixDigest === await digest(saved) ? saved : null
}

function markGap(view: Snapshot, through: number) {
  view.coverage = 'partial'
  if (view.freshness === 'fresh') view.freshness = 'stale'
  if (view.progress?.freshness === 'fresh') view.progress.freshness = 'stale'
  view.reasons.push('source unavailable at ' + view.position + ', requested through ' + through)
}

function unknownAge(view: Snapshot) {
  view.ageMs = null
  view.freshness = 'unknown'
  if (view.progress) {
    view.progress.ageMs = null
    view.progress.freshness = 'unknown'
  }
  view.reasons.push('clock precedes validation')
}

/**
 * Resume a trusted prefix or replay the matching journal. A disconnected read stays at its saved position.
 * @param query - Recheck authorization before each call. Use the returned view.position for later evidence reads.
 * @param source - Supply the original journal, or null when it is inaccessible.
 * @param saved - A checkpoint returned by a prior read, including the original validation time.
 * @returns The projection and its checkpoint, a scope or position refusal, or unavailable without usable evidence.
 */
export async function resumeProjection(query: ProjectionQuery, source: RunSource | null, saved: Checkpoint | null = null):
  Promise<Projection | 'wrong-scope' | 'bad-position' | 'unavailable'> {
  // Keep the same input across asynchronous Web Crypto calls.
  const [ask, current, cached] = structuredClone([query, source, saved] as const)
  if (![ask.project, ask.run, ask.attempt].every(named)) return 'wrong-scope'
  if (!counter(ask.through)) return 'bad-position'
  if (!named(ask.schema) || !named(ask.accessGeneration)) return 'unavailable'
  const prior = await compatible(ask, cached)
  let checkpoint: Checkpoint, from: Projection['from']
  if (current) {
    if (!same(current.scope, ask) || (current.terminal && !same(current.terminal.scope, ask))) return 'wrong-scope'
    if (current.accessGeneration !== ask.accessGeneration || !Number.isSafeInteger(current.validatedMs)) return 'unavailable'
    if (!counter(current.position) || ask.through > current.position ||
        current.events.some(row => !counter(row.position)) || current.ends?.some(row => !counter(row.position)) ||
        (current.terminal && !counter(current.terminal.position))) return 'bad-position'

    const reuse = prior && prior.position <= ask.through &&
      await digest({ ...prefix(current, ask.schema, prior.position), validatedMs: prior.validatedMs }) === prior.prefixDigest
    const data = prefix(current, ask.schema, ask.through, reuse ? prior : undefined)
    checkpoint = { ...data, prefixDigest: await digest(data) }
    from = reuse ? 'checkpoint' : 'replay'
  } else {
    if (!prior || prior.position > ask.through) return 'unavailable'
    checkpoint = prior
    from = 'dated'
  }
  const { events, ends, terminal, position, validatedMs } = checkpoint
  const view = snapshot({ ...ask, events, ends, terminal, through: position })
  if (typeof view === 'string') return view
  if (from === 'dated') markGap(view, ask.through)
  if (ask.asOfMs < validatedMs || (prior && ask.asOfMs < prior.validatedMs)) unknownAge(view)
  return { from, view, checkpoint }
}

/**
 * Prefer the journal or a usable checkpoint. An empty disconnected reader can show a confirmed start.
 * Authorize every read independently, including access to the confirmation. Never derive it from a label.
 * @param start - The host's confirmation for this exact query, or null when unknown.
 * @returns The ordinary projection or refusal, or a partial view at position zero with no checkpoint.
 */
export async function resumeWithStart(query: ProjectionQuery, source: RunSource | null, saved: Checkpoint | null,
  start: StartConfirmation | null = null): Promise<Projection | StartOnly | 'wrong-scope' | 'bad-position' | 'unavailable'> {
  // Bind the confirmation before the checkpoint digest can yield. Keep no other evidence from the host.
  const ask = { ...query }
  const confirmed = source === null && start?.startConfirmed === true && same(start.scope, ask) &&
    start.through === ask.through && named(ask.schema) && start.schema === ask.schema &&
    named(ask.accessGeneration) && start.accessGeneration === ask.accessGeneration
  const answer = await resumeProjection(ask, source, saved)
  if (!confirmed || answer !== 'unavailable') return answer
  const view = snapshot({ ...ask, through: 0, events: [], ends: [], terminal: null })
  if (typeof view === 'string') return view
  return { from: 'start only', view: { ...view, started: true, coverage: 'partial' }, checkpoint: null }
}
