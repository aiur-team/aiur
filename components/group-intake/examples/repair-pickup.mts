// One local host that reserves a filed repair. Intake, Tickets, the tracker and Work Claims decide on one SQLite row in one transaction.
// The other owners are simulated by `update`. It starts no worker, files no ticket and changes no rank.
import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { deserialize, serialize } from 'node:v8'
import { isDeepStrictEqual as same } from 'node:util'
import type { PromiseSet } from '../../group-tickets/src/acceptance.ts'
import { repair, type CurrentChecks, type Repair, type RepairHistory } from '../../group-tickets/src/repair.ts'
import type { IntakeState } from '../../group-tracker/src/submission.ts'
import { claim, type RepositoryState } from '../../work-claims/src/claim.ts'
import type { Ledger } from '../src/outcomes.ts'
import { checkPickup, type Pickup, type PickupFacts } from '../src/pickup.ts'

/** The step of one report, the promised step that broke again, and what the worker will change. */
type Wish = Pick<Pickup, 'ref' | 'version' | 'workKey'> & { original: string, scopes: readonly string[] }
/** One attempt to reserve. Save it before the first try and send exactly this again after a lost reply. With any other field it is another attempt. */
export type RepairPickup = Pickup & Wish & { repair: string, op: string, expectedGeneration: string }

/** The records of one project. `complete` is false while its owner could not read all of them. */
export type Records = Pick<IntakeState<RepositoryState>, 'tickets' | 'keys' | 'claims'> & {
  ledger: Ledger, complete: { ledger: boolean, tracker: boolean }
  /** Each promised step under its name. `checks` is null if the last read of its checks failed. No check yet is an empty list. */
  repairs: Map<string, { history: RepairHistory, links: PromiseSet, checks: CurrentChecks | null }>
}

/** The present right of this worker, or null if nobody can say. It is read twice, because its owner does not share the lock. */
type Right = Pick<PickupFacts, 'access' | 'grant'>
type Login = { actor: string, right(): Right | null, clock(): number }

type Why = Exclude<ReturnType<typeof checkPickup>, 'ready'> | Exclude<Repair['state'], 'open'> | 'other ticket' | 'other repair' | 'not filed'
export type Planned = { kind: 'planned', wanted: RepairPickup } | { kind: 'refused', why: Why }
type Lease = { generation: string, expiresAtMs: number }
export type Reserved =
  | { kind: 'leased', lease: Lease }
  /**
   * This worker still holds the lease of this attempt. Go on only if `work` is ready. For `unavailable` or `unknown` pause and send the attempt again.
   * Any other reason means stop and hand it back.
   */
  | { kind: 'recovered', lease: Lease, work: 'ready' | Why }
  /** `ended`: the attempt had a lease, and that one is over. `taken`: another lease is in the way. Both need a new plan. */
  | { kind: 'ended' | 'taken' }
  /** Nothing was written. `unavailable`: send the same attempt again later. `bad attempt`: another worker made it, or its expected generation is no number. */
  | { kind: 'refused', why: Why | 'bad attempt' }

const ttlMs = 60 * 60_000
const refused = (why: Why | 'bad attempt') => ({ kind: 'refused', why }) as const

/** Open the records of one project for one authenticated worker. */
export function openRepairs(file: string, project: string, { actor, right, clock }: Login) {
  const database = new DatabaseSync(file, { timeout: 5000 })
  database.exec('CREATE TABLE IF NOT EXISTS project (id TEXT PRIMARY KEY, saved BLOB NOT NULL)')
  const keyed = (key: string) => JSON.stringify([project, key])

  /** One lock for every read, the decision and its save. Only `true` from `step` commits. */
  function locked(step: (saved: Records | undefined, save: (next: Records) => void) => boolean) {
    database.exec('BEGIN IMMEDIATE')
    try {
      const row = database.prepare('SELECT saved FROM project WHERE id = ?').get(project)
      const keep = step(row && deserialize(row.saved as Uint8Array), next => {
        database.prepare('INSERT INTO project VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET saved = excluded.saved').run(project, serialize(next))
      })
      database.exec(keep ? 'COMMIT' : 'ROLLBACK')
    } catch (error) {
      if (database.isTransaction) database.exec('ROLLBACK')
      throw error
    }
  }

  function find({ keys, tickets }: Records, workKey: string) {
    const ticket = keys.get(keyed(workKey)) ?? '', row = tickets.get(ticket)
    return row && { ...row, ticket }
  }
  /** Copy the two facts at each read. The host could change its own object, and another field is no change of the right. */
  const read = (): Right | null => { const now = right(); return now && { access: now.access, grant: now.grant } }
  const decide = ({ history, links }: NonNullable<ReturnType<Records['repairs']['get']>>, checks: CurrentChecks) => repair(history, links, checks)

  /** Is this still the filed repair of a promise that is still broken, on the one open ticket of the report? */
  function check(saved: Records | undefined, wanted: RepairPickup, now: Right | null): 'ready' | Why {
    if (!saved || !now || now.access === 'unknown') return 'unavailable'
    const { ledger, complete } = saved, row = find(saved, wanted.workKey), link = row ? { ...row, project, workKey: wanted.workKey, complete: complete.tracker } : null
    const pickup = checkPickup(wanted, { ...now, project, actor, ledger, complete: complete.ledger, link })
    // With complete records only a missing link is left.
    if (pickup === 'unavailable' && complete.ledger && complete.tracker) return 'not filed'
    if (pickup !== 'ready') return pickup
    if (!wanted.scopes?.length || !wanted.scopes.every(Boolean)) return 'invalid'
    const promise = saved.repairs.get(wanted.original)
    if (!promise) return 'not filed'
    if (!promise.checks) return 'unavailable'
    const answer = decide(promise, promise.checks)
    if (answer.state !== 'open') return answer.state
    // After a proof and a new failure the promise is open again, but this ticket belongs to the finished repair.
    if (answer.key !== wanted.repair) return 'other repair'
    const filed = saved.keys.get(keyed(wanted.repair))
    if (answer.start || filed === undefined) return 'not filed'
    return filed === wanted.ticket ? 'ready' : 'other ticket'
  }

  return {
    /** The writes of the other owners in this example. */
    update(change: (saved: Records) => Records | void, empty?: Records) {
      locked((saved, save) => {
        const next = saved ?? empty
        if (!next) throw new Error('no records')
        save(change(next) ?? next)
        return true
      })
    },

    /** Read what one attempt must name. It reserves nothing, so `reserve` checks all of it again. */
    plan({ original, ref, version, workKey, scopes }: Wish): Planned {
      let answer: Planned = { kind: 'refused', why: 'unavailable' }
      locked(saved => {
        const now = right()
        if (!saved || !now || now.access === 'unknown') return false
        const row = find(saved, workKey), promise = saved.repairs.get(original)
        if (now.access !== 'publish') answer = { kind: 'refused', why: 'denied' }
        else if (!row) answer = { kind: 'refused', why: saved.complete.tracker && saved.complete.ledger ? 'not filed' : 'unavailable' }
        else {
          const found = promise?.checks && decide(promise, promise.checks), { ticket, generation, revision } = row
          const wanted = { project, actor, grant: now.grant, original, ref, version, workKey, scopes: [...scopes], ticket, generation, revision,
            repair: found?.state === 'open' ? found.key : 'none', op: randomUUID(), expectedGeneration: saved.claims.leases.get(ticket)?.generation ?? '0' }
          const why = check(saved, wanted, now)
          answer = why === 'ready' ? { kind: 'planned', wanted } : { kind: 'refused', why }
        }
        return false
      })
      return answer
    },

    /**
     * Reserve the repair once. An attempt that already has its lease gets it back first, also if the work is no longer needed,
     * because a worker that is only refused would not know that it still holds the ticket.
     */
    reserve(wanted: RepairPickup): Reserved {
      const { ticket, scopes, expectedGeneration } = wanted, op = JSON.stringify(Object.entries(wanted).sort())
      let answer: Reserved = refused('unavailable')
      locked((saved, save) => {
        if (!saved) return false
        const { claims } = saved, known = claims.receipts.has(op), now = read()
        let work = check(saved, wanted, now)
        if (!known && work !== 'ready') {
          answer = refused(work)
          return false
        }
        // Work Claims gives an old receipt back also at a time that it cannot trust.
        const ms = clock(), reliable = Number.isSafeInteger(ms) && ms >= (claims.observedAtMs ?? 0)
        const lease = claim({ repoId: project, workKey: ticket, scopes, holder: actor, op, expectedGeneration, ttlMs, action: 'acquire' },
          { transact: (_, apply) => apply(claims, ms) })
        if (lease === 'conflict') {
          answer = refused(reliable ? 'bad attempt' : 'unavailable')
          return false
        }
        save(saved)
        if (lease === 'lost') {
          answer = { kind: 'taken' }
          return true
        }
        // The right can end while this decision is made. Then a new lease is rolled back.
        const last = read()
        if (work === 'ready' && !same(last, now)) work = last && last.access !== 'unknown' ? 'denied' : 'unavailable'
        if (!known) {
          if (work !== 'ready') {
            answer = refused(work)
            return false
          }
          answer = { kind: 'leased', lease }
        } else {
          // Every new holder gets a new generation, and a renewal keeps it.
          const held = claims.leases.get(ticket)
          answer = held?.generation === lease.generation && claims.observedAtMs! < held.expiresAtMs
            ? { kind: 'recovered', lease: { generation: held.generation, expiresAtMs: held.expiresAtMs }, work: reliable ? work : 'unavailable' } : { kind: 'ended' }
        }
        return true
      })
      return answer
    },

    close: () => database.close(),
  }
}
