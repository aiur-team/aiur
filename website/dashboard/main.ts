import { mountBuild, type BuildHost } from '../../components/vendor/v1/dashboard/src/build.ts'
import { buildList } from '../../components/vendor/v1/dashboard/src/build-list.ts'
import { buildGantt } from '../../components/vendor/v1/dashboard/src/build-gantt.ts'
import { buildOrder } from '../../components/vendor/v1/dashboard/src/build-order.ts'
import { buildTimeline } from '../../components/vendor/v1/dashboard/src/build-timeline.ts'
import { dashboardSnapshot } from './snapshot'
import { publicTicket } from '../../components/vendor/v1/dashboard/examples/build/public-ticket.ts'
import type { Plan, Saved } from '../src/build-order/model'
import { exampleExecutor } from './executor'
import { exampleFleet } from './fleet'
import { exampleUsage } from './usage'
import './styles.css'

declare const __PUBLIC_PLAN__: string
type Snapshot = { plan: Plan, saved: Saved }
const host = document.querySelector<HTMLElement>('#host')!
const message = document.querySelector<HTMLElement>('#unavailable')!
const header = document.querySelector<HTMLElement>('#public-header')!
const menu = header.querySelector('details')!
const theme = matchMedia('(prefers-color-scheme: light)')
const lifetime = new AbortController()
const { signal } = lifetime

const page = window.frameElement?.ownerDocument.documentElement
function mode() {
  const chosen = page?.dataset.theme
  if (chosen === 'dark' || chosen === 'light') return chosen
  if (page) return page.classList.contains('dark') ? 'dark' : 'light'
  return theme.matches ? 'light' : 'dark'
}

function followTheme() {
  const sync = () => { host.querySelector<HTMLElement>('.aiur-build')!.dataset.theme = mode() }
  if (!page) return theme.addEventListener('change', sync, { signal })
  const observer = new MutationObserver(sync)
  observer.observe(page, { attributes: true, attributeFilter: ['class', 'data-theme'] })
  signal.addEventListener('abort', () => observer.disconnect(), { once: true })
}

function preview({ plan, saved }: Snapshot) {
  const scope = [plan.sha, ...plan.tickets.map(ticket => ticket.n)].join('/')
  if (scope !== __PUBLIC_PLAN__) throw Error('Dashboard and snapshot have different builds')
  const { data, by, at, host: { binding, stamp, now, read, order } } = dashboardSnapshot(plan, saved)
  const fleet = exampleFleet(data, stamp, at)
  const times: BuildHost['times'] = ({ id, generation }) => {
    const row = by.get(Number(id))
    if (!row || generation !== 'public-' + id) return null
    return {
      stamp, expiresAtMs: stamp.expiresAtMs, ticket: id, generation, points: row.points,
      closedAtMs: row.closedAt ? Date.parse(row.closedAt) : undefined,
    }
  }
  const issues = {
    title: 'Aiur V1 rewrite', repository: binding.repository, revision: plan.sha,
    rows: data.map(row => ({ id: String(row.n), generation: 'public-' + row.n, done: row.state === 'done' })),
  }
  const graph = buildOrder({
    read: () => order,
    async load() {
      const { reviewOrder } = await import('../../components/vendor/v1/group-build-order/renderer/review.ts')
      return { reviewOrder: (root, visible, open) => reviewOrder(root, { ...visible, issues }, open) }
    },
  })
  function refresh() {
    if (!signal.aborted && build !== 'invalidRoute') build.refresh()
  }
  const build = mountBuild(host, {
    path: '/build', binding, now, signal, read, times,
    current: () => signal.aborted ? null : stamp,
    theme: mode(),
    ticket: publicTicket(data, now, signal, fleet.percent),
    executor: exampleExecutor(stamp, at, signal, refresh),
    panels: { workers: fleet.workers, status: fleet.status, usage: exampleUsage(stamp, at) },
    view: new URLSearchParams(location.search).get('view') === 'timeline' ? 'Timeline' : 'List',
    views: {
      List: buildList(), Timeline: buildTimeline(), Gantt: buildGantt({ times }),
      'Build order': graph,
    },
  })
  if (build === 'invalidRoute' || !host.querySelector('.bd-vp')) throw Error('Unsupported build')
  const done = data.filter(row => row.state === 'done').length
  const day = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
  const history = document.getElementById('history')!
  const summary = 'V1 · ' + done + ' of ' + data.length + ' tickets complete'
  history.querySelector('.full')!.textContent = summary
  history.querySelector('.compact')!.textContent = done + '/' + data.length
  history.querySelector('.history-action')!.textContent = 'View all ' + data.length + ' tickets · '
  history.title = 'View all tickets'
  document.getElementById('date')!.textContent = 'Tickets and PRs saved ' + day.format(at) + ' UTC.'
  host.querySelector('.aiur-shell__topbar')!.append(header)
  header.hidden = false
  message.hidden = true
  const button = document.getElementById('emit')!
  const dismiss = () => {
    menu.open = false
    menu.querySelector('summary')!.focus({ preventScroll: true })
  }
  button.addEventListener('click', () => {
    dismiss()
    fleet.advance()
    button.textContent = fleet.frame === 2 ? 'Replay progress' : 'Next progress event'
    refresh()
  }, { signal })
  document.addEventListener('keydown', event => {
    if (menu.open && event.key === 'Escape') dismiss()
  }, { signal })
  const closeOutside = (event: Event) => {
    if (menu.open && !menu.contains(event.target as Node)) menu.open = false
  }
  document.addEventListener('pointerdown', closeOutside, { signal })
  document.addEventListener('focusin', closeOutside, { signal })
  window.addEventListener('blur', () => { menu.open = false }, { signal })
  followTheme()
}

async function start() {
  try {
    const response = await fetch('/build/snapshot.json', { signal, mode: 'same-origin', credentials: 'omit' })
    if (!response.ok) throw Error()
    const snapshot: Snapshot = await response.json()
    if (!signal.aborted) preview(snapshot)
  } catch {
    if (signal.aborted) return
    lifetime.abort()
    host.replaceChildren()
    document.getElementById('status')!.textContent = 'The interactive Dashboard is unavailable.'
    message.hidden = false
  }
}

window.addEventListener('pagehide', event => {
  if (!event.persisted) lifetime.abort()
}, { signal })
void start()
