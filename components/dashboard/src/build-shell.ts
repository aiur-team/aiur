// Layout from V0 dashboard_shell.ex and build_live.ex at be8676b3, scoped to a single host.
import { button, labelled, node } from './build-dom.ts'
import { icon } from './build-icons.ts'

const pages = ['Build','Commands','Analytics','Experiments','Streamdeck'] as const
/** @internal */
export type Page = Exclude<typeof pages[number], 'Build'>
/** @internal */
export type Theme = 'dark' | 'light'

function dragRail(root: HTMLElement, frame: HTMLElement) {
  const grip = labelled(node('div','ax-drag aiur-shell__drag'), 'Resize navigation', 'separator')
  grip.tabIndex = 0
  grip.setAttribute('aria-orientation', 'vertical')
  grip.setAttribute('aria-valuemin', '60')
  grip.setAttribute('aria-valuemax', '188')
  const set = (closed: boolean) => {
    grip.dataset.navCollapsed = String(closed)
    root.classList.toggle('nav-collapsed', closed)
    grip.setAttribute('aria-valuenow', closed ? '60' : '188')
  }
  set(false)
  grip.addEventListener('keydown', event => {
    const collapse = ['ArrowLeft', 'Home'].includes(event.key)
    if (!collapse && !['ArrowRight', 'End'].includes(event.key)) return
    event.preventDefault()
    set(collapse)
  })
  grip.addEventListener('pointerdown', event => grip.setPointerCapture(event.pointerId))
  grip.addEventListener('pointermove', event => {
    if (grip.hasPointerCapture(event.pointerId)) set(event.clientX - frame.getBoundingClientRect().left < 124)
  })
  return grip
}

function navigation(root: HTMLElement, frame: HTMLElement, links: Partial<Record<Page, () => void>>) {
  const sidebar = node('aside', 'sidenav aiur-shell__sidebar')
  const rail = node('div', 'aiur-shell__rail has-meters')
  const nav = labelled(node('nav', 'sidenav-nav aiur-shell__nav'), 'Views')
  for (const name of pages) {
    const item = node('button', 'snav aiur-shell__item')
    item.type = 'button'
    item.title = name
    const glyph = node('span','snav-ic aiur-shell__icon')
    glyph.append(icon(name))
    item.append(glyph, node('span','snav-label aiur-shell__label',name))
    if (name === 'Build') {
      item.setAttribute('aria-current','page')
      item.onclick = () => root.scrollTo(0, 0)
    } else {
      const run = links[name]
      if (run) item.onclick = run
      else {
        item.title = name + ' unavailable'
        item.disabled = true
        item.setAttribute('aria-disabled','true')
      }
    }
    nav.append(item)
  }
  rail.append(nav)
  sidebar.append(dragRail(root, frame), rail)
  return { sidebar, rail }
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
  document.addEventListener('pointerdown', event => {
    if (!menu.hidden && !host.contains(event.target as Node)) toggle()
  }, { signal })
  return host
}

function top(root: HTMLElement, signal: AbortSignal) {
  const heading = node('header','ax-top aiur-shell__topbar')
  const brand = node('div', 'ax-brand aiur-shell__brand')
  brand.append(node('span','brand-logo aiur-shell__logo'), node('span','wm aiur-shell__wordmark', 'aiur'), settings(root, signal))
  const title = node('div','ax-title aiur-page__header')
  const label = node('b','','Build')
  label.setAttribute('role','heading')
  label.setAttribute('aria-level','1')
  label.tabIndex = -1
  const status = node('span','status-badge status-badge-offline brand-live')
  status.setAttribute('role','status')
  title.append(label, status)
  heading.append(brand, title)
  return { heading, label, status }
}

/** @internal */
export function shell(theme: Theme, links: Partial<Record<Page, () => void>>, signal: AbortSignal) {
  const root = node('div', 'aiur-build')
  root.dataset.theme = theme
  root.dataset.palette = 'gruvbox'
  const body = node('div', 'build-body')
  const main = node('main','app-shell')
  const frame = node('div', 'ax-frame aiur-shell aiur-shell--dashboard')
  const { heading, label, status } = top(root, signal)
  const layout = node('div','app-layout aiur-shell__body')
  const page = labelled(node('section','dashboard-shell aiur-page'),'Build')
  const build = node('div','bd-root kanban-view')
  build.dataset.node = 'build-root'
  page.append(build)
  const { sidebar, rail } = navigation(root, frame, links)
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
  const desktop = matchMedia('(min-width: 961px)')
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
  return { root, main, build, label, status, placeUsage }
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
