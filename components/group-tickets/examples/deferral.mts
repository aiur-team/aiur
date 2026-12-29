// Hold work until release 5, miss its event, and find the release at the next catch-up. Run it as in DEFERRAL.md.
// Real: the rules, two SQLite files and the event journal. Simulated: the ticket, its rank and grant, the releases and the clock.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { isDeepStrictEqual } from 'node:util'
import { deserialize, serialize } from 'node:v8'
import { appendFact } from '../../event-journal/retained.ts'
import { publish, subscribe, type Fact, type Stream } from '../../event-journal/topics.ts'
import { decide, type DeferralEnd } from '../src/decide.ts'
import { checkDeferrals, currentProposal, deferTicket, type DeferralAuthority, type DeferralJournal, type Restore } from '../src/deferral.ts'

const planner = { scope: 'team/game', ref: 'T1', generation: '1', actor: 'planner' }
const release5 = { kind: 'release', target: 'prod', release: '5' } as const
const minute = 60_000

const ticket: DeferralJournal = {
  scope: 'team/game', ref: 'T1', generation: '1', revision: 'r1', atMs: 0,
  evidence: { complete: true, closed: false, confirmedLaunch: false, attempt: 'none', owner: 'free', ready: true, automatic: true,
    granted: true, competingOffer: false, labels: [], children: [], prs: [], proof: null,
    steps: [{ id: 'build', prerequisiteCoverage: 'complete', prerequisites: [] }] },
  deferrals: [], deferralReceipts: new Map(), priority: { rank: 3, decision: 'plan-1' },
}

/** One connection to the ticket record. Everything that a later connection needs is in the file. */
function openTickets(file: string, clock: { ms: number }) {
  const db = new DatabaseSync(file)
  db.exec('CREATE TABLE IF NOT EXISTS ticket (id INTEGER PRIMARY KEY, saved BLOB NOT NULL, revision INTEGER NOT NULL) STRICT')
  db.prepare('INSERT OR IGNORE INTO ticket VALUES (1, ?, 1)').run(serialize(ticket))
  function change<T>(edit: (current: DeferralJournal, next: string) => T): T {
    db.exec('BEGIN IMMEDIATE')
    try {
      const row = db.prepare('UPDATE ticket SET revision = revision + 1 RETURNING saved, revision').get()!
      const current: DeferralJournal = { ...deserialize(row.saved as Uint8Array), atMs: clock.ms }
      const answer = edit(current, 'r' + row.revision)
      db.prepare('UPDATE ticket SET saved = ?').run(serialize(current))
      db.exec('COMMIT')
      return answer
    } finally { if (db.isTransaction) db.exec('ROLLBACK') }
  }
  // A real host authenticates the caller here and reads the current grant and rank with the ticket.
  const authority: DeferralAuthority = { transact: (_, apply) =>
    change((current, next) => apply(current, { ...planner, actions: ['defer', 'end'], expiresAtMs: 1e12 }, next)) }
  return { change, authority, close: () => db.close() }
}

/** The release owner. It records what went live, and publishes only a reference to it. */
function openReleases(file: string) {
  const db = new DatabaseSync(file)
  db.exec('CREATE TABLE IF NOT EXISTS live (target TEXT, release TEXT, receipt TEXT NOT NULL, PRIMARY KEY (target, release)) STRICT')
  const stream: Stream = { bindings: new Set(), append: fact => appendFact(fact, db, 100) }
  const fact = (target: string, release: string): Fact => ({ project: 'game', origin: 'releases', topic: 'live',
    eventId: target + '/' + release, digest: release, ref: target })
  return {
    goLive(target: string, release: string) {
      db.prepare('INSERT OR IGNORE INTO live VALUES (?, ?, ?)').run(target, release, 'deploy of ' + release + ' to ' + target)
      return publish(stream, { ...fact(target, release), retain: true })
    },
    listen: (heard: () => void) => subscribe(stream, { project: 'game', origin: 'releases', topic: 'live' }, () => { heard() }),
    // It answers only for the exact release and target, also when a newer release has followed.
    async observe(end: DeferralEnd) {
      if (end.kind !== 'release') throw Error('no owner for ' + end.kind)
      const row = db.prepare('SELECT receipt FROM live WHERE target = ? AND release = ?').get(end.target, end.release)
      return row ? { end, receipt: String(row.receipt) } : null
    },
    close: () => db.close(),
  }
}

/**
 * Simulated: how a queue applies a proposal. Call it under the lock that covers the rank and the ticket record. The request can
 * be old, so the current proposal decides: no open hold, the same decision, the newest version, and not applied before.
 */
export function applyRestore(current: DeferralJournal, target: Pick<DeferralJournal, 'scope' | 'ref' | 'generation'>, restore?: Restore) {
  const { scope, ref, generation } = current
  const same = target.scope === scope && target.ref === ref && target.generation === generation
  if (!restore || !same || !isDeepStrictEqual(currentProposal(current), restore)) return 'nothing to apply'
  const { version, rank, decision } = restore
  current.priority = { rank, decision, applied: { scope, ref, generation, version, decision } }
  return 'applied ' + version
}

/** Run the whole story in this process, with two files in `dir`. */
export async function story(dir: string, print: (step: string, result: unknown) => void) {
  const clock = { ms: 0 }, file = join(dir, 'tickets.db'), releases = openReleases(join(dir, 'releases.db'))
  let tickets = openTickets(file, clock)
  const check = () => checkDeferrals(planner, releases, tickets.authority)
  const next = () => tickets.change(current => { const { action, reason } = decide(current); return { action, reason, rank: current.priority.rank } })

  const request = { ...planner, key: 'hold-1', revision: 'r1', reason: 'needs release 5', reviewAtMs: 7 * 24 * 60 * minute, end: release5 }
  print('hold until release 5', deferTicket(request, tickets.authority))
  tickets.change(({ priority }) => { priority.rank = 40 })
  print('the queue moved it down', next())

  // While someone listens, an event starts a check at once. This one is about another target.
  let heard: ReturnType<typeof check> | undefined
  const stop = releases.listen(() => { heard = check() })
  releases.goLive('staging', '5')
  print('release 5 on staging', await heard)
  stop()
  tickets.close()

  releases.goLive('prod', '5')
  print('release 5 on prod, nobody listens', 'event missed')
  clock.ms = 5 * minute
  tickets = openTickets(file, clock)
  const found = await check()
  print('the ticket store opens again and checks after five minutes', found)
  const queue = () => tickets.change(current => applyRestore(current, planner, 'restore' in found ? found.restore : undefined))
  print('the queue gets the proposal', queue())
  print('the ticket can go on, and nothing was started', next())
  tickets.change(({ priority }) => { priority.rank = 7 })
  print('the queue moved it by itself, then gets the old proposal again', queue())
  print('the same check again', await check())
  print('the later rank stays', next())
  tickets.close()
  releases.close()
}

if (import.meta.main) {
  const dir = mkdtempSync(join(tmpdir(), 'deferral-'))
  try { await story(dir, (step, result) => { console.log(step + ' →', JSON.stringify(result)) }) } finally { rmSync(dir, { recursive: true, force: true }) }
}
