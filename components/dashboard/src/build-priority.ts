// Adapted from V0 build-home/priority.js at be8676b3. See build-list.css for the original licenses.
import type { BuildStamp, BuildView } from './build.ts'
import type { Move, Outcome, PriorityRow, QueueRead } from './build-priority-data.ts'
import { button, labelled, node } from './build-dom.ts'
import { count, label } from './build-panel.ts'

/**
 * Supply an authorized local read. To enable moves, provide both the owner operation and a way
 * to replace the held Build projection synchronously from the response. Never rank rows locally.
 */
export type PriorityClient = {
  read(): QueueRead<BuildStamp> | null
  move?(input: Move<BuildStamp>, signal: AbortSignal): Promise<Outcome>
  refresh?(): void
}
type Entry = PriorityRow & { title: string }
type Result = { frame: number, from: string, to: number, id: string, generation: string, group: boolean, outcome: Outcome }
const focus = (entry: Entry) => JSON.stringify(['priority', !!entry.group, entry.id, entry.generation])

function visible(view: BuildView, read: QueueRead<BuildStamp> | null) {
  if (!read || !view.accepts(read.stamp)) return
  const tickets = Object.values(view.board.sections).flat()
  const visible = new Map(tickets.map(row => [row.id,row]))
  const rows: Entry[] = []
  let rank = 0
  for (const entry of read.rows) {
    const members = entry.group?.members ?? [entry]
    const title = entry.group?.name ?? visible.get(entry.id)?.title
    if (!members.length || !title) return
    for (const item of members) {
      const ticket = visible.get(item.id)
      if (!ticket || ticket.identity.generation !== item.generation || (ticket.queueHeld === true) !== item.held) return
      if (ticket.lifecycle === 'Open' && ticket.qpos !== ++rank) return
      visible.delete(item.id)
    }
    rows.push({ ...entry, title })
  }
  if ([...visible.values()].some(ticket => ticket.qpos !== null)) return
  return rows
}

function progress({ progress }: Entry) {
  const bar = labelled(node('span','fp-bar'), 'Progress unknown', 'img')
  const done = node('span','fp-count','—')
  if (progress && count(progress.total) && count(progress.completed) && progress.completed <= progress.total) {
    const { completed, total } = progress
    const fill = node('i')
    fill.style.width = (total ? 100 * completed / total : 0) + '%'
    bar.classList.toggle('done', total > 0 && completed === total)
    bar.setAttribute('aria-label', completed + ' of ' + total + ' done')
    bar.append(fill)
    done.textContent = completed + '/' + total
  }
  const track = node('span','fp-pg')
  track.append(bar)
  return [track,done]
}

function description(result: Result, rows: Entry[], revision: string) {
  const { outcome, to, id, generation } = result
  if (outcome === 'conflict') return 'Queue changed. Review the current order.'
  if (outcome === 'denied') return 'Move denied.'
  const row = rows[to]
  if (typeof outcome === 'object' && outcome.revision === revision && revision !== result.from &&
      row?.id === id && row.generation === generation && !!row.group === result.group) {
    return 'Moved ' + row.title + ' to priority ' + (to + 1) + ' of ' + rows.length
  }
  return 'Move unconfirmed. Check the latest order.'
}

function kindOf(entry: Entry) {
  if (entry.held) return 'Held'
  if (!entry.group) return label(entry.kind ?? '') ? entry.kind! : 'Ticket'
  const members = entry.group.members, held = members.filter(member=>member.held).length
  return held ? held + '/' + members.length + ' held' : members.length + (members.length === 1 ? ' ticket' : ' tickets')
}

function table(view: BuildView, rows: Entry[], move?: (from: number, to: number) => void) {
  const grid = labelled(node('div','bd-list pr-list'), 'Build queue priority', 'table')
  const header = node('div','lr lr-h fp-grid')
  header.role = 'row'
  for (const [key, text] of [['name','Work'],['pg','Progress'],['count','Done'],['left','Kind']]) {
    const cell = node('span','fp-' + key,text)
    cell.role = 'columnheader'
    header.append(cell)
  }
  grid.append(header)
  let drag: number | undefined
  function clear() {
    drag = undefined
    grid.querySelector('.pr-over')?.classList.remove('pr-over')
  }
  rows.forEach((entry,index) => {
    const kind = kindOf(entry)
    const info = entry.title + ', priority ' + (index + 1) + ' of ' + rows.length + ', ' + kind
    const row = labelled(node('div','lr fp-grid fp-row pr-row'),info,'row')
    row.dataset.focus = focus(entry)
    row.tabIndex = 0
    const name = node('span','fp-name'), title = node('span','pr-title',entry.title)
    title.title = entry.title
    if (move) {
      for (const [delta, glyph, direction] of [[-1,'↑','up'],[1,'↓','down']] as const) {
        const to = index + delta
        const run = to < 0 || to >= rows.length ? undefined : () => move(index,to)
        name.append(labelled(button('pr-mv',glyph,run),'Move ' + entry.title + ' ' + direction))
      }
      row.setAttribute('aria-keyshortcuts','Alt+ArrowUp Alt+ArrowDown')
      row.addEventListener('keydown',event => {
        if (!event.altKey || !['ArrowUp','ArrowDown'].includes(event.key)) return
        event.preventDefault()
        if (!event.repeat) move(index,index + (event.key === 'ArrowUp' ? -1 : 1))
      })
      row.draggable = true
      row.addEventListener('dragstart',event => {
        if (!event.dataTransfer || !view.current()) return event.preventDefault()
        drag = index
        event.dataTransfer.effectAllowed = 'move'
        event.dataTransfer.setData('application/x-aiur-priority','move')
      })
      row.addEventListener('dragover',event => {
        if (drag === undefined || !view.current()) return
        event.preventDefault()
        grid.querySelector('.pr-over')?.classList.remove('pr-over')
        row.classList.add('pr-over')
      })
      row.addEventListener('drop',event => {
        if (drag === undefined) return
        event.preventDefault()
        move(drag,index)
        clear()
      })
      row.addEventListener('dragend',clear)
    }
    name.append(node('b','pr-pos', String(index+1)), title)
    for (const cell of [name,...progress(entry),node('span','fp-left',kind)]) {
      cell.role = 'cell'
      row.append(cell)
    }
    grid.append(row)
  })
  return grid
}

/** Install List → Priority. Movement is available only with an explicit owner grant for the complete view. */
export function buildPriority(client: PriorityClient) {
  const notices = new WeakMap<AbortSignal,Result>()
  return (view: BuildView) => {
    if (!view.current()) return
    const { root, stamp, signal, lifetime } = view
    const show = (text: string) => {
      if (view.current()) root.replaceChildren(node('p','lr-cap',text))
    }
    if (Object.keys(view.board.state.scope).length) return show('Clear ticket filters to view the full queue.')
    let read: ReturnType<PriorityClient['read']> = null, rows: Entry[] | undefined
    try { read = client.read(); rows = visible(view,read) } catch { /* The owner may have retired this read. */ }
    if (!read || !rows) return show('Build queue unavailable')
    if (!rows.length) return show('No queued work')
    const status = node('div','pr-live')
    status.role = 'status'
    const last = notices.get(lifetime)
    if (last?.frame !== stamp.generation) notices.delete(lifetime)
    if (last) status.textContent = description(last, rows, stamp.queueRevision)
    const editable = read.editable === true && !!client.move && !!client.refresh && last?.frame !== stamp.generation
    const help = editable ? 'Drag a row, use the arrows or press Alt+↑ / Alt+↓ to change priority.' : 'Read-only queue'
    let pending = false
    const grid = table(view,rows,editable ? move : undefined)
    if (view.current()) root.append(grid,node('div','lr-cap',help),status)

    async function move(from: number, to: number) {
      if (!rows || !editable || pending || from === to || !rows[to] || !view.current()) return
      pending = true
      const entry = rows[from]
      const { id, generation } = entry
      status.textContent = 'Moving ' + entry.title + '…'
      grid.setAttribute('aria-busy','true')
      for (const control of grid.querySelectorAll('button')) control.disabled = true
      const row = grid.children[from+1] as HTMLElement
      row.classList.add('pr-busy')
      row.focus({ preventScroll: true })
      const attempt = { frame:stamp.generation, from:stamp.queueRevision, to, id, generation, group:!!entry.group }
      notices.set(lifetime,{ ...attempt, outcome:'unavailable' })
      let outcome: Outcome = 'unavailable'
      try {
        const key = crypto.randomUUID()
        if (!view.current()) return
        const result = await client.move!({ stamp: { ...stamp }, key, id, generation, to, ...(entry.group && {group:true}) },signal)
        if (typeof result === 'string' || result?.key === key) outcome = result
      } catch { /* A missing reply does not mean the owner rejected the move. */ }
      if (!view.current()) return
      notices.set(lifetime,{ ...attempt, outcome })
      try { view.change(() => client.refresh!(),focus(entry)) }
      catch { show('Move unconfirmed. Refresh Build.') }
    }
  }
}
