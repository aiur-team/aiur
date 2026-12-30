import { existsSync, mkdirSync, lstatSync, realpathSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { dirname, isAbsolute, join } from 'node:path'

export type Subscription = { profile: string }

/** Public diagnostics contain no provider response or account information. */
export class TrialHold extends Error {}

/** The operator supplies a private, dedicated, signed-in Codex home. Only the CLI handles login. */
export function privateProfile(path: string | undefined) {
  if (!path || !isAbsolute(path) || path !== realpathSync(path)) throw new TrialHold('private profile required')
  for (const dir of [path, dirname(path)]) {
    const info = lstatSync(dir)
    if (!info.isDirectory() || info.uid !== process.getuid?.() || (info.mode & 0o077))
      throw new TrialHold('private profile required')
  }
  for (let dir = path; dir !== dirname(dir); dir = dirname(dir))
    if (['.git', 'AGENTS.md', 'AGENTS.override.md', '.codex', '.agents'].some(name => existsSync(join(dir, name))))
      throw new TrialHold('isolated directory required')
  for (const extra of ['config.toml', 'hooks.json', 'instructions.md', 'rules'])
    if (existsSync(join(path, extra))) throw new TrialHold('dedicated profile required')
  return path
}

/** Readers may reopen the original profile. A new qualification must have no saved attempt. */
export function availableProfile(path: string | undefined) {
  const profile = privateProfile(path)
  if (existsSync(join(dirname(profile), 'qualification'))) throw new TrialHold('attempt already reserved')
  return profile
}

/** One directory per operator setup. Its existence also holds a restart after an uncertain submission. */
export function claimRun(profile: string) {
  const directory = join(dirname(privateProfile(profile)), 'qualification')
  try { mkdirSync(directory, { mode: 0o700 }) } catch { throw new TrialHold('cannot reserve a new attempt') }
  return directory
}

type Reader = { call(method: string, params: object | null): Promise<unknown> }

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TrialHold('incomplete reply')
  return value as Record<string, unknown>
}

function onePage(reply: unknown) {
  const { data, nextCursor } = record(reply)
  if (!Array.isArray(data) || nextCursor !== null) throw new TrialHold('incomplete list')
  return data.map(record)
}

function headroom(raw: unknown, deadline: number) {
  const { usedPercent, windowDurationMins, resetsAt } = record(raw)
  return typeof usedPercent === 'number' && usedPercent >= 0 && usedPercent < 80 &&
    typeof windowDurationMins === 'number' && Number.isSafeInteger(windowDurationMins) && windowDurationMins > 0 &&
    typeof resetsAt === 'number' && Number.isSafeInteger(resetsAt) && resetsAt * 1000 > deadline
}

/** Charge elapsed time even when the host corrects its wall clock during a turn. */
export function boundedClock() {
  const start = performance.now(), epoch = Date.now()
  let last = epoch
  return () => {
    last = Math.max(last, Date.now(), epoch + Math.floor(performance.now() - start))
    return last
  }
}

/** Only a current personal plan with one unambiguous bucket. No raw reply leaves this function. */
export async function readPlan(server: Reader, remainingMs: number, writerDeadline = 0) {
  const clock = boundedClock(), observed = clock()
  const current = () => Date.now() >= observed && clock() - observed < 10_000
  if (!Number.isSafeInteger(writerDeadline) || writerDeadline < 0 ||
      !Number.isSafeInteger(remainingMs) || remainingMs <= 0 || remainingMs > 30_000) throw new TrialHold('invalid time limit')
  const info = record(await server.call('account/read', { refreshToken: false }))
  if (info.account === null) throw new TrialHold('sign in to the private profile')
  const account = record(info.account)
  if (account.type !== 'chatgpt' || typeof account.planType !== 'string' ||
      !['plus', 'pro', 'prolite', 'promax'].includes(account.planType))
    throw new TrialHold('personal subscription required')
  if (onePage(await server.call('mcpServerStatus/list', {})).length) throw new TrialHold('extra tools present')
  const models = onePage(await server.call('model/list', {})).filter(m => m.isDefault === true && m.hidden === false)
  const model = models[0]?.model
  if (models.length !== 1 || typeof model !== 'string' || !/^[a-z0-9][-a-z0-9.]{0,95}$/.test(model))
    throw new TrialHold('no unique default model')
  const usage = record(await server.call('account/rateLimits/read', null))
  const bucket = record(usage.rateLimits)
  if (usage.ordinaryUsageAllowed !== true || bucket.planType !== account.planType || bucket.limitId !== 'codex' ||
      !isDeepStrictEqual(usage.rateLimitsByLimitId, { codex: bucket }) ||
      (bucket.normalModelSlug !== null && bucket.normalModelSlug !== model) ||
      bucket.spendControlReached !== false || bucket.rateLimitReachedType !== null)
    throw new TrialHold('included access unconfirmed')
  const { hasCredits, unlimited, balance } = record(bucket.credits)
  if (hasCredits !== false || unlimited !== false ||
      typeof balance !== 'string' || !/^0+(\.0+)?$/.test(balance))
    throw new TrialHold('paid fallback not excluded')
  const deadline = Math.max(writerDeadline, clock() + remainingMs)
  if (!current() || !headroom(bucket.primary, deadline) ||
      (bucket.secondary !== null && !headroom(bucket.secondary, deadline)))
    throw new TrialHold('insufficient or stale allowance')
  return { model, current }
}
