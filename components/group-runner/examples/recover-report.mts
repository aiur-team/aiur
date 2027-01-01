import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'
import type { Recovery } from '../src/recovery.ts'
import { reproduceFailure } from './delegate.mts'

type Start = typeof reproduceFailure
type Recover = Extract<Parameters<Start>[2], { kind: 'recover' }>
type Report = Extract<Awaited<ReturnType<Start>>, { kind: 'verified' }>
type Runner = Parameters<Start>[0] & Pick<typeof import('../src/store.ts'), 'sessionStore'>
// Read-only connections to the two saved records. They may share one file. The reader needs write permission on it for the lock.
type Host = { reservations: DatabaseSync, sessions: DatabaseSync } & Pick<Recovery, 'access' | 'lookup'> & Pick<Recover, 'observe'>

/**
 * Show the report of a job that another client started. It starts nothing and saves nothing.
 * From the owner's reply until `show` returns, no other connection can change the admission or the session.
 * @param host - `observe` must stay local and quick, because writers wait for it. Neither it nor `show` may open a database file
 * itself, because closing that can end the lock. Access kept elsewhere needs its own lock.
 * @param show - Hand over the report before returning. What happens later is not guarded.
 */
export async function showReport(runner: Runner, job: Parameters<Start>[1], host: Host, show: (report: Report) => undefined) {
  const { reservations, sessions } = host, guards: DatabaseSync[] = []
  try {
    const recovery: Recovery = {
      reservations, sessions: runner.sessionStore(sessions, 'observe'), access: host.access,
      async cancel() { throw Error('A reader cannot cancel') },
      async lookup(...request) {
        const reply = await host.lookup(...request)
        // The owner can be slow, so lock only now. A busy file withholds the report.
        for (const [file, table] of new Map([[reservations.location(), 'attempts'], [sessions.location(), 'sessions']])) {
          const url = pathToFileURL(file!)
          url.search = 'mode=rw' // Never create a file.
          const guard = new DatabaseSync(url, { timeout: 0 })
          guards.push(guard)
          // Without write permission SQLite begins without a lock. Only a write, here of no row, is refused.
          guard.exec(`BEGIN IMMEDIATE; UPDATE main.${table} SET attempt=attempt WHERE 0`)
        }
        return reply
      },
    }
    const report = await reproduceFailure(runner, job, { kind: 'recover', recovery, observe: host.observe })
    if (report.kind !== 'verified' || host.access(report.attempt) !== 'result') return 'withheld'
    show(report)
    return 'shown'
  } finally {
    // Closing ends each transaction, also when the display failed.
    for (const guard of guards) guard.close()
  }
}
