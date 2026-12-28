// The dialog in a real browser, opened from the real board. The held evidence, the access, the notices and the host parts are simulated. No request leaves the page.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { join } from 'node:path'
import test, { after, before } from 'node:test'
import type { ActivityBoard, mountActivityViews } from '../../build-activity-board/src/views.ts'
import { address, openPage, startBrowser } from '../../ui-kit/test/browser.ts'
import type { Notice, Page, Snapshot } from './controller.ts'
import type { TicketKey } from './detail.ts'
import type { DetailCard, DetailPanel, DetailSlots, mountTicketDetail, SlotContext, TicketDetailDialog } from './view.ts'

type Slots = keyof DetailSlots
/** What the page keeps between two steps. */
type World = {
  board: ActivityBoard, dialog: TicketDetailDialog, now: number, access: boolean, held: Map<string, Snapshot>, cards: Map<string, DetailCard>
  /** Reads and pages that wait here until the test ends them. */
  waiting: (() => void)[], hold: boolean, closing?: boolean, notice?: (event: Notice) => void
  panels: DetailPanel[]
  given: { name: Slots, context: SlotContext }[], ticks: Map<number, () => void>, withdrawn: string[], effects: string[], log: string[], states: string[]
  /** Runs once inside the next host callback of this name. */
  inside: Partial<Record<'card' | 'slots' | 'part' | 'end', () => void>>
}
type Kit = { mountActivityViews: typeof mountActivityViews, mountTicketDetail: typeof mountTicketDetail, w: World }
declare const kit: Kit

// AIUR_TICKET_DETAILS is the folder of an installed @aiur/ticket-details. Without it, the same three files come from the source.
const packed = process.env.AIUR_TICKET_DETAILS
const source = (path: string) => stripTypeScriptTypes(readFileSync(new URL(path, import.meta.url), 'utf8')).replace(/(from '\.\/\w+)\.ts'/g, "$1.js'")
const own = (name: string) => packed ? readFileSync(join(packed, 'dist', name + '.js'), 'utf8') : source('./' + name + '.ts')
const files = {
  [address]: `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Board</title><link rel="icon" href="data:,">
<body><button id="other">Other</button><main id="board"></main><script type="module">import { mountActivityViews } from './views.js'; import { mountTicketDetail } from './view.js'; globalThis.kit = { mountActivityViews, mountTicketDetail }</script>`,
  [address + 'view.js']: own('view'), [address + 'controller.js']: own('controller'), [address + 'detail.js']: own('detail'),
  [address + 'views.js']: source('../../build-activity-board/src/views.ts'), [address + 'selection.js']: source('../../build-activity-board/src/selection.ts'),
  [address + 'held.svg']: '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><rect width="40" height="30" fill="green"/></svg>',
}

let browser: Awaited<ReturnType<typeof startBrowser>>
before(async () => { browser = await startBrowser(files) })
after(() => browser?.close())

/** Build the board and the dialog. Everything that a server would know is in `kit.w`. */
function build(custom = false) {
  const HOUR = 3_600_000, now = 100 * HOUR, name = (key: TicketKey) => key.repository + '#' + key.ticket + '/' + key.generation
  const snapshot = (ticket: string, revision: number, worker = 'first', repository = 'org/A'): Snapshot => {
    const key: TicketKey = { project: 'A', repository, ticket, generation: '1' }, at = { status: 'read' as const, key, observedMs: now - 5 * 60_000 }
    return { status: 'read', key, revision, sources: {
      lifecycle: { ...at, value: { state: 'Active', revision: 'r' + revision } }, holds: { ...at, value: [{ id: 'h', kind: 'paused', reason: 'Waits for art', release: 'resume' }, { kind: 'blocked', restricted: true }] },
      attempt: { ...at, value: { id: worker + '-1', worker, outcome: 'running' } }, claim: { ...at, value: { holder: worker, acquiredMs: now - HOUR, expiresMs: now + HOUR } },
      pull: { ...at, value: { number: 7, head: 'bbb' } }, checks: { status: 'unavailable' }, review: { ...at, value: { head: 'aaa', state: 'approved' } }, progress: { status: 'denied' },
      replies: { ...at, value: [{ id: 'm1', worker, attempt: worker + '-1', queued: true,
        endpoint: { message: 'm1', worker, attempt: worker + '-1', observedMs: at.observedMs } }] },
    }, history: {
      review: { entries: [{ id: 'r2', attempt: 'first-1', atMs: now - 2 * HOUR, text: 'Last review of ' + ticket }], cursor: 'R1', gap: false },
      chat: { entries: [{ id: 'c1', attempt: 'first-1', atMs: now - HOUR, text: '<img src=x onerror=alert(1)>' }, { id: 'c2', attempt: null, atMs: null, text: 'a note' }], cursor: null, gap: true },
    } }
  }
  const w = kit.w = { now, access: true, held: new Map(), cards: new Map(), waiting: [], hold: false, panels: [], given: [], ticks: new Map(), withdrawn: [], effects: [], log: [], states: [], inside: {} } as unknown as World
  for (const ticket of ['4', '5']) {
    const one = snapshot(ticket, 8)
    w.held.set(name(one.key), one)
    w.cards.set(name(one.key), { key: one.key, title: 'Secret plan ' + ticket, links: [{ label: 'Issue on GitHub', href: 'https://github.com/org/A/issues/' + ticket }, { label: 'Bad', href: 'javascript:alert(1)' }, { label: 'Bad', href: 'https://me:pass@github.com/' }],
      media: [{ kind: 'image', label: 'Held picture', src: URL.createObjectURL(new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"/>'], { type: 'image/svg+xml' })) }, { kind: 'image', label: 'Large picture', src: null }, { kind: 'image', label: 'Repository picture', src: 'https://raw.githubusercontent.com/org/A/main/large.png' }] })
  }
  // The repeating clock of the page, so the test does not wait for it.
  window.setInterval = ((step: () => void) => { const id = w.ticks.size + 1; w.ticks.set(id, step); return id }) as typeof window.setInterval
  window.clearInterval = id => { w.ticks.delete(Number(id)) }
  const wait = <T>(answer: () => T) => w.hold ? new Promise<T>(resolve => { w.waiting.push(() => { resolve(answer()) }) }) : Promise.resolve(answer())
  const inside = (name: 'card' | 'slots' | 'part' | 'end') => { const step = w.inside[name]; delete w.inside[name]; step?.() }
  /** A host part with one field or one button. Its handler does what a careless host would do: it never asks `current`. */
  const part = (slot: Slots, tag: 'textarea' | 'button' | 'p') => (context: SlotContext) => {
    const node = document.createElement('div'), inner = document.createElement(tag)
    w.given.push({ name: slot, context })
    inside('part')
    if (w.closing) w.dialog.close()
    context.signal.addEventListener('abort', () => { inside('end') })
    inner.id = slot
    if (tag === 'p') inner.textContent = slot + ' of ' + context.key.ticket
    if (tag === 'button') { inner.textContent = 'Approve'; inner.addEventListener('click', () => { w.effects.push('approve ' + context.revision) }) }
    if (tag === 'textarea') (inner as HTMLElement).addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); w.effects.push('send to ' + context.target?.worker) } })
    node.append(inner)
    return node
  }
  w.dialog = kit.mountTicketDetail(document.body, {
    now: () => w.now,
    panel: custom ? context => {
      w.panels.push(context)
      inside('part')
      context.signal.addEventListener('abort', () => inside('end'))
      const body = document.createElement('article')
      body.textContent = 'Build #' + context.key.ticket + ' · ' + context.revision + ' · ' + context.target?.worker
      if (context.live && context.current()) body.append(document.createElement('textarea'))
      else body.append(' · Read only')
      return body
    } : undefined,
    reader: {
      read: key => { w.log.push('read ' + key.ticket); return wait(() => w.access ? structuredClone(w.held.get(name(key))) ?? { status: 'missing' } : { status: 'denied' }) },
      earlier: (key, source, asked) => { w.log.push('page ' + source); return wait((): Page | { status: 'denied' } => w.access ? { status: 'read', key, source, asked, revision: 5, entries: [{ id: 'r1', attempt: 'zero', atMs: now - 9 * HOUR, text: 'First review' }], cursor: null, gap: false } : { status: 'denied' }) },
      subscribe: (_, notice) => { w.notice = notice; return () => { w.log.push('stop') } },
    },
    card: key => { inside('card'); return w.cards.get(name(key)) }, slots: () => { inside('slots'); return Object.fromEntries(Object.entries({ cover: part('cover', 'p'), conversation: part('conversation', 'p'), composer: part('composer', 'textarea'), actions: part('actions', 'button') }).filter(([name]) => !w.withdrawn.includes(name))) },
    origin: key => document.querySelector<HTMLElement>(`#board [aria-label^="#${key.ticket} "]`) ?? document.querySelector<HTMLElement>('#board .activity-viewport'),
    onState: ({ status }) => { w.states.push(status) }, onClose: key => { w.log.push('closed ' + key.ticket) },
  })
  const frame = { repository: 'org/A', grant: 'board', revision: '1' }
  const input = { access: [frame], asOfMs: now, maxAgeMs: HOUR, snapshots: [{ ...frame, observedMs: now, coverage: 'complete' as const, jobs: [], graph: [], attempts: [],
    tickets: ['4', '5'].map(id => ({ id, generation: '1', title: 'Row ' + id, lifecycle: 'Active' as const, pauses: [], blockers: [] })) }] }
  w.board = kit.mountActivityViews(document.querySelector<HTMLElement>('#board')!, { ...input, state: { view: 'kanban' },
    // The board knows nothing of the details. Its own access is not asked here.
    onOpen: ({ repository, id, generation }, _, origin) => { w.dialog.open({ project: 'A', repository, ticket: id, generation }, origin) } }) as ActivityBoard
  Object.assign(kit, { snapshot, input })
}
type Built = Kit & { snapshot(ticket: string, revision: number, worker?: string, repository?: string): Snapshot, input: Parameters<ActivityBoard['update']>[0] }

const settle = () => new Promise<void>(resolve => { setTimeout(resolve, 20) })
/** What a person can see and reach. */
function look() {
  const { dialog: { dialog } } = kit.w, at = document.activeElement, box = dialog.getBoundingClientRect()
  return { open: dialog.open, title: dialog.querySelector('h2')!.textContent, said: dialog.querySelector('[role=status]')!.textContent, text: dialog.open ? dialog.innerText : '', all: dialog.textContent!.replace(dialog.querySelector('style')!.textContent!, ''),
    focus: at === document.body ? 'page' : at!.getAttribute('aria-label')?.split(',')[0] ?? (at!.id.replace(/-\d+$/, '') || at!.textContent), blocked: dialog.querySelectorAll('[aria-disabled=true]:has(*)').length,
    fits: box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight && dialog.scrollWidth <= dialog.clientWidth, wide: document.documentElement.scrollWidth > innerWidth }
}
async function start(width = 1180, custom = false) {
  const page = await openPage(browser, width)
  await page.run(build, custom)
  const see = () => page.run(look), act = async <A extends unknown[]>(step: (...args: A) => unknown, ...args: A) => { await page.run(step as (...args: A) => null, ...args); await page.run(settle); return see() }
  const row = (id: string) => act(id => { document.querySelector<HTMLElement>(`#board [aria-label^="#${id} "]`)!.focus(); return null }, id)
  /** Focus the row of the board and press Enter, as a person does. */
  async function open(id = '4') { await row(id); await page.press('Enter'); await page.run(settle); return see() }
  async function key(name: string) { await page.press(name); await page.run(settle); return see() }
  return { page, see, act, row, open, key, log: () => page.run(() => kit.w.log), effects: () => page.run(() => kit.w.effects), given: () => page.run(() => kit.w.given.map(({ name, context }) => [name, context.target?.worker ?? null, context.revision, context.signal.aborted, context.current()])) }
}
/** The evidence of ticket 4 changes and the host announces it. */
const change = (revision: number, worker: string) => { const { w, snapshot } = kit as Built; w.held.set('org/A#4/1', snapshot('4', revision, worker)); w.notice!({ status: 'changed', key: snapshot('4', 1).key, revision }); return null }
const focus = (selector: string) => { document.querySelector<HTMLElement>(selector)!.focus(); return null }
const click = (selector: string) => { document.querySelector<HTMLElement>(selector)!.click(); return null }

test('open Active #4 with the keyboard, read the last review, press Escape, and #4 has the focus again', async () => {
  for (const width of [1180, 390]) {
    const { page, open, key, log } = await start(width), shown = await open()
    assert.deepEqual([shown.open, shown.title, shown.focus, shown.said, shown.fits, shown.wide], [true, '#4 Secret plan 4', 'aiur-ticket-detail', '', true, false])
    for (const text of ['Active · revision r8', 'first · attempt first-1 · running', 'Paused · Waits for art · ends with resume', 'Blocked · you may not see the reason', 'Approved · for another commit aaa', '#7 at bbb', 'Could not be checked', 'No access', 'Not known',
      'checked 5 min ago', 'm1 to first, attempt first-1 · delivered to endpoint', 'Last review of 4', 'time not known', 'Something is missing here', 'org/A · revision 8', 'Issue on GitHub']) assert.ok(shown.text.includes(text), text)
    assert.ok(!/None/.test(shown.text), 'a section without an answer is not empty')
    // Text of a ticket is never markup, and only plain web addresses are links.
    assert.deepEqual(await page.run(() => [document.querySelectorAll('dialog [part=entry] img').length, [...document.querySelectorAll('dialog a')].map(node => (node as HTMLAnchorElement).href)]), [0, ['https://github.com/org/A/issues/4']])
    const closed = await key('Escape')
    assert.deepEqual([closed.open, closed.focus, closed.all.trim(), await log()], [false, '#4 Row 4', 'RefreshClose', ['read 4', 'stop', 'closed 4']])
    // The next key belongs to the board again.
    assert.equal((await key('Enter')).title, '#4 Secret plan 4')
    await page.close()
  }
})

test('the row was drawn again or is gone: focus goes to the new row, and otherwise to the board', async () => {
  const { page, open, act, key } = await start()
  await open()
  await act(() => { const { w, input } = kit as Built; w.board.update({ ...input, asOfMs: input.asOfMs + 1 }); return null })
  assert.equal((await key('Escape')).focus, '#4 Row 4')
  await open()
  await act(() => { const { w, input } = kit as Built, [one] = input.snapshots; w.board.update({ ...input, snapshots: [{ ...one, tickets: one.tickets.slice(1) }] }); return null })
  const gone = await key('Escape')
  assert.deepEqual([gone.open, gone.focus], [false, 'Board'])
  // The close button and a press beside the dialog are the same as Escape. A press inside is not.
  for (const step of [() => { document.querySelector<HTMLElement>('dialog [part=close]')!.click(); return null }, () => { document.querySelector('dialog')!.dispatchEvent(new MouseEvent('click', { clientX: 1, clientY: 1 })); return null }]) {
    await open('5')
    assert.equal((await act(() => { const node = document.querySelector('dialog')!, { left, top } = node.getBoundingClientRect(); node.dispatchEvent(new MouseEvent('click', { clientX: left + 5, clientY: top + 5 })); return null })).open, true)
    const closed = await act(step)
    assert.deepEqual([closed.open, closed.focus], [false, '#5 Row 5'])
  }
  await page.close()
})

test('access to the details ends while the board stays: title, pictures and actions are gone before a new try', async () => {
  const { page, open, act, key, effects, given, log } = await start()
  await open()
  await act(focus, '#actions')
  const denied = await act(() => { kit.w.access = false; kit.w.notice!({ status: 'denied' }); return null })
  assert.deepEqual([denied.title, denied.said, denied.open, denied.focus], ['Ticket details', 'You have no access to this ticket', true, 'aiur-ticket-detail'])
  assert.doesNotMatch(denied.all, /Secret|#4|org\/A|review|Approve|picture|first/i)
  assert.deepEqual(await page.run(() => [document.querySelectorAll('dialog :is(img,textarea,a,dl)').length, document.querySelectorAll('#board .bd-card').length]), [0, 2])
  assert.ok((await given()).every(([, , , ended, current]) => ended && !current))
  // The new try is still open. Nothing old comes back.
  await act(() => { kit.w.hold = true; return null })
  const trying = await act(click, 'dialog [part=refresh]')
  assert.deepEqual([trying.said, /Secret|org\/A|Approve/.test(trying.all)], ['Loading…', false])
  // A second press starts no second read.
  await act(click, 'dialog [part=refresh]')
  assert.deepEqual((await log()).filter(one => one === 'read 4').length, 2)
  assert.equal((await act(() => { kit.w.waiting.shift()!(); return null })).said, 'You have no access to this ticket')
  const back = await key('Escape')
  assert.deepEqual([back.focus, await effects()], ['#4 Row 4', []])
  // Access came back. The host gives new parts.
  await act(() => { kit.w.hold = false; kit.w.access = true; return null })
  assert.equal((await open()).title, '#4 Secret plan 4')
  await act(click, '#actions')
  assert.deepEqual(await effects(), ['approve 8'])
  // A denied page of history is a denial of everything.
  await act(() => { kit.w.access = false; return null })
  assert.equal((await act(click, 'dialog [part=earlier]')).title, 'Ticket details')
  await page.close()
})

test('access ends inside a host callback: the older drawing stops there and nothing old comes back', async () => {
  for (const place of ['card', 'slots', 'part', 'end'] as const) for (const fresh of [true, false]) {
    // Nothing ends while a ticket is drawn for the first time.
    if (fresh && place === 'end') continue
    const { page, open, act, given } = await start()
    if (!fresh) await open()
    const arm = (place: 'card' | 'slots' | 'part' | 'end') => { const { w } = kit; w.states = []; w.inside[place] = () => { w.access = false; w.notice!({ status: 'denied' }) }; return null }
    await act(arm, place)
    const shown = fresh ? await open() : await act(change, 9, 'second')
    assert.deepEqual([shown.title, shown.said, shown.open], ['Ticket details', 'You have no access to this ticket', true], place)
    assert.doesNotMatch(shown.all, /Secret|#4|org\/A|review|Approve|picture|first|second/i, place)
    assert.deepEqual(await page.run(() => [document.querySelectorAll('dialog :is(img,textarea,a,dl)').length, kit.w.states.at(-1), kit.w.states.includes('ready')]), [0, 'denied', false], place)
    assert.ok((await given()).every(([, , , ended, current]) => ended && !current), place)
    await page.close()
  }
})

test('access ends while the focus moves to a new link or button: nothing of the older drawing follows', async () => {
  for (const kind of ['focusin', 'focusout'] as const) for (const place of ['[part=links] a', '[part=earlier]']) {
    const { page, open, act, given } = await start()
    await open()
    const parts = (await given()).length
    await act(() => { kit.w.hold = true; kit.w.dialog.refresh(); return null })
    await act(focus, 'dialog ' + place)
    await act((kind, place) => {
      const { w } = kit, card = w.cards.get('org/A#4/1')!, old = document.querySelector('dialog ' + place)
      const listen = (event: Event) => {
        // The replacement has the focus, or the old one just lost it.
        if (!(event.target as Element).matches(place) || (kind === 'focusin' && event.target === old)) return
        document.removeEventListener(kind, listen)
        w.access = false
        w.states = []
        w.notice!({ status: 'denied' })
      }
      document.addEventListener(kind, listen)
      // The same address with another label, more history and another picture.
      w.cards.set('org/A#4/1', { ...card, links: card.links!.map(link => ({ ...link, label: link.label + ' again' })), media: [...card.media!, card.media![0]] })
      return null
    }, kind, place)
    await act(change, 9, 'second')
    const shown = await act(() => { kit.w.hold = false; for (const go of kit.w.waiting.splice(0)) go(); return null }), at = kind + ' ' + place
    assert.deepEqual([shown.title, shown.said, shown.open], ['Ticket details', 'You have no access to this ticket', true], at)
    assert.deepEqual(await page.run(() => [document.querySelectorAll('dialog :is(dl,img,textarea,a,article,[part=earlier])').length, kit.w.states.includes('ready')]), [0, false], at)
    const after = await given()
    assert.ok(after.length === parts && after.every(([, , , ended, current]) => ended && !current), at)
    await page.close()
  }
  // The host closes the dialog when it gets the focus for the first time. Nothing is read after that.
  const { page, open, log } = await start()
  await page.run(() => { document.addEventListener('focusin', event => { if ((event.target as Element).closest('dialog')) kit.w.dialog.close() }); return null })
  const shut = await open()
  assert.deepEqual([shut.open, await page.run(() => kit.w.dialog.state.status), await log()], [false, 'closed', ['closed 4']])
  await page.close()
})

test('two clients look at a missing 256 KiB picture: both see a placeholder and fetch nothing', async () => {
  const clients = [await start(), await start(390)], before = browser.refused.length
  for (const { page, open, log } of clients) {
    await open()
    const seen = await page.run(() => { const place = document.querySelector('dialog [part=media]')!; place.scrollIntoView(); return [...place.querySelectorAll('figure')].map(node => [node.textContent, node.querySelectorAll('img').length]) })
    assert.deepEqual(seen, [['Held picture', 1], ['Large picture · not available here', 0], ['Repository picture · not available here', 0]])
    assert.equal(await page.run(async () => { const node = document.querySelector<HTMLImageElement>('dialog img')!; await node.decode(); return node.naturalWidth }), 40)
    assert.deepEqual(await log(), ['read 4'])
  }
  assert.deepEqual(browser.refused.slice(before), [])
  // No address is asked, also not one of the host itself. An unknown kind makes no element, whatever it says. Damaged bytes become a placeholder.
  const [{ page, act }] = clients
  await act(() => {
    const card = kit.w.cards.get('org/A#4/1')!, media = JSON.parse('[{"kind":"image","label":"Route","src":"/held.svg"},{"kind":"image","label":"Full","src":"https://host.test/held.svg"},{"kind":"iframe","label":"Frame","src":"data:text/html,x"},{"kind":"script","label":"Script","src":"data:text/javascript,kit.w.effects.push(1)"},{"kind":"img","label":"Tag","src":"data:image/svg+xml,x"},{"kind":"image","label":"Number","src":7},{"kind":"video","label":"Clip","src":"data:text/html,no"}]')
    kit.w.cards.set('org/A#4/1', { ...card, media: [card.media![0], ...media] }); kit.w.dialog.refresh(); return null
  })
  await page.run(settle)
  assert.deepEqual(await page.run(() => [...document.querySelectorAll('dialog figure')].map(node => [...node.children].map(child => child.localName).join())), ['img,figcaption', ...Array(7).fill('p')])
  assert.deepEqual(await page.run(() => [document.querySelectorAll('dialog :is(iframe,script)').length, kit.w.effects.length, performance.getEntriesByType('resource').filter(({ name }) => name.endsWith('held.svg')).length]), [0, 0, 0])
  // The host takes one picture back. It is gone after the next read, and the rest stays.
  await act(() => { const card = kit.w.cards.get('org/A#4/1')!; kit.w.cards.set('org/A#4/1', { ...card, media: [{ ...card.media![0], src: null }] }); kit.w.dialog.refresh(); return null })
  assert.deepEqual(await page.run(() => [document.querySelectorAll('dialog img').length, document.querySelector('dialog [part=media]')!.textContent]), [0, 'Held picture · not available here'])
  assert.deepEqual(browser.refused.slice(before), [])
  for (const { page } of clients) await page.close()
})

test('the ticket gets another worker during the review: the draft stays with the first one, and nothing goes to the second', async () => {
  const { page, open, act, key, effects, given } = await start()
  await open()
  await act(focus, '#composer')
  for (const letter of 'hi') await page.press(letter)
  // A newer revision with the same worker keeps the field, its text and the focus.
  const same = await act(change, 9, 'first')
  assert.deepEqual([same.focus, await page.run(() => document.querySelector<HTMLTextAreaElement>('#composer')!.value)], ['composer', 'hi'])
  await key('Enter')
  assert.deepEqual(await effects(), ['send to first'])
  // The board already says that something changed, and the new evidence is still on its way. Approve does nothing, and Enter is only a new line.
  await act(() => { kit.w.hold = true; return null })
  const between = await act(change, 10, 'second')
  assert.deepEqual([between.said, between.focus, between.blocked], ['Loading…', 'composer', 2])
  await key('Enter')
  await page.press('o')
  await act(click, '#actions')
  assert.deepEqual([await effects(), (await given()).map(([name, , , , current]) => [name, current])], [['send to first'], ['cover', 'conversation', 'composer', 'actions', 'actions'].map(name => [name, false])])
  const moved = await act(() => { kit.w.hold = false; kit.w.waiting.shift()!(); return null })
  assert.match(moved.text, /Not sent · written for first, attempt first-1\n+hi\no/)
  assert.deepEqual([moved.focus, await page.run(() => document.querySelector<HTMLTextAreaElement>('#composer')!.value), moved.blocked], ['aiur-ticket-detail', '', 0])
  assert.match(moved.text, /Attempt first-1 · earlier, read only/)
  // Each part names what it was made for. The reading part stays, but it cannot send for the second worker.
  assert.deepEqual(await given(), [['cover', 'first', 8, false, false], ['conversation', 'first', 8, false, false], ['composer', 'first', 8, true, false], ['actions', 'first', 8, true, false], ['actions', 'first', 9, true, false],
    ['composer', 'second', 10, false, true], ['actions', 'second', 10, false, true]])
  await act(focus, '#composer')
  await key('Enter')
  await act(click, '#actions')
  assert.deepEqual(await effects(), ['send to first', 'send to second', 'approve 10'])
  // Nobody knows the attempt for a moment. The message waits, and it does not become a draft for somebody else.
  await page.press('x')
  const unknown = await act(() => { const { w, snapshot } = kit as Built, next = snapshot('4', 11, 'second'); w.held.set('org/A#4/1', { ...next, sources: { ...next.sources, attempt: { status: 'unavailable' } } }); w.notice!({ status: 'changed', key: next.key, revision: 11 }); return null })
  await key('Enter')
  assert.deepEqual([unknown.focus, await effects(), await page.run(() => document.querySelector<HTMLTextAreaElement>('#composer')!.value)], ['composer', ['send to first', 'send to second', 'approve 10'], 'x\n'])
  // The host announced revision 13 and holds only 12. That is old, so it brings no new action.
  const count = (await given()).length
  const stale = await act(() => { const { w, snapshot } = kit as Built; w.held.set('org/A#4/1', snapshot('4', 12, 'second')); w.notice!({ status: 'changed', key: snapshot('4', 1).key, revision: 13 }); return null })
  assert.deepEqual([stale.said, stale.blocked, (await given()).length], ['A newer version exists and is not shown', 2, count])
  await page.close()
})

test('the host takes back single parts while ticket and attempt stay: only those end, and the own words remain', async () => {
  const { page, open, act, key, effects, given } = await start(), first = await open()
  assert.match(first.text, /conversation of 4/)
  await act(focus, '#composer')
  for (const letter of 'hi') await page.press(letter)
  // Taken back without any notice. The next action already finds that.
  await act(() => { kit.w.withdrawn = ['composer', 'conversation']; return null })
  assert.deepEqual((await given()).map(([name, , , , current]) => [name, current]), [['cover', true], ['conversation', false], ['composer', false], ['actions', true]])
  await key('Enter')
  assert.deepEqual(await effects(), [])
  // The next read removes them, before its answer.
  const without = await act(() => { kit.w.hold = true; kit.w.dialog.refresh(); return null })
  assert.deepEqual([without.said, without.focus, await page.run(() => document.querySelectorAll('dialog :is(#composer,#conversation)').length)], ['Loading…', 'aiur-ticket-detail', 0])
  assert.match(without.text, /Not sent · written for first, attempt first-1\n+hi/)
  assert.deepEqual((await given()).map(([name, , , ended]) => [name, ended]), [['cover', false], ['conversation', true], ['composer', true], ['actions', false]])
  await act(() => { kit.w.hold = false; kit.w.waiting.shift()!(); return null })
  await act(click, '#actions')
  assert.deepEqual(await effects(), ['approve 8'])
  // Given again: a new part with a new context. The old one stays over.
  await act(() => { kit.w.withdrawn = []; kit.w.dialog.refresh(); return null })
  assert.deepEqual((await given()).map(([name, , , ended, current]) => [name, ended, current]).slice(1), [['conversation', true, false], ['composer', true, false], ['actions', false, true], ['conversation', false, true], ['composer', false, true]])
  assert.equal(await page.run(() => document.querySelector<HTMLTextAreaElement>('#composer')!.value), '')
  await page.close()
})

test('changes are not announced any more: the dialog says so, and one press listens again', async () => {
  const { page, open, act, key } = await start()
  await open()
  assert.equal((await act(() => { kit.w.notice!({ status: 'lost' }); return null })).said, 'Changes are not shown by themselves')
  assert.equal((await act(click, 'dialog [part=refresh]')).said, '')
  // A host part that closes the dialog while it is built leaves nothing behind.
  await key('Escape')
  await act(() => { kit.w.closing = true; return null })
  const closed = await open()
  assert.deepEqual([closed.open, closed.all.trim(), closed.focus], [false, 'RefreshClose', '#4 Row 4'])
  await page.close()
})

test('time passes without a change: ages grow and an expired claim has no owner', async () => {
  const { page, open, act, key } = await start(), first = await open()
  await act(focus, 'dialog [part=earlier]')
  assert.match(first.text, /Owner\n+first\n+taken 1 h ago/)
  const later = await act(() => { kit.w.now += 2 * 3_600_000; for (const step of kit.w.ticks.values()) step(); return null })
  assert.match(later.text, /Owner\n+Nobody · the claim ran out · last first/)
  assert.match(later.text, /checked 2 h ago/)
  assert.equal(later.focus, 'Load earlier')
  assert.deepEqual(await page.run(() => kit.w.log), ['read 4'])
  // A closed dialog has no clock.
  assert.deepEqual([await page.run(() => kit.w.ticks.size), (await key('Escape')).open, await page.run(() => kit.w.ticks.size)], [1, false, 0])
  await page.close()
})

test('history grows above, and the button keeps its place in the dialog', async () => {
  const { page, open, act, key } = await start()
  await open()
  assert.equal(await page.run(() => kit.w.dialog.loadEarlier('chat')), false)
  await act(focus, 'dialog [part=earlier]')
  const more = await key('Enter')
  assert.ok(more.text.indexOf('First review') < more.text.indexOf('Last review of 4'))
  assert.match(more.text, /Attempt zero · earlier, read only/)
  // There is nothing earlier, so the button is gone. The focus is not.
  assert.deepEqual([more.focus, await page.run(() => document.querySelectorAll('dialog [part=earlier]').length)], ['aiur-ticket-detail', 0])
  await page.close()
})

test('another ticket replaces the first one, and a late answer or a removed host changes nothing', async () => {
  const { page, open, act, row, key, given, log } = await start()
  await act(() => { kit.w.hold = true; return null })
  await open()
  await act(focus, 'dialog [part=close]')
  const swapped = await act(() => { const { w, snapshot } = kit as Built; w.dialog.open(snapshot('5', 1).key, document.querySelector<HTMLElement>('#board [aria-label^="#5 "]')!); w.waiting.pop()!(); return null })
  assert.deepEqual([swapped.title, swapped.focus], ['#5 Secret plan 5', 'aiur-ticket-detail'])
  const late = await act(() => { kit.w.waiting.shift()!(); return null })
  assert.deepEqual([late.title, /of 4/.test(late.text), (await given()).length], ['#5 Secret plan 5', false, 4])
  assert.equal((await key('Escape')).focus, '#5 Row 5')
  // A card for another opening is not used.
  await act(() => { const { w } = kit as Built; w.hold = false; w.cards.set('org/A#5/1', { ...w.cards.get('org/A#5/1')!, key: { ...w.cards.get('org/A#5/1')!.key, generation: '2' } }); return null })
  const other = await open('5')
  assert.deepEqual([other.title, /Secret|picture|Issue/.test(other.all)], ['#5', false])
  await key('Escape')
  const before = await log()
  await row('4')
  const refused = await page.run(() => { const { w, snapshot } = kit as Built, { key } = snapshot('4', 1), back = document.querySelector<HTMLElement>('#other')!; const bad = w.dialog.open({ ...key, project: ' ' }, back); w.dialog.dispose(); return [bad, w.dialog.open(key, back), document.querySelectorAll('dialog').length, w.dialog.state.status] })
  assert.deepEqual([refused, await log()], [[false, false, 0, 'closed'], before])
  await page.close()
})

test('an old stream ending during a switch cannot grant details to the next opening', async () => {
  for (const ticket of ['5', '4']) {
    const { page, open, act, given } = await start()
    await open('4')
    const count = (await given()).length
    const loading = await act(ticket => {
      const { w, snapshot } = kit as Built, old = w.notice!
      w.hold = true
      w.access = false
      w.states = []
      w.inside.end = () => old({ status: 'lost' })
      w.inside.card = () => w.log.push('early card')
      w.inside.slots = () => w.log.push('early slots')
      w.dialog.open(snapshot(ticket, 1).key, document.querySelector<HTMLElement>('#other')!)
      return null
    }, ticket)
    assert.equal(loading.said, 'Loading…')
    const before = await page.run(() => [kit.w.states, kit.w.log.filter(entry => entry.startsWith('early')), kit.w.given.length])
    assert.deepEqual(before, [['loading'], [], count])
    const denied = await act(() => { kit.w.waiting.shift()!(); return null })
    assert.equal(denied.said, 'You have no access to this ticket')
    assert.ok((await given()).every(([, , , ended, current]) => ended && !current))
    await page.close()
  }
})

test('removing the open dialog gives the focus back and ends every host part', async () => {
  const { page, open, act, given, log } = await start()
  await open()
  await act(() => { const { w } = kit; w.hold = true; w.dialog.refresh(); w.dialog.dispose(); w.waiting.shift()!(); w.dialog.close(); return null }).catch(() => {})
  assert.deepEqual(await page.run(() => [document.querySelectorAll('dialog').length, document.activeElement!.getAttribute('aria-label')?.split(',')[0]]), [0, '#4 Row 4'])
  assert.ok((await given()).every(([, , , ended, current]) => ended && !current))
  assert.deepEqual((await log()).filter(one => one.startsWith('closed')), ['closed 4'])
  await page.close()
})

test('a host panel owns one history window. Earlier pages preserve the same controls and revision', async () => {
  const { page, open, key, log } = await start(390, true)
  await page.run(() => {
    const snapshot = kit.w.held.get('org/A#4/1')!
    const entries = Array.from({ length: 5000 }, (_, i) => ({ id: 'chat-' + i, attempt: null, atMs: i, text: 'Entry ' + i }))
    snapshot.history = { ...snapshot.history, chat: { entries, cursor: null, gap: false } }
    return null
  })
  const shown = await open()
  assert.match(shown.text, /Build #4 · 8 · first/)
  assert.deepEqual([shown.title, shown.fits, shown.wide], ['#4 Secret plan 4', true, false])
  assert.ok(!/Entry 4999|Last review of 4|Approve/.test(shown.all))
  assert.deepEqual(await page.run(() => {
    const context = kit.w.panels[0]
    const entries = context.history.chat.entries
    const input = document.querySelector('dialog [part=panel] textarea') as HTMLTextAreaElement
    input.focus()
    input.value = 'My draft'
    return [document.querySelectorAll('dialog').length, document.querySelectorAll('dialog [part=entry]').length,
      context.detail.review.status, entries.length, entries.at(-1)?.text, context.current(), context.live]
  }), [1, 0, 'current', 5000, 'Entry 4999', true, true])
  assert.deepEqual(await page.run(async () => {
    const { w } = kit
    const earlier = await w.panels[0].loadEarlier('review')
    for (const draw of w.ticks.values()) draw()
    return [earlier?.entries.map(row => row.text), earlier?.cursor, w.dialog.state.revision, w.panels.length,
      w.panels[0].signal.aborted, (document.activeElement as HTMLTextAreaElement).value]
  }), [['First review', 'Last review of 4'], null, 8, 1, false, 'My draft'])
  assert.equal((await key('Escape')).focus, '#4 Row 4')
  assert.deepEqual(await page.run(async () => {
    const context = kit.w.panels[0]
    return [context.signal.aborted, context.current(), await context.loadEarlier('review')]
  }), [true, false, null])
  assert.deepEqual(await log(), ['read 4', 'page review', 'stop', 'closed 4'])
  await page.close()
})

test('a host panel retires on every revision and stream change, even when the worker is unchanged', async () => {
  const { page, open, act } = await start(1180, true)
  await open()
  const contexts = () => page.run(() => kit.w.panels.map(panel => [panel.revision, panel.live, panel.current(), panel.signal.aborted]))
  await act(change, 9, 'first')
  assert.deepEqual(await contexts(), [[8, true, false, true], [9, true, true, false]])
  const lost = await act(() => { kit.w.notice!({ status: 'lost' }); return null })
  assert.match(lost.text, /Build #4 · 9 · first · Read only/)
  assert.equal(await page.run(() => document.querySelectorAll('dialog textarea').length), 0)
  assert.deepEqual((await contexts()).slice(-2), [[9, true, false, true], [9, false, false, false]])
  await act(click, 'dialog [part=refresh]')
  assert.deepEqual((await contexts()).slice(-2), [[9, false, false, true], [9, true, true, false]])
  const waiting = await act(() => {
    const { w, snapshot } = kit as Built
    w.hold = true
    w.notice!({ status: 'changed', key: snapshot('4', 1).key, revision: 10 })
    return null
  })
  assert.equal(waiting.said, 'Loading…')
  assert.ok(!/Build #4/.test(waiting.all))
  assert.ok((await contexts()).every(([, , current, ended]) => !current && ended))
  const stale = await act(() => { kit.w.waiting.shift()!(); return null })
  assert.match(stale.said, /newer version/)
  assert.ok(!/Build #4/.test(stale.all))
  assert.equal(await page.run(() => kit.w.panels.length), 4)
  await page.close()
})

test('a host panel cannot use a late history page after denial or a new selection', async () => {
  for (const loseAccess of [true, false]) {
    const { page, open, act, log } = await start(1180, true)
    await open()
    const shown = await act(async deny => {
      const { w, snapshot } = kit as Built
      w.hold = true
      const panel = w.panels[0]
      const earlier = panel.loadEarlier('review')
      w.hold = false
      if (deny) w.notice!({ status: 'denied' })
      else w.dialog.open(snapshot('5', 1).key, document.querySelector<HTMLElement>('#other')!)
      w.waiting.shift()!()
      w.effects.push(JSON.stringify([panel.signal.aborted, panel.current(), await earlier, await panel.loadEarlier('review')]))
      return null
    }, loseAccess)
    assert.deepEqual(await page.run(() => kit.w.effects), ['[true,false,null,null]'])
    assert.equal((await log()).filter(item => item === 'page review').length, 1)
    assert.ok(!/Build #4|First review|Secret plan 4/.test(shown.all))
    if (loseAccess) {
      assert.equal(shown.said, 'You have no access to this ticket')
      assert.equal(await page.run(() => document.querySelectorAll('dialog textarea').length), 0)
    } else assert.match(shown.text, /Build #5/)
    await page.close()
  }
})

test('a host panel losing access during its own mount cannot put content back', async () => {
  const { page, open, act } = await start(1180, true)
  await act(() => { kit.w.inside.part = () => kit.w.notice!({ status: 'denied' }); return null })
  const denied = await open()
  assert.equal(denied.said, 'You have no access to this ticket')
  assert.ok(!/Build #4|Secret plan 4/.test(denied.all))
  assert.deepEqual(await page.run(() => kit.w.panels.map(context => [context.signal.aborted, context.current()])), [[true, false]])
  await page.close()
})

test('a host panel ignores unknown sources and stops on native dismissal before the close event', async () => {
  const { page, open, log } = await start(1180, true)
  await open()
  const result = await page.run(async () => {
    const { w } = kit, context = w.panels[0]
    const unknown = await context.loadEarlier('constructor')
    w.dialog.dialog.close()
    return [unknown === null, context.current(), await context.loadEarlier('review')]
  })
  assert.deepEqual(result, [true, false, null])
  await page.run(settle)
  assert.deepEqual(await log(), ['read 4', 'stop', 'closed 4'])
  await page.close()
})
