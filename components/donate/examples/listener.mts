// One local check of a donor's listener: wait, or look at the normal queue again. It starts nothing and keeps nothing.
// The caller decides when to run it. `allowance` owns the tier, the reserve, the stop time and the age of a reading, and
// the Listener its attention. While this waits, the donor can still use the read-only estimate and `reminder`.
import { isDeepStrictEqual as same } from 'node:util'
import { previewAttention } from '../../message-delivery/policy.ts'
// @ts-expect-error The existing estimate is plain JavaScript. The part used here is typed below.
import * as source from '../allowance.mjs'

type Limits = { reservePercent?: number, maximumPercent?: number, steps?: readonly { hours: number, protectPercent: number }[] }
type Pool = { observedAt?: string, reset: string, remainingPercent: number }
type Snapshot<W> = W & { observedAt: string, paidFallback: boolean, otherWindows: readonly W[] }
/**
 * `minutes` is the length of the window. `window` is the source's own name for this one period, kept until it really ends.
 * Leave it out if the source gives none. Never make it from a reset time, which can move or be written in another way.
 */
type Window = Pool & { minutes: number, window?: string }
const { allowance }: {
  allowance(input: Limits & Snapshot<Pool & { donatedPercent: number }>, now: number): { stopAt: string | null, nextCheckAt: string }
} = source
type Attention = Parameters<typeof previewAttention>

/** The donor's private setup. Set `active` to false when they stop or an agreed number of tickets is reached. */
export type Terms = {
  active: boolean
  untilMs: number
  /** The one subscription account that the donor agreed to. */
  account: string
  /** The length in minutes of each window of this subscription. The first sets the schedule, normally the week. */
  windows: readonly number[]
  /** Permitted hours, already converted from the donor's time zone. The end is exclusive. Where two meet or overlap, the stop time can only be too early. */
  periods: readonly { startMs: number, endMs: number }[]
  /** The agreed time between two checks. */
  everyMs: number
  /** Use {} only if the donor agreed to the defaults of `allowance`. */
  limits: Limits
}

/** One complete observation by the source. A donor cannot confirm it once for later windows. */
export type Usage = {
  account: string
  /** All windows in the order of `Terms.windows`. */
  reading: Snapshot<Window>
  /**
   * The settled total for these windows, or nothing if the source gives only percentages. `points` holds the donated points
   * by window name. `settled` lists each checkout whose work has ended and whose charges are all in `points`.
   */
  total?: { account: string, settled: readonly string[], points: ReadonlyMap<string, number> }
}

/** Read the source itself on each call and never a copy from an earlier check. Throw or return undefined if it does not answer. */
export type Host = {
  now(): number
  terms(): Terms | undefined
  device(): 'ready' | 'busy' | undefined
  /** The Listener's current setting and target for this watch. */
  listener(): { attention: Attention[0], target: Attention[1], adapter: Attention[2] } | undefined
  /**
   * Each checkout that used this account since the oldest running window began, also a removed one, under a name that no
   * other checkout had. Do not take the list from the total, which may name more.
   */
  checkouts(): readonly string[] | undefined
  /** Limit the time of this call. */
  usage(): Promise<Usage | undefined>
}

/**
 * `nextCheckMs` is null if the setup or clock has to change first, or if no permitted check is left.
 * Neither answer permits work: `next` and `start` check again.
 */
export type Answer =
  | { status: 'wait', reason: string, nextCheckMs: number | null }
  | { status: 'check queue', stopAtMs: number, notice: string }

const wait = (reason: string, nextCheckMs: number | null): Answer => ({ status: 'wait', reason, nextCheckMs })
function ask<T>(read: () => T): T | undefined { try { return read() } catch { return undefined } }

const positive = (value: number) => Number.isSafeInteger(value) && value > 0

/** Run one check. It reads usage only if everything else allows it, and then asks for everything else again. */
export async function tick(host: Host): Promise<Answer> {
  const before = gate(host)
  if ('status' in before) return before
  let usage: Usage | undefined
  try { usage = await host.usage() } catch {}
  // The donor can stop, or a period can end, while the usage is read.
  const after = gate(host)
  if ('status' in after) return after
  // Anything missing throws in `decide`.
  return ask(() => decide(after, usage!, host.checkouts()!)) ?? wait('usage unknown', after.later)
}

function gate(host: Host) {
  const now = ask(host.now) ?? NaN, terms = ask(host.terms)
  if (!Number.isFinite(now)) return wait('clock unknown', null)
  if (!terms) return wait('consent unknown', null)
  const { active, untilMs, account, windows, periods, everyMs, limits } = terms
  if (active !== true || !(now < untilMs)) return wait('consent ended', null)
  if (!account || typeof account !== 'string') return wait('agreed account unknown', null)
  if (!Array.isArray(windows) || !windows.length || !windows.every(positive)) return wait('windows of the subscription unknown', null)
  if (!ask(() => periods.every(({ startMs, endMs }) => startMs < endMs))) return wait('permitted hours unknown', null)
  if (!positive(everyMs)) return wait('time between checks unknown', null)
  // For a lost limit the estimate would use its default, which can be more than the donor agreed to.
  if (!limits || Object.getPrototypeOf(limits) !== Object.prototype || Object.values(limits).some(value => value === undefined)) return wait('limits unknown', null)
  /** The first permitted moment from `ms` on. */
  function permitted(ms: number) {
    const at = Math.min(...periods.filter(({ endMs }) => ms < endMs).map(({ startMs }) => Math.max(ms, startMs)))
    return at < untilMs ? at : null
  }
  const period = periods.find(({ startMs, endMs }) => startMs <= now && now < endMs)
  if (!period) return wait('outside the permitted hours', permitted(now))
  const later = permitted(now + everyMs), device = ask(host.device)
  if (device !== 'ready') return wait(device ? 'device busy' : 'device unknown', later)
  const preview = ask(() => {
    const listener = host.listener()
    return listener && previewAttention(listener.attention, listener.target, listener.adapter)
  })
  if (!preview?.effective || preview.effective === 'off') return wait('listener ' + (preview?.reason ?? 'unknown'), later)
  return { now, terms, endMs: Math.min(period.endMs, untilMs), permitted, later, notice: preview.reason }
}

function decide({ now, terms, endMs, permitted, later, notice }: Exclude<ReturnType<typeof gate>, Answer>,
  { account, reading, total }: Usage, checkouts: readonly string[]): Answer {
  const { observedAt, paidFallback, otherWindows } = reading, all = [reading, ...otherWindows]
  // A dropped short window hides its own total, and a short window in first place gives another schedule.
  if (!same(all.map(({ minutes }) => minutes), terms.windows)) return wait('reading has other windows than the subscription', later)
  if (!total) return wait('source confirms no settled total', later)
  if (account !== terms.account || total.account !== account) return wait('usage of another account', later)
  // A new checkout knows only its own use, and a running one can still add to the total.
  if (!checkouts.every(name => total.settled.includes(name))) return wait('usage not settled in every checkout', later)
  // A missing total is not zero. A changed reset time, clock or short window alone never starts one.
  const pools = all.flatMap(({ window, reset, remainingPercent, ...own }) => {
    const donatedPercent = window && total.points.get(window)
    return typeof donatedPercent !== 'number' ? [] :
      { reset, remainingPercent, donatedPercent, ...(Object.hasOwn(own, 'observedAt') && { observedAt: own.observedAt }) }
  })
  if (new Set(all.map(({ window }) => window)).size < all.length || pools.length < all.length) return wait('source confirms no total for this window', later)
  if (!checkouts.length && pools.some(({ donatedPercent }) => donatedPercent > 0)) return wait('donated use without a checkout', later)
  const [main, ...others] = pools
  let estimate
  // The reading comes last, so an extra key in the setup cannot replace it. `allowance` refuses a key that it does not know.
  try { estimate = allowance({ ...terms.limits, ...main, observedAt, paidFallback, otherWindows: others }, now) }
  catch (error) { return wait('allowance: ' + (error as Error).message, later) }
  if (!estimate.stopAt) return wait('no spare allowance', permitted(Date.parse(estimate.nextCheckAt)))
  return { status: 'check queue', stopAtMs: Math.min(Date.parse(estimate.stopAt), endMs), notice }
}
