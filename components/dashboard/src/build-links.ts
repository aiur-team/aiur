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
  const view = tabs.find(tab=>tab.id === selected)?.view ?? initial
  const group = last('list')
  const mode = group === 'epics' ? 'lanes' : group
  const list = lists.find(id=>id === mode) ?? 'tickets'
  const span = spans.find(span=>String(span) === days) ?? 1
  return { view, list, span, trace:last('trees') === '1', minimized:last('live') === 'min' }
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

/**
 * Opt in to shareable V0 Build view links on a dedicated / or /build browser host.
 * Use one history owner. Do not share this window with a second router or bindNavigation.
 * Back and Forward request a new authorized paint. History stores only a mount marker and index.
 */
export function buildLinks(browser: Window): BuildHistory {
  return ({path,initial,open,signal}) => {
    if (signal.aborted || !['/','/build'].includes(path) || browser.location.pathname !== path) return
    const marker = crypto.getRandomValues(new Uint32Array(4)).join('-')
    let requested: ReturnType<typeof decode> | undefined = decode(browser.location.search,initial)
    const positions: Scroll[] = []
    let cursor = 0, displayed = 0, target = 0
    let previous: View | undefined
    let last = '', enabled = true

    function restore(event: PopStateEvent) {
      if (!enabled || signal.aborted || event.state?.aiurBuild !== marker || browser.location.pathname !== path) return
      const index = event.state.cursor
      if (!Number.isSafeInteger(index) || index < 0 || index !== cursor && !positions[index]) return
      target = index
      requested = decode(browser.location.search,initial)
      try { open(requested.view) }
      finally { requested = undefined }
    }
    browser.addEventListener('popstate',restore,{signal})
    signal.addEventListener('abort',()=>{positions.length=0},{once:true})
    return {
      requested: requested.view,
      scroll(previous) {
        if (displayed === cursor) return previous
        positions[displayed] = previous
        displayed = cursor
        return positions[cursor] ?? previous
      },
      begin(view, current) {
        const restore = requested?.view === view ? requested : undefined
        const arriving = !!requested
        requested = undefined
        let ready = false
        let settings: Settings = {}
        function record() {
          if (!enabled || signal.aborted || !current()) return
          try {
            if (browser.location.pathname !== path || previous && browser.history.state?.aiurBuild !== marker) return
            const url = address(path,initial,view,settings)
            const push = previous && previous !== view && !arriving
            const index = push ? cursor + 1 : arriving ? target : cursor
            const state = { aiurBuild:marker,cursor:index }
            if (!current()) return
            if (push) {
              browser.history.pushState(state,'',url)
              positions.length = index
            } else if (arriving || last !== url) browser.history.replaceState(state,'',url)
            cursor = index
            previous = view
            last = url
          } catch { enabled = false }
        }
        return {
          restore,
          save(value) { settings = value; if (ready) record() },
          finish() { ready = true; record() },
        }
      },
    }
  }
}
