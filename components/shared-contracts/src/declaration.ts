/** An operation ID and major version already selected, with its optional command path. */
export type Selection = { id: string, major: number, cliPath?: readonly string[] }
type Fields = Record<string, unknown>
type Check = (value: unknown) => boolean

function record(value: unknown): value is Fields {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function text(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function strings(value: unknown): value is string[] {
  return Array.isArray(value) && [...value].every(text)
}

// Small JSON Schema subset for v1 metadata. Reject unsupported constraints
// instead of accepting examples without checking them.
function compile(schema: unknown, depth = 0): Check | undefined {
  if (!record(schema) || depth > 32) return
  const keys = Object.keys(schema)
  if (schema.type === 'object') {
    if (keys.some(k => !['type', 'properties', 'required', 'additionalProperties'].includes(k))) return
    const { properties = {}, required = [], additionalProperties = true } = schema
    if (!record(properties) || !strings(required) || typeof additionalProperties !== 'boolean' ||
        new Set(required).size !== required.length) return
    const checks = new Map<string, Check>()
    for (const [key, child] of Object.entries(properties)) {
      const check = compile(child, depth + 1)
      if (!check) return
      checks.set(key, check)
    }
    if (!additionalProperties && required.some(key => !checks.has(key))) return
    return value => record(value) && required.every(key => Object.hasOwn(value, key)) &&
      Object.entries(value).every(([key, item]) => checks.get(key)?.(item) ?? additionalProperties)
  }
  if (schema.type === 'array') {
    if (keys.some(k => k !== 'type' && k !== 'items')) return
    const check = compile(schema.items, depth + 1)
    if (check) return value => Array.isArray(value) && value.every(check)
    return
  }
  if (keys.length !== 1) return
  switch (schema.type) {
    case 'string': return value => typeof value === 'string'
    case 'boolean': return value => typeof value === 'boolean'
    case 'null': return value => value === null
    case 'integer': return Number.isSafeInteger
    case 'number': return Number.isFinite
  }
}

/**
 * Validate a decoded operation declaration and check for binding conflicts without importing its entry
 * point.
 */
export function validateOperation(data: unknown, selected: readonly Selection[] = []):
  Selection | 'duplicate' | 'unsupportedMajor' | { invalid: string } {
  if (!record(data)) return { invalid: 'declaration' }
  const { owner, operation, major, effect, errorCodes, examples, cli } = data
  if (!text(owner)) return { invalid: 'owner' }
  if (!text(operation) || !/^[a-z][A-Za-z0-9-]*(\.[a-z][A-Za-z0-9-]*)+$/.test(operation)) {
    return { invalid: 'operation' }
  }
  if (typeof major !== 'number' || !Number.isSafeInteger(major) || major < 1) return { invalid: 'major' }
  if (major !== 1) return 'unsupportedMajor'
  if (selected.some(s => s.id === operation && s.major === major)) return 'duplicate'
  if (!text(effect) || !['read', 'preview', 'change', 'execute', 'delegate'].includes(effect)) {
    return { invalid: 'effect' }
  }
  const input = compile(data.inputSchema)
  const result = compile(data.resultSchema)
  if (!input) return { invalid: 'inputSchema' }
  if (!result) return { invalid: 'resultSchema' }
  if (!strings(errorCodes) || new Set(errorCodes).size !== errorCodes.length) return { invalid: 'errorCodes' }
  if (!Array.isArray(examples) || !examples.length) return { invalid: 'examples' }
  for (const [i, example] of examples.entries()) {
    if (!record(example) || !input(example.input) ||
        Object.hasOwn(example, 'result') === Object.hasOwn(example, 'error') ||
        (Object.hasOwn(example, 'result') ? !result(example.result)
          : !text(example.error) || !errorCodes.includes(example.error))) {
      return { invalid: 'examples[' + i + ']' }
    }
  }

  if (cli === undefined) return { id: operation, major }
  if (!record(cli) || !strings(cli.path) || !cli.path.length ||
      cli.path.some(part => !/^[a-z][a-z0-9-]*$/.test(part)) ||
      !record(cli.options) || Object.keys(cli.options).some(k => /^(--)?(help|json)$/.test(k)) ||
      !text(cli.help) || !text(cli.example) || !text(cli.entryRef) ||
      (cli.sources !== undefined && !strings(cli.sources))) return { invalid: 'cli' }
  const path = cli.path
  if (selected.some(s => s.cliPath?.length === path.length &&
      s.cliPath.every((part, i) => part === path[i]))) return 'duplicate'
  return { id: operation, major, cliPath: [...path] }
}
