// Layout from V0 dashboard_shell.ex and build_live.ex at be8676b3, scoped to a single host.
import { button, labelled, node } from './build-dom.ts'
import { icon } from './build-icons.ts'

const pages = ['Build','Commands','Analytics','Experiments','Streamdeck'] as const
/** @internal */
export type Page = Exclude<typeof pages[number], 'Build'>
/** @internal */
export type Theme = 'dark' | 'light'

type Rail = { collapsed: boolean, save(collapsed: boolean): void }

// V0 layouts.ex and nav-toggle-hook.js. Mirror the desktop choice without saving a preview.
function dragRail(root: HTMLElement, desktop: MediaQueryList, signal: AbortSignal, changed: () => void, rail?: Rail) {
  const grip = labelled(node('div','ax-drag aiur-shell__drag'), 'Resize navigation', 'separator')
  grip.tabIndex = 0
  grip.title = 'Drag to resize or click to toggle'
  grip.setAttribute('aria-orientation', 'vertical')
  grip.setAttribute('aria-valuemin', '60')
  grip.setAttribute('aria-valuemax', '188')
  let collapsed = rail?.collapsed ?? false
  let drag: { id: number, x: number, width: number } | undefined
  function show(width: number) {
    root.classList.toggle('nav-collapsed', width < 124)
    grip.setAttribute('aria-valuenow', String(width))
    changed()
  }
  function mirror() {
    const pointer = drag?.id
    drag = undefined
    if (pointer !== undefined && grip.hasPointerCapture(pointer)) grip.releasePointerCapture(pointer)
    root.classList.remove('nav-drag')
    root.style.removeProperty('--navw')
    const closed = desktop.matches && collapsed
    grip.dataset.navCollapsed = String(closed)
    show(closed ? 60 : 188)
  }
  function commit(closed: boolean) {
    if (!desktop.matches || closed === collapsed) return mirror()
    collapsed = closed
    mirror()
    rail?.save(closed)
  }
  mirror()
  desktop.addEventListener('change', mirror, { signal })
  signal.addEventListener('abort', mirror, { once:true })
  grip.addEventListener('keydown', event => {
    if (!desktop.matches) return
    if (drag) {
      if (event.key === 'Escape') mirror()
      return
    }
    const toggle = event.key === 'Enter' || event.key === ' '
    const close = event.key === 'ArrowLeft' || event.key === 'Home'
    if (!toggle && !close && event.key !== 'ArrowRight' && event.key !== 'End') return
    event.preventDefault()
    if (!toggle || !event.repeat) commit(toggle ? !collapsed : close)
  }, { signal })
  grip.addEventListener('pointerdown', event => {
    if (!desktop.matches || drag || event.button !== 0) return
    grip.setPointerCapture(event.pointerId)
    drag = { id:event.pointerId, x:event.clientX, width:collapsed ? 60 : 188 }
    root.classList.add('nav-drag')
  }, { signal })
  grip.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return
    const width = Math.max(60, Math.min(188, Math.round(drag.width + event.clientX - drag.x)))
    root.style.setProperty('--navw', width + 'px')
    show(width)
  }, { signal })
  grip.addEventListener('pointerup', event => {
    if (drag?.id !== event.pointerId) return
    const delta = event.clientX - drag.x
    commit(Math.abs(delta) <= 3 ? !collapsed : drag.width + delta < 124)
  }, { signal })
  const cancel = (event: PointerEvent) => { if (event.pointerId === drag?.id) mirror() }
  grip.addEventListener('pointercancel', cancel, { signal })
  grip.addEventListener('lostpointercapture', cancel, { signal })
  return grip
}

function route(item: HTMLButtonElement, name: Page, run?: () => void) {
  item.disabled = !run
  item.onclick = run ?? null
  item.title = run ? name : name + ' unavailable'
  if (run) item.removeAttribute('aria-disabled')
  else item.setAttribute('aria-disabled','true')
}

function navigation(links: Partial<Record<Page, () => void>>, home: () => void) {
  const sidebar = node('aside', 'sidenav aiur-shell__sidebar')
  const rail = node('div', 'aiur-shell__rail has-meters')
  const nav = labelled(node('nav', 'sidenav-nav aiur-shell__nav'), 'Views')
  const counted = { Build:node('button'), Commands:node('button') }
  for (const name of pages) {
    const item = name === 'Build' || name === 'Commands' ? counted[name] : node('button')
    item.className = 'snav aiur-shell__item'
    item.type = 'button'
    item.title = name
    const glyph = node('span','snav-ic aiur-shell__icon')
    glyph.append(icon(name))
    item.append(glyph, node('span','snav-label aiur-shell__label',name))
    if (name === 'Build') {
      item.setAttribute('aria-current','page')
      item.onclick = home
    } else route(item,name,links[name])
    nav.append(item)
  }
  rail.append(nav)
  sidebar.append(rail)
  function showCount(page: keyof typeof counted, count: number, signal: AbortSignal) {
    const item = counted[page], commands = page === 'Commands'
    const badge = node('span','snav-c aiur-shell__count' + (commands ? ' attn' : ''),String(count))
    badge.title = commands ? count + (count === 1 ? ' open request' : ' open requests') + ' for you'
      : count + (count === 1 ? ' ticket' : ' tickets') + ' running in this snapshot'
    badge.setAttribute('aria-hidden','true')
    item.setAttribute('aria-description',badge.title)
    if (!commands || count > 0) item.append(badge)
    signal.addEventListener('abort', () => {
      badge.remove()
      item.removeAttribute('aria-description')
    }, { once:true })
  }
  function linkCommands(run?: () => void) { route(counted.Commands,'Commands',run) }
  return { sidebar, rail, showCount, linkCommands }
}

function settings(root: HTMLElement, signal: AbortSignal) {
  const host = node('div', 'ax-set aiur-shell__settings')
  const menu = node('div', 'ax-menu aiur-shell__menu')
  const toggle = () => {
    menu.hidden = !menu.hidden
    host.classList.toggle('open', !menu.hidden)
    gear.setAttribute('aria-expanded', String(!menu.hidden))
  }
  const gear = labelled(button('ax-ib aiur-shell__icon-button ax-cog aiur-shell__cog', '', toggle), 'Settings')
  gear.append(icon('settings'))
  gear.title = 'Settings'
  gear.setAttribute('aria-expanded','false')
  const theme = (value: Theme) => {
    root.dataset.theme = value
    change.textContent = value === 'light' ? 'Use dark theme' : 'Use light theme'
  }
  const change = button('aiur-shell__menu-item', '', () => {
    theme(root.dataset.theme === 'light' ? 'dark' : 'light')
    toggle()
    gear.focus()
  })
  theme(root.dataset.theme === 'light' ? 'light' : 'dark')
  menu.hidden = true
  menu.append(change)
  host.append(gear, menu)
  host.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !menu.hidden) { toggle(); gear.focus() }
  })
  const closeOutside = (event: Event) => {
    if (!menu.hidden && !host.contains(event.target as Node)) toggle()
  }
  document.addEventListener('pointerdown', closeOutside, { signal })
  document.addEventListener('focusin', closeOutside, { signal })
  return { host, menu }
}

function top(root: HTMLElement, signal: AbortSignal) {
  const heading = node('header','ax-top aiur-shell__topbar')
  const brand = node('div', 'ax-brand aiur-shell__brand')
  const { host, menu } = settings(root,signal)
  brand.append(node('span','brand-logo aiur-shell__logo'), node('span','wm aiur-shell__wordmark', 'aiur'), host)
  const title = node('div','ax-title aiur-page__header')
  const label = node('b','','Build')
  label.setAttribute('role','heading')
  label.setAttribute('aria-level','1')
  label.tabIndex = -1
  const status = node('span','status-badge status-badge-offline brand-live')
  status.setAttribute('role','status')
  title.append(label, status)
  heading.append(brand, title)
  return { heading, label, status, menu }
}

/** @internal */
export function shell(theme: Theme, links: Partial<Record<Page, () => void>>, signal: AbortSignal, preference?: Rail) {
  const root = node('div', 'aiur-build')
  root.dataset.theme = theme
  root.dataset.palette = 'gruvbox'
  const body = node('div', 'build-body')
  const main = node('main','app-shell')
  const frame = node('div', 'ax-frame aiur-shell aiur-shell--dashboard')
  const { heading, label, status, menu } = top(root, signal)
  const layout = node('div','app-layout aiur-shell__body')
  const page = labelled(node('section','dashboard-shell aiur-page'),'Build')
  const build = node('div','bd-root kanban-view')
  build.dataset.node = 'build-root'
  page.append(build)
  const desktop = matchMedia('(min-width: 961px)')
  const { sidebar, rail, showCount, linkCommands } = navigation(links, () => {
    root.scrollTo(0, 0)
    body.scrollTo(0, 0)
  })
  let revision: HTMLElement | undefined
  function moveRevision() {
    if (!revision) return
    const destination = desktop.matches && !root.classList.contains('nav-collapsed') ? rail : menu
    if (revision.parentNode !== destination) destination.append(revision)
  }
  function placeRevision(area: HTMLElement, signal: AbortSignal) {
    revision = area
    desktop.addEventListener('change',moveRevision,{signal})
    signal.addEventListener('abort',()=>{
      area.remove()
      if (revision === area) revision = undefined
    },{once:true})
    moveRevision()
  }
  sidebar.prepend(dragRail(root,desktop,signal,moveRevision,preference))
  layout.append(sidebar, page)
  frame.append(heading, layout)
  main.append(frame)
  body.append(main)
  root.append(body)
  const measure = new ResizeObserver(() => {
    if (signal.aborted) return
    const top = heading.getBoundingClientRect().height
    const nav = getComputedStyle(sidebar).position === 'fixed' ? sidebar.getBoundingClientRect().height : 0
    root.style.setProperty('--app-top',top + 'px')
    root.style.setProperty('--app-bottom',Math.max(0,window.innerHeight-root.clientHeight+nav) + 'px')
  })
  for (const el of [root,heading,sidebar]) measure.observe(el)
  signal.addEventListener('abort',()=>measure.disconnect(),{once:true})
  function placeUsage(usage: HTMLElement, signal: AbortSignal) {
    function place() {
      if (signal.aborted) return
      usage.classList.toggle('aiur-shell__meters', desktop.matches)
      if (desktop.matches) rail.append(usage)
      else if (usage.parentNode !== build) build.prepend(usage)
    }
    desktop.addEventListener('change', place, { signal })
    signal.addEventListener('abort', () => usage.remove(), { once: true })
    place()
  }
  return { root, body, main, build, heading, menu, label, status, placeUsage, placeRevision, showCount, linkCommands }
}

/** @internal */
export function usageUnavailable() {
  const area = node('div', 'ax-usage locked')
  const box = node('div', 'ax-uc lock')
  const message = node('p')
  message.append(node('b','','Usage unavailable'))
  box.append(node('div', 'ax-uh', 'Usage'), message)
  area.append(box)
  return area
}
