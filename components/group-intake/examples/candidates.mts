import type { Claim } from '../src/intake-policy.ts'
import { suggestFiles } from './suggestions.mts'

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

const window = Object.freeze({ maxRows: 200, maxPaths: 100, maxHits: 12, closedDays: 30, maxAgeMs: 300_000,
  maxTerms: 4, maxIdentifierRows: 4 })

/** @internal Future, missing and expired timestamps cannot establish current coverage. */
export function recent(at: unknown, now: number) {
  return typeof at === 'number' && Number.isSafeInteger(at) && at >= 0 && at <= now && now - at <= window.maxAgeMs
}

const refs = /(?:^|[^\w./#-])(?:(?:https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/(?:issues|pull)\/)|(?:([\w.-]+\/[\w.-]+)?#))([1-9]\d{0,15})\b/gi
const common = new Set('about after before build change check close component create currently error feature fixes from github help into issue make need open please project should show support task test tests that their this ticket update user using when with work'.split(' '))
function words(text: string) {
  return new Set((text.replace(refs, ' ').toLowerCase().match(/[\p{L}]{4,48}/gu) ?? []).filter(term => !common.has(term)))
}

// Compare whole repository paths as data. Never resolve them against the checkout.
function fileName(input: unknown) {
  if (typeof input !== 'string' || input.length > 256 || input.trim() !== input ||
      /[\\:*?"<>|#\[\]{}\p{C}\p{Zl}\p{Zp}]/u.test(input)) return
  const path = input.replace(/^\.\//, '')
  if (path.split('/').some(part => !part || part === '.' || part === '..')) return
  return path
}

function clues(text: string, repo: string, paths: unknown) {
  const direct = new Set<string>(), identifiers = new Set<string>(), files = new Map<string, 'text' | 'list'>()
  for (const [, url, qualified, number] of text.matchAll(refs)) {
    if ((url ?? qualified ?? repo).toLowerCase() === repo.toLowerCase()) direct.add(repo + '#' + number)
  }
  for (const token of text.replace(refs, ' ').split(/[\s`'"(),;<>\[\]]+/)) {
    if (!token || token.length > 280) continue
    const word = token.replace(/[.!?]+$/, '')
    const location = word.replace(/(?::\d+(?::\d+)?|#L\d+(?:-L\d+)?)$/, '')
    const value = fileName(location)
    if (!value) continue
    // A bare dotted word in prose can also be a product or host name.
    if ((location.includes('/') || location !== word) &&
        /^(?:@?[\w.+-]+\/)*[\w.+-]+\.[a-z]\w{0,15}$/i.test(value)) files.set(value, 'text')
    else if (/^[a-z]{2,12}-\d+$/i.test(value) || (/^[\w-]+$/.test(value) && /[a-z][A-Z]|[a-zA-Z]_[a-zA-Z]/.test(value)))
      identifiers.add(value.toLowerCase())
  }
  let partial = paths !== undefined && (!Array.isArray(paths) || paths.length > window.maxPaths)
  if (Array.isArray(paths)) for (const path of paths.slice(0, window.maxPaths)) {
    const file = fileName(path)
    if (file) files.set(file, 'list')
    else partial = true
  }
  return { direct, identifiers, files, partial }
}

type Subject = { ticket: string, title: string, body: string, paths?: unknown, observed?: string[], parent?: string }
type Signal = 'direct' | 'identifier' | 'path' | 'rare' | 'weak'
type Hit = { ticket: string, signals: Signal[], path?: { file: string, from: 'snapshot' | 'issue', against: 'cache paths' | 'cache title' } }
type Row = {
  ticket: string, kind: 'open' | 'closed' | 'pr', title: string, paths: unknown, terms: Set<string>,
  revision: string, claim: Claim
}

function recentMerges(raw: unknown, parent: string | undefined, repo: string, seen: Set<string>, at: number, nowMs: number) {
  const history: { ticket: string, paths: string[] }[] = []
  const merged = new Set<string>()
  let repeated = false
  for (const item of Array.isArray(raw) ? raw.slice(0, 60) : []) {
    const row = object(item), ref = ticketRef(row?.ticket)
    if (!row || ref?.repo.toLowerCase() !== repo.toLowerCase()) continue
    const ticket = repo + '#' + ref.number
    repeated ||= merged.has(ticket)
    merged.add(ticket)
    if (!parent || ticketRef(parent)?.repo !== repo || row.parent !== parent || ticket === parent || seen.has(ticket)) continue
    const { mergedAtMs, paths } = row
    if (typeof mergedAtMs !== 'number' || !Number.isSafeInteger(mergedAtMs) || mergedAtMs < 0 ||
        mergedAtMs > at || nowMs - mergedAtMs > window.closedDays * 86_400_000 ||
        !Array.isArray(paths) || paths.length > window.maxPaths) continue
    const files = paths.map(fileName)
    if (!files.every(file => file !== undefined)) continue
    history.push({ ticket, paths: files })
  }
  return { merged, history: repeated ? [] : history }
}

// A phrase is a question for the lead. Only an observation of that exact reference answers it.
function ordering(text: string, repo: string, observed: string[] = []) {
  const missing = new Set<string>(), known = new Set(observed)
  let ambiguous = false
  // Bound the distance to the reference, never the reference itself (#1234 is not #12).
  const nearby = (sentence: string, at: number) =>
    /\b(?:after|depends? on|blocked by|requires?|prerequisites?)\b.{0,96}$/i.test(sentence.slice(Math.max(0, at - 112), at))
  for (const sentence of text.split(/\r?\n|[.!?](?=\s)/)) {
    for (const match of sentence.matchAll(refs)) {
      if (!nearby(sentence, match.index + 1)) continue
      const [ref, url, qualified, number] = match, ticket = repo + '#' + number
      if ((url ?? qualified ?? repo).toLowerCase() !== repo.toLowerCase() || /\/pull\//i.test(ref)) ambiguous = true
      else if (!known.has(ticket)) missing.add(ticket)
    }
    const rest = sentence.replace(refs, ref => ' '.repeat(ref.length))
    for (const match of rest.matchAll(/#\d+|\/issues\/\d+|\b[a-z][a-z0-9]{1,15}-\d+/gi))
      if (nearby(rest, match.index)) ambiguous = true
  }
  return { orderingHint: ambiguous || missing.size > 0, ordering: [...missing].slice(0, window.maxHits) }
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
  const text = subject.title + '\n' + subject.body, source = clues(text, repo, subject.paths)
  let missingPrPaths = 0, partialPaths = Number(source.partial), repeated = false
  for (const item of items.slice(0, window.maxRows)) {
    const row = object(item), target = ticketRef(row?.ticket)
    if (!row || !target) { skipped.invalid++; continue }
    if (target.repo.toLowerCase() !== repo.toLowerCase()) { skipped.outside++; continue }
    const ticket = repo + '#' + target.number
    if (seen.has(ticket)) { skipped.duplicate++; repeated ||= ticket !== subject.ticket; continue }
    const { kind, title, closedAtMs, paths } = row
    if ((kind !== 'open' && kind !== 'closed' && kind !== 'pr') || typeof title !== 'string' || !title.trim() || title.length > 1024) {
      skipped.invalid++
      continue
    }
    if (kind === 'closed' && (typeof closedAtMs !== 'number' || !Number.isSafeInteger(closedAtMs) ||
        closedAtMs > nowMs || nowMs - closedAtMs > window.closedDays * 86_400_000)) { skipped.old++; continue }
    if (kind === 'pr' && (!Array.isArray(paths) || !paths.length)) missingPrPaths++
    seen.add(ticket)
    counts[kind]++
    rows.push({ ticket, kind, title, paths, terms: words(title), claim: claimOf(row.claim),
      revision: typeof row.revision === 'string' ? row.revision : '' })
  }

  source.direct.delete(subject.ticket)
  const frequency = new Map<string, number>()
  const indexed = rows.map(row => {
    const other = clues(row.title, repo, row.paths)
    if (other.partial) partialPaths++
    for (const id of new Set([...row.terms, ...other.identifiers])) {
      if (source.identifiers.has(id)) frequency.set(id, (frequency.get(id) ?? 0) + 1)
    }
    return { row, other }
  })
  const uncommon = (id: string) => (frequency.get(id) ?? 0) <= Math.min(window.maxIdentifierRows, Math.max(2, rows.length / 5))
  const terms = [...words(subject.title)].map(word => ({ word, count: rows.filter(r => r.terms.has(word)).length }))
    .filter(t => t.count && t.count <= Math.max(2, rows.length / 5) && uncommon(t.word))
    .sort((a, b) => a.count - b.count).slice(0, window.maxTerms)
  const found: Hit[] = []
  const priority: Signal[] = ['direct', 'path', 'identifier', 'rare', 'weak']
  for (const { row, other } of indexed) {
    const hit: Hit = { ticket: row.ticket, signals: [] }
    if (source.direct.delete(row.ticket) || other.direct.has(subject.ticket)) hit.signals.push('direct')
    for (const [file, origin] of other.files) {
      if (!source.files.has(file)) continue
      hit.path = { file, from: source.files.get(file) === 'list' ? 'snapshot' : 'issue',
        against: origin === 'list' ? 'cache paths' : 'cache title' }
      hit.signals.push('path')
      break
    }
    if ([...other.identifiers].some(id => source.identifiers.has(id) && uncommon(id))) hit.signals.push('identifier')
    const shared = terms.filter(t => row.terms.has(t.word)).length
    if (shared) hit.signals.push(shared > 1 ? 'rare' : 'weak')
    if (hit.signals.length) found.push(hit)
  }
  for (const ticket of source.direct) found.push({ ticket, signals: ['direct'] })
  found.sort((a, b) => priority.indexOf(a.signals[0]) - priority.indexOf(b.signals[0]))
  const coverage = !provided ? 'unknown' : recent(data?.observedAtMs, nowMs) ? 'partial' : 'stale'
  const summary = {
    coverage, source: provided ? 'caller' : 'unknown', callerComplete: provided && data?.complete === true,
    window, examined: rows.length,
    counts, skipped, missingPrPaths, partialPaths, unlistedLinks: source.direct.size, terms: terms.length,
    matches: found.length, weakOnly: found.filter(hit => hit.signals[0] === 'weak').length,
    omitted: Math.max(0, found.length - window.maxHits),
    signals: Object.fromEntries(priority.map(signal => [signal, found.filter(hit => hit.signals.includes(signal)).length])),
  }
  const observedAtMs = typeof data?.observedAtMs === 'number' ? data.observedAtMs : -1
  const { merged, history } = recentMerges(data?.merged, subject.parent, repo, seen, observedAtMs, nowMs)
  const suggestions = coverage !== 'partial' || repeated || partialPaths || skipped.overLimit ? [] : suggestFiles(
    { title: subject.title, identifiers: source.identifiers, exact: source.files },
    indexed.filter(({ row }) => row.kind === 'pr' && !merged.has(row.ticket)).map(({ row, other }) => ({
      ticket: row.ticket, paths: [...other.files].filter(([, origin]) => origin === 'list').map(([file]) => file),
    })),
    history, common)
  return { summary, suggestions, hits: found.slice(0, window.maxHits), rows, ...ordering(text, repo, subject.observed) }
}
