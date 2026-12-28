import { readFleet, readFleetContacts, type FleetContact, type FleetEvidence, type FleetRow } from './read.ts'
import type { bindFleetShow, FleetReader } from './show.ts'

type Scope = { project: string, actor: string | object, grant: string | object }
type Authorize = Parameters<typeof bindFleetShow>[1]
type Check = (value: unknown) => boolean
const workStates = ['waiting', 'pending', 'running', 'complete'] as const
const hostStates = ['connected', 'disconnected', 'missing'] as const
type Query = { project?: string, host?: string } & (
  | { view?: 'hosts', state?: typeof hostStates[number], ticket?: never, role?: never, attempt?: never }
  | { view: 'work', state?: typeof workStates[number], ticket?: string, role?: never, attempt?: never }
  | { view: 'agents', state?: never, ticket?: string, role?: string, attempt?: string }
)
const text = (v: unknown): v is string => typeof v === 'string' && !!v.trim() && v.isWellFormed()

function query(input: unknown, shape: Check): Query | undefined {
  if (!shape(input)) return
  const q = { ...input as Query }
  if (!Object.values(q).every(text)) return
  if (q.view === 'agents') return q.state ? undefined : q
  if (q.attempt || q.role) return
  if (q.view === 'work') return !q.state || workStates.includes(q.state) ? q : undefined
  if ((q.view && q.view !== 'hosts') || q.ticket || (q.state && !hostStates.includes(q.state))) return
  return q
}

function contact(c: FleetContact) {
  const basic = { gateway: c.gateway, state: c.state, fresh: c.fresh }
  if (c.state === 'missing') return basic
  return { ...basic, complete: c.complete, observedMs: c.observedMs, ...age(c.ageMs) }
}

const age = (ageMs: number | null) => ageMs === null ? {} : { ageMs }
const evidence = ({ ageMs, ...source }: FleetEvidence) => ({ ...source, ...age(ageMs) })

function select(row: FleetRow, q: Query) {
  if (q.ticket && q.ticket !== row.work) return
  let children = row.children, conflicts = row.conflictingChildren
  if (q.view === 'agents') {
    children = children.filter(c => (!q.host || c.gateway === q.host) && (!q.role || c.role === q.role) &&
      (!q.attempt || c.attempt === q.attempt))
    conflicts = q.host || q.role ? [] : conflicts.filter(id => !q.attempt || q.attempt === id)
    if (!children.length && !conflicts.length) return
  } else {
    if (q.host && !row.sources.some(s => s.gateway === q.host)) return
    if (q.state && row.activity.kind !== q.state) return
  }
  return {
    work: row.work, activity: row.activity, ...(row.deadlineMs === null ? {} : { deadlineMs: row.deadlineMs }),
    source: evidence(row.source), sources: row.sources.map(evidence), conflictingChildren: conflicts,
    children: children.map(({ stopAckMs, ...c }) => stopAckMs === null ? c : { ...c, stopAckMs }),
    claims: row.claims.map(({ generation, owner, sources }) => ({
      generation, reportsRelease: owner === null, ...(owner === null ? {} : { owner }), sources: sources.map(evidence),
    })),
  }
}

async function read(q: Query, access: FleetReader, signal?: AbortSignal) {
  const { project, actor, host, staleMs } = access, view = q.view ?? 'hosts'
  const waiting = access.signal && signal ? AbortSignal.any([access.signal, signal]) :
    access.signal ?? signal ?? new AbortController().signal
  const request = { projects: [project], staleMs }
  const answer = view === 'hosts' ? await readFleetContacts(request, actor, host, waiting) :
    await readFleet(request, actor, host, waiting)
  if (typeof answer === 'string') return answer
  if (!answer.contacts) return 'unavailable'
  const gaps = answer.contacts.filter(c => !c.fresh || !c.complete).map(c => c.gateway)
  const hosts = answer.contacts.filter(c => (!q.host || q.host === c.gateway) &&
    (view !== 'hosts' || !q.state || q.state === c.state)).map(contact)
  const partial = gaps.length > 0 || answer.refused.length > 0 || ('partial' in answer && answer.partial)
  const rows = 'rows' in answer ? answer.rows.map(row => select(row, q)).filter(row => row !== undefined) : []
  const known: { projectEmpty?: boolean } = {}
  if ('rows' in answer) {
    if (answer.empty.includes(project)) {
      if (answer.rows.length || gaps.length) return 'unavailable'
      known.projectEmpty = true
    } else if (answer.rows.length) known.projectEmpty = false
  }
  return { view, project, asOfMs: answer.asOfMs, partial, gaps, hosts, rows, ...known }
}

type Result = Exclude<Awaited<ReturnType<typeof read>>, string>
type Reply = { ok: true, value: Result } | { ok: false, code: 'invalid-scope' | 'denied' | 'unavailable' }

function valid(result: Result) {
  if (!['hosts', 'agents', 'work'].includes(result.view) || (result.view === 'hosts' && result.rows.length)) return false
  if (result.projectEmpty !== undefined && result.view === 'hosts') return false
  if (result.projectEmpty && (result.rows.length || result.gaps.length)) return false
  const gaps = new Set(result.gaps)
  if (gaps.size && !result.partial) return false
  for (const h of result.hosts) {
    if (!hostStates.includes(h.state) || !text(h.gateway)) return false
    if (h.state === 'missing') {
      if (!gaps.has(h.gateway) || h.fresh || 'ageMs' in h || 'complete' in h || 'observedMs' in h) return false
    } else {
      if (!('complete' in h) || !('observedMs' in h) || gaps.has(h.gateway) !== (!h.fresh || !h.complete)) return false
      if (h.fresh && (h.state !== 'connected' || !('ageMs' in h))) return false
    }
  }
  return result.rows.every(row => workStates.includes(row.activity.kind) &&
    (row.activity.kind !== 'waiting' || (text(row.activity.reason) && text(row.activity.next))) &&
    row.claims.every(claim => claim.reportsRelease !== ('owner' in claim)))
}

/** @internal Project the authorized owner's observations. The caller never supplies its own evidence. */
export function operations(authorize: Authorize, inputShape: Check, resultShape: Check) {
  function parseIn(input: unknown) {
    const q = query(input, inputShape)
    if (!q) throw TypeError('Invalid fleet filter')
    return q
  }
  function parseOut(value: unknown): Reply {
    if (value && typeof value === 'object' && Object.keys(value).length === 2 && Object.hasOwn(value, 'ok')) {
      const reply = value as Reply
      if (reply.ok === false && Object.hasOwn(value, 'code') && ['invalid-scope', 'denied', 'unavailable'].includes(reply.code)) {
        return { ok: false, code: reply.code }
      }
      if (reply.ok === true && Object.hasOwn(value, 'value') && resultShape(reply.value) && valid(reply.value)) {
        return { ok: true, value: reply.value }
      }
    }
    throw TypeError('Invalid fleet reply')
  }

  async function invoke(input: unknown, scope: Scope, signal?: AbortSignal): Promise<Reply> {
    const q = query(input, inputShape)
    if (!q) return { ok: false, code: 'invalid-scope' }
    const denied = { ok: false, code: 'denied' } as const
    const { project, actor, grant } = scope
    if (!text(project) || !text(actor) || !grant || (!text(grant) && typeof grant !== 'object')) return denied
    if (q.project && q.project !== project) return denied
    const matches = (v: FleetReader | undefined) => v && project === v.project && actor === v.actor && grant === v.grant
    try {
      const viewer = authorize({ project, actor, grant })
      if (!viewer || !matches(viewer)) return denied
      const { host, staleMs } = viewer
      const result = await read(q, viewer, signal)
      const after = authorize({ project, actor, grant })
      if (!after || !matches(after) || after.host !== host || after.staleMs !== staleMs ||
        project !== scope.project || actor !== scope.actor || grant !== scope.grant) return denied
      return typeof result === 'string' ? { ok: false, code: result } : { ok: true, value: result }
    } catch { return { ok: false, code: 'unavailable' } }
  }
  return { parseIn, parseOut, invoke }
}
