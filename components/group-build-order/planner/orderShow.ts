const identity = { owner: 'group-build-order', operation: 'order.show', major: 1 } as const
const text = { type: 'string' }
const list = (items: object) => ({ type: 'array', items })
const fields = (properties: Record<string, object>, required = Object.keys(properties), additionalProperties = false) =>
  ({ type: 'object', properties, required, additionalProperties })

function schema(output: boolean) {
  const roles = { explicit: list(text), inherited: list(text), suggested: list(text) }
  const ticket = { id: text, kind: text, roles: fields(roles, output ? Object.keys(roles) : [], !output) }
  const graph = {
    revision: text, tickets: list(fields(ticket, output ? ['id', 'roles'] : ['id'], !output)),
    gates: list(fields({ key: text }, ['key'], !output)),
    edges: list(fields({ kind: text, from: text, to: text }, ['kind', 'from', 'to'], !output)),
  }
  if (!output) return fields(graph, Object.keys(graph), true)
  return fields({ ...graph, holds: list(fields({ ticket: text, on: text, kind: text })) })
}

const input = {
  revision: 'r7', tickets: [{ id: 'A' }], gates: [{ key: 'review' }],
  edges: [{ kind: 'gates', from: 'A', to: 'review' }],
} as const
const result = {
  ...input, tickets: [{ id: 'A', roles: { explicit: [], inherited: [], suggested: [] } }],
  holds: [{ ticket: 'A', on: 'review', kind: 'gate' }],
} as const

/** Selected operation metadata for offline discovery. No planner, renderer or command host is loaded. */
export const orderShow = {
  ...identity, effect: 'read', inputSchema: schema(false), resultSchema: schema(true), errorCodes: ['invalid'],
  examples: [{ input, result }, { input: { ...input, gates: [] }, error: 'invalid' }],
  cli: {
    path: ['order', 'show'], options: { file: text }, sources: ['file', 'stdin'],
    help: 'Read a saved build order and show blocked work.',
    example: 'aiur order show --stdin --json', entryRef: 'build-order/show',
  },
} as const

/**
 * Select one read of a graph the caller already holds. Only the host reads the source.
 * @param validateOperation - The trusted Shared Contracts validator used to select this declaration.
 * @returns An installer binding. Load it on dispatch or pass its loaded owner to the SDK.
 */
export function bindOrderShow(validateOperation: (value: unknown) => unknown) {
  function accepts(example: object) {
    const selected = validateOperation({ ...orderShow, examples: [example] })
    return !!selected && typeof selected === 'object' && 'id' in selected && selected.id === identity.operation &&
      'major' in selected && selected.major === identity.major
  }
  return {
    ...identity,
    /** Load the local reader only after the installer selects the trusted entry. */
    async load() {
      const { reader } = await import('./orderReader.ts')
      const local = reader(value => accepts({ input: value, error: 'invalid' }), result => accepts({ input, result }))
      return { ...identity, id: identity.operation, ...local }
    },
  }
}
