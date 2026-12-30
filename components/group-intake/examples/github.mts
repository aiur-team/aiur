import { isDeepStrictEqual } from 'node:util'
import { classifyRead } from '../../github-access/src/access.ts'
import { githubTracker, type GitHubBinding } from '../../group-tracker/src/github.ts'
import { read } from '../../group-tracker/src/tracker.ts'
import type { recordOperations } from '../../group-telemetry/examples/invocations.mts'
import { object, recent, ticketRef } from './candidates.mts'

/** Two issue representations, including the independent revision check. */
export const limits = Object.freeze({ pages: 2, bytesPerPage: 262_144, timeoutMs: 10_000, evidenceBytes: 524_288 })

/** The host owns the exact repo grant. Replace its generation whenever visibility changes. */
export type Reader = {
  ticket: string
  permit(): { repo: string, generation: string } | null
  send(url: string, init: RequestInit): Promise<Response>
  now(): number
  mode: 'fixture' | 'live'
  trigger?: 'human' | 'agent'
  evidence?: unknown
}

type Log = ReturnType<typeof recordOperations>
const failed = (reason: string) => ({ kind: 'unavailable', reason }) as const
const denied = { kind: 'denied', reason: 'read permit missing or changed' } as const

const validETag = (tag: string | null): tag is string => tag !== null && /^(?:W\/)?"[\x21\x23-\x7e]{1,256}"$/.test(tag)
const opaque = (tag: string) => tag.replace(/^W\//, '')

async function decode(response: Response) {
  if (!response.body) return
  const chunks: Uint8Array[] = []
  let total = 0
  for await (const chunk of response.body) {
    total += chunk.byteLength
    if (total > limits.bytesPerPage) return
    chunks.push(chunk)
  }
  return object(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))))
}

function link(value: unknown, repo: string, self: string) {
  return typeof value === 'string' && value !== self && ticketRef(value)?.repo === repo ? value : undefined
}

function links(value: unknown, repo: string, self: string) {
  if (!Array.isArray(value) || value.length > 100) return
  const tickets = new Set<string>()
  for (const item of value) {
    const ticket = link(item, repo, self)
    if (!ticket) return
    tickets.add(ticket)
  }
  return [...tickets]
}

// GitHub Access permits an issue GET only. The Tracker's events and prerequisite calls
// can consume a revision-bound caller snapshot, never a second kind of network request.
function binding(repo: string, path: string, body: Record<string, unknown>, etag: string,
  snapshot?: Record<string, unknown>): GitHubBinding {
  const history = object(snapshot?.history), dependencies = object(snapshot?.prerequisites)
  return {
    host: 'github.com', repo,
    async get(resource) {
      if (resource === path) return { status: 200, etag, body }
      if (resource !== path + '/events?per_page=100&page=1' || !Array.isArray(history?.items))
        return { status: 503, body: null }
      return {
        status: 200, body: history.items.slice(0, 100),
        link: history.complete === true ? undefined : '<omitted>; rel="next"',
      }
    },
    async prerequisites(issue) {
      if (!dependencies || dependencies.generation !== issue.generation ||
          !Array.isArray(dependencies.items) || dependencies.items.length > 100) return null
      const items = []
      for (const value of dependencies.items) {
        const other = ticketRef(value)
        if (other?.repo !== repo) return null
        items.push({ provider: issue.provider, instance: issue.instance, project: repo, nativeId: other.number })
      }
      const coverage = dependencies.coverage
      if (coverage !== 'complete' && coverage !== 'partial' && coverage !== 'unknown') return null
      return { ...issue, items, coverage }
    },
  }
}

function callerSnapshot(input: Reader, revision: string) {
  const raw = object(input.evidence)?.snapshot
  if (raw === undefined) return {}
  const snapshot = object(raw)
  if (!snapshot) return { skipped: 'invalid snapshot' }
  if (snapshot.ticket !== input.ticket) return { skipped: 'ticket differs' }
  if (snapshot.revision !== revision) return { skipped: 'revision differs' }
  const at = snapshot.observedAtMs, now = input.now()
  if (!recent(at, now)) {
    const expired = typeof at === 'number' && Number.isSafeInteger(at) && at >= 0 && at < now
    return { skipped: expired ? 'observation expired' : 'invalid observation time' }
  }
  return { snapshot }
}

/** Read one issue, reject inaccessible or moved evidence, and check the ETag again before use. */
export async function readIssue(input: Reader, log: Log) {
  const target = ticketRef(input.ticket)
  if (!target) return failed('invalid ticket')
  const { repo, number } = target, path = 'repos/' + repo + '/issues/' + number
  const trigger = input.trigger ?? 'agent', via = 'library'
  const grant = () => {
    try {
      const permit = input.permit()
      if (permit?.repo === repo && permit.generation.trim()) return permit.generation
    } catch { /* Unavailable grants deny reads. */ }
    return null
  }
  const visibilityRef = grant(), current = () => visibilityRef !== null && grant() === visibilityRef
  const signal = AbortSignal.timeout(limits.timeoutMs), deadline = input.now() + limits.timeoutMs
  const expired = () => signal.aborted || input.now() >= deadline
  async function request(previous?: string) {
    const plan = await log.call({ key: 'github-access.classifyRead', via, trigger }, () =>
      classifyRead({ repo, visibilityRef: current() ? visibilityRef : null, argv: ['api', path], purpose: 'decision' }),
      plan => plan.kind === 'independent' ? 'passed' : 'held')
    if (plan.kind !== 'independent' || !current()) return denied
    if (expired()) return failed('deadline')
    const sent = await plan.run(({ argv }) => !current() ? Promise.resolve(denied) : log.call({
      key: 'github.getIssue', via: input.mode === 'live' ? 'api' : 'library', trigger,
    }, async () => {
      const response = await input.send('https://api.github.com/' + argv[1], {
        method: argv[3], redirect: 'error', credentials: 'omit', signal, cache: 'no-store',
        headers: {
          Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28',
          ...(previous && { 'If-None-Match': previous }),
        },
      })
      const etag = response.headers.get('etag')
      if (response.status !== 200 || !current() || expired()) {
        await response.body?.cancel()
        if (!current()) return denied
        if (expired()) return failed('deadline')
        if (response.status === 304 && previous) {
          if (!validETag(etag)) return failed('missing or invalid ETag')
          return { kind: 'conditional', etag } as const
        }
        return failed('HTTP ' + response.status)
      }
      const body = await decode(response)
      if (!validETag(etag)) return failed('missing or invalid ETag')
      if (!body || !Number.isSafeInteger(body.number) || String(body.number) !== number ||
          'pull_request' in body || !Array.isArray(body.labels) ||
          typeof body.repository_url !== 'string' || body.repository_url.toLowerCase() !== ('https://api.github.com/repos/' + repo).toLowerCase() ||
          typeof body.title !== 'string' || !body.title.trim() ||
          (body.body !== null && typeof body.body !== 'string') || (body.state !== 'open' && body.state !== 'closed'))
        return failed('invalid or oversized issue')
      return { kind: 'page', body, etag } as const
    }, result => result.kind === 'unavailable' ? 'failed' : result.kind === 'denied' ? 'held' : 'returned'))
    if (!current()) return denied
    if (expired()) return failed('deadline')
    return sent.kind === 'ok' ? sent.value : failed('request or decoding failed')
  }

  const first = await request()
  if (first.kind !== 'page') return first.kind === 'conditional' ? failed('missing issue') : first
  const { snapshot, skipped } = callerSnapshot(input, first.etag)
  const tracker = githubTracker(binding(repo, path, first.body, first.etag, snapshot))
  const ticket = await log.call({ key: 'tracker.read', via, trigger }, () => read({
    provider: 'github', instance: 'github.com', project: repo, nativeId: number, fields: ['title', 'body', 'prerequisites'],
  }, request => tracker.fetchPage(request, current)), t => t.kind === 'ok' ? 'passed' : 'held')
  if (!current()) return denied
  if (ticket.kind !== 'ok') return failed('tracker ' + ticket.kind)
  const check = await request(ticket.revision)
  if (check.kind === 'denied' || check.kind === 'unavailable') return check
  if (snapshot && !recent(snapshot.observedAtMs, input.now())) return failed('caller snapshot expired during the read')
  // If-None-Match uses weak comparison (RFC 9110 §13.1.2). Keep the original ETag as the revision.
  const changed = check.kind === 'conditional' ? opaque(check.etag) !== opaque(ticket.revision)
    : check.etag !== ticket.revision || !isDeepStrictEqual(first.body, check.body)
  // Keep the earlier ticket as a stale lead, but withdraw evidence scoped to its old revision.
  const accepted = changed ? undefined : snapshot
  const native = {
    parent: link(accepted?.parent, repo, input.ticket),
    blockers: links(accepted?.blockers, repo, input.ticket),
  }
  const observed = ticket.prerequisites && object(accepted?.prerequisites)?.items
  return {
    kind: changed ? 'stale' as const : 'preview' as const, current, repo, snapshot: accepted, native,
    snapshotReason: snapshot && changed ? 'issue changed during recheck' : skipped,
    // Only the tracker's generation-checked list counts as observed prerequisites.
    dependencies: links(observed, repo, input.ticket),
    ticket: changed ? { ...ticket, prerequisites: undefined, generation: undefined, history: undefined, next: undefined,
      coverage: { ...ticket.coverage, history: 'unknown' as const, prerequisites: 'unknown' as const, incarnation: 'unknown' as const } } : ticket,
  }
}
