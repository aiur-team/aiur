type Selection = { id: string, major: number }
type Validation = Selection | 'duplicate' | 'unsupportedMajor' | { invalid: string }
type Scope = { account: string, project: string }
type Access = Scope & { grants: readonly Selection[] }
type Arguments = Record<string, unknown>
type Payload = object | 'unavailable' | 'forbidden' | 'invalid_input' | 'denied'
type Reader = (args: Arguments, scope: Scope) => Payload | Promise<Payload>
type ReadExport = {
  declaration: unknown, description: string
  accepts(args: Arguments): boolean
  load(): Reader | Promise<Reader>
}
type Source = () => ReadExport | undefined
type Options = {
  tools: readonly Source[]
  validateOperation(data: unknown): Validation
  context(): Access | null
}
type Mount = Selection & { owner: string, source: Source }
type Active = { tool: ReadExport, scope: Scope, inputSchema: Arguments }
type Description = { name: string, major: number, description: string, inputSchema: Arguments }
type Request = { name: string, arguments?: unknown, major?: number }
type Result = Exclude<Payload, 'forbidden'> | 'incompatible'

const named = (value: unknown): value is string => typeof value === 'string' && value.trim() !== ''
function record(value: unknown): value is Arguments {
  if (!value || typeof value !== 'object') return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function metadata(source: Source, validate: Options['validateOperation']) {
  try {
    const tool = source()
    if (!tool) return 'unavailable'
    const data = tool.declaration
    const result = validate(data)
    if (!record(data) || typeof result === 'string' || !('id' in result) ||
        result.id !== data.operation || result.major !== data.major || !named(data.owner) ||
        !named(tool.description) || !record(data.inputSchema) || data.inputSchema.type !== 'object') return 'incompatible'
    return { tool, id: result.id, major: result.major, owner: data.owner, effect: data.effect, inputSchema: data.inputSchema }
  } catch {
    return 'unavailable'
  }
}

function argumentsFor(request: Request, tool: ReadExport) {
  const args = request.arguments === undefined ? {} : request.arguments
  if (!record(args) || 'account' in args || 'project' in args || 'account' in request || 'project' in request) return
  try {
    const copy = structuredClone(args)
    if (tool.accepts(copy) === true) return copy
  } catch {
    return
  }
}

/**
 * Select a connection's quota and ticket usage reads before an MCP transport encodes them.
 * @param options - Pass Shared Contracts' validateOperation, the host's current authenticated scope
 * and versioned grants, and only selected metadata sources. Each source returns a stable export
 * until replaced. Its argument check is local. Only load may import the reader, which must check
 * access independently. Discovery never loads a reader.
 * @returns Registration outcomes in selection order for the host, authorized descriptions for list
 * and a single owner result or refusal for call. An unavailable read never falls back to another.
 */
export function serveReads({ tools, validateOperation, context }: Options) {
  const table = new Map<string, Mount>()
  const registration = tools.map(source => {
    const item = metadata(source, validateOperation)
    if (typeof item === 'string') return item
    const { id, major, owner, effect } = item
    if (effect !== 'read' || id !== 'quota.windows' && id !== 'usage.ticket') return 'unavailable'
    if (table.has(id)) return 'duplicate'
    table.set(id, { id, major, owner, source })
    return 'selected'
  })

  function host() {
    try {
      return context()
    } catch {
      return null
    }
  }

  function active(slot: Mount, access: Access | null, prior?: Active): Active | 'denied' | 'unavailable' | 'incompatible' {
    if (!record(access) || !named(access.account) || !named(access.project) || !Array.isArray(access.grants) ||
        !access.grants.some(g => record(g) && g.id === slot.id && g.major === slot.major)) return 'denied'
    const { account, project } = access
    if (prior && (prior.scope.account !== account || prior.scope.project !== project)) return 'denied'
    const current = metadata(slot.source, validateOperation)
    if (typeof current === 'string') return current
    if (current.effect !== 'read' || current.id !== slot.id || current.major !== slot.major ||
        current.owner !== slot.owner || prior && prior.tool !== current.tool) return 'incompatible'
    return { tool: current.tool, inputSchema: current.inputSchema, scope: Object.freeze({ account, project }) }
  }

  /** Describe only reads that are still granted and compatible, without exposing handler references. */
  function list(): Description[] {
    const visible: Description[] = []
    const access = host()
    for (const slot of table.values()) {
      const item = active(slot, access)
      if (typeof item === 'string') continue
      visible.push({
        name: slot.id, major: slot.major, description: item.tool.description, inputSchema: structuredClone(item.inputSchema),
      })
    }
    return visible
  }

  /** Recheck the exact slot after loading and before handing a reply back to the transport. */
  async function call(request: Request): Promise<Result> {
    if (!record(request) || !Object.hasOwn(request, 'name')) return 'invalid_input'
    const slot = table.get(request.name)
    if (!slot) return 'unavailable'
    const selected = active(slot, host())
    if (typeof selected === 'string') return selected
    if (request.major !== undefined && request.major !== slot.major) return 'incompatible'
    const args = argumentsFor(request, selected.tool)
    if (!args) return 'invalid_input'
    let result: Payload
    try {
      const permitted = active(slot, host(), selected)
      if (typeof permitted === 'string') return permitted
      const read = await permitted.tool.load()
      const ready = active(slot, host(), selected)
      if (typeof ready === 'string') return ready
      result = await read(args, ready.scope)
    } catch {
      result = 'unavailable'
    }
    const checked = active(slot, host(), selected)
    if (typeof checked === 'string') return checked
    return result === 'forbidden' ? 'denied' : result
  }

  return { registration, list, call }
}
