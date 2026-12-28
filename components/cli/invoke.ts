import { isDeepStrictEqual, parseArgs, type ParseArgsOptionsConfig } from 'node:util'
import { resolveCommand } from './commands.ts'

type Discovery = Parameters<typeof resolveCommand>[0]
type Command = Extract<ReturnType<typeof resolveCommand>, { kind: 'command' }>['command']
type Identity = Pick<Command, 'owner' | 'operation' | 'major'>
type Source = { kind: 'stdin' } | { kind: 'file', path: string }
type Scope = { project: string, actor: string | object, grant: string | object }
type Outcome = { ok: true, value: unknown } | { ok: false, code: string, key?: string, message?: string, choices?: string[] }
type Owner<S> = Identity & { invoke(input: unknown, scope: S): Outcome | Promise<Outcome> }
type Invocation<S> = Pick<Discovery, 'selected' | 'validateOperation'> & {
  argv: readonly string[]
  scope: S | null
  lookup(entryRef: string, identity: Identity): Identity & { load(): Promise<Owner<S>> } | undefined
  read?(source: Source): string | Promise<string>
}
type Reply = { json: boolean, status: 0 | 1 | 2, outcome: Outcome }

function parse(command: Command, args: string[]) {
  const sources = command.cli.sources ?? []
  const options: ParseArgsOptionsConfig = { json: { type: 'boolean' } }
  for (const source of sources) {
    if (source !== 'stdin' && source !== 'file') return
    options[source] = { type: source === 'file' ? 'string' : 'boolean' }
  }
  const integers = new Set<string>()
  const declared = new Set<string>()
  for (const [flag, spec] of Object.entries(command.cli.options)) {
    const name = flag.replace(/^--/, '')
    if (!/^[a-z][A-Za-z0-9_-]*$/.test(name) || !spec || typeof spec !== 'object' || !('type' in spec)) return
    if (declared.has(name) || ('multiple' in spec && spec.multiple !== false)) return
    if (name === 'key' && spec.type !== 'string') return
    declared.add(name)
    if (name === 'file' || name === 'stdin') {
      if (!sources.includes(name) || options[name].type !== spec.type) return
      continue
    }
    if (spec.type === 'integer') integers.add(name)
    else if (spec.type !== 'string' && spec.type !== 'boolean') return
    options[name] = { type: spec.type === 'boolean' ? 'boolean' : 'string' }
  }

  // parseArgs keeps the last single value, even in strict mode. Count the original tokens.
  const seen = new Set<string>()
  const fields: Record<string, unknown> = {}
  let source: Source | undefined
  const { tokens } = parseArgs({ args, options, tokens: true })
  for (const token of tokens) {
    if (token.kind !== 'option' || seen.has(token.name) || token.value === '') return
    const { name, value } = token
    seen.add(name)
    if (name === 'key' && !value?.trim()) return
    if (name === 'stdin' || name === 'file') {
      if (source) return
      if (name === 'stdin') source = { kind: 'stdin' }
      else if (value) source = { kind: 'file', path: value }
      else return
    } else if (integers.has(name)) {
      if (String(Number(value)) !== value || !Number.isSafeInteger(Number(value))) return
      fields[name] = Number(value)
    } else if (name !== 'json') fields[name] = value ?? true
  }
  if (sources.length && !source) return
  return { source, fields }
}

function matches(command: Command, binding: Identity) {
  return binding.owner === command.owner && binding.operation === command.operation && binding.major === command.major
}

// BO-04 checks actual input and result pairs as examples. Before the call only input is known.
function accepts(validate: Discovery['validateOperation'], command: Command, input: unknown, outcome?: Outcome) {
  const example = !outcome ? { input, result: null } : outcome.ok
    ? { input, result: outcome.value } : { input, error: outcome.code }
  const checked = validate({ ...command, examples: [example],
    resultSchema: outcome ? command.resultSchema : { type: 'null' } })
  return typeof checked === 'object' && 'id' in checked && checked.id === command.operation && checked.major === command.major
}

function decode(text: string, fields: Record<string, unknown>): Record<string, unknown> | undefined {
  try {
    const body = JSON.parse(text)
    if (!body || typeof body !== 'object' || Array.isArray(body)) return
    if (Object.keys(fields).some(name => Object.hasOwn(body, name))) return
    return { ...body, ...fields }
  } catch {
    return
  }
}

/**
 * Decode one selected command and call only its installed adapter. The owner checks the current grant.
 * @param host - Pass command words then flags, trusted BO-04 metadata and validateOperation, and a stable
 * authenticated scope. Look up the chosen owner, operation and major by entryRef in the installer.
 * Read one bounded JSON object on demand.
 * Single-value string, boolean and integer flags map to fields of the same name. Keep keys as strings.
 * @returns The owner's safe reply and output mode. Status 2 means usage, 1 means failure and 0 means success.
 * Reconcile an uncertain effect under its original key before trying again.
 */
export async function invokeCommand<S extends Scope>(host: Invocation<S>): Promise<Reply> {
  const { argv, scope, validateOperation } = host
  const json = argv.includes('--json')
  const usage: Reply = { status: 2, json, outcome: { ok: false, code: 'usage' } }
  function failure(code: string): Reply {
    return { status: 1, json, outcome: { ok: false, code } }
  }
  const start = argv.findIndex(word => word.startsWith('-'))
  const words = argv.slice(0, start < 0 ? argv.length : start)
  const resolve = () => resolveCommand({ selected: host.selected, validateOperation, words })
  const found = resolve()
  if (found.kind === 'choose') return { status: 2, json, outcome: { ok: false, code: 'usage', choices: found.choices } }
  if (found.kind !== 'command') return usage
  const command = structuredClone(found.command)
  let plan
  try {
    plan = parse(command, argv.slice(words.length))
  } catch {
    return usage
  }
  if (!plan) return usage
  if (!scope?.project?.trim() || !scope.actor || !scope.grant) return failure('denied')
  const { project, actor, grant } = scope
  const { fields, source } = plan
  if (!source && !accepts(validateOperation, command, fields)) return usage
  if (source && !host.read) return failure('unavailable')

  let owner: Owner<S>
  let input = fields
  try {
    const { owner: name, operation, major } = command
    const binding = host.lookup(command.cli.entryRef, { owner: name, operation, major })
    if (!binding) return failure('unavailable')
    if (!matches(command, binding)) return failure('incompatible')
    owner = await binding.load()
    const current = () => {
      const selected = resolve()
      return selected.kind === 'command' && isDeepStrictEqual(selected.command, command) &&
        matches(command, binding) && matches(command, owner) && typeof owner.invoke === 'function' &&
        host.scope === scope && scope.project === project && scope.actor === actor && scope.grant === grant
    }
    if (!current()) return failure('incompatible')
    if (source) {
      const decoded = decode(await host.read!(source), fields)
      if (!decoded || !accepts(validateOperation, command, decoded)) return usage
      if (!current()) return failure('incompatible')
      input = decoded
    }
  } catch {
    return failure('unavailable')
  }

  const key = input.key
  try {
    const outcome = await owner.invoke(input, scope)
    const lostKey = !outcome.ok && outcome.code === 'uncertain' && typeof key === 'string' && outcome.key !== key
    if (!lostKey && typeof outcome.ok === 'boolean' && accepts(validateOperation, command, input, outcome)) {
      return { status: outcome.ok ? 0 : 1, json, outcome }
    }
  } catch {
    // An exception and a malformed acknowledgement both leave the effect unresolved.
  }
  const original = typeof key === 'string' ? { key } : {}
  return { status: 1, json, outcome: { ok: false, code: 'uncertain', ...original } }
}
