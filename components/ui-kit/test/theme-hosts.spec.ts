// Two hosts on one page in a real browser, without a network. The hosts are plain HTML fixtures, not the Dashboard or an editor. Keys and media settings come from the browser.
import assert from 'node:assert/strict'
import type { ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { join } from 'node:path'
import { PassThrough, Writable } from 'node:stream'
import test, { after, before } from 'node:test'
import type { confirmChoice } from '../dialog.ts'
import type { scopeControls } from '../scope.ts'
import { address, connect, findBrowser, firstPage, launch, openPage as open, patience, startBrowser } from './browser.ts'

type Host = 'dashboard' | 'editor'
type Scope = Exclude<ReturnType<typeof scopeControls>, string>
/** What the page keeps between two steps. */
type Kit = { scopeControls: typeof scopeControls, confirmChoice: typeof confirmChoice, scopes: Map<Host, Scope>, answers: string[] }
declare const kit: Kit

// AIUR_UI_KIT is the folder of an installed @aiur/ui-kit. Without it, the same three files come from the source.
const packed = process.env.AIUR_UI_KIT
function entry(name: 'scope' | 'dialog') {
  const code = packed ? readFileSync(join(packed, 'dist', name + '.js'), 'utf8') : stripTypeScriptTypes(readFileSync(new URL('../' + name + '.ts', import.meta.url), 'utf8'))
  // A host that installs the controls must not get another package with them.
  assert.doesNotMatch(code, /^\s*import\b|\bimport\s*\(|\brequire\s*\(/m)
  return code.replace(/^export (?=function )/gm, '')
}
const css = readFileSync(packed ? join(packed, 'dist/scoped-controls.css') : new URL('../styles/scoped-controls.css', import.meta.url), 'utf8')

const panel = (id: Host) => `<section id="${id}"><h2>${id}</h2><button class="toggle" aria-pressed="false">Dark</button>
  <button class="open">Remove the initiative</button><button class="other">Another action</button></section>`
const html = `<!doctype html><html lang="en" data-theme="light"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Two hosts</title><link rel="icon" href="data:,">
<style>${css}</style><style>
  body { margin: 0; background: #fff; color: #111; font: 16px/1.5 sans-serif }
  main { display: grid; grid-template-columns: 188px 1fr 1fr } nav { height: 100vh; background: #ddd; transition: opacity 1s } section { padding: 12px }
  button { transition: border-color 1s }
  @media (max-width: 960px) { main { display: block } nav { height: auto } }
</style><body><main><nav id="rail"><button>Home</button></nav>${panel('dashboard')}${panel('editor')}</main>
<script>${entry('scope')};${entry('dialog')};globalThis.kit = { scopeControls, confirmChoice, scopes: new Map(), answers: [] }; localStorage.setItem('theme', 'light')</script>`

let browser: Awaited<ReturnType<typeof startBrowser>>
before(async () => {
  browser = await startBrowser({
    [address]: html,
    [address + 'missing']: '<link rel="icon" href="data:,"><script type="module">import "./not-present.js"</script>',
    [address + 'broken']: '<link rel="icon" href="data:,"><title>private</title><script type="module">throw new Error("private")</script>',
  })
})
after(() => browser?.close())
const openPage = (width: number, reduced?: boolean, url?: string) => open(browser, width, reduced, url)
type Page = Awaited<ReturnType<typeof open>>

/** Everything that a host could notice after the controls are gone. */
function readHost() {
  const rail = document.querySelector('#rail')!, { x, y, width, height } = rail.getBoundingClientRect(), { opacity, backgroundColor, transition } = getComputedStyle(rail)
  const root = document.documentElement
  return { rail: { x, y, width, height, opacity, backgroundColor, transition }, stored: { ...localStorage }, theme: root.getAttribute('data-theme'), page: getComputedStyle(root).colorScheme + getComputedStyle(document.body).backgroundColor,
    wide: root.scrollWidth > innerWidth, dialogs: document.querySelectorAll('dialog').length }
}
function readPanel(id: Host) {
  const root = document.querySelector('#' + id)
  if (!root) return null
  const style = getComputedStyle(root), button = getComputedStyle(root.querySelector('.toggle')!)
  return { color: style.color, background: style.backgroundColor, accent: style.getPropertyValue('--aiur-color-accent').trim(), button: button.color, moves: button.transitionDuration, markup: root.outerHTML }
}
function mountControls(id: Host, theme: 'dark' | 'light', tokens?: Record<string, string>) {
  const root = document.querySelector<HTMLElement>('#' + id)!, scope = kit.scopeControls({ root, theme, tokens })
  if (typeof scope === 'string') throw new Error(scope)
  kit.scopes.set(id, scope)
  const toggle = root.querySelector('.toggle')!, open = root.querySelector<HTMLElement>('.open')!
  let dark = theme === 'dark'
  const lifetime = new AbortController(), listen = { signal: lifetime.signal }
  toggle.addEventListener('click', () => { dark = !dark; scope.setTheme(dark ? 'dark' : 'light') }, listen)
  open.addEventListener('click', () => {
    const label = 'Remove the initiative with a long name that needs more than one line on a small phone and releases its reservation?'
    void kit.confirmChoice({ root, label, trigger: open, fallback: root.querySelector<HTMLElement>('.other')! }).then(answer => { kit.answers.push(id + ' ' + answer) })
  }, listen)
  const { dispose } = scope
  kit.scopes.set(id, { ...scope, dispose() { lifetime.abort(); dispose() } })
}
const focus = (selector: string) => document.querySelector<HTMLElement>(selector)!.focus()
const focused = () => { const at = document.activeElement!; return (at.closest('section')?.id ?? 'page') + ' ' + (at.closest('dialog') ? at.textContent : at.className) }
const answers = () => kit.answers
function readDialog() {
  const dialog = document.querySelector<HTMLDialogElement>('dialog[open]')!, { left, right, top, bottom } = dialog.getBoundingClientRect()
  const inside = [...dialog.querySelectorAll('h2, button')].every(node => { const box = node.getBoundingClientRect(); return box.left >= left && box.right <= right && box.top >= top && box.bottom <= bottom })
  return { host: dialog.closest('section')!.id, fits: left >= 0 && right <= innerWidth && top >= 0 && bottom <= innerHeight, inside, cut: dialog.scrollWidth > dialog.clientWidth, color: getComputedStyle(dialog).color }
}

/** Mount both hosts, use each with the keyboard, remove the controls and compare the page with its first state. */
export async function compareControlRoots(page: Page) {
  const read = async () => ({ host: await page.run(readHost), dashboard: await page.run(readPanel, 'dashboard'), editor: await page.run(readPanel, 'editor') })
  const first = await read(), picture = await page.picture()
  await page.run(mountControls, 'editor', 'light')
  // The dark one is last. If it changed the page, the light editor would not hide that.
  await page.run(mountControls, 'dashboard', 'dark', { '--aiur-color-accent': '#ff8800' })
  const mounted = await read(), dialogs = []
  for (const id of ['dashboard', 'editor'] as const) {
    await page.run(focus, `#${id} .open`)
    await page.press('Enter')
    const dialog = await page.run(readDialog), start = await page.run(focused)
    await page.press('Tab')
    const next = await page.run(focused)
    await page.press('Escape')
    dialogs.push({ ...dialog, start, next, end: await page.run(focused) })
  }
  await page.run(focus, '#dashboard .toggle')
  await page.press('Enter')
  const toggled = await read()
  await page.run(() => { for (const scope of kit.scopes.values()) scope.dispose() })
  return { first, mounted, dialogs, toggled, last: await read(), same: picture === await page.picture() }
}

test('the browser starts on a blank tab outside the intercepted test pages', async () => {
  const { targetInfos } = await browser.send('Target.getTargets')
  assert.ok(Array.isArray(targetInfos) && targetInfos.some(tab => tab?.type === 'page' && tab.url === 'about:blank'))
})

const dark = 'rgb(237, 238, 240)', light = 'rgb(42, 37, 32)', plain = 'rgb(17, 17, 17)'
for (const width of [1440, 390]) test(`two hosts keep their own controls and leave the page alone at ${width} pixels`, async () => {
  const page = await openPage(width)
  const { first, mounted, dialogs, toggled, last, same } = await compareControlRoots(page)
  // The rail, the stored choice and the theme of the page belong to the host.
  assert.deepEqual([first.host.rail.width, first.host.stored, first.host.theme, first.host.wide, first.host.dialogs], [width === 1440 ? 188 : 390, { theme: 'light' }, 'light', false, 0])
  assert.deepEqual([mounted.host, toggled.host], [first.host, first.host])
  assert.deepEqual([first.dashboard!.color, mounted.dashboard!.color, mounted.dashboard!.button, mounted.dashboard!.accent], [plain, dark, dark, '#ff8800'])
  assert.deepEqual([mounted.editor!.color, mounted.editor!.button], [light, light])
  assert.notEqual(mounted.editor!.accent, '#ff8800')
  for (const [i, id] of (['dashboard', 'editor'] as const).entries()) assert.deepEqual(dialogs[i], { host: id, fits: true, inside: true, cut: false,
    color: id === 'dashboard' ? dark : light, start: id + ' Cancel', next: id + ' Confirm', end: id + ' open' })
  assert.deepEqual(await page.run(answers), ['dashboard cancelled', 'editor cancelled'])
  // One toggle changes one host.
  assert.deepEqual([toggled.dashboard!.color, toggled.editor], [light, mounted.editor])
  // Without the controls the page is the first page, also in its pixels.
  assert.deepEqual(last, first)
  assert.equal(same, true)
  await page.close()
})

test('removing the editor cancels its open dialog and leaves the dashboard usable', async () => {
  const page = await openPage(1440)
  await page.run(mountControls, 'dashboard', 'dark')
  await page.run(mountControls, 'editor', 'light')
  await page.run(focus, '#editor .open')
  await page.press('Enter')
  await page.resize(390)
  assert.deepEqual(await page.run(readDialog).then(({ fits, inside }) => [fits, inside]), [true, true])
  await page.run(() => { document.querySelector('#editor')!.remove() })
  // This key was meant for the removed dialog.
  await page.press('Enter')
  assert.deepEqual([await page.run(answers), (await page.run(readHost)).dialogs, await page.run(readPanel, 'editor')], [['editor cancelled'], 0, null])
  await page.run(focus, '#dashboard .toggle')
  await page.press('Enter')
  assert.equal((await page.run(readPanel, 'dashboard'))!.color, light)
  // The dashboard asks its own question, and only an explicit Confirm is a yes.
  await page.run(focus, '#dashboard .open')
  for (const key of ['Enter', 'Tab', 'Enter']) await page.press(key)
  assert.deepEqual([await page.run(answers), await page.run(focused)], [['editor cancelled', 'dashboard confirmed'], 'dashboard open'])
  await page.close()
})

test('a dialog of the dashboard stays open while the editor is removed, and focus returns to its button', async () => {
  const page = await openPage(1440)
  await page.run(mountControls, 'dashboard', 'dark')
  await page.run(mountControls, 'editor', 'light')
  await page.run(focus, '#dashboard .open')
  await page.press('Enter')
  await page.run(() => { kit.scopes.get('editor')!.dispose(); document.querySelector('#editor')!.remove() })
  assert.deepEqual([await page.run(answers), (await page.run(readDialog)).host, await page.run(focused)], [[], 'dashboard', 'dashboard Cancel'])
  // Without its own button, the panel offers another one.
  await page.run(() => { document.querySelector('#dashboard .open')!.remove() })
  await page.press('Escape')
  assert.deepEqual([await page.run(answers), await page.run(focused)], [['dashboard cancelled'], 'dashboard other'])
  await page.close()
})

test('reduced motion stops the controls and not the rail of the host', async () => {
  for (const [reduced, moves] of [[true, '0s'], [false, '1s']] as const) {
    const page = await openPage(390, reduced), { first, mounted, last } = await compareControlRoots(page)
    assert.deepEqual([first.dashboard!.moves, mounted.dashboard!.moves, mounted.editor!.moves, last.dashboard!.moves], ['1s', moves, moves, '1s'])
    assert.match(mounted.host.rail.transition, /1s/)
    await page.close()
  }
})

test('the direct way, a theme on the whole page, changes both hosts', async () => {
  const page = await openPage(1440)
  for (const id of ['dashboard', 'editor'] as const) await page.run(id => { document.querySelector('#' + id)!.setAttribute('data-aiur-controls', '') }, id)
  const before = [await page.run(readPanel, 'dashboard'), await page.run(readPanel, 'editor')]
  await page.run(() => { document.documentElement.setAttribute('data-theme', 'dark') })
  const after = [await page.run(readPanel, 'dashboard'), await page.run(readPanel, 'editor')]
  assert.deepEqual([before.map(one => one!.color), after.map(one => one!.color)], [[light, light], [dark, dark]])
  await page.close()
})

test('missing imports and broken module startup fail separately without publishing the page or exception', async () => {
  await assert.rejects(openPage(390, false, address + 'missing'), { message: 'Browser fixture missing' })
  await assert.rejects(openPage(390, false, address + 'broken'), { message: 'Browser fixture failed' })
})

test('the page cannot reach anything else, and a refused page or a stopped browser is an error at once', async () => {
  const page = await openPage(390)
  assert.equal(await page.run(() => fetch('https://other.test/').then(() => 'reached', () => 'refused')), 'refused')
  await page.close()
  const start = Date.now()
  await assert.rejects(openPage(390, false, 'https://denied.test/'), { message: 'Browser fixture missing' })
  await assert.rejects(openPage(390, false, 'chrome://network-error/-20'), { message: 'Browser fixture failed' })
  assert.ok(Date.now() - start < patience)
  const stopped = launch(findBrowser(), join(browser.home, 'stopped'), {})
  await stopped.close()
  await assert.rejects(stopped.send('Browser.getVersion'), /the browser stopped because the test closed it/)
  const missing = launch(join(browser.home, 'no-browser'), join(browser.home, 'missing'), {})
  await assert.rejects(missing.send('Browser.getVersion'), { message: 'Browser startup failed' })
  await missing.close()
})

/** A simulated browser process. The test decides in which order its pipe and its process end. */
function fake() {
  const written: string[] = [], input = new Writable({ write(chunk, _, done) { written.push(JSON.parse(String(chunk).slice(0, -1)).method); done() } })
  const output = new PassThrough()
  const child = Object.assign(new EventEmitter(), { stdio: [null, null, null, input, output], killed: 0, kill() { child.killed++; return true } })
  const steps = { pipe() { input.destroy(new Error('EPIPE')) }, process() { child.emit('close', 0, null) }, start() { child.emit('error', new Error('ENOENT')) } }
  return { child, output, written, link: connect(child as unknown as ChildProcess, {}), async end(...order: (keyof typeof steps)[]) { for (const step of order) { steps[step](); await new Promise(resolve => { setImmediate(resolve) }) } } }
}
test('the end of the browser has one reason, whether its pipe or its process ends first, and nothing is written after it', async () => {
  for (const [closed, order, reason] of [[true, ['pipe', 'process'], 'because the test closed it'], [true, ['process', 'pipe'], 'because the test closed it'], [false, ['pipe', 'process'], 'with 0'], [false, ['process', 'pipe'], 'with 0']] as const) {
    const { link, written, end, child } = fake(), running = assert.rejects(link.send('Page.enable'), { message: 'the browser stopped ' + reason })
    const closing = closed ? [link.close(), link.close()] : []
    // Closing has begun. The browser still runs, and it already gets nothing new.
    if (closed) await assert.rejects(link.send('Page.reload'), { message: 'the browser stopped ' + reason })
    await end(order[0])
    const between = assert.rejects(link.send('Page.reload'), { message: 'the browser stopped ' + reason })
    await end(order[1])
    await Promise.all([running, between, ...closing, link.close()])
    await assert.rejects(link.send('Page.reload'), { message: 'the browser stopped ' + reason })
    assert.deepEqual([written, child.killed], [['Page.enable', ...closed ? ['Browser.close'] : []], 1])
  }
  for (const order of [['pipe', 'start'], ['start', 'pipe']] as const) {
    const { link, end } = fake(), running = assert.rejects(link.send('Page.enable'), { message: 'Browser startup failed' })
    await end(...order)
    await running
    await link.close()
  }
})

test('one cold launch can take longer than a warm action without starting a second browser', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1 })
  const { link, output, written, end } = fake()
  const result = firstPage(link, Date.now()).then(() => 'ready', e => e.message)
  t.mock.timers.tick(patience + 500)
  for (let i = 0; i < written.length && i < 16; i++) {
    const response = written[i] === 'Target.createTarget' ? { targetId: 'target' } :
      written[i] === 'Target.attachToTarget' ? { sessionId: 'session' } :
      written[i] === 'Runtime.evaluate' ? { result: { value: 'ready' } } : {}
    output.write(JSON.stringify({ id: i + 1, result: response }) + '\0')
    await new Promise(resolve => { setImmediate(resolve) })
  }
  await end('process')
  await link.close()
  assert.equal(await result, 'ready')
  assert.equal(written.filter(method => method === 'Target.createTarget').length, 1)
  assert.equal(written.at(-1), 'Target.closeTarget')
})

for (const cold of [true, false]) test((cold ? 'cold' : 'warm') + ' page shares one deadline across creation and attachment', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1 })
  const { link, written, output, child, end } = fake()
  const budget = cold ? 30_000 : 10_000
  const outcome = (cold ? firstPage(link, Date.now()) : open(link, 390)).then(() => 'opened',
    error => [error.message, error.cause?.message, Date.now() - 1])
  t.mock.timers.tick(budget - 100)
  output.write(JSON.stringify({ id: 1, result: { targetId: 'target' } }) + '\0')
  await new Promise(resolve => { setImmediate(resolve) })
  t.mock.timers.tick(100)
  await new Promise(resolve => { setImmediate(resolve) })
  const closing = link.close()
  t.mock.timers.tick(3000)
  await end('process')
  await closing
  const stage = 'Browser protocol stalled during page attachment'
  assert.deepEqual(await outcome, cold ? ['Browser protocol stalled', stage, budget] : [stage, undefined, budget])
  assert.deepEqual([written, child.killed], [['Target.createTarget', 'Target.attachToTarget', 'Browser.close'], 1])
})

test('an explicit protocol failure does not repeat a browser response or private arguments', async () => {
  const { link, output, end } = fake()
  const outcome = link.send('Runtime.evaluate', { expression: 'private' }).catch(error => error.message)
  output.write(JSON.stringify({ id: 1, error: { message: 'private' } }) + '\0')
  await end('process')
  await link.close()
  assert.equal(await outcome, 'Browser protocol failed')
})

test('losing the output pipe during startup also stops the process and accepts no more work', async () => {
  const { link, output, child, written, end } = fake()
  const first = link.send('Target.createTarget').catch(error => error.message)
  output.emit('error', new Error('private'))
  const second = link.send('Page.navigate').catch(error => error.message)
  await end('process')
  await link.close()
  assert.deepEqual([await first, await second, child.killed, written], ['the browser stopped with 0', 'the browser stopped with 0', 1, ['Target.createTarget']])
})

test('a clean pipe loss settles unanswered commands before the browser process exits', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1 })
  for (const loss of ['end', 'close'] as const) {
    const { link, written, output, child, end } = fake()
    const begin = Date.now()
    const outcome = link.send('Runtime.evaluate', { expression: 'private' })
      .then(() => 'opened', error => [error.message, Date.now() - begin])
    if (loss === 'end') output.end()
    else output.destroy()
    await new Promise(resolve => { setImmediate(resolve) })
    const second = link.send('Target.createTarget').catch(error => error.message)
    t.mock.timers.tick(patience)
    await end('process')
    await link.close()
    assert.deepEqual([await outcome, await second, written, child.killed],
      [['Browser transport closed', 0], 'Browser transport closed', ['Runtime.evaluate'], 1])
  }
})

test('a complete reply before EOF reaches its caller even with another command outstanding', async () => {
  const { link, output, end } = fake()
  const answered = link.send('Page.enable')
  const pending = link.send('Runtime.evaluate').catch(error => error.message)
  const response = JSON.stringify({ id: 1, result: { answered: true } }) + '\0'
  output.write(response.slice(0, 8))
  output.end(response.slice(8))
  await new Promise(resolve => { setImmediate(resolve) })
  await end('process')
  await link.close()
  assert.deepEqual([await answered, await pending], [{ answered: true }, 'Browser transport closed'])
})

test('a silent live pipe reports only a known stage without resetting the deadline', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1 })
  const { link, end } = fake()
  const cases = [
    ['Page.navigate', true, 'navigation'],
    ['Runtime.evaluate', true, 'page readiness'],
    ['Runtime.evaluate', false, 'page evaluation'],
    ['Page.captureScreenshot', false, 'screenshot'],
    ['Target.closeTarget', false, 'page close'],
    ['private', false, 'browser action'],
  ] as const
  const outcomes = cases.map(([method, loading]) => link.send(method, { private: true }, 'private',
    loading ? Date.now() + patience : undefined).catch(error => error.message))
  t.mock.timers.tick(patience)
  await end('process')
  await link.close()
  assert.deepEqual(await Promise.all(outcomes), cases.map(([, , stage]) => 'Browser protocol stalled during ' + stage))
})

test('a later command can answer while an earlier evaluation is still outstanding', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1 })
  const { link, output, end } = fake()
  const first = link.send('Runtime.evaluate', { expression: 'private' }).catch(error => error.message)
  const second = link.send('Fetch.failRequest', { requestId: 'private' })
  output.write(JSON.stringify({ id: 2, result: { answered: true } }) + '\0')
  assert.deepEqual(await second, { answered: true })
  t.mock.timers.tick(patience)
  await end('process')
  await link.close()
  assert.equal(await first, 'Browser protocol stalled during page evaluation (later command answered)')
})
