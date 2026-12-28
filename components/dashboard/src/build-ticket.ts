// Native dialog, tab order and dismissal follow Aiur V0 be8676b3, aiur-ticket-detail/frame.mts and build-home/modal.
import { TicketDetailController, type DetailReader, type DetailState } from '../../ticket-details/src/controller.ts'
import type { TicketKey } from '../../ticket-details/src/detail.ts'
import { button, labelled, node } from './build-dom.ts'
import { icon } from './build-icons.ts'
import { buildConditions, showNeighbors, summary, transcript, type BuildSample, type Neighbors } from './build-ticket-views.ts'

type Viewer = { actor: string, account: string, grantRevision: string, grant: string, instance?: string }
/** The board has already matched the full ticket incarnation to the current access scope. */
export type Selection = {
  root: HTMLElement
  key: TicketKey
  viewer?: Viewer
  plan?: { qpos: number | null, wave?: number, snapshot?: BuildSample }
  neighbors?: Neighbors
  title: string
  signal: AbortSignal
  current: () => boolean
  close: () => void
}
/** One current ticket revision. A host slot must obtain independent authorization before acting. */
export type TicketSlot = {
  root: HTMLElement, key: TicketKey, viewer: Viewer, revision: number, attempt?: string, signal: AbortSignal, current(): boolean
}
/** Optional local presentation data and independently granted integrations. No remote lookup on mount. */
export type TicketOptions = {
  context?(key: TicketKey, revision: number): { key: TicketKey, revision: number, description: string, openNative?(): void } | null
  chat?(slot: TicketSlot): void
  request?(slot: TicketSlot): void
}

const same = (a: TicketKey,b: TicketKey) => a.project === b.project && a.repository === b.repository &&
  a.ticket === b.ticket && a.generation === b.generation

function tabs(bar: HTMLElement, body: HTMLElement, panels: Map<string, HTMLElement>, choose: (tab: string) => void) {
  const buttons = new Map<string, HTMLButtonElement>()
  function select(tab: string) {
    choose(tab)
    for (const [name,panel] of panels) {
      panel.hidden = tab !== name
      const trigger = buttons.get(name)!
      trigger.setAttribute('aria-selected',String(!panel.hidden))
      trigger.tabIndex = panel.hidden ? -1 : 0
    }
  }
  for (const [name,panel] of panels) {
    const tab = button('bm-tab',name,()=>select(name))
    const id = 'ticket-'+crypto.randomUUID()
    tab.setAttribute('role','tab')
    tab.setAttribute('aria-controls',id)
    panel.id = id
    labelled(panel,name,'tabpanel')
    tab.onkeydown = event => {
      const names = [...panels.keys()], index = names.indexOf(name)
      const next = event.key === 'ArrowLeft' ? (index+names.length-1)%names.length :
        event.key === 'ArrowRight' ? (index+1)%names.length : event.key === 'Home' ? 0 : event.key === 'End' ? names.length-1 : -1
      if (next < 0) return
      event.preventDefault()
      select(names[next])
      buttons.get(names[next])!.focus()
    }
    buttons.set(name,tab)
    bar.append(tab)
    body.append(panel)
  }
  return select
}

/** Open held evidence, scoped history and optional chat. The Build host restores focus on dismissal. */
export function ticketPanel(reader: DetailReader, now: () => number, options: TicketOptions = {}) {
  return ({ root, key: identity, viewer, plan, neighbors, title, signal, current, close }: Selection) => {
    if (signal.aborted || !current()) return
    const key = Object.freeze({ ...identity })
    const dialog = labelled(node('dialog','tk-backdrop show'),'Ticket context')
    const pane = node('div','tk-modal bdm')
    const head = node('header','tk-head bm-h')
    const mark = node('span','bm-ep')
    mark.append(icon('ticket'))
    const name = node('div','bm-tt'), heading = node('h2'), number = node('span','bm-num tk-id'), text = node('span','tk-title','Ticket')
    heading.tabIndex = -1
    heading.append(number,text)
    const meta = node('div','bm-meta')
    name.append(heading,meta)
    const exit = labelled(button('tk-close bm-ib','',close),'Close ticket')
    exit.append(icon('x'))
    const tools = node('div','bm-act')
    head.append(mark,name,tools,exit)
    const body = node('div','tk-body'), bar = labelled(node('nav','bm-tabs'),'Ticket sections','tablist')
    const conditions = labelled(node('section','bm-conditions'),'Build snapshot')
    pane.append(head,conditions,bar,body)
    dialog.append(pane)
    dialog.addEventListener('cancel', event => { event.preventDefault(); close() })
    dialog.addEventListener('click', event => { if (event.target === dialog) close() })
    dialog.addEventListener('close', () => { if (!signal.aborted) close() })
    let active: AbortController | undefined, last = '', selected = '', focused = false
    function clear() {
      const previous = active
      active = undefined
      previous?.abort()
      text.textContent = 'Ticket'
      number.textContent = ''
      for (const el of [body,bar,meta,tools,conditions]) el.replaceChildren()
    }
    function reset(state: DetailState) {
      if (signal.aborted || !current()) return
      const stamp = JSON.stringify([state.status,state.revision,state.live])
      if (stamp === last && active) return
      last = stamp
      if (body.contains(document.activeElement)) focused = document.activeElement?.tagName === 'TEXTAREA'
      clear()
      const owner = active = new AbortController()
      const valid = () => active === owner && !signal.aborted && current()
      const detail = state.status === 'ready' ? control.detail(now()) : null
      if (!detail || detail.lifecycle.status !== 'current' || state.revision === null) {
        const status = state.status === 'loading' ? 'Loading ticket…' : state.status === 'missing' ? 'Ticket not found' : 'Ticket unavailable'
        const unavailable = node('p','cv-sys',status)
        unavailable.setAttribute('role','status')
        body.append(unavailable)
        if (state.status === 'unavailable' || state.status === 'stale')
          body.append(button('cv-more','Retry',()=>{ if (valid()) control.reconnect() }))
        return
      }
      const revision = state.revision
      number.textContent = /^\d+$/.test(key.ticket) ? '#'+key.ticket : key.ticket
      text.textContent = title
      const status = node('span','bm-st '+detail.lifecycle.value.state.toLowerCase())
      status.append(node('i'), detail.lifecycle.value.state)
      if (plan?.qpos != null) status.append(' · Q'+plan.qpos)
      meta.append(status,node('span','',key.repository))
      if (plan?.snapshot) buildConditions(conditions,plan.snapshot)
      if (reader.subscribe && !state.live) tools.append(button('cv-more','Reconnect',()=>{ if (valid()) control.reconnect() }))
      const description = node('section','bm-doc'), article = node('article','bm-art')
      let local
      try { local = options.context?.({ ...key },revision) } catch { /* The description has an independent owner. */ }
      if (!valid()) return
      if (local && local.revision === revision && same(local.key,key)) {
        article.append(node('small','bm-src',number.textContent),node('p','bm-sum',local.description))
        const open = local.openNative
        if (open) tools.append(button('cv-more','Open ticket',()=>{ if (valid()) open() }))
      } else article.append(node('p','bm-sum',detail.progress.status === 'current' && detail.attempt.status === 'current' &&
          detail.progress.value.attempt === detail.attempt.value.id ? detail.progress.value.text : 'Description unavailable'))
      const side = summary(detail,plan)
      if (neighbors) showNeighbors(side,neighbors,valid)
      description.append(article,side)
      const panels = new Map<string,HTMLElement>()
      const log = (source: string) => transcript(source,state.history[source],detail,async () => {
        if (!valid()) return null
        await control.loadEarlier(source)
        return valid() ? control.state.history[source] : null
      })
      const chat = node('section','cv-main')
      const history = log('chat')
      chat.append(history)
      if (viewer && state.live) {
        const attempt = detail.attempt.status === 'current' && detail.attempt.value.outcome === 'running' ? detail.attempt.value.id : undefined
        for (const slot of ['request','chat'] as const) {
          const mount = options[slot]
          if (!mount || (slot === 'chat' && !attempt)) continue
          const area = node('div','tk-'+slot)
          chat.append(area)
          try { mount({ key, root:area, viewer:{...viewer}, revision, attempt, current:valid, signal:owner.signal }) }
          catch { area.replaceChildren(node('p','cv-sys','Control unavailable')) }
          if (!valid()) return
        }
      }
      if (state.history.chat || chat.querySelector('.tk-chat:not(:empty),.tk-request:not(:empty)')) {
        if (!chat.querySelector('.tk-chat:not(:empty)')) chat.append(node('p','cv-sys','Read only'))
        panels.set('Conversation',chat)
      }
      panels.set('Description',description)
      panels.set('Timeline',log('timeline'))
      if (state.history.review) panels.set('Review',log('review'))
      const select = tabs(bar,body,panels,name=>{ selected=name })
      select(panels.has(selected) ? selected : panels.keys().next().value!)
      if (!chat.hidden) {
        history.scrollTop = history.scrollHeight
        if (focused) chat.querySelector('textarea')?.focus({ preventScroll: true })
      }
      focused = false
    }
    const control = new TicketDetailController(reader, reset)
    signal.addEventListener('abort', () => {
      clear()
      control.close()
      dialog.close()
      dialog.remove()
    }, { once:true })
    root.append(dialog)
    dialog.showModal()
    heading.focus()
    if (!control.open(key)) close()
  }
}
