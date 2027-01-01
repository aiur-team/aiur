import { spans, views, type View } from './build-controls.ts'
import type { rememberScroll } from './build-dom.ts'

type Scroll = ReturnType<typeof rememberScroll>
type Settings = { list?: string, span?: number, minimized?: boolean, trace?: boolean }
/** Public display choices only. Never include data identifiers or filters. */
export type BuildPresentation = {
  restore?: Settings
  save(value: Settings): void
}
/** One exact ticket. The generation tells a reopened ticket from the old one. */
export type TicketKey = { project: string, repository: string, ticket: string, generation: string }
/**
 * The host's own table of approved, non-secret references. Both calls are local lookups and grant nothing.
 * A reference has 16 to 64 letters, digits, `_` or `-`. Build cannot tell whether one is secret.
 */
export type TicketLinks = {
  refer(ticket: TicketKey): string | null
  resolve(reference: string): TicketKey | null
}
type Controls = {
  path: '/' | '/build', signal: AbortSignal, initial: View
  open(view: View): void
}

/**
 * Bind a dedicated history per Build mount. Settings are display hints, never grants.
 * A history without ticket links leaves out `ticket`, `point` and `drop`. Then `finish` gets no ticket either.
 */
export type BuildHistory = (input: Controls) => {
  requested: View
  begin(view: View, current: () => boolean): BuildPresentation & {
    /** The ticket that this address names. Null when the host does not know it, undefined when it names none. */
    ticket?(): TicketKey | null | undefined
    finish(ticket?: TicketKey): void
  }
  /** Name the open ticket in this entry. Without one its reference goes, also when access is lost. */
  point?(ticket?: TicketKey): void
  /** Access was refused. Take the reference out of this entry and forget it. */
  drop?(): void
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

// One well-formed reference or null. Anything else in the address counts as unknown.
function named(search: string) {
  const [reference,...more] = new URLSearchParams(search).getAll('ticket')
  if (reference === undefined) return
  return !more.length && /^[\w-]{16,64}$/.test(reference) ? reference : null
}

function known(links: TicketLinks, reference: string) {
  try {
    const answer = links.resolve(reference)
    if (!answer) return null
    const { project, repository, ticket, generation } = answer
    if ([project,repository,ticket,generation].every(item=>typeof item === 'string')) return { project, repository, ticket, generation }
  } catch { /* An unreadable table knows nothing. */ }
  return null
}

// Write only a reference that leads back to the same ticket.
function refer(links: TicketLinks, key: TicketKey) {
  try {
    const reference = links.refer(Object.freeze({ ...key }))
    if (typeof reference !== 'string' || !/^[\w-]{16,64}$/.test(reference)) return
    const back = known(links,reference)
    if (back && back.project === key.project && back.repository === key.repository &&
        back.ticket === key.ticket && back.generation === key.generation) return reference
  } catch { /* A ticket without a reference stays private. */ }
}

// Rebuild from public choices only. Never forward a path, fragment or arbitrary value from a contribution.
function address(path: string, initial: View, view: View, value: Settings, reference?: string | null) {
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
  if (reference) params.set('ticket',reference)
  return params.size ? path + '?' + params.toString() : path
}

// Only public addresses that this adapter writes can continue a chain after a reload.
function entry(browser: Window, path: string, initial: View, links?: TicketLinks) {
  let state: unknown
  try { state = browser.history.state } catch { return }
  if (!state || typeof state !== 'object' || Object.keys(state).length !== 2 ||
      !('aiurBuild' in state) || !('cursor' in state)) return
  const { aiurBuild, cursor } = state
  if (typeof aiurBuild !== 'string' || typeof cursor !== 'number' || !Number.isSafeInteger(cursor) || cursor < 0) return
  const words = aiurBuild.split('-',5)
  if (words.length !== 4 || !words.every(word => /^(0|[1-9]\d{0,9})$/.test(word) && Number(word) <= 0xffffffff)) return
  const settings = decode(browser.location.search,initial)
  const reference = links && named(browser.location.search)
  if (browser.location.href !== browser.location.origin + address(path,initial,settings.view,settings,reference)) return
  return { aiurBuild, cursor, settings, reference }
}

// Navigation timing describes the entire document. A later remount must start independently.
const mounted = new WeakSet<Document>()
function reloaded(browser: Window, path: string, initial: View, links?: TicketLinks) {
  const doc = browser.document
  if (!doc || mounted.has(doc)) return
  mounted.add(doc)
  try {
    const nav = browser.performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
    if (nav?.type === 'reload' && nav.name === browser.location.href) return entry(browser,path,initial,links)
  } catch { /* Missing navigation information starts a fresh history. */ }
}

/**
 * Opt in to shareable V0 Build view links on a dedicated / or /build browser host.
 * Use one history owner. Do not share this window with a second router or bindNavigation.
 * Back and Forward request a new authorized paint. History stores only a navigation marker and index.
 * The open ticket stays private. Pass `tickets` to put the host's reference for it in the address.
 */
export function buildLinks(browser: Window, { tickets:links }: { tickets?: TicketLinks } = {}): BuildHistory {
  return ({path,initial,open,signal}) => {
    if (signal.aborted || !['/','/build'].includes(path) || browser.location.pathname !== path) return
    const resume = reloaded(browser,path,initial,links)
    const marker = resume?.aiurBuild ?? crypto.getRandomValues(new Uint32Array(4)).join('-')
    let requested: ReturnType<typeof decode> | undefined = decode(browser.location.search,initial)
    let wanted = links && named(browser.location.search)
    let reference: string | undefined, write = () => {}, points = 0
    const positions = new Map<number,Scroll>()
    let cursor = resume?.cursor ?? 0, displayed = cursor, target = cursor
    let previous: View | undefined
    let last = ''
    // The address that an entry of this mount should have after the browser refused to write it. Only a later paint or action writes it.
    const owed = new Map<number,string>()
    // What the entry was when a write was refused. If even the first one was, it has no mark yet, but until it changes it is still ours.
    // Another owner can add an entry with the same state and address, so the length counts too.
    let claim: ReturnType<typeof seen>
    function seen() {
      try { return { state:browser.history.state as unknown, href:browser.location.href, length:browser.history.length } } catch { /* Then nothing is ours. */ }
    }

    // The entry of this mount, as it should be.
    function own() {
      const page = entry(browser,path,initial,links), now = claim && seen()
      const index = page?.aiurBuild === marker ? page.cursor :
        now && claim!.state === now.state && claim!.href === now.href && claim!.length === now.length ? cursor : undefined
      if (index === undefined) return
      const due = owed.get(index), search = due === undefined ? browser.location.search : due.slice(path.length)
      return { cursor:index, settings:decode(search,initial), reference:links && named(search) }
    }
    // A browser that limits writes can also ignore one without an error.
    const wrote = (url: string) => browser.history.state?.aiurBuild === marker && browser.location.href === browser.location.origin + url
    function replace(index: number, url: string) {
      try {
        browser.history.replaceState({ aiurBuild:marker,cursor:index },'',url)
        if (wrote(url)) {
          owed.delete(index)
          claim = undefined
          last = url
          return true
        }
      } catch { /* Refused. */ }
      claim = seen()
      owed.set(index,url)
      // Also the address that is still there has to be written again, if it becomes right again.
      last = ''
      return false
    }

    function restore(event: PopStateEvent) {
      if (signal.aborted || event.state?.aiurBuild !== marker) return
      const page = own()
      if (!page || page.cursor !== event.state.cursor) return
      const index = page.cursor
      if (index !== cursor && !positions.has(index) && (!resume || Math.abs(index-cursor) >= browser.history.length)) return
      target = index
      requested = page.settings
      wanted = page.reference
      open(requested.view)
    }
    browser.addEventListener('popstate',restore,{signal})
    signal.addEventListener('abort',()=>{
      positions.clear()
      // The last chance. The next mount reads only the address. The grant can be gone, so a ticket that is not there yet stays out.
      const page = own()
      if (!page || !owed.has(page.cursor)) return
      const { cursor, settings, reference } = page, same = links && reference === named(browser.location.search)
      replace(cursor,address(path,initial,settings.view,settings,same ? reference : undefined))
    },{once:true})
    // The host's table can refresh Build. Then the newer paint has already named its own ticket.
    function name(ticket: TicketKey | undefined) {
      const turn = ++points, next = links && ticket && refer(links,ticket)
      if (turn !== points) return false
      reference = next
      return true
    }
    // Needs no grant and asks no host, because it only removes.
    function erase() {
      const page = links && !signal.aborted && own()
      if (page && (page.reference || owed.has(page.cursor))) replace(page.cursor,address(path,initial,page.settings.view,page.settings))
    }
    return {
      point(ticket) {
        const written = name(ticket)
        if (!ticket) erase()
        else if (written) write()
      },
      drop() {
        // A link that was still waiting ends like any other rejected one.
        if (wanted) wanted = null
        erase()
      },
      requested: requested.view,
      scroll(previous) {
        if (displayed === cursor) return previous
        positions.set(displayed,previous)
        displayed = cursor
        return positions.get(cursor) ?? previous
      },
      begin(view, current) {
        const restore = requested?.view === view ? requested : undefined
        const arriving = !!requested, arrived = wanted
        let ready = false
        let settings: Settings = {}
        function record() {
          if (signal.aborted || !current()) return
          try {
            if (browser.location.pathname !== path || previous && !own()) return
            const url = address(path,initial,view,settings,reference)
            const push = previous && previous !== view && !arriving
            const index = push ? cursor + 1 : arriving ? target : cursor
            if (!Number.isSafeInteger(index)) return
            if (!current()) return
            if (push) {
              // Back must not find a closed ticket in the entry that stays behind.
              const due = owed.get(cursor)
              if (due !== undefined && !replace(cursor,due)) return
              browser.history.pushState({ aiurBuild:marker,cursor:index },'',url)
              if (!wrote(url)) return
              for (const saved of [...positions.keys(),...owed.keys()]) if (saved >= index) { positions.delete(saved); owed.delete(saved) }
              last = url
            } else if (arriving || last !== url) replace(index,url)
            // Back and Forward have already moved here, also if the write was refused.
            cursor = index
            previous = view
          } catch { /* The next paint tries again. */ }
        }
        return {
          restore,
          ticket: () => links && arrived ? known(links,arrived) : arrived === undefined ? undefined : null,
          save(value) { settings = value; if (ready) record() },
          finish(ticket) {
            if (!name(ticket)) return
            ready = true
            write = record
            record()
            // A paint that lost its access leaves the request for the next one.
            if (current()) requested = wanted = undefined
          },
        }
      },
    }
  }
}
