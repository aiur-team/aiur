// V0 executor_live.ex and the ExecutorFooter hook in layouts.ex at be8676b3, for one authorized local conversation.
import { bindComposer, type ComposerOptions, type OutgoingMessage, type SendReply } from '../../conversation-widget/src/bind.ts'
import type { Entry } from '../../ticket-details/src/controller.ts'
import type { Detail } from '../../ticket-details/src/detail.ts'
import type { BuildHost, BuildStamp, ExecutorView } from './build.ts'
import { button, labelled, node } from './build-dom.ts'
import { count, label } from './build-panel.ts'
import type { Reading } from './build-ticket-reading.ts'
import { transcript } from './build-ticket-views.ts'

type Lookup = Parameters<NonNullable<ComposerOptions['lookup']>>[0]
const states = { working:'Working', idle:'Idle', waiting:'Waiting for input', ended:'Session ended', unknown:'Status unknown' }

/** A line of the local transcript. Set delivery only on a message from an operator, from evidence of its delivery. */
export type ExecutorEntry = Entry & { delivery?: 'queued' | 'delivered' | 'consumed' | 'unknown' }
/** What this viewer may see now. Bind it to the current Build stamp. Another thread or attempt is another conversation. */
export type ExecutorReading = {
  stamp: BuildStamp, expiresAtMs: number, observedAtMs: number
  thread: string, attempt: string
  state: keyof typeof states, activity?: string
  entries: readonly ExecutorEntry[], gap: boolean
  /** The host's own grant to write in this conversation. */
  writable: boolean
}
/**
 * Local reads and an optional text path to one Executor conversation. The host checks access again on every call.
 * Return null without an Executor or without access. A message is only text. It answers no Request.
 */
export type ExecutorHost = {
  read(stamp: Readonly<BuildStamp>): ExecutorReading | 'unavailable' | null
  /** Omit for a read-only panel. */
  send?(stamp: Readonly<BuildStamp>, message: OutgoingMessage, signal: AbortSignal): Promise<SendReply>
  lookup?(stamp: Readonly<BuildStamp>, key: Lookup, signal: AbortSignal): Promise<SendReply>
}

const same = (a: ExecutorReading, b: ExecutorReading) => a.thread === b.thread && a.attempt === b.attempt
const canWrite = (host: ExecutorHost, sample: ExecutorReading) =>
  !!host.send && sample.writable === true && sample.state !== 'ended'

function read(host: ExecutorHost, view: ExecutorView): ExecutorReading | 'unavailable' | null {
  try {
    const held = host.read({ ...view.stamp })
    if (held === null) return null
    // Copy it. The host may reuse its object for another conversation.
    const sample = held !== 'unavailable' && { ...held }
    if (sample && view.accepts(sample.stamp) && count(sample.expiresAtMs) &&
        sample.expiresAtMs >= view.stamp.expiresAtMs && label(sample.thread) && label(sample.attempt) &&
        Object.hasOwn(states,sample.state) && Array.isArray(sample.entries)) return sample
  } catch { /* An Executor outage must not retire Build. */ }
  return 'unavailable'
}

function footer() {
  const root = labelled(node('aside','executor-footer'),'Executor')
  root.dataset.node = 'executor-footer'
  const bar = node('div','executor-footer__bar'), state = node('span','executor-footer__state')
  const status = node('span','executor-footer__summary')
  status.setAttribute('role','status')
  const dot = node('span','executor-footer__dot')
  dot.setAttribute('aria-hidden','true')
  state.append(dot,status)
  bar.append(node('span','executor-footer__label','Executor'),state)
  root.append(bar)
  return { root, bar, status }
}

function age(sample: ExecutorReading, asOfMs: number) {
  const ms = count(sample.observedAtMs) ? asOfMs - sample.observedAtMs : -1
  if (ms < 0) return
  return (ms < 60_000 ? Math.floor(ms/1000)+'s' : Math.floor(ms/60_000)+'m') + ' old at the last update'
}

/** The BO-60 text composer. Its draft lives as long as this permission to write. */
function composer(host: ExecutorHost, stamp: () => Readonly<BuildStamp>, sample: ExecutorReading, active: () => boolean, signal: AbortSignal) {
  const root = node('div','executor-footer__compose'), form = node('div','cv-in')
  const input = labelled(node('textarea'),'Message the Executor')
  input.rows = 1
  input.placeholder = 'Message the Executor…'
  const send = button('cv-send','Send',()=>void submit())
  const status = node('div','cv-feedback')
  status.setAttribute('role','status')
  const { account, project } = stamp(), { thread, attempt } = sample
  const bound = bindComposer({
    input, drafts:new Map(), scope:{ account, project, thread, attempt },
    onSend: async message => active() ? host.send!(stamp(),message,signal) : { status:'denied' },
    lookup: async key => active() && host.lookup ? host.lookup(stamp(),key,signal) : { status:'uncertain' },
    onState(state) {
      send.disabled = state.sending || (!state.text.trim() && !state.unsettled)
      send.textContent = state.sending ? 'Sending…' : state.unsettled ? 'Check & retry' : 'Send'
      if (!state.sending && state.unsettled) status.textContent = 'Delivery unconfirmed'
    },
  })
  async function submit() {
    if (send.disabled) return
    status.textContent = ''
    // The button is disabled while sending and would drop keyboard focus.
    if (document.activeElement === send) input.focus({ preventScroll:true })
    const outcome = await bound.send().catch(()=>({ status:'unknown' as const }))
    if (outcome.status === 'accepted') status.textContent = 'Sent'
    else if (outcome.status === 'refused') status.textContent = 'Not sent · Draft saved'
    else if (outcome.status !== 'missing') status.textContent = 'Delivery unconfirmed'
  }
  input.onkeydown = event => {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return
    event.preventDefault()
    void submit()
  }
  input.oninput = () => { if (!bound.state.unsettled) status.textContent = '' }
  signal.addEventListener('abort',()=>{
    bound.dispose()
    input.value = ''
    root.remove()
  },{once:true})
  form.append(input,send)
  root.append(form,status)
  return root
}

// Filters, Settings, the rail and Trace can consume Escape without cancelling the event.
// Check them before they close, then give the target a chance to prevent the shortcut.
function bindEscape(area: HTMLElement, footer: HTMLElement, signal: AbortSignal, dismiss: () => void) {
  const build = area.closest?.<HTMLElement>('.aiur-build')
  const scope = build ?? footer
  const offered = new WeakSet<KeyboardEvent>()
  if (build) build.addEventListener('keydown',event=>{
    if (event.key !== 'Escape') return
    // Slots can put a control inside a dialog that isn't one of its light DOM ancestors.
    const path = event.composedPath()
    const target = path[0]
    const owner = path.find(el=>el instanceof Element && el.matches('.aiur-build'))
    if (!(target instanceof Element) || owner !== build) return
    if (path.some(el=>el instanceof Element && el.matches('dialog, [role="dialog"], [role="alertdialog"], [role="menu"]'))) return
    if (target.closest('.aiur-shell__settings.open, .bd-filters:has(.bd-pop), .bd-tracing, .nav-drag')) return
    offered.add(event)
  },{ capture:true, signal })
  scope.addEventListener('keydown',event=>{
    if (build && !offered.delete(event)) return
    if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented || event.repeat) return
    dismiss()
  },{ signal })
}

function conversation(host: ExecutorHost, first: ExecutorReading, check: () => void, signal: AbortSignal, area: HTMLElement) {
  const { root, bar, status } = footer()
  const panel = node('div','executor-footer__panel')
  panel.id = 'executor-'+crypto.randomUUID()
  const toggle = button('executor-footer__toggle','',()=>{
    // Access can end between two updates. Read it again before any text appears.
    if (panel.hidden) check()
    show(panel.hidden)
  })
  toggle.setAttribute('aria-controls',panel.id)
  const facts = node('dl','executor-footer__facts')
  const rail = labelled(node('section','executor-footer__rail'),'Executor status')
  rail.append(facts)
  const thread = node('div','executor-footer__thread'), note = node('p','executor-footer__note')
  const chat = labelled(node('section','executor-footer__conversation'),'Executor conversation')
  chat.append(node('h2','','Conversation'),thread,note)
  panel.append(rail,chat)
  bar.append(toggle)
  root.append(panel)

  const reading: Reading = {}
  let sample = first, view: ExecutorView, shown = ''
  let drawn: AbortController | undefined, writing: AbortController | undefined

  function clearLog() {
    drawn?.abort()
    drawn = undefined
    shown = ''
    thread.replaceChildren()
  }

  // Keep the first visible line, or follow the end. Leave an unchanged transcript and its selection alone.
  function drawLog() {
    const { entries, gap, attempt } = sample, next = JSON.stringify([entries,gap])
    if (panel.hidden || shown === next) return
    const focused = thread.contains(document.activeElement)
    clearLog()
    shown = next
    drawn = new AbortController()
    const seen = { status:'current', generation:'', observedMs:null, checkedAgoMs:null } as const
    const sent = entries.flatMap(({ id, attempt, delivery }) => delivery && attempt ? [{ id, attempt, delivery, worker:'Operator' }] : [])
    const detail: Pick<Detail,'attempt'|'replies'> = {
      attempt:{ ...seen, value:{ id:attempt, worker:'Executor', outcome:'unknown' } }, replies:{ ...seen, value:sent },
    }
    const { log, position } = transcript('chat',{ entries, gap, cursor:null },detail as Detail,async()=>null,reading)
    labelled(log,'Executor transcript','log')
    thread.append(log)
    if (position) {
      thread.append(position.jump)
      position.observe(drawn.signal)
      position.reveal()
    }
    if (focused) log.focus({ preventScroll:true })
  }

  function show(open: boolean) {
    if (signal.aborted) return
    root.dataset.open = String(open)
    panel.hidden = !open
    toggle.setAttribute('aria-expanded',String(open))
    labelled(toggle,open ? 'Collapse Executor panel' : 'Expand Executor panel')
    if (open) drawLog()
    else clearLog()
  }

  // Check the live reading at the moment of an action, not the one that was drawn.
  function active(owner: AbortController) {
    const now = !owner.signal.aborted && view.current() ? read(host,view) : null
    if (now && now !== 'unavailable' && same(now,sample) && canWrite(host,now) && !owner.signal.aborted && view.current()) return true
    check()
    return false
  }

  bindEscape(area,root,signal,()=>{
    if (panel.hidden || !view.current() || signal.aborted) return
    show(false)
    toggle.focus({ preventScroll:true })
  })
  signal.addEventListener('abort',()=>{
    writing?.abort()
    clearLog()
    root.remove()
  },{once:true})
  show(false)

  return {
    root, toggle,
    fits: (next: ExecutorReading) => same(first,next),
    update(next: ExecutorReading, at: ExecutorView) {
      sample = next
      view = at
      const write = canWrite(host,next)
      if (!write && writing) {
        const old = writing
        writing = undefined
        old.abort()
        // Cancelling a send runs host code. Draw nothing from a reading made before it.
        return false
      }
      const checked = age(next,at.asOfMs), summary = states[next.state] + (next.activity ? ' · '+next.activity : '')
      if (status.textContent !== summary) status.textContent = summary
      status.dataset.state = next.state === 'waiting' ? 'waiting_for_input' : next.state
      status.dataset.freshness = checked ? 'fresh' : 'stale'
      facts.replaceChildren()
      for (const [name,value] of [['Status',states[next.state]],['Activity',next.activity],['Checked',checked ?? 'Age unknown']])
        if (value) facts.append(node('dt','',name),node('dd','',value))
      if (write && !writing) {
        const owner = writing = new AbortController()
        chat.append(composer(host,()=>({ ...view.stamp }),next,()=>active(owner),owner.signal))
      }
      note.hidden = write
      note.textContent = write ? '' : next.state === 'ended' ? 'Session ended · Read only' : 'Read only'
      drawLog()
      return true
    },
  }
}

/**
 * Supply as `host.executor` to show the V0 Executor bar and panel. Load `build-executor.css` with it.
 * It starts closed. The choice, reading place and draft last while this viewer keeps the same conversation.
 */
export function buildExecutor(host: ExecutorHost): NonNullable<BuildHost['executor']> {
  return ({ root, signal, check }) => {
    let open: { life: AbortController, panel: ReturnType<typeof conversation> } | undefined
    let outage = false, focused = false
    function end() {
      const old = open
      open = undefined
      outage = false
      root.replaceChildren()
      old?.life.abort()
    }
    signal.addEventListener('abort',end,{once:true})
    return function update(view) {
      const sample = read(host,view)
      // Reading runs host code, which can refresh Build or end access. Then Build decides again from its newest access.
      if (signal.aborted || !view.current()) return check()
      if (open && (!sample || sample === 'unavailable' || !open.panel.fits(sample))) {
        focused = root.contains(document.activeElement)
        end()
        // So does cancelling a send. The next update has none to cancel.
        return check()
      }
      const refocus = focused
      focused = false
      if (!sample) return end()
      if (sample === 'unavailable') {
        if (outage) return
        outage = true
        const { root:bar, status } = footer()
        status.textContent = 'Unavailable'
        status.dataset.state = 'unavailable'
        root.append(bar)
        return
      }
      if (!open) {
        end()
        const life = new AbortController()
        open = { life, panel:conversation(host,sample,check,life.signal,root) }
        root.append(open.panel.root)
      }
      const { panel } = open
      if (!panel.update(sample,view)) return check()
      if (refocus) panel.toggle.focus({ preventScroll:true })
    }
  }
}
