// Adapted from Aiur V0 be8676b3, build-home/modal/header.js and conversation.js.
import { pageSize as limit, trackReading, windowFor, type Reading } from './build-ticket-reading.ts'
import type { History } from '../../ticket-details/src/controller.ts'
import type { Detail } from '../../ticket-details/src/detail.ts'
import { button, labelled, node } from './build-dom.ts'

const age = (ms: number | null) => ms === null ? 'Unknown' : ms < 60000 ? '< 1 min ago' : Math.floor(ms / 60000) + ' min ago'
const earlier = (head: string) => head === 'currentHead' ? '' : ' · Other or unknown head'

/** @internal */
export type BuildSample = { ageMs: number, rows: readonly [string, string][] }

/** @internal A board sample can be older than the selected ticket’s own details. */
export function buildConditions(root: HTMLElement, snapshot: BuildSample) {
  const { ageMs, rows } = snapshot
  const age = ageMs < 60_000 ? Math.floor(ageMs / 1000) + 's' : Math.floor(ageMs / 60_000) + 'm'
  const when = Number.isSafeInteger(ageMs) && ageMs >= 0 ? age + ' old at load' : 'Age unknown'
  const list = node('dl')
  for (const [label, value] of rows) list.append(node('dt','',label),node('dd','',value))
  root.append(node('small','','Build · ' + when),list)
}

type Neighbor = { id: string, title: string, hue: number, open(): void }
/** @internal Optional so a standalone ticket needs no board reader. */
export type Neighbors = { dependsOn: readonly Neighbor[], unblocks: readonly Neighbor[] }

/** @internal V0 build-home/modal/doc.js placed direct links beside the ticket description. */
export function showNeighbors(side: HTMLElement, links: Neighbors, current: () => boolean) {
  function group(label: string, items: readonly Neighbor[]) {
    if (!items.length) return
    const area = labelled(node('div','bm-dg'),label,'group')
    area.append(node('small','',label))
    for (const item of items) {
      const ref = /^\d+$/.test(item.id) ? '#'+item.id : item.id
      const control = labelled(button('bm-dep','',()=>{ if (current()) item.open() }), 'Open '+ref+' '+item.title)
      control.title = ref+' '+item.title
      const dot = node('span')
      dot.style.setProperty('--h',String(item.hue))
      control.append(dot,node('b','',ref),node('em','',item.title))
      area.append(control)
    }
    side.append(area)
  }
  group('Depends on',links.dependsOn)
  group('Unblocks',links.unblocks)
}

/** @internal Show independent owner evidence without inferring permission from a displayed claim. */
export function summary(detail: Detail, plan?: { qpos: number | null, wave?: number }) {
  const area = node('aside', 'bm-side'), facts = node('div', 'bm-facts')
  function fact(name: string, value: string) {
    const field = node('div')
    field.append(node('small','',name),node('b','',value))
    facts.append(field)
  }
  const { lifecycle, attempt, claim, holds, steps, progress, admission, pull, checks, review } = detail
  if (plan) {
    fact('Queue',plan.qpos === null ? '—' : 'Q'+plan.qpos)
    fact('Wave',plan.wave === undefined ? '—' : String(plan.wave))
  }
  if (lifecycle.status === 'current') {
    fact('Status', lifecycle.value.state)
    fact('Checked', age(lifecycle.checkedAgoMs))
    fact('Revision', lifecycle.value.revision)
    if (lifecycle.value.delivery) fact('Delivery', lifecycle.value.delivery)
  }
  if (claim.status === 'current') {
    fact('Owner', claim.value.owner ?? 'Unconfirmed')
    fact('Claim', claim.value.state === 'valid' ? age(claim.value.ageMs) : claim.value.state)
  }
  if (attempt.status === 'current') {
    fact('Agent', attempt.value.worker)
    fact('Attempt', attempt.value.outcome)
  }
  if (pull.status === 'current') fact('Pull request', '#'+pull.value.number)
  if (review.status === 'current') {
    const state = review.value.state === 'changesRequested' ? 'Changes requested' : review.value.state
    fact('Review', review.value.appliesTo === 'currentHead' ? state : 'Awaiting current head')
  }
  area.append(facts)
  const note = (value: string) => area.append(node('div','bm-note',value))
  if (attempt.status === 'current' && progress.status === 'current' && progress.value.attempt === attempt.value.id) note(progress.value.text)
  if (admission.status === 'current' && !admission.value.admitted) note(admission.value.reason)
  if (holds.status === 'current') for (const h of holds.value) if (h.active)
    note(h.restricted ? 'Restricted hold' : h.reason+' · '+h.release)
  if (steps.status === 'current') for (const step of steps.value) if (!step.ready)
    note(step.id+' needs '+step.waitsFor.map(item => item.milestone).join(', '))
  if (checks.status === 'current') for (const c of checks.value) note(c.name+' · '+c.result+earlier(c.appliesTo))
  return area
}

/** @internal Render a bounded window. The controller owns the paging cursor and validates late pages. */
export function transcript(source: string, history: History | undefined, detail: Detail, load: () => Promise<History | null>, reading?:Reading) {
  const log = labelled(node('section','cv-log'), source === 'chat' ? 'Agent transcript' : source+' history')
  log.tabIndex = 0
  let entries = history?.entries ?? []
  const messages = new Map(source === 'chat' && detail.replies.status === 'current' ? detail.replies.value.map(message => [message.id,message]) : [])
  const active = detail.attempt.status === 'current' ? detail.attempt.value : null
  const initial = windowFor(entries,reading?.mark)
  const position = reading && trackReading(log,reading,entries,()=>draw(entries.length),initial)
  function draw(end: number, missing=false) {
    const from = Math.max(0,end-limit)
    log.replaceChildren()
    if (missing) log.append(node('p','cv-sys','Earlier position unavailable'))
    if (from > 0 || history?.cursor) {
      const older = button('cv-more','Earlier', async () => {
        if (from) { draw(from); log.focus(); return }
        older.disabled = true
        const previous = entries.length, next = await load()
        if (!next) return
        history = next
        entries = next.entries
        draw(entries.length > previous ? Math.max(entries.length-previous,Math.min(limit,entries.length)) : end)
        log.focus()
      })
      log.append(older)
    }
    if (history?.gap) log.append(node('p','cv-sys','Some entries are unavailable'))
    if (!entries.length) log.append(node('p','cv-sys',history ? 'No entries yet' : 'History unavailable'))
    for (const entry of entries.slice(from,end)) {
      const attempt = entry.attempt, reply = messages.get(entry.id)
      const mine = reply && reply.attempt === attempt
      const author = source === 'review' ? 'Review' : !attempt ? 'Activity' : active?.id === attempt ? active.worker : 'Earlier attempt'
      const label = mine ? 'Operator · '+reply.delivery+(active?.id === attempt ? '' : ' · earlier attempt') : author
      const time = entry.atMs === null ? '' : new Date(entry.atMs).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})
      const row = node('article', mine ? 'cv-op' : source==='chat' && !attempt ? 'cv-say cv-activity' : 'cv-say')
      row.append(node('small','',time ? label+' · '+time : label), node('p','',entry.text))
      log.append(row)
    }
    if (end < entries.length) log.append(button('cv-more','Newer', () => { draw(Math.min(entries.length,end+limit)); log.focus() }))
    log.scrollTop = 0
    position?.draw(entries,from,end)
  }
  draw(initial.end,initial.missing)
  return { log:position?.view ?? log,position }
}
