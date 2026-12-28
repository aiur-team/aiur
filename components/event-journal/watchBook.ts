import { randomUUID } from 'node:crypto'

import type { Claim, Position, Target, WatchHost, WatchReport } from './watches.ts'

type Reason = Pick<WatchReport['required'][number], 'reason' | 'via'>
type Entry = Target & { id: string, revision: number, required: Reason[], optional: boolean, cursor: Position | null }
type Receipt = { id: string, revision: number }
/** @internal */
export type Edit = { key: string, command: string, target: Target, receipt: Receipt }
/** @internal */
export type Book = {
  scope: Claim, version: number, stamp: string, complete: boolean, entries: Entry[]
}

/** @internal */
export const named = (s: unknown): s is string => typeof s === 'string' && !!s.trim() && s.isWellFormed() && !s.includes('\0')
/** @internal */
export const count = (n: number) => Number.isSafeInteger(n) && n > 0
const key = (t: Target) => JSON.stringify([t.source,t.topic,t.ref])
const valid = (t: Target) => named(t?.source) && named(t.topic) && named(t.ref)
const reason = (t: Reason) => named(t?.via) && ['ticket','pull','upstream'].includes(t.reason)

/** @internal */
export function claim(input: Claim): Claim {
  const { project, ticket, opening, consumer, claim, attempt, audience } = input
  if (![project,ticket,opening,consumer,attempt,audience].every(named) || !count(claim)) throw TypeError('Invalid claim')
  return Object.freeze({ project,ticket,opening,consumer,claim,attempt,audience })
}

/** @internal */
export function target({source,topic,ref}: Target): Target {
  return Object.freeze({source,topic,ref})
}

/** @internal */
export function position(p: Position | null) {
  if (p === null) return null
  if (!named(p?.streamGeneration) || !Number.isSafeInteger(p.sequence) || p.sequence < 0) throw TypeError('Invalid position')
  return Object.freeze({streamGeneration:p.streamGeneration,sequence:p.sequence})
}

/** @internal */
export function same(a: Claim, b: Claim) {
  return a.project===b.project && a.ticket===b.ticket && a.consumer===b.consumer && a.opening===b.opening &&
    a.audience===b.audience && a.claim===b.claim && a.attempt===b.attempt
}

/** @internal A damaged binding cannot act as an empty assignment or a fresh key. */
export function decode(raw: string): Book {
  const b = JSON.parse(raw) as Book
  b.scope = claim(b.scope)
  if (!count(b.version) || !named(b.stamp) || typeof b.complete !== 'boolean' ||
    !Array.isArray(b.entries) ||
    new Set(b.entries.map(key)).size !== b.entries.length ||
    new Set(b.entries.map(e=>e.id)).size !== b.entries.length ||
    b.entries.some(e=>!valid(e) || !named(e.id) || !count(e.revision) || typeof e.optional !== 'boolean' ||
      !Array.isArray(e.required) || !e.required.every(reason) || (!e.optional && !e.required.length))) throw Error('Invalid binding')
  for (const e of b.entries) position(e.cursor)
  return b
}

/** @internal */
export function savedEdit(key: string, raw: string): Edit {
  const e = JSON.parse(raw) as Edit
  if (e.key!==key || !named(e.command) || !valid(e.target) || !named(e.receipt.id) || !count(e.receipt.revision))
    throw Error('Invalid receipt')
  return { key,command:e.command,target:target(e.target),receipt:{id:e.receipt.id,revision:e.receipt.revision} }
}

function fresh(t: Target, cursor: Position | null, required: Reason[] = []): Entry {
  return { ...t, id:randomUUID(), revision:1, required, optional:false, cursor:position(cursor) }
}

function sources(report: WatchReport) {
  if (!count(report?.version) || typeof report.complete !== 'boolean' || !Array.isArray(report.required)) return
  const rows = new Map<string, { address: Target, reasons: Map<string,Reason> }>()
  for (const input of report.required) {
    if (!valid(input) || !reason(input)) return
    const id = key(input)
    const row = rows.get(id) ?? { address:target(input), reasons:new Map<string,Reason>() }
    row.reasons.set(JSON.stringify([input.reason,input.via]),{ reason:input.reason,via:input.via })
    rows.set(id,row)
  }
  return rows
}

const ordered = <T>(values: Map<string,T>) => [...values.keys()].sort().map(k=>values.get(k)!)

/** @internal Preserve a position only for a continuing, still authorized stream. */
export function reconcile(previous: Book | undefined, scope: Claim, report: WatchReport, host: WatchHost) {
  const rows = sources(report)
  if (!rows) return 'invalid'
  const stamp = JSON.stringify([report.complete,ordered(rows).map(r=>[r.address,ordered(r.reasons)])])
  const current = previous && same(previous.scope,scope) ? previous : undefined
  if (previous && !current && previous.scope.claim >= scope.claim) return 'stale'
  if (current && report.version < current.version) return 'stale'
  if (current?.version === report.version && current.stamp !== stamp) return 'conflict'

  const continuous = previous?.scope.opening === scope.opening && previous.scope.audience === scope.audience
  const prior = new Map((continuous ? previous.entries : []).map(e=>[key(e),e]))
  for (const entry of current?.entries ?? []) {
    const id = key(entry)
    const row = rows.get(id) ?? { address:target(entry), reasons:new Map<string,Reason>() }
    if (!report.complete) {
      for (const r of entry.required) row.reasons.set(JSON.stringify([r.reason,r.via]),r)
    }
    if (entry.optional || row.reasons.size) rows.set(id,row)
  }

  const entries: Entry[] = []
  let complete = report.complete
  for (const { address,reasons } of ordered(rows)) {
    if (host.allowed(scope,address,'read') !== true) {
      complete = false
      continue
    }
    const old = prior.get(key(address))
    const required = ordered(reasons)
    if (old && current) {
      const revision = JSON.stringify(required) === JSON.stringify(old.required) ? old.revision : old.revision+1
      entries.push({ ...old, required, revision })
    } else {
      entries.push(fresh(address, old ? old.cursor : host.initial(scope,address), required))
    }
  }
  complete &&= entries.some(e=>e.required.some(r=>r.reason==='ticket' && r.via===scope.ticket))
  return { scope,version:report.version,stamp,entries,complete }
}

/** @internal */
export type Change = { add: Target } | { remove: string, revision: number }

/** @internal Update one optional reason. Preserve the original receipt even after a later edit. */
export function change(book: Book, action: Change, request: string, host: WatchHost, replay?: Edit) {
  if (!named(request)) return 'invalid'
  const adding = 'add' in action
  if (adding ? !valid(action.add) : !named(action.remove) || !count(action.revision)) return 'invalid'
  const command = JSON.stringify(adding ? ['add',key(action.add)] : ['remove',action.remove,action.revision])
  if (replay && replay.command !== command) return 'conflict'
  let entry = book.entries.find(e=>adding ? key(e)===key(action.add) : e.id===action.remove)
  const address = replay?.target ?? (adding ? target(action.add) : entry && target(entry))
  if (!address) return 'stale'
  if (host.allowed(book.scope,address,'read') !== true ||
    host.allowed(book.scope,address,adding?'add':'remove') !== true) return 'denied'
  if (replay) return replay
  if (adding) {
    if (!entry) {
      entry = fresh(address,host.initial(book.scope,address))
      book.entries.push(entry)
    } else if (!entry.optional) entry.revision++
    entry.optional = true
  } else {
    if (!entry || action.revision !== entry.revision) return 'stale'
    if (!entry.optional) return 'required'
    entry.optional = false
    entry.revision++
    if (!entry.required.length) book.entries.splice(book.entries.indexOf(entry),1)
  }
  return { key:request,command,target:address,receipt:{id:entry.id,revision:entry.revision} }
}
