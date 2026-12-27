// One real browser for the tests of every component with a screen. It uses no network and no port, and it adds no dependency.
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import type { Readable, Writable } from 'node:stream'
import { setTimeout as sleep } from 'node:timers/promises'

type Message = { id?: number, sessionId?: string, method?: string, params?: Record<string, unknown>, result?: Record<string, unknown>, error?: { message: string } }
/** The made-up address of the test page. */
export const address = 'https://host.test/'
/** Every wait ends after this many milliseconds. */
export const patience = 10_000
const types: Record<string, string> = { js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml' }
/**
 * A small client for the browser's own debugging pipe. It opens no port. Each command ends within a fixed time.
 * `files` holds everything that a page can load, by address. Every other request is refused and kept in `refused`.
 */
export function launch(program: string, home: string, files: Readonly<Record<string, string>>) {
  return connect(spawn(program, ['--headless', '--remote-debugging-pipe', '--user-data-dir=' + home, '--no-first-run', '--hide-scrollbars', '--disable-gpu',
    '--disable-background-networking', '--disable-component-update', '--disable-sync', '--no-default-browser-check'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], env: { HOME: home, PATH: process.env.PATH } }), files)
}
/** Talk to a started browser. Its end has one reason: the end of the process, or this test that closed it. A closed pipe comes before or after that and is no reason of its own. */
export function connect(child: ChildProcess, files: Readonly<Record<string, string>>) {
  const refused: string[] = []
  const input = child.stdio[3] as Writable, output = child.stdio[4] as Readable, waiting = new Map<number, { resolve(value: Record<string, unknown>): void, reject(error: Error): void }>()
  let last = 0, rest = '', gone: string | undefined, broken = false, closing: Promise<void> | undefined
  function stopped(reason: string) {
    gone ??= reason
    for (const { reject } of waiting.values()) reject(new Error(gone))
    waiting.clear()
  }
  const closed = new Promise<void>(resolve => {
    child.once('error', error => { stopped('the browser did not start: ' + error.message); resolve() })
    child.once('close', (code, signal) => { stopped('the browser stopped with ' + (signal ?? code)); resolve() })
  })
  const kill = () => { child.kill('SIGKILL') }
  // Without its pipe the browser is of no use. Its end then says why, and until then nothing is written.
  input.on('error', () => { broken = true; kill() })
  process.once('exit', kill)
  function send(method: string, params: object = {}, sessionId?: string) {
    if (gone) return Promise.reject(new Error(gone))
    if (broken) return closed.then(() => { throw new Error(gone) })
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
        const found = files[url]
        if (found === undefined) refused.push(url)
        const answer = found !== undefined ? send('Fetch.fulfillRequest', { requestId, responseCode: 200, body: Buffer.from(found).toString('base64'),
          responseHeaders: [{ name: 'content-type', value: (types[url.split('.').at(-1)!] ?? 'text/html') + '; charset=utf-8' }] }, sessionId)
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
  async function end() {
    // The timer comes first, so a browser that does not answer is stopped, too.
    const timer = setTimeout(kill, 3000), asked = send('Browser.close').catch(() => {})
    gone ??= 'the browser stopped because the test closed it'
    await asked
    await closed
    clearTimeout(timer)
    process.off('exit', kill)
  }
  /** Ends the browser. From this call on nothing else is sent. */
  return { send, refused, close: () => closing ??= end() }
}

const names = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']
/** The browser of this computer. A missing one is a failure, because a skipped test would look like a checked page. */
export function findBrowser() {
  const found = process.env.AIUR_BROWSER ?? (process.env.PATH ?? '').split(delimiter).flatMap(dir => names.map(name => join(dir, name))).find(path => existsSync(path))
  if (!found) throw new Error('This check needs Chrome or Chromium on the PATH, or its path in AIUR_BROWSER')
  return found
}
/** Start the browser with its own empty home, and open one page first. A browser that cannot show it fails here once, and not again in every test. */
export async function startBrowser(files: Readonly<Record<string, string>>) {
  const program = findBrowser(), home = mkdtempSync(join(tmpdir(), 'aiur-browser-')), browser = launch(program, join(home, 'profile'), files)
  async function close() {
    await browser.close()
    rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
  try { await (await openPage(browser, 390)).close() } catch (error) { await close(); throw error }
  return { ...browser, home, close }
}

const codes: Record<string, number> = { Tab: 9, Enter: 13, Escape: 27 }
export type Browser = ReturnType<typeof launch>
/** Open the test page, or fail with the reason. The page is ready when it has a global `kit`. */
export async function openPage(browser: Browser, width: number, reduced = false, url = address) {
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
  // A page behind another one loads no lazy picture and draws no frame. Every open page works as if it was in front.
  await send('Emulation.setFocusEmulationEnabled', { enabled: true })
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
      const event = { key, code: key, windowsVirtualKeyCode: codes[key], ...(key === 'Enter' && { text: '\r' }), ...(key.length === 1 && { text: key }) }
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
