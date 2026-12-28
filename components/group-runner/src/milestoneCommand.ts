import { storedText } from './identity.ts'
import type { Milestone } from './progress.ts'

type Report = Pick<Milestone, 'step' | 'key'> & { percent: string }
type Reply = { ok: true, value: { key: string } }
  | { ok: false, code: 'invalid' | 'denied' | 'refused' }
  | { ok: false, code: 'uncertain', key: string }

function fields(input: unknown, names: string[]): input is Record<string, unknown> {
  return !!input && typeof input === 'object' && !Array.isArray(input) &&
    Reflect.ownKeys(input).length === names.length && names.every(name => Object.hasOwn(input, name))
}

function line(value: unknown): value is string {
  return storedText(value) && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(value)
}

function parseIn(input: unknown): Report {
  if (!fields(input, ['percent', 'step', 'key'])) throw new TypeError('Expected percent, step and key')
  const { percent, step, key } = input
  // The CLI carries unknown explicitly. Accept one exact spelling for each integer estimate.
  if (typeof percent !== 'string' || !/^(?:unknown|0|[1-9][0-9]?|100)$/.test(percent) ||
      !line(key) || !line(step)) {
    throw new TypeError('Invalid progress report')
  }
  return { percent, step, key }
}

function parseOut(reply: unknown): Reply {
  if (fields(reply, ['ok', 'value']) && reply.ok === true && fields(reply.value, ['key']) && line(reply.value.key)) {
    return { ok: true, value: { key: reply.value.key } }
  }
  if (fields(reply, ['ok', 'code']) && reply.ok === false &&
      (reply.code === 'invalid' || reply.code === 'denied' || reply.code === 'refused')) {
    return { ok: false, code: reply.code }
  }
  if (fields(reply, ['ok', 'code', 'key']) && reply.ok === false && reply.code === 'uncertain' && line(reply.key)) {
    return { ok: false, code: 'uncertain', key: reply.key }
  }
  throw new TypeError('Invalid progress receipt')
}

/** @internal Use the original local callback so the session checks current ownership atomically with the write. */
export function command<S>(current: (scope: S) => boolean, attempt: string, milestone: (update: Milestone) => boolean) {
  function invoke(input: unknown, scope: S): Reply {
    let report: Report
    try { report = parseIn(input) } catch { return { ok: false, code: 'invalid' } }
    if (!current(scope)) return { ok: false, code: 'denied' }
    const { key, step, percent } = report
    try {
      const accepted = milestone({ attempt, key, step, percent: percent === 'unknown' ? null : Number(percent) })
      if (accepted === true) return { ok: true, value: { key } }
      if (accepted === false) return { ok: false, code: 'refused' }
    } catch {
      // The journal may already have committed. Never retry in the adapter.
    }
    return { ok: false, code: 'uncertain', key }
  }
  return { parseIn, parseOut, invoke }
}
