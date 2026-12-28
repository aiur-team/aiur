import type { DatabaseSync } from 'node:sqlite'
import type { Filter } from './topics.ts'

type Scope = { project: string, actor: string | object, grant: string | object }
type Host<S> = {
  origin: string
  journal: DatabaseSync | 'liveOnly' | undefined
  allowed(caller: S, source: Filter): boolean
}

const identity = { owner: 'event-journal', operation: 'event.read', major: 1 } as const
const text = { type: 'string' }
const fields = (properties: Record<string, object>, required = Object.keys(properties)) =>
  ({ type: 'object', properties, required, additionalProperties: false })
const options = { topic: text, after: text, limit: { type: 'integer' } }
const fact = fields({ project: text, origin: text, topic: text, eventId: text, digest: text, ref: text })

/** Optional BO-04 declaration. Help loads neither SQLite nor the page reader. */
export const eventRead = {
  ...identity, effect: 'read', inputSchema: fields(options, ['topic', 'limit']),
  resultSchema: fields({ events: { type: 'array', items: fact }, next: text }),
  errorCodes: ['invalid', 'denied', 'unavailable', 'liveOnly', 'gap', 'corrupt'],
  examples: [
    { input: { topic: 'branch', after: '4.g', limit: 20 }, result: { events: [], next: '4.g' } },
    { input: { topic: 'progress', limit: 1 }, error: 'liveOnly' },
  ],
  cli: {
    path: ['event', 'read'], options, entryRef: 'events/read',
    help: 'Read one retained page without consuming events. Resume with --after and the returned cursor.',
    example: 'aiur event read --topic branch --limit 20',
  },
} as const

/**
 * Bind a read to one viewer and source. A cursor carries a position only.
 * @param scope - Pass this same trusted project, actor and grant context to the CLI or SDK.
 * @param host - Recheck access to the exact stream on demand. Use liveOnly for a known live feed,
 * undefined for unavailable coverage. Rebind after a change of source or journal.
 * @returns A lazy reader. Save next with the applied view. On a gap, refresh the source before
 * using afterRefresh. Reading a fact never acknowledges it or authorizes action.
 */
export function bindEventRead<S extends Scope>(scope: S, host: Host<S>) {
  const { project, actor, grant } = scope
  const { origin, journal } = host
  const identified = (id: unknown) => typeof id === 'string' ? !!id.trim() : id !== null && typeof id === 'object'
  function current(caller: S) {
    return caller === scope && identified(actor) && identified(grant) && caller.actor === actor &&
      caller.grant === grant && caller.project === project && host.origin === origin && host.journal === journal
  }
  return {
    ...identity,
    async load() {
      const { reader } = await import('./eventPage.ts')
      const local = reader(project, origin, journal, (caller: S, stream) =>
        current(caller) && host.allowed(caller, stream) === true && current(caller))
      return { ...identity, id: identity.operation, ...local }
    },
  }
}
