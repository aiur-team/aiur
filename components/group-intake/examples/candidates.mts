import type { Claim } from '../src/intake-policy.ts'

/** Accept only one literal GitHub issue reference, preserving the number as text. */
export function ticketRef(value: unknown) {
  if (typeof value !== 'string') return
  const match = /^([a-zA-Z0-9-]{1,39}\/[a-zA-Z0-9_.-]{1,100})#([1-9]\d{0,15})$/.exec(value)
  if (match && !/\/\.{1,2}$/.test(match[1])) return { repo: match[1], number: match[2] }
}

/** @internal Narrow decoded JSON without interpreting a path or instruction. */
export function object(value: unknown): Record<string, unknown> | undefined {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>
}

/** @internal An absent or ambiguous claim never means a vacant ticket. */
export function claimOf(value: unknown): Claim {
  const claim = object(value)
  if (typeof claim?.holder === 'string' && claim.holder.trim() &&
      typeof claim.generation === 'string' && claim.generation.trim())
    return { holder: claim.holder, generation: claim.generation }
  return 'unknown'
}

const window = Object.freeze({ maxRows: 200, maxPaths: 100, maxHits: 12, closedDays: 30, maxAgeMs: 300_000, maxTerms: 4 })

/** @internal Future, missing and expired timestamps cannot establish current coverage. */
export function recent(at: unknown, now: number) {
  return typeof at === 'number' && Number.isSafeInteger(at) && at >= 0 && at <= now && now - at <= window.maxAgeMs
}

const refs = /(?:^|[^\w./#-])(?:(?:https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/(?:issues|pull)\/)|(?:([\w.-]+\/[\w.-]+)?#))([1-9]\d{0,15})\b/gi
const common = new Set('about after before build change check close component create currently error feature fixes from github help into issue make need open please project should show support task test tests that their this ticket update user using when with work'.split(' '))
function words(text: string) {
  return new Set((text.replace(refs, ' ').toLowerCase().match(/[\p{L}]{4,48}/gu) ?? []).filter(term => !common.has(term)))
}

function incompletePaths(paths: unknown) {
  return paths !== undefined && (!Array.isArray(paths) || paths.length > window.maxPaths ||
    Array.from(paths).some(path => typeof path !== 'string' || !path.trim()))
}

function clues(text: string, repo: string, paths: unknown) {
  const direct = new Set<string>(), identifiers = new Set<string>(), files = new Set<string>()
  for (const [, url, qualified, number] of text.matchAll(refs)) {
    if ((url ?? qualified ?? repo).toLowerCase() === repo.toLowerCase()) direct.add(repo + '#' + number)
  }
  for (const token of text.replace(refs, ' ').match(/[\w./-]+/g) ?? []) {
    if (token.length > 256) continue
    const value = token.replace(/\.+$/, '').replace(/^\.\//, '')
    if (!value || /^(?:\/|\.\.)/.test(value)) continue
    if (value.includes('/') || /^[\w-]+\.[a-z]{1,8}$/i.test(value)) files.add(value)
    else if (/^[a-z]{2,12}-\d+$/i.test(value) || /[a-z][A-Z]|[a-zA-Z]_[a-zA-Z]/.test(value))
      identifiers.add(value.toLowerCase())
  }
  if (Array.isArray(paths)) for (const path of paths.slice(0, window.maxPaths))
    if (typeof path === 'string' && path.trim()) files.add(path.replace(/^\.\//, ''))
  return { direct, identifiers, files }
}

type Subject = { ticket: string, title: string, body: string, paths?: unknown }
type Signal = 'direct' | 'identifier' | 'path' | 'rare' | 'weak'
type Row = {
  ticket: string, kind: 'open' | 'closed' | 'pr', title: string, paths: unknown, terms: Set<string>,
  revision: string, claim: Claim
}

/**
 * Derive hints from a single authorized repository. Only summary is suitable for sharing.
 * @param cache - caller's timestamped snapshot of titles and optional paths, never a search grant.
 * @returns The bounded shortlist plus scoped rows for an independent human comparison.
 */
export function related(subject: Subject, cache: unknown, nowMs: number) {
  const target = ticketRef(subject.ticket)
  if (!target) throw TypeError('Invalid ticket')
  const { repo } = target
  const data = object(cache), raw = data?.rows
  const provided = Array.isArray(raw), items: unknown[] = provided ? raw : []
  const rows: Row[] = [], seen = new Set([subject.ticket])
  const skipped = { outside: 0, old: 0, invalid: 0, duplicate: 0, overLimit: Math.max(0, items.length - window.maxRows) }
  const counts = { open: 0, closed: 0, pr: 0 }
  let missingPrPaths = 0, partialPaths = incompletePaths(subject.paths) ? 1 : 0
  for (const item of items.slice(0, window.maxRows)) {
    const row = object(item), target = ticketRef(row?.ticket)
    if (!row || !target) { skipped.invalid++; continue }
    if (target.repo.toLowerCase() !== repo.toLowerCase()) { skipped.outside++; continue }
    const ticket = repo + '#' + target.number
    if (seen.has(ticket)) { skipped.duplicate++; continue }
    const { kind, title, closedAtMs, paths } = row
    if ((kind !== 'open' && kind !== 'closed' && kind !== 'pr') || typeof title !== 'string' || !title.trim() || title.length > 1024) {
      skipped.invalid++
      continue
    }
    if (kind === 'closed' && (typeof closedAtMs !== 'number' || !Number.isSafeInteger(closedAtMs) ||
        closedAtMs > nowMs || nowMs - closedAtMs > window.closedDays * 86_400_000)) { skipped.old++; continue }
    if (kind === 'pr' && (!Array.isArray(paths) || !paths.length)) missingPrPaths++
    if (incompletePaths(paths)) partialPaths++
    seen.add(ticket)
    counts[kind]++
    rows.push({ ticket, kind, title, paths, terms: words(title), claim: claimOf(row.claim),
      revision: typeof row.revision === 'string' ? row.revision : '' })
  }

  const source = clues(subject.title + '\n' + subject.body, repo, subject.paths)
  source.direct.delete(subject.ticket)
  const terms = [...words(subject.title)].map(word => ({ word, count: rows.filter(r => r.terms.has(word)).length }))
    .filter(t => t.count && t.count <= Math.max(2, rows.length / 5))
    .sort((a, b) => a.count - b.count).slice(0, window.maxTerms)
  const found: { ticket: string, signals: Signal[] }[] = []
  const priority: Signal[] = ['direct', 'identifier', 'path', 'rare', 'weak']
  for (const row of rows) {
    const other = clues(row.title, repo, row.paths), signals: Signal[] = []
    if (source.direct.delete(row.ticket) || other.direct.has(subject.ticket)) signals.push('direct')
    if ([...other.identifiers].some(id => source.identifiers.has(id))) signals.push('identifier')
    if ([...other.files].some(file => source.files.has(file))) signals.push('path')
    const shared = terms.filter(t => row.terms.has(t.word)).length
    if (shared) signals.push(shared > 1 ? 'rare' : 'weak')
    if (signals.length) found.push({ ticket: row.ticket, signals })
  }
  for (const ticket of source.direct) found.push({ ticket, signals: ['direct'] })
  found.sort((a, b) => priority.indexOf(a.signals[0]) - priority.indexOf(b.signals[0]))
  const coverage = !provided ? 'unknown' : recent(data?.observedAtMs, nowMs) ? 'partial' : 'stale'
  const summary = {
    coverage, source: provided ? 'caller' : 'unknown', callerComplete: provided && data?.complete === true,
    window, examined: rows.length,
    counts, skipped, missingPrPaths, partialPaths, unlistedLinks: source.direct.size, terms: terms.length,
    matches: found.length, omitted: Math.max(0, found.length - window.maxHits),
    signals: Object.fromEntries(priority.map(signal => [signal, found.filter(hit => hit.signals.includes(signal)).length])),
  }
  return { summary, hits: found.slice(0, window.maxHits), rows }
}
