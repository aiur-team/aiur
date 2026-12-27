import type { Selection, validateOperation } from '../src/declaration.ts'

type Fields = Record<string, unknown>
type Validator = typeof validateOperation

function fields(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function checkInput(validate: Validator, declaration: Fields, input: unknown) {
  const examples = declaration.examples as Fields[]
  const checked = validate({ ...declaration, examples: [{ ...examples[0], input }] })
  if (typeof checked === 'object' && 'id' in checked) return { form: 'valid' }
  const schema = declaration.inputSchema as { required?: string[] }
  const missing = (schema.required ?? []).filter(name => !fields(input) || !Object.hasOwn(input, name))
  return { form: 'invalid', missing }
}

/** Read help and check one local form using the installed validator. No entry point is resolved. */
export function readOutsidePackage(validate: Validator, declarations: readonly unknown[], input: unknown) {
  const selected: Selection[] = []
  return declarations.map(declaration => {
    const binding = validate(declaration, selected)
    if (typeof binding === 'string' || 'invalid' in binding) return binding
    selected.push(binding)
    if (!binding.cliPath || !fields(declaration)) return binding
    const cli = declaration.cli as { help: string }
    const help = 'aiur ' + binding.cliPath.join(' ') + '  ' + cli.help
    return { id: binding.id, major: binding.major, help, ...checkInput(validate, declaration, input) }
  })
}

// JSON.parse checks syntax but collapses duplicate keys and makes 1, 1.0 and 1e0 indistinguishable.
// Keep raw values of one object at a time, skipping quoted strings and nested delimiters.
function members(source: string) {
  const tokens = /"(?:[^"\\]|\\.)*"|[{}\[\]:,]|[^\s{}\[\]:,"]+/g
  const result = new Map<string, string>()
  let depth = 0
  let key: string | undefined
  let start = 0
  for (const token of source.matchAll(tokens)) {
    const value = token[0]
    if (!depth && value !== '{') throw new SyntaxError('Expected an object')
    if (depth === 1) {
      if (key === undefined && value !== '}') {
        key = JSON.parse(value) as string
        if (result.has(key)) throw new SyntaxError('Duplicate member')
      } else if (value === ':') {
        start = token.index + 1
      } else if (key !== undefined && (value === ',' || value === '}')) {
        result.set(key, source.slice(start, token.index).trim())
        key = undefined
      }
    }
    if (value === '{' || value === '[') depth++
    if (value === '}' || value === ']') depth--
  }
  return result
}

function textField(source: string, field: string) {
  const raw = members(source).get(field)
  if (!raw) return
  const text: unknown = JSON.parse(raw)
  if (typeof text === 'string' && text.isWellFormed()) return text
}

/** Interpret the revision fixture using the same wire rules as the independent Rust consumer. */
export function decodeRevision(bytes: Uint8Array) {
  const invalid = { reject: 'invalid' }
  try {
    const source = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
    if (!fields(JSON.parse(source))) return invalid
    const message = members(source)
    const major = message.get('major')
    if (!major || !/^[1-9]\d*$/.test(major)) return invalid
    if (major !== '1') return { reject: 'unsupportedMajor' }
    const result = message.get('result')
    const error = message.get('error')
    if (result && !error) {
      const revision = textField(result, 'revision')
      if (revision === undefined) return invalid
      return { result: { revision }, revisionUtf8Hex: Buffer.from(revision).toString('hex') }
    }
    if (!result && error && textField(error, 'code') === 'denied') return { error: { code: 'denied' } }
    return invalid
  } catch (cause) {
    if (cause instanceof SyntaxError || cause instanceof TypeError) return invalid
    throw cause
  }
}
