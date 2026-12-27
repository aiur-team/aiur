import { isDeepStrictEqual } from 'node:util'

type Sink = { write(text: string): unknown }
type Format = {
  json: boolean
  outcome: { ok: true, value: unknown } | { ok: false, code: string, [field: string]: unknown }
  warnings?: readonly string[]
  status?: 0 | 1 | 2
  stdout: Sink
  stderr: Sink
}

const controls = /[\p{Cc}\p{Bidi_Control}\p{Zl}\p{Zp}]/gu

// JSON.stringify can silently omit unknowns or turn a non-finite value into null.
function encode(outcome: Format['outcome']) {
  try {
    const record = JSON.stringify(outcome)
    if (isDeepStrictEqual(JSON.parse(record), outcome)) return record
  } catch {
    return
  }
}

function damaged(outcome: Format['outcome']) {
  const key = Object.getOwnPropertyDescriptor(outcome, 'key')?.value
  return typeof key === 'string' && key.trim() ? { ok: false as const, code: 'uncertain', key }
    : { ok: false as const, code: 'invalidResult' }
}

function display(value: unknown): string {
  if (value === null) return 'unknown'
  if (typeof value === 'string') return value
  if (Array.isArray(value) && value.length && value.every(item => typeof item === 'string')) {
    return value.join(', ')
  }
  return JSON.stringify(value)
}

function fields(data: object) {
  return Object.entries(data).map(([name, value]) =>
    value === true ? name.slice(0, 1).toUpperCase() + name.slice(1) : name + ' = ' + display(value)
  ).join(', ')
}

function human(outcome: Format['outcome']) {
  if (!outcome.ok) {
    const { ok, code, ...detail } = outcome
    return ['Failed ' + code, fields(detail)].filter(Boolean).join(' · ')
  }
  const { value } = outcome
  return value && typeof value === 'object' && !Array.isArray(value) ? fields(value) || '{}' : display(value)
}

/**
 * Print one bounded, redacted owner reply. Send only caller-approved warnings to the diagnostic stream.
 * @param input - Use the command's outcome, JSON flag and status with separate stdout and stderr writers.
 * Supply plain JSON data. The host owns stream flushing and asynchronous write errors.
 * @returns 0 on success, 2 for invalid arguments and 1 for owner or runtime failures.
 */
export function emitResult(input: Format): 0 | 1 | 2 {
  const { stdout, stderr } = input
  const record = encode(input.outcome)
  const outcome = record ? input.outcome : damaged(input.outcome)
  const text = input.json
    ? (record ?? JSON.stringify(outcome)).replace(controls, ch => '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0'))
    : human(outcome).replace(controls, ' ')
  try {
    stdout.write(text + '\n')
  } catch {
    return 1
  }
  try {
    for (const warning of input.warnings ?? []) stderr.write(warning.replace(controls, ' ') + '\n')
  } catch {
    // The result already reached stdout. A failed warning cannot change the owner's status.
  }
  if (outcome.ok) return 0
  return input.status === 2 && outcome.code === 'usage' ? 2 : 1
}
