// Native dialog, tab order and dismissal follow Aiur V0 be8676b3, aiur-ticket-detail/frame.mts and build-home/modal.
import { mountTicketDetail, type DetailPanel } from '../../ticket-details/src/view.ts'
import type { DetailReader } from '../../ticket-details/src/controller.ts'
import type { TicketKey } from '../../ticket-details/src/detail.ts'
import { button, labelled, node } from './build-dom.ts'
import { icon } from './build-icons.ts'
import type { Reading } from './build-ticket-reading.ts'
import { buildConditions, showNeighbors, summary, transcript, type BuildSample, type Neighbors } from './build-ticket-views.ts'

type Viewer = { actor: string, account: string, grantRevision: string, grant: string, instance?: string }
/** The board has already matched the full ticket incarnation to the current access scope. */
export type Selection = {
  root: HTMLElement
  /** Opaque for one board opening. Replace on close, navigation or any change of viewer access. */
  continuity?: object
  /** Stable opener in the board. The board resolves its fallback when the row leaves. */
  opener?: HTMLElement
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
/** A reader deliberately installed without a stream can show held evidence. Its current() never allows actions. */
export type TicketActivitySlot = TicketSlot & { saved?(): boolean }
/** Optional local presentation data and independently granted integrations. No remote lookup on mount. */
export type TicketOptions = {
  context?(key: TicketKey, revision: number): { key: TicketKey, revision: number, description: string, openNative?(): void } | null
  chat?(slot: TicketSlot): void
  request?(slot: TicketSlot): void
  /** Show held operation evidence for the current attempt, including one that has finished. */
  activity?(slot: TicketActivitySlot): void
  /** Mount locally. Return a refresh handler to read reviews when the user selects Review. */
  workflow?(slot: TicketSlot): (()=>void) | undefined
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

// Aiur V0 build-home/modal/live.js. A phone keyboard can obscure the layout viewport.
function fitViewport(dialog:HTMLDialogElement, signal:AbortSignal) {
  const viewport = dialog.ownerDocument.defaultView?.visualViewport
  if (!viewport) return
  const fit = () => {
    const { scale, height, offsetTop } = viewport
    if (scale !== 1 || height <= 0) return
    dialog.style.setProperty('--cv-vvh',height+'px')
    dialog.style.setProperty('--cv-top',offsetTop+'px')
  }
  viewport.addEventListener('resize',fit,{signal})
  viewport.addEventListener('scroll',fit,{signal})
  fit()
}

/** Style the owner's public parts without taking over keyboard, refresh or dismissal. */
function frame(dialog: HTMLDialogElement) {
  const part = (name:string) => dialog.querySelector<HTMLElement>('[part='+name+']')!
  dialog.classList.add('tk-backdrop','show','tk-modal','bdm')
  const head = part('header'), exit = part('close'), heading = part('heading')
  const mark = node('span','bm-ep')
  mark.append(icon('ticket'))
  head.classList.add('tk-head','bm-h')
  head.prepend(mark)
  part('title').classList.add('bm-tt')
  part('actions').classList.add('bm-act')
  part('refresh').classList.add('bm-refresh')
  exit.classList.add('tk-close','bm-ib')
  exit.setAttribute('aria-label','Close ticket')
  exit.replaceChildren(icon('x'))
  return { heading, name:part('title'), tools:part('actions') }
}

/** Render the V0 Build tabs inside a single Ticket Details selection. */
export function ticketPanel(reader: DetailReader, now: () => number, options: TicketOptions = {}) {
  const visits = new WeakMap<object, Reading>()
  return ({ root, opener, continuity = {}, key: identity, viewer, plan, neighbors, title, signal, current, close }: Selection) => {
    if (signal.aborted || !current()) return
    const key = Object.freeze({ ...identity })
    let saved = reader.subscribe === undefined
    const reading = visits.get(continuity) ?? {}
    visits.set(continuity,reading)
    let editing = false
    function reset() {
      delete reading.scope
      delete reading.tab
      delete reading.mark
      editing = false
    }
    const owner = mountTicketDetail(root,{
      reader, now, panel,
      onState(state) {
        if (state.live) saved = false
        if (state.status !== 'ready' && state.status !== 'loading' && state.status !== 'closed') reset()
      },
      card: target => same(key,target) && current() ? { key, title } : null,
      // Report every close. Reading access first could end this ticket and lose the person's choice.
      onClose() { close() },
    })
    const header = frame(owner.dialog)
    fitViewport(owner.dialog,signal)
    signal.addEventListener('abort',()=>owner.dispose(),{ once:true })
    if (!owner.open(key,opener ?? root) && !signal.aborted) {
      owner.dispose()
      if (!signal.aborted) close()
    }

    function panel(state:DetailPanel) {
      const pane = node('div','bm-content')
      const valid = () => !signal.aborted && !state.signal.aborted && owner.dialog.open && owner.dialog.isConnected && current()
      const { detail, revision } = state
      if (!valid() || detail.lifecycle.status !== 'current') {
        reset()
        pane.append(node('p','cv-sys','Ticket unavailable'))
        return pane
      }
      const target = detail.attempt.status === 'current' ? detail.attempt.value : null
      const scope = JSON.stringify([key.project,key.repository,key.ticket,key.generation,viewer?.actor,viewer?.account,
        viewer?.instance,viewer?.grant,viewer?.grantRevision,target?.worker,target?.id])
      // A saved ticket never had a stream. A lost or failed one gives up the place.
      if (reading.scope !== scope || !state.live && !(saved && reader.subscribe === undefined)) reset()
      reading.scope = scope
      const number = '#'+key.ticket
      const meta = node('div','bm-meta'), tools = node('div','bm-native')
      header.heading.replaceChildren(node('span','bm-num tk-id',number+' '),node('span','tk-title',title))
      header.name.append(meta)
      header.tools.prepend(tools)
      const body = node('div','tk-body'), bar = labelled(node('nav','bm-tabs'),'Ticket sections','tablist')
      const conditions = labelled(node('section','bm-conditions'),'Build snapshot')
      pane.append(conditions,bar,body)
      state.signal.addEventListener('abort',()=>{ meta.remove(); tools.remove() },{ once:true })
      pane.addEventListener('focusin',event=>{ editing = (event.target as HTMLElement).tagName==='TEXTAREA' })
      const status = node('span','bm-st '+detail.lifecycle.value.state.toLowerCase())
      status.append(node('i'), detail.lifecycle.value.state)
      if (plan?.qpos != null) status.append(' · Q'+plan.qpos)
      meta.append(status,node('span','',key.repository))
      if (plan?.snapshot) buildConditions(conditions,plan.snapshot)
      const description = node('section','bm-doc'), article = node('article','bm-art')
      let local
      try { local = options.context?.({ ...key },revision) } catch { /* The description has an independent owner. */ }
      if (!valid()) return pane
      if (local && local.revision === revision && same(local.key,key)) {
        article.append(node('small','bm-src',number),node('p','bm-sum',local.description))
        const open = local.openNative
        if (open) tools.append(button('cv-more','Open ticket',()=>{ if (valid()) open() }))
      } else article.append(node('p','bm-sum',detail.progress.status === 'current' && detail.attempt.status === 'current' &&
          detail.progress.value.attempt === detail.attempt.value.id ? detail.progress.value.text : 'Description unavailable'))
      const side = summary(detail,plan)
      if (neighbors) showNeighbors(side,neighbors,valid)
      description.append(article,side)
      const panels = new Map<string,HTMLElement>()
      const log = (source: string) => transcript(source,state.history[source],detail,async () => {
        const entries = valid() ? await state.loadEarlier(source) : null
        return valid() ? entries : null
      }, source === 'chat' ? reading : undefined)
      const chat = node('section','cv-main')
      const { log:history,position } = log('chat')
      position?.observe(state.signal)
      chat.append(history)
      if (position) chat.append(position.jump)
      const gates = node('div','bm-gates')
      let showWorkflow: (()=>void) | undefined
      if (viewer && target && options.activity && (state.live || saved)) {
        const area = node('div','bm-activity')
        try {
          options.activity({
            key, root:area, viewer:{...viewer}, revision, attempt:target.id, signal:state.signal,
            current:()=>state.current() && valid(),
            saved:state.live ? undefined : ()=>saved && reader.subscribe === undefined && valid(),
          })
        } catch { area.replaceChildren() }
        if (!valid()) return pane
        if (area.childElementCount) bar.before(area)
      }
      if (viewer && state.live) {
        const attempt = detail.attempt.status === 'current' && detail.attempt.value.outcome === 'running' ? detail.attempt.value.id : undefined
        const slot = (root:HTMLElement):TicketSlot => ({
          key, root, viewer:{...viewer}, revision, attempt, current:()=>state.current() && valid(), signal:state.signal,
        })
        try { showWorkflow = options.workflow?.(slot(gates)) } catch { /* Transcript remains available. */ }
        if (!valid()) return pane
        for (const name of ['request','chat'] as const) {
          const mount = options[name]
          if (!mount || (name === 'chat' && !attempt)) continue
          const area = node('div','tk-'+name)
          chat.append(area)
          try { mount(slot(area)) }
          catch { area.replaceChildren(node('p','cv-sys','Control unavailable')) }
          if (!valid()) return pane
        }
      }
      if (state.history.chat || chat.querySelector('.tk-chat:not(:empty),.tk-request:not(:empty)')) {
        if (!chat.querySelector('.tk-chat:not(:empty)')) chat.append(node('p','cv-sys','Read only'))
        panels.set('Conversation',chat)
      }
      panels.set('Description',description)
      panels.set('Timeline',log('timeline').log)
      if (showWorkflow) {
        const review = node('section','bm-review')
        review.append(gates)
        if (state.history.review) review.append(log('review').log)
        panels.set('Review',review)
      } else if (state.history.review) panels.set('Review',log('review').log)
      const select = tabs(bar,body,panels,name=>{
        if (!valid()) return
        reading.tab = name
        if (name === 'Review') showWorkflow?.()
        if (name === 'Conversation') queueMicrotask(()=>{
          if (!valid() || chat.hidden) return
          position?.reveal()
          if (editing && !bar.contains(document.activeElement)) chat.querySelector('textarea')?.focus({ preventScroll:true })
        })
      })
      select(reading.tab && panels.has(reading.tab) ? reading.tab : panels.keys().next().value!)
      return pane
    }
  }
}
