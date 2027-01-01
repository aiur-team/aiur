// Port of the V0 reconnect notice, build-home/offline.js at be8676b3. V0 kept the live page. This shows a frozen copy.
import { kanban, type Board, type Display } from './build-board.ts'
import { button, labelled, node } from './build-dom.ts'
import { duration } from './build-readings.ts'
import type { BuildStamp } from './build.ts'

/** @internal The time of one reading. `last` does not ask the host. */
export type Clock = { now(): number, last(): number }
/** @internal The last authorized board, without readings, slots or handlers. */
export type Frozen = { stamp: BuildStamp, board: Board, display: Display, hue(lane?: string): number, clock: Clock, madeMs: number }

// The notice is checked this often while it is open. The host's own end time and page events can close it earlier.
const checkMs = 5_000
// V0 freed its button after the same time. It ends one attempt, never the host's decision.
const attemptMs = 10_000

/** @internal Remaining time by the host's decision for this exact stamp. The first end time can only get shorter. An end is final. */
export function retention(ask: () => number | undefined, time: () => number) {
  let until = Number.MAX_SAFE_INTEGER, stop = Infinity
  return () => {
    try {
      const end = until && ask(), now = time(), at = performance.now()
      if (end && Number.isSafeInteger(end) && Number.isSafeInteger(now)) {
        until = Math.min(until,end)
        // The browser's own steady timer also ends it, for example when the host's clock stops.
        stop = Math.min(stop,at + (until - now))
        if (stop > at) return Math.ceil(stop - at)
      }
    } catch { /* An unreadable decision keeps nothing. */ }
    return until = 0
  }
}

function picture({ board, display, hue }: Frozen) {
  // Without readings a card names only what the plan itself said.
  const grid = kanban(board,display,() => {},undefined,{ hue, read:() => undefined, tags:() => ({}), values:() => null })
  labelled(grid,'Read-only snapshot of the board')
  grid.tabIndex = 0
  for (const mark of grid.querySelectorAll('.lh-live')) mark.remove()
  for (const more of grid.querySelectorAll<HTMLButtonElement>('.kb-more')) {
    more.disabled = true
    more.textContent = 'More tickets are not shown'
  }
  const vp = node('div','bd-vp'), outer = node('div','bd-vpw'), area = node('div','bd-board')
  vp.dataset.view = 'Kanban'
  vp.append(grid)
  outer.append(vp)
  area.append(outer)
  return area
}

type Notice = {
  root: HTMLElement
  signal: AbortSignal
  /** Ask the host again. Return the milliseconds left, or zero after this notice was replaced. */
  check?: () => number
  /** Get the milliseconds left after each check that still allows the snapshot. */
  onCheck(wait: (left: number) => void): void
  /** Get the end of a pending try, and nothing once it settled. */
  onTry(stop?: () => void): void
  frozen?: Frozen
  /** False once this notice or its session ended or was replaced. */
  live(): boolean
  reconnect?: (signal: AbortSignal) => unknown
  /** Read again. Return false when this notice stays. */
  refresh(): boolean
}

/** One attempt. An answer after the limit or after this notice ended counts for nothing. */
async function attempt(run: (signal: AbortSignal) => unknown, signal: AbortSignal, onTry: Notice['onTry']) {
  const limit = new AbortController(), end = () => limit.abort()
  onTry(end)
  const timer = setTimeout(end,attemptMs)
  signal.addEventListener('abort',end,{ once:true })
  // Listen first. The host can end the session inside this call.
  const ended = new Promise<boolean>(done => limit.signal.addEventListener('abort',() => done(false),{ once:true }))
  try {
    return await Promise.race([Promise.resolve(run(limit.signal)).then(() => !limit.signal.aborted), ended])
  } catch { return false }
  finally {
    onTry()
    clearTimeout(timer)
    signal.removeEventListener('abort',end)
  }
}

/** @internal Say why the live board is gone. Show the frozen one only while the host still allows it. */
export function recoveryNotice({ root, signal, check, onCheck, onTry, frozen, live, reconnect, refresh }: Notice) {
  if (!frozen && !reconnect) return void root.append(node('p','kb-unavailable','Build unavailable'))
  const bar = node('div','bd-offline'), words = node('p',frozen ? '' : 'kb-unavailable')
  words.setAttribute('role','status')
  words.textContent = frozen ? 'Connection lost. Read-only snapshot.' : 'Build unavailable'
  bar.append(words)
  root.append(bar)

  if (frozen && check) {
    const age = node('small')
    bar.append(age)
    root.append(picture(frozen))
    let timer = 0
    // Every caller of the check can learn an earlier end, so each one sets the timer again.
    onCheck(left => {
      clearTimeout(timer)
      age.textContent = duration(Math.max(0,frozen.clock.last() - frozen.madeMs)) + ' old'
      timer = window.setTimeout(check,Math.min(checkMs,left))
    })
    document.addEventListener('visibilitychange',check,{ signal })
    for (const name of ['focus','pageshow']) window.addEventListener(name,check,{ signal })
    signal.addEventListener('abort',() => clearTimeout(timer),{ once:true })
    check()
  }
  if (!reconnect || signal.aborted) return

  let pending = false
  // Disabling the button would drop its focus, so a second press is ignored instead.
  const control = button('btn secondary sm','Reconnect',async () => {
    if (pending || !live() || check && !check()) return
    pending = true
    control.textContent = 'Reconnecting…'
    control.setAttribute('aria-disabled','true')
    const answered = await attempt(reconnect,signal,onTry)
    // A newer board can replace this notice before this line runs.
    if (!live() || answered && refresh()) return
    pending = false
    control.textContent = 'Reconnect'
    control.removeAttribute('aria-disabled')
    words.textContent = 'Could not reconnect. ' + (frozen ? 'Read-only snapshot.' : 'Build unavailable')
  })
  bar.append(control)
  return control
}
