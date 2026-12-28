import type { FleetHost } from './read.ts'

const identity = { owner: 'fleet-view', operation: 'fleet.show', major: 1 } as const
const text = { type: 'string' }, count = { type: 'integer' }, flag = { type: 'boolean' }
const array = (items: object) => ({ type: 'array', items })
const strings = array(text)
const fields = (properties: Record<string, object>, required = Object.keys(properties)) =>
  ({ type: 'object', properties, required, additionalProperties: false })
const options = { view: text, host: text, state: text, project: text, ticket: text, role: text, attempt: text }
const host = fields({ gateway: text, state: text, fresh: flag, complete: flag, ageMs: count, observedMs: count },
  ['gateway', 'state', 'fresh'])
const evidence = fields({ gateway: text, connected: flag, observedMs: count, fresh: flag, ageMs: count },
  ['gateway', 'connected', 'observedMs', 'fresh'])
const child = fields({ gateway: text, role: text, attempt: text, observedMs: count, stopAckMs: count },
  ['gateway', 'role', 'attempt', 'observedMs'])
const claim = fields({ generation: text, owner: text, reportsRelease: flag, sources: array(evidence) },
  ['generation', 'reportsRelease', 'sources'])
const row = fields({
  work: text, activity: fields({ kind: text, reason: text, next: text }, ['kind']), deadlineMs: count,
  source: evidence, sources: array(evidence), claims: array(claim), children: array(child), conflictingChildren: strings,
}, ['work', 'activity', 'source', 'sources', 'claims', 'children', 'conflictingChildren'])

/** Discover local contact, work and attempt views without importing the reader or loading a gateway. */
export const fleetShow = {
  ...identity, effect: 'read', inputSchema: fields(options, []),
  resultSchema: fields({
    project: text, view: text, asOfMs: count, partial: flag, gaps: strings, hosts: array(host),
    rows: array(row), projectEmpty: flag,
  }, ['project', 'view', 'asOfMs', 'partial', 'gaps', 'hosts', 'rows']),
  errorCodes: ['invalid-scope', 'denied', 'unavailable'],
  examples: [{
    input: { view: 'hosts' },
    result: {
      project: 'demo', view: 'hosts', asOfMs: 100, partial: true, gaps: ['west'],
      hosts: [{ gateway: 'west', state: 'missing', fresh: false }], rows: [],
    },
  }],
  cli: {
    path: ['fleet', 'show'], options, entryRef: 'fleet-view/show',
    help: 'Saved hosts (default) show connected, disconnected or missing. Work shows pending, running, waiting or complete. ' +
      'Filter agents by role or attempt. Contact alone confirms neither capacity nor a live worker.',
    example: 'aiur fleet show --view work --state waiting --json',
  },
} as const

type Principal = { project: string, actor: string, grant: string | object }

/**
 * Bind a single authenticated project and reader. Keep the host stable throughout a read.
 * staleMs is the maximum fresh age. The optional signal limits waiting for saved reports.
 */
export type FleetReader = Principal & { host: FleetHost, staleMs: number, signal?: AbortSignal }

/**
 * Bind the optional command and SDK operation. Resolve the live grant before and after reading.
 * @param validateOperation - Shared Contracts validator used by this installation.
 * @param authorize - Return the project-bound reader, or undefined on any ambiguity or revocation.
 * @returns A lazy owner. A missing age is unknown. Gaps cover the project even when rows are filtered.
 * Only the full owner can confirm projectEmpty. An empty filtered list cannot.
 * A missing stop acknowledgement never implies a live worker. Claims are dated reports only.
 */
export function bindFleetShow(validateOperation: (value: unknown) => unknown,
  authorize: (scope: Principal) => FleetReader | undefined) {
  function accepts(example: object) {
    const selected = validateOperation({ ...fleetShow, examples: [example] })
    return !!selected && typeof selected === 'object' && 'id' in selected && selected.id === identity.operation &&
      'major' in selected && selected.major === identity.major
  }
  return {
    ...identity,
    /** Load only the local reader after command selection. */
    async load() {
      const { operations } = await import('./project.ts')
      const owner = operations(authorize, value => accepts({ input: value, error: 'invalid-scope' }),
        result => accepts({ input: {}, result }))
      return { ...identity, id: identity.operation, ...owner }
    },
  }
}
