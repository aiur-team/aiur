import { readFileSync } from 'node:fs'
import { allowance } from './allowance.mjs'
import { requireThat } from './plan.mjs'

/** Read one local usage snapshot from stdin and return the estimate and original limits for later checks. */
export function preview() {
  requireThat(!process.stdin.isTTY, 'Provide fresh local usage on stdin. See components/donate/SKILL.md.')
  const raw = readFileSync(0,'utf8')
  requireThat(raw.length > 0 && raw.length <= 16384, 'Provide one small usage snapshot.')
  let input
  try { input = JSON.parse(raw) } catch { throw Error('Use one valid local usage JSON object.') }
  const result = allowance(input)
  return {
    result,
    // A later check may tighten the original estimate, never add time or spend.
    limits: {
      reset:input.reset, reserve:input.reservePercent, maximum:input.maximumPercent,
      steps:input.steps, windows:result.windows.map((w,i) => {
        const start = i ? input.otherWindows[i-1] : input
        return { reset:w.reset, remaining:start.remainingPercent, floor:start.remainingPercent - w.availablePercent, given:start.donatedPercent }
      })
    }
  }
}

/**
 * Require spare allowance in every window and respect previously protected balances.
 * @param prior - Original limits when rechecking an active session.
 * @returns The current estimate’s stop time in Unix milliseconds.
 */
export function checkPreview({result, limits}, prior) {
  requireThat(result.stopAt && Date.parse(result.stopAt)>Date.now() &&
    result.windows.every(w=>w.availablePercent>0),'No spare allowance in every window. Wait for a fresh check.')
  if (prior) {
    const {windows, ...policy} = limits
    const {windows:old, ...oldPolicy} = prior
    requireThat(JSON.stringify(policy)===JSON.stringify(oldPolicy) && windows.length===old.length &&
      windows.every((w,i) => w.reset===old[i].reset && w.given>=old[i].given &&
        w.remaining>old[i].floor && w.remaining<=old[i].remaining),
      'A protected balance, window or setting changed. Stop and review with the donor.')
  }
  return Date.parse(result.stopAt)
}

/** Return a single iCalendar reminder as text. The caller decides whether to schedule it. */
export function reminder({nextCheckAt}, now = Date.now()) {
  const time = ms => new Date(ms).toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'')
  const next = Date.parse(nextCheckAt)
  requireThat(Number.isFinite(next) && next>now, 'No future check to schedule. Review your next reset.')
  return [
    'BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Aiur//Donate//EN','BEGIN:VEVENT',
    'UID:donate-'+time(next)+'@aiur.team','DTSTAMP:'+time(now),'DTSTART:'+time(next),
    'DURATION:PT5M','SUMMARY:Check spare subscription usage for Aiur',
    'BEGIN:VALARM','TRIGGER:PT0S','ACTION:DISPLAY','DESCRIPTION:Check your Aiur Donate allowance',
    'END:VALARM','END:VEVENT','END:VCALENDAR',''
  ].join('\r\n')
}
