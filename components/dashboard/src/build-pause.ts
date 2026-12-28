import type { BuildHost, BuildStamp } from './build.ts'
import { button, node } from './build-dom.ts'

type Target = Readonly<{ host: string, project: string, instance: string, grantRevision: string }>
type State = Target & {
  stamp: BuildStamp, generation: string, paused: boolean, pause: boolean, resume: boolean
}

/** A retry must repeat the original key, expected Runtime generation and authenticated selection. */
export type PauseRequest = Target & {
  stamp: BuildStamp, expectedGeneration: string, key: string, action: 'pause' | 'resume'
}

type Reply = 'denied' | 'stale' | 'uncertain' | { key: string, generation: string, paused: boolean }

/**
 * Pin one Runtime selection per mount. Read only already authorized local state.
 * The host must recheck actor, selection, grant and generation under the admission lock.
 * Return the owner's current state after commit or receipt recovery. Abort on revocation.
 */
export type PauseClient = {
  target: Target
  read(): State | null
  change?(request: PauseRequest, signal: AbortSignal): Promise<Reply>
}

type Slot = NonNullable<BuildHost['newStarts']>
type Operation = { request: PauseRequest, busy: boolean }
type Session = { operation?: Operation, paint?: (reply?: Reply) => void }
const named = (value: unknown) => typeof value === 'string' && !!value.trim()

function observe(client: PauseClient, target: Target, view: Parameters<Slot>[0]) {
  try {
    if (!view.current() || target.project !== view.stamp.project) return
    const row = client.read()
    if (row && row.host === target.host && row.project === target.project && row.instance === target.instance &&
        row.grantRevision === target.grantRevision && named(target.host) && named(target.instance) &&
        named(target.grantRevision) && named(row.generation) && typeof row.paused === 'boolean' &&
        view.accepts(row.stamp) && view.current()) return { ...row }
  } catch { /* An unavailable control does not retire Build. */ }
}

function settled(row: State, request: PauseRequest, reply: Reply) {
  if (typeof reply === 'string') return reply === 'denied' || reply === 'stale'
  return reply.key === request.key && row.generation === reply.generation &&
    row.paused === reply.paused && row.generation !== request.expectedGeneration
}

function controls(menu: HTMLElement, heading: HTMLElement, signal: AbortSignal) {
  const toggle = button('ax-mi ax-pause aiur-shell__menu-item','')
  const copy = node('span'), action = node('span','ax-start-action')
  const notice = node('span','ax-paused aiur-shell__paused')
  notice.setAttribute('role','status')
  toggle.title = 'Only this project instance. Active work and ticket holds stay unchanged.'
  const scope = node('small')
  const indicator = node('i','ax-sw aiur-shell__switch')
  copy.append(action,scope)
  toggle.append(copy,indicator)
  menu.prepend(toggle)
  heading.append(notice)
  signal.addEventListener('abort', () => { toggle.remove(); notice.remove() }, { once:true })

  return { toggle, show(state: State | undefined, op: Operation | undefined, disabled: boolean, reply?: Reply) {
    const pause = op?.request.action === 'pause'
    const progress = op?.busy ? (pause ? 'Pausing…' : 'Resuming…') : ''
    const status = op ? progress || 'Change unconfirmed' : state?.paused ? 'New starts paused' : ''
    scope.textContent = reply === 'denied' ? 'This instance · denied'
      : reply === 'stale' ? 'This instance · changed' : 'This project instance'
    notice.textContent = status
    notice.classList.toggle('show', !!status)
    toggle.disabled = disabled
    toggle.setAttribute('aria-busy', String(!!op?.busy))
    if (state && !op) {
      toggle.setAttribute('role','switch')
      toggle.setAttribute('aria-label','Pause new starts on this project instance')
      toggle.setAttribute('aria-checked',String(state.paused))
      indicator.hidden = false
      const next = state.paused ? 'Resume new starts' : 'Pause new starts'
      action.textContent = disabled ? status || 'Project pause off' : next
    } else {
      for (const attr of ['aria-checked','aria-label','role']) toggle.removeAttribute(attr)
      indicator.hidden = true
      const retry = pause ? 'Retry pause' : 'Retry resume'
      action.textContent = !state ? 'Start state unknown' : progress || (disabled ? status : retry)
    }
  } }
}

/**
 * Add the V0 Settings switch and header notice for one selected project instance.
 * Filters and resizes share one pending command. Only an explicit retry may send it again.
 */
export function buildPause(client: PauseClient): Slot {
  const target = { ...client.target }
  const sessions = new WeakMap<AbortSignal,Session>()
  return view => {
    const { signal, lifetime } = view
    if (!view.current()) return
    const session: Session = sessions.get(lifetime) ?? {}
    sessions.set(lifetime,session)
    const ui = controls(view.menu,view.heading,signal)
    let displayed: State | undefined

    function allowed(row: State, op?: Operation) {
      const action = op?.request.action ?? (row.paused ? 'resume' : 'pause')
      return !op?.busy && row[action] === true && typeof client.change === 'function' &&
        (!op || view.accepts(op.request.stamp))
    }

    function paint(reply?: Reply) {
      const row = observe(client,target,view)
      if (signal.aborted) return
      const op = session.operation
      if (op && row && reply && settled(row,op.request,reply)) delete session.operation
      displayed = row
      ui.show(row, row ? session.operation : undefined, !row || !allowed(row,session.operation), reply)
    }

    async function invoke() {
      if (signal.aborted || ui.toggle.disabled || !displayed) return
      const row = observe(client,target,view)
      if (!row || !client.change || !allowed(row,session.operation) || row.generation !== displayed.generation ||
          row.paused !== displayed.paused) return paint()
      const request: PauseRequest = session.operation?.request ?? {
        ...target, stamp:{...view.stamp}, expectedGeneration:row.generation,
        key:crypto.randomUUID?.() ?? crypto.getRandomValues(new Uint32Array(4)).join('-'),
        action:row.paused ? 'resume' : 'pause',
      }
      const op: Operation = { request,busy:true }
      session.operation = op
      ui.show(row,op,true)
      let reply: Reply
      try { reply = await client.change({...request,stamp:{...request.stamp}},lifetime) }
      catch { reply = 'uncertain' }
      if (session.operation !== op || lifetime.aborted) return
      op.busy = false
      session.paint?.(reply)
    }

    session.paint = paint
    signal.addEventListener('abort',() => { if (session.paint === paint) delete session.paint },{once:true})
    ui.toggle.addEventListener('click',invoke,{signal})
    paint()
  }
}
