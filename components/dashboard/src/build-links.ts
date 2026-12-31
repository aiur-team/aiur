import { spans, views, type View } from './build-controls.ts'
import type { rememberScroll } from './build-dom.ts'

type Scroll = ReturnType<typeof rememberScroll>
type Settings = { list?: string, span?: number, minimized?: boolean, trace?: boolean }
/** Public display choices only. Never include data identifiers or filters. */
export type BuildPresentation = {
  restore?: Settings
  save(value: Settings): void
}
type Controls = {
  path: '/' | '/build', signal: AbortSignal, initial: View
  open(view: View): void
}

/** Bind a dedicated history per Build mount. Settings are display hints, never grants. */
export type BuildHistory = (input: Controls) => {
  requested: View
  begin(view: View, current: () => boolean): BuildPresentation & { finish(): void }
  scroll(previous: Scroll): Scroll
} | undefined

const tabs = views.map(([icon,view]) => ({ id:icon === 'layers' ? 'build-order' : icon,view }))
const lists = ['features','lanes','priority']

function decode(search: string, initial: View) {
  const params = new URLSearchParams(search)
  const last = (key: string) => params.getAll(key).at(-1)
  const selected = last('view'), days = last('span')?.replace(/^0+/,'')
  const group = last('list')
  const mode = group === 'epics' ? 'lanes' : group
  const list = lists.find(id=>id === mode) ?? 'tickets'
  const span = spans.find(span=>String(span) === days) ?? 1
  const trace = last('trees') === '1', minimized = last('live') === 'min'
  // Where Timeline was the default, its address carried these settings without a view.
  const older = initial === 'DAG' && selected === undefined && (span !== 1 || trace || minimized)
  const view = tabs.find(tab=>tab.id === selected)?.view ?? (older ? 'Timeline' : initial)
  return { view, list, span, trace, minimized }
}

// Rebuild from public choices only. Never forward a path, fragment or arbitrary value from a contribution.
function address(path: string, initial: View, view: View, value: Settings) {
  const params = new URLSearchParams()
  const tab = tabs.find(tab=>tab.view === view)
  if (tab && (view !== 'Timeline' || initial !== 'Timeline')) params.set('view',tab.id)
  if (view === 'List') {
    const list = lists.find(id=>id === value.list)
    if (list) params.set('list',list)
  }
  if (view === 'Timeline' || view === 'Gantt') {
    if (value.trace === true) params.set('trees','1')
    if (value.minimized === true) params.set('live','min')
    const span = spans.find(days=>days === value.span)
    if (span && span !== 1) params.set('span',String(span))
  }
  return params.size ? path + '?' + params.toString() : path
}

// Only public addresses that this adapter writes can continue a chain after a reload.
function entry(browser: Window, path: string, initial: View) {
  let state: unknown
  try { state = browser.history.state } catch { return }
  if (!state || typeof state !== 'object' || Object.keys(state).length !== 2 ||
      !('aiurBuild' in state) || !('cursor' in state)) return
  const { aiurBuild, cursor } = state
  if (typeof aiurBuild !== 'string' || typeof cursor !== 'number' || !Number.isSafeInteger(cursor) || cursor < 0) return
  const words = aiurBuild.split('-',5)
  if (words.length !== 4 || !words.every(word => /^(0|[1-9]\d{0,9})$/.test(word) && Number(word) <= 0xffffffff)) return
  const settings = decode(browser.location.search,initial)
  if (browser.location.href !== browser.location.origin + address(path,initial,settings.view,settings)) return
  return { aiurBuild, cursor, settings }
}

// Navigation timing describes the entire document. A later remount must start independently.
const mounted = new WeakSet<Document>()
function reloaded(browser: Window, path: string, initial: View) {
  const doc = browser.document
  if (!doc || mounted.has(doc)) return
  mounted.add(doc)
  try {
    const nav = browser.performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
    if (nav?.type === 'reload' && nav.name === browser.location.href) return entry(browser,path,initial)
  } catch { /* Missing navigation information starts a fresh history. */ }
}

/**
 * Opt in to shareable V0 Build view links on a dedicated / or /build browser host.
 * Use one history owner. Do not share this window with a second router or bindNavigation.
 * Back and Forward request a new authorized paint. History stores only a navigation marker and index.
 */
export function buildLinks(browser: Window): BuildHistory {
  return ({path,initial,open,signal}) => {
    if (signal.aborted || !['/','/build'].includes(path) || browser.location.pathname !== path) return
    const resume = reloaded(browser,path,initial)
    const marker = resume?.aiurBuild ?? crypto.getRandomValues(new Uint32Array(4)).join('-')
    let requested: ReturnType<typeof decode> | undefined = decode(browser.location.search,initial)
    const positions = new Map<number,Scroll>()
    let cursor = resume?.cursor ?? 0, displayed = cursor, target = cursor
    let previous: View | undefined
    let last = '', enabled = true

    function restore(event: PopStateEvent) {
      if (!enabled || signal.aborted || event.state?.aiurBuild !== marker) return
      const page = entry(browser,path,initial)
      if (!page || page.aiurBuild !== marker || page.cursor !== event.state.cursor) return
      const index = page.cursor
      if (index !== cursor && !positions.has(index) && (!resume || Math.abs(index-cursor) >= browser.history.length)) return
      target = index
      requested = page.settings
      open(requested.view)
    }
    browser.addEventListener('popstate',restore,{signal})
    signal.addEventListener('abort',()=>positions.clear(),{once:true})
    return {
      requested: requested.view,
      scroll(previous) {
        if (displayed === cursor) return previous
        positions.set(displayed,previous)
        displayed = cursor
        return positions.get(cursor) ?? previous
      },
      begin(view, current) {
        const restore = requested?.view === view ? requested : undefined
        const arriving = !!requested
        let ready = false
        let settings: Settings = {}
        function record() {
          if (!enabled || signal.aborted || !current()) return
          try {
            if (browser.location.pathname !== path || previous && browser.history.state?.aiurBuild !== marker) return
            const url = address(path,initial,view,settings)
            const push = previous && previous !== view && !arriving
            const index = push ? cursor + 1 : arriving ? target : cursor
            if (!Number.isSafeInteger(index)) return
            const state = { aiurBuild:marker,cursor:index }
            if (!current()) return
            if (push) {
              browser.history.pushState(state,'',url)
              for (const saved of positions.keys()) if (saved >= index) positions.delete(saved)
            } else if (arriving || last !== url) browser.history.replaceState(state,'',url)
            cursor = index
            previous = view
            last = url
          } catch { enabled = false }
        }
        return {
          restore,
          save(value) { settings = value; if (ready) record() },
          finish() {
            ready = true
            record()
            // A paint that lost its access leaves the request for the next one.
            if (current()) requested = undefined
          },
        }
      },
    }
  }
}
