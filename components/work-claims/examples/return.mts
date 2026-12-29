import { readFileSync } from 'node:fs'
import { isDeepStrictEqual as same } from 'node:util'
import { activity } from '../../group-delivery/examples/activity.mts'
import { recordOperations, type Permit } from '../../group-telemetry/examples/invocations.mts'
import { validTime } from '../src/lease-store.ts'
import { openDesk, type Location } from './desk.mts'
import { reportDigest } from './handoff.mts'
import { compareReturn, type Lead } from './lead.mts'
import { gh, type Read } from './observed.mts'

type Source = {
  location: Location, lead: Lead, review: unknown, read: Read
  log: ReturnType<typeof recordOperations>, via: 'library' | 'cli', trigger: 'agent' | 'human' | 'retry'
}

// The lead supplies one independent result from the trusted review command.
function ordinary({ pr, v1, head }: Lead, review: unknown) {
  if (!Array.isArray(review) || review.length !== 1) return false
  const [row] = review
  return row?.number === pr && row.head === head && row.base === v1 && row.target === 'v1' &&
    row.scrutiny === 'ordinary' && row.filesComplete === true && row.origin === 'internal' &&
    row.internalAuthor === true && row.donate === false && row.autoMerge === 'off' &&
    row.automaticApproval === false && row.automaticMerge === false &&
    Array.isArray(row.sensitive) && row.sensitive.length === 0
}

const key = 'work-claims.compareReturn'
const maxBytes = 16 * 1024 * 1024

// Only this adapter knows that the desk and comparison share one clock.
function observeDesk(location: Location, lead: Lead, review: unknown, clock: () => number) {
  const { expiresAtMs } = lead.assignment
  let sampledAt = 0, remainingMs: number | null = null
  function sample() {
    const now = clock()
    if (!validTime(now) || now < sampledAt) throw Error('unreliable clock')
    sampledAt = now
    return now
  }
  const desk = openDesk(location, sample)
  function lookup(op: string) {
    remainingMs = null
    if (!ordinary(lead, review)) return
    const row = desk.lookup(op)
    if (row && same(row.assignment, lead.assignment)) {
      if (row.live && row.status === 'acknowledged') remainingMs = expiresAtMs - sampledAt
      else if (sampledAt >= expiresAtMs) remainingMs = 0
    }
    return row
  }
  // compareReturn samples once at the start and again after each live lookup, before a GET or a match.
  function checkTime() {
    const live = remainingMs !== null
    remainingMs = null
    const now = sample()
    if (live) {
      remainingMs = Math.max(0, expiresAtMs - now)
      if (!remainingMs) throw Error('assignment expired')
    }
    return now
  }
  return { lookup, checkTime, remaining: () => remainingMs }
}

/**
 * Compare a single private worker line. The caller authenticates the sender as lead.holder
 * and supplies the original delivery, independent pins and a fresh ordinary review.
 * @returns A private reading at the last shared clock sample. Only desk clock samples and call observations are recorded.
 */
export async function readReturn({ location, lead, review, read, log, via, trigger }: Source, line: string, clock = Date.now) {
  let work: string | null = null
  const hold = (reason: string) => ({ kind: 'hold', reason, work, remainingMs: null, digestMatch: null } as const)
  try {
    const { assignment } = lead
    if (!assignment || assignment.holder !== lead.holder || typeof assignment.workKey !== 'string')
      return hold('different holder or assignment')
    work = assignment.workKey
    if (!ordinary(lead, review)) return hold('missing or different ordinary review')
    if (typeof line !== 'string' || Buffer.byteLength(line) > maxBytes) return hold('expected one bounded worker line')
    const returned = JSON.parse(line)
    // Accept exactly one printed line. Duplicate fields must not silently replace earlier values.
    if (line.replace(/\r?\n$/, '') !== JSON.stringify(returned)) return hold('expected the original worker line')
    const desk = observeDesk(location, lead, review, clock)
    const result = await log.call({ key, via, trigger },
      () => compareReturn(lead, returned, desk, read, desk.checkTime), r => r.kind === 'match' ? 'passed' : 'held')
    const remainingMs = desk.remaining()
    if (result.kind === 'hold') {
      const digestMatch = returned?.report && typeof returned.digest === 'string' ? reportDigest(returned.report) === returned.digest : null
      return { ...result, work, remainingMs, digestMatch }
    }
    if (!remainingMs || !ordinary(lead, review)) return hold('assignment or ordinary review changed')
    return { kind: 'match', work, head: result.head, remainingMs, digestMatch: true, helpersReported: result.helpersReported } as const
  } catch { return hold('unavailable desk, review or worker line') }
}

async function input() {
  const parts: Buffer[] = []
  let size = 0
  for await (const chunk of process.stdin) {
    size += chunk.length
    if (size > maxBytes) throw Error('oversized input')
    parts.push(chunk)
  }
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(Buffer.concat(parts))
}

async function command([desk, delivery, triage, holder, pr, author, branch, v1, head, ...extra]: string[]) {
  if (!head || !holder || !/^[1-9]\d*$/.test(pr) || !/^[1-9]\d*$/.test(author) || extra.length)
    return { kind: 'hold', reason: 'use LOCATION.json ASSIGNMENT.json REVIEW.json HOLDER PR AUTHOR BRANCH V1 HEAD' }
  try {
    const json = (file: string) => JSON.parse(readFileSync(file, 'utf8'))
    const location = json(desk), assignment = json(delivery), review = json(triage)
    const lead = { assignment, holder, pr: Number(pr), author: Number(author), branch, v1, head }
    const context = { project: assignment.repoId, run: assignment.op, attempt: head, mode: 'live' } as const
    const permit: Permit = scope => same(scope, context)
    const log = recordOperations(context, permit)
    const result = await readReturn({ location, lead, review, read: gh, log, via: 'cli', trigger: 'agent' }, await input())
    const batch = log.snapshot()
    const view = batch && activity({ context, batches: [batch], expected: [key], coverage: 'partial' }, permit)
    const observed = view && { comparisons: view.counts?.called ?? null, manual: view.counts?.manual ?? null,
      unknown: view.unseen, coverage: view.coverage }
    return { ...result, observed: observed ?? null }
  } catch { return { kind: 'hold', reason: 'unreadable private input' } }
}

if (import.meta.main) {
  const result = await command(process.argv.slice(2))
  console.log(JSON.stringify(result))
  if (result.kind !== 'match') process.exitCode = 2
}
