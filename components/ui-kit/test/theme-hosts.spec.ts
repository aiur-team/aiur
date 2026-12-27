// Two hosts on one page in a real browser, without a network. The hosts are plain HTML fixtures, not the Dashboard or an editor. Keys and media settings come from the browser.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import type { Readable, Writable } from 'node:stream'
import test, { after, before } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import type { confirmChoice } from '../dialog.ts'
import type { scopeControls } from '../scope.ts'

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
const html = `<!doctype html><html lang="en" data-theme="light"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Two hosts</title>
<style>${css}</style><style>
  body { margin: 0; background: #fff; color: #111; font: 16px/1.5 sans-serif }
  main { display: grid; grid-template-columns: 188px 1fr 1fr } nav { height: 100vh; background: #ddd; transition: opacity 1s } section { padding: 12px }
  button { transition: border-color 1s }
  @media (max-width: 960px) { main { display: block } nav { height: auto } }
</style><body><main><nav id="rail"><button>Home</button></nav>${panel('dashboard')}${panel('editor')}</main>
<script>${entry('scope')};${entry('dialog')};globalThis.kit = { scopeControls, confirmChoice, scopes: new Map(), answers: [] }; localStorage.setItem('theme', 'light')</script>`

type Message = { id?: number, sessionId?: string, method?: string, params?: Record<string, unknown>, result?: Record<string, unknown>, error?: { message: string } }
// The page has its own made-up address. The browser gets it from this test, and every other request is refused.
const address = 'https://host.test/', patience = 10_000
/** A small client for the browser's own debugging pipe. It opens no port. Each command ends within a fixed time. */
function launch(program: string, home: string) {
  const child = spawn(program, ['--headless', '--remote-debugging-pipe', '--user-data-dir=' + home, '--no-first-run', '--hide-scrollbars', '--disable-gpu',
    '--disable-background-networking', '--disable-component-update', '--disable-sync', '--no-default-browser-check'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], env: { HOME: home, PATH: process.env.PATH } })
  const input = child.stdio[3] as Writable, output = child.stdio[4] as Readable, waiting = new Map<number, { resolve(value: Record<string, unknown>): void, reject(error: Error): void }>()
  let last = 0, rest = '', gone: string | undefined
  function stopped(reason: string) {
    gone ??= reason
    for (const { reject } of waiting.values()) reject(new Error(gone))
    waiting.clear()
  }
  const closed = new Promise<void>(resolve => {
    child.once('error', error => { stopped('the browser did not start: ' + error.message); resolve() })
    child.once('close', (code, signal) => { stopped('the browser stopped with ' + (signal ?? code)); resolve() })
  })
  input.on('error', () => stopped('the browser closed its pipe'))
  const kill = () => { child.kill('SIGKILL') }
  process.once('exit', kill)
  function send(method: string, params: object = {}, sessionId?: string) {
    if (gone) return Promise.reject(new Error(gone))
    const id = ++last, reply = Promise.withResolvers<Record<string, unknown>>()
    const timer = setTimeout(() => { waiting.delete(id); reply.reject(new Error(method + ' had no answer in ' + patience / 1000 + ' seconds')) }, patience)
    waiting.set(id, reply)
    input.write(JSON.stringify({ id, method, params, sessionId }) + '\0')
    return reply.promise.finally(() => clearTimeout(timer))
  }
  output.setEncoding('utf8').on('data', (text: string) => {
    const parts = (rest + text).split('\0')
    rest = parts.pop()!
    for (const { id, sessionId, method, params, result, error } of parts.map(part => JSON.parse(part) as Message)) {
      if (method === 'Fetch.requestPaused') {
        const { requestId, request: { url } } = params as { requestId: string, request: { url: string } }
        const answer = url === address ? send('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'content-type', value: 'text/html; charset=utf-8' }], body: Buffer.from(html).toString('base64') }, sessionId)
          : send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' }, sessionId)
        // The page can be gone before the answer. A page that never loads is reported by openPage.
        answer.catch(() => {})
      }
      if (id === undefined) continue
      if (error) waiting.get(id)?.reject(new Error(error.message))
      else waiting.get(id)?.resolve(result!)
      waiting.delete(id)
    }
  })
  return { send, async close() {
    // The timer comes first, so a browser that does not answer is stopped, too.
    const timer = setTimeout(kill, 3000)
    await send('Browser.close').catch(() => {})
    await closed
    clearTimeout(timer)
    process.off('exit', kill)
  } }
}

const names = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']
const program = process.env.AIUR_BROWSER ?? (process.env.PATH ?? '').split(delimiter).flatMap(dir => names.map(name => join(dir, name))).find(path => existsSync(path))
let browser: ReturnType<typeof launch>, home: string
before(async () => {
  // A missing browser is a failure. A skipped test would look like a checked layout.
  assert.ok(program, 'This check needs Chrome or Chromium on the PATH, or its path in AIUR_BROWSER')
  home = mkdtempSync(join(tmpdir(), 'theme-hosts-'))
  browser = launch(program, join(home, 'profile'))
  // One page first. A browser that cannot show it fails here once, and not again in every test.
  await (await openPage(390)).close()
})
after(async () => {
  await browser?.close()
  if (home) rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
})

const codes: Record<string, number> = { Tab: 9, Enter: 13, Escape: 27 }
async function openPage(width: number, reduced = false, url = address) {
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' })
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true })
  const send = (method: string, params?: object) => browser.send(method, params, String(sessionId))
  async function run<A extends unknown[], R>(step: (...args: A) => R, ...args: A) {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression: `(${step})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true }) as
      { result: { value: Awaited<R> }, exceptionDetails?: { exception?: { description?: string } } }
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? 'the page failed')
    return result.value
  }
  const resize = (width: number) => send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: false })
  await resize(width)
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: reduced ? 'reduce' : 'no-preference' }, { name: 'prefers-color-scheme', value: 'light' }] })
  await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] })
  const { errorText } = await send('Page.navigate', { url })
  if (errorText) throw new Error('The browser refused the test page: ' + errorText)
  // A managed browser can show its own error page, which is complete and has no kit.
  for (const end = Date.now() + patience; !await run(() => document.readyState === 'complete' && 'kit' in globalThis); await sleep(10))
    if (Date.now() > end || await run(() => location.protocol === 'chrome-error:')) throw new Error('The test page did not load. The browser shows ' + await run(() => location.href + ' ' + document.title))
  return {
    run, resize,
    /** A real key press. The browser decides where it goes. */
    async press(key: string) {
      const event = { key, code: key, windowsVirtualKeyCode: codes[key], ...(key === 'Enter' && { text: '\r' }) }
      await send('Input.dispatchKeyEvent', { type: 'keyDown', ...event })
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...event })
    },
    async picture() {
      await run(() => { (document.activeElement as HTMLElement | null)?.blur(); return Promise.all(document.getAnimations().map(one => one.finished)).then(() => null) })
      return String((await send('Page.captureScreenshot', { format: 'png' })).data)
    },
    close: () => browser.send('Target.closeTarget', { targetId }),
  }
}
type Page = Awaited<ReturnType<typeof openPage>>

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

test('the page cannot reach anything else, and a refused page or a stopped browser is an error at once', async () => {
  const page = await openPage(390)
  assert.equal(await page.run(() => fetch('https://other.test/').then(() => 'reached', () => 'refused')), 'refused')
  await page.close()
  const start = Date.now()
  await assert.rejects(openPage(390, false, 'https://denied.test/'), /refused the test page: net::ERR_BLOCKED_BY_CLIENT/)
  await assert.rejects(openPage(390, false, 'chrome://network-error/-20'), /refused the test page|did not load/)
  assert.ok(Date.now() - start < patience)
  const stopped = launch(program!, join(home, 'stopped'))
  await stopped.close()
  await assert.rejects(stopped.send('Browser.getVersion'), /the browser stopped/)
  const missing = launch(join(home, 'no-browser'), join(home, 'missing'))
  await assert.rejects(missing.send('Browser.getVersion'), /did not start/)
  await missing.close()
})
