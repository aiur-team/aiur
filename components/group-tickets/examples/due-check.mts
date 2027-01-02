// Read the saved check time of every ticket once, check the due ones and ask the queue to return them. Run it as in DEFERRAL.md.
// Real: Ticket Handling, Build Queue and one SQLite file for both. Simulated: the grants and who records a release.
import { existsSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { deserialize, serialize } from 'node:v8'
import { restoreRank, type RestoreWriter } from '../../group-queue/src/restore.ts'
import { checkDeferrals, currentProposal, type DeferralAuthority, type DeferralJournal, type DeferralSources } from '../src/deferral.ts'

type Transaction = Parameters<Parameters<RestoreWriter['transact']>[1]>[0]
type Head = NonNullable<ReturnType<Transaction['read']>>
type Receipt = NonNullable<ReturnType<Transaction['receipt']>>
/** The queue owns the rank, so the saved ticket has none. */
type Saved = Omit<DeferralJournal, 'atMs' | 'priority'> & { priority: Omit<DeferralJournal['priority'], 'rank'> }
type State = { tickets: Map<string, { saved: Saved, dueMs?: number }>, queue: Head, receipts: Map<string, Receipt>, step: number }

const actor = 'due-check', catchUpMs = 300_000

/**
 * One connection to the file with the tickets, the queue and all receipts. `first` fills a new file only. The maps are saved
 * as they are, because the key of a hold receipt can differ from `intent.key`.
 * Every step rewrites the whole state, which suits an example. A larger store gives each ticket its own row.
 */
export function openHost(file: string, nowMs: () => number, first?: Omit<State, 'step'>) {
  const db = new DatabaseSync(file, { timeout: 5000 })
  db.exec('CREATE TABLE IF NOT EXISTS host (id INTEGER PRIMARY KEY CHECK (id = 1), state BLOB NOT NULL) STRICT')
  if (first) db.prepare('INSERT OR IGNORE INTO host VALUES (1, ?)').run(serialize({ ...first, step: 0 }))
  function read(): State {
    const row = db.prepare('SELECT state FROM host').get()
    if (!row) throw Error('no saved tickets in ' + file)
    const state: State = deserialize(row.state as Uint8Array)
    state.step++
    return state
  }
  function change<T>(edit: (state: State) => T): T {
    db.exec('BEGIN IMMEDIATE')
    try {
      const state = read()
      const answer = edit(state)
      db.prepare('UPDATE host SET state = ?').run(serialize(state))
      db.exec('COMMIT')
      return answer
    } finally { if (db.isTransaction) db.exec('ROLLBACK') }
  }
  const journal = ({ queue }: State, { priority, ...saved }: Saved): DeferralJournal =>
    ({ ...saved, atMs: nowMs(), priority: { ...priority, rank: queue.order.indexOf(saved.ref) } })

  const authority = (step: typeof change): DeferralAuthority => ({ transact: (target, apply) => step(state => {
    const row = state.tickets.get(target.ref)
    if (!row) throw Error('unknown ticket')
    const current = journal(state, row.saved), known = new Set(current.deferrals.map(({ version }) => version))
    const answer = apply(current, { ...target, actions: ['defer', 'end'], expiresAtMs: Number.MAX_SAFE_INTEGER }, 'step-' + state.step)
    const { atMs, priority: { rank: _, ...priority }, ...saved } = current
    row.saved = { ...saved, priority }
    // The next check is saved with the answer, and the first check with the hold. A later step could overwrite a newer hold.
    const checked = answer as { status?: string, nextCheckAtMs?: number }
    if (checked.status === 'checked') row.dueMs = checked.nextCheckAtMs
    for (const { version, end } of current.deferrals) if (!known.has(version)) {
      row.dueMs = Math.min(row.dueMs ?? Infinity, atMs + catchUpMs, end.kind === 'date' ? Math.max(atMs, end.atMs) : Infinity)
    }
    return answer
  }) })

  const queue: RestoreWriter = { transact: (_, apply) => change(state => {
    function note(id: string, receipt: Receipt) {
      state.receipts.set(id, receipt)
      if (receipt.restored?.outcome !== 'applied') return
      const { scope, ref, generation, version, decision } = receipt.restored, { saved } = state.tickets.get(ref)!
      saved.priority = { ...saved.priority, applied: { scope, ref, generation, version, decision } }
    }
    return apply({
      actor, nextRevision: 'step-' + state.step, allowed: name => name === state.queue.queue,
      read: () => state.queue, receipt: id => state.receipts.get(id), note,
      save(id, next, receipt) { state.queue = { ...state.queue, ...next }; note(id, receipt) },
      ticket(work, version) {
        const row = state.tickets.get(work)
        if (!row) return
        const current = journal(state, row.saved), { scope, ref, generation, priority: { decision } } = current
        const ended = [...current.deferralReceipts.values()].find(receipt => receipt.version === version)?.ended?.restore
        return { scope, ref, generation, decision, ended, proposal: currentProposal(current), batch: 'single' }
      },
    })
  }) }
  // A preview gets its answer from a copy and saves nothing. Started work leaves the queue, and any rank will do here.
  const preview = authority(edit => {
    const state = read()
    state.queue.order = [...state.tickets.keys()]
    return edit(state)
  })
  return { nowMs, read, change, tickets: authority(change), preview, queue, close: () => db.close() }
}

/**
 * Look at every ticket once. A due one gets one check and at most one request to the queue. Nothing starts work, and nothing here
 * runs the next pass. A waiting ticket without a saved time is reported and left alone, because nobody can know when it was due.
 * A closed ticket waits for nothing.
 */
export async function checkDue(host: ReturnType<typeof openHost>, sources: DeferralSources) {
  const { tickets, queue: { queue } } = host.read(), nowMs = host.nowMs(), lines = []
  for (const [ref, { saved, dueMs }] of tickets) {
    if (saved.evidence.closed === true) continue
    const { scope, generation } = saved, ticket = { scope, ref, generation }
    if (dueMs === undefined) {
      // Ask Ticket Handling whether a check is still needed. Without an answer, any hold in the history counts.
      const seen = await checkDeferrals({ ...ticket, actor }, { observe: async () => null, catchUpMs }, host.preview)
      if (seen.status === 'checked' ? seen.ended.length || seen.nextCheckAtMs !== undefined : saved.deferrals.length || saved.deferralReceipts.size) {
        lines.push({ ref, status: 'missing time' as const })
      }
    // No check is ever planned further ahead than this, so such a time comes from a clock that went back.
    } else if (dueMs > nowMs && dueMs <= nowMs + catchUpMs) lines.push({ ref, status: 'later' as const, dueMs })
    else {
      const result = await checkDeferrals({ ...ticket, actor }, { ...sources, catchUpMs }, host.tickets)
      if (!('restore' in result) || !result.restore) { lines.push({ ref, ...result }); continue }
      const answer = restoreRank({ queue, actor, work: ref, ticket, restore: result.restore }, host.queue)
      lines.push({ ref, ...result, queue: typeof answer === 'string' ? answer : answer.restored!.outcome })
    }
  }
  return lines
}

/** The release owner. It answers for the exact release and target, also when a newer release has followed. */
export function openReleases(file: string) {
  const db = new DatabaseSync(file, { timeout: 5000 })
  db.exec('CREATE TABLE IF NOT EXISTS live (target TEXT, release TEXT, PRIMARY KEY (target, release)) STRICT')
  return {
    goLive(target: string, release: string) { db.prepare('INSERT OR IGNORE INTO live VALUES (?, ?)').run(target, release) },
    async observe(end: Parameters<DeferralSources['observe']>[0]) {
      if (end.kind !== 'release') throw Error('no owner for ' + end.kind)
      const { target, release } = end
      return db.prepare('SELECT 1 FROM live WHERE target = ? AND release = ?').get(target, release) ? { end, receipt: `deploy ${release} to ${target}` } : null
    },
    close: () => db.close(),
  }
}

if (import.meta.main) {
  const [file, releaseFile] = process.argv.slice(2)
  if (!file || !releaseFile) throw Error('Usage: node due-check.mts TICKETS.db RELEASES.db')
  // SQLite would create a mistyped file, and an empty release file reads as "not yet".
  for (const path of [file, releaseFile]) if (!existsSync(path)) throw Error('no such file: ' + path)
  const host = openHost(file, Date.now), releases = openReleases(releaseFile)
  try { for (const line of await checkDue(host, releases)) console.log(JSON.stringify(line)) } finally { host.close(); releases.close() }
}
