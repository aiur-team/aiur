import { readingStatus } from '../group-quota/windows.ts'
import { expiry, requireThat } from './plan.mjs'

const defaults = [
  {hours:72, protectPercent:80},
  {hours:48, protectPercent:40},
  {hours:24, protectPercent:20},
]
const windowKeys = ['reset', 'remainingPercent', 'donatedPercent']
// Exclusive, as in Quota Monitor. A reading of exactly this age is stale.
const maxAgeMs = 5*60_000
const percent = value => Number.isInteger(value) && value >= 0 && value <= 100
const iso = ms => new Date(ms).toISOString()

function checkFields(value, keys) {
  requireThat(value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).every(key => keys.includes(key)), 'Unexpected allowance fields. Check the preview format.')
}

function utc(value) {
  const ms = typeof value === 'string' && Date.parse(value)
  requireThat(Number.isFinite(ms) && /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d{3})?)?Z$/.test(value) &&
    iso(ms).startsWith(value.slice(0,-1)), 'Use a valid UTC time ending in Z.')
  return ms
}

/**
 * Estimate spare allowance across every supplied subscription window without reserving or spending it.
 * @param now - Current Unix time in milliseconds.
 * @returns An advisory snapshot. A null stop time means wait for another reading.
 */
export function allowance(input, now = Date.now()) {
  checkFields(input, [...windowKeys, 'observedAt', 'paidFallback', 'otherWindows', 'reservePercent', 'maximumPercent', 'steps'])
  const {observedAt, paidFallback, otherWindows, reservePercent=0, maximumPercent=30, steps=defaults} = input
  const observedMs = utc(observedAt)
  requireThat(paidFallback === false, 'Confirm no spendable credits or paid overage.')
  requireThat(Array.isArray(otherWindows), 'Include each other quota window, or [] if none apply.')
  requireThat(percent(reservePercent) && percent(maximumPercent) && reservePercent + maximumPercent <= 100,
    'Use whole reserve and maximum percentages totaling at most 100.')

  // One designated reset sets the schedule, even if a shorter pool refills first.
  const resetAt = utc(input.reset)
  let next = resetAt, stageHours = null, protectedPercent = 100
  requireThat(Array.isArray(steps) && steps.length > 0, 'Provide at least one donation step.')
  for (const [i, step] of steps.entries()) {
    checkFields(step, ['hours', 'protectPercent'])
    const {hours, protectPercent} = step
    requireThat(Number.isSafeInteger(hours) && hours > 0 &&
      Number.isSafeInteger(hours * 3_600_000) && Number.isSafeInteger(resetAt - hours * 3_600_000) &&
      percent(protectPercent) &&
      (!i || (hours < steps[i-1].hours && protectPercent <= steps[i-1].protectPercent)),
      'Use positive whole hours in decreasing order, with non-increasing whole reserve percentages.')
    const begins = resetAt - hours*3_600_000
    if (begins > now) next = Math.min(next, begins)
    else {
      stageHours = hours
      protectedPercent = Math.max(reservePercent, protectPercent)
    }
  }

  // Points belong to their own pool. Never convert a short-window point to a weekly one.
  let earliest = resetAt
  const windows = [input, ...otherWindows].map((pool, i) => {
    if (i) checkFields(pool, [...windowKeys, 'observedAt'])
    const {reset, remainingPercent, donatedPercent} = pool
    const end = utc(reset)
    requireThat(percent(remainingPercent) && percent(donatedPercent),
      'Each window needs whole remaining and donated percentages from 0 to 100.')
    // Without its own time, a window belongs to the common snapshot. Quota Monitor decides whether the reading is fresh.
    const {freshness} = readingStatus({ observedMs:Object.hasOwn(pool,'observedAt') ? utc(pool.observedAt) : observedMs,
      resetMs:end, usedPercent:100-remainingPercent }, now, maxAgeMs)
    requireThat(freshness === 'fresh', 'Refresh every provider reading. Each must be less than five minutes old and not from the future, and its reset must still be ahead. Check your clock too.')
    earliest = Math.min(earliest, end)
    const availablePercent = Math.max(0, Math.min(remainingPercent - protectedPercent, maximumPercent - donatedPercent))
    return {reset, availablePercent}
  })
  const reset = iso(earliest).replace(/\.\d{3}Z$/, 'Z')
  const stopAt = Date.parse(reset) > now + 10*60_000 && windows.every(w => w.availablePercent > 0)
    ? iso(expiry(reset, now)) : null
  return {advisory:true, stageHours, protectedPercent, windows, stopAt, nextCheckAt:iso(Math.min(next, earliest))}
}
