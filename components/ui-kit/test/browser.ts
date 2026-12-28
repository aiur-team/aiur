// One real browser for the tests of every component with a screen. It uses no network and no port, and it adds no dependency.
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import type { Readable, Writable } from 'node:stream'
import { setTimeout as sleep } from 'node:timers/promises'

type Message = { id?: number, sessionId?: string, method?: string, params?: Record<string, unknown>, result?: Record<string, unknown>, error?: { message: string } }
type Load = { deadline: number, failure?: string }
/** The made-up address of the test page. */
export const address = 'https://host.test/'
/** One page load or one action on a running browser. */
export const patience = 10_000
const startupBudget = 30_000
const types: Record<string, string> = { js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml' }
const stages = new Map([
  ['Target.createTarget', 'page creation'], ['Target.attachToTarget', 'page attachment'],
  ['Target.closeTarget', 'page close'], ['Page.navigate', 'navigation'],
  ['Input.dispatchKeyEvent', 'keyboard input'], ['Page.captureScreenshot', 'screenshot'],
  ['Fetch.fulfillRequest', 'fixture response'], ['Fetch.failRequest', 'request blocking'],
])

// Never put caller-supplied method names, arguments or session IDs in test output.
class Stall extends Error {
  constructor(method: string, loading: boolean, laterAnswer = false) {
    const stage = method === 'Runtime.evaluate' ? (loading ? 'page readiness' : 'page evaluation')
      : stages.get(method) ?? (loading ? 'page setup' : 'browser action')
    super('Browser protocol stalled during ' + stage + (laterAnswer ? ' (later command answered)' : ''))
  }
}
/**
 * A small client for the browser's own debugging pipe. It opens no port. Each command ends within a fixed time.
 * `files` holds everything that a page can load, by address. Every other request is refused and kept in `refused`.
 */
export function launch(program: string, home: string, files: Readonly<Record<string, string>>) {
  // The built-in New Tab page runs its own scripts outside the test page’s request filter.
  return connect(spawn(program, ['--headless', '--remote-debugging-pipe', '--user-data-dir=' + home, '--no-first-run', '--hide-scrollbars', '--disable-gpu',
    '--disable-background-networking', '--disable-component-update', '--disable-sync', '--no-default-browser-check', 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], env: { HOME: home, PATH: process.env.PATH } }), files)
}
/** Talk to a started browser. Keep the first confirmed reason when the browser or its transport ends. */
export function connect(child: ChildProcess, files: Readonly<Record<string, string>>) {
  const refused: string[] = []
  const loads = new Map<string, Load>()
  const input = child.stdio[3] as Writable, output = child.stdio[4] as Readable, waiting = new Map<number, { resolve(value: Record<string, unknown>): void, reject(error: Error): void }>()
  let last = 0, answered = 0, rest = '', gone: string | undefined, broken = false, closing: Promise<void> | undefined
  function stopped(reason: string) {
    gone ??= reason
    for (const { reject } of waiting.values()) reject(new Error(gone))
    waiting.clear()
  }
  const closed = new Promise<void>(resolve => {
    child.once('error', () => { stopped('Browser startup failed'); resolve() })
    child.once('close', (code, signal) => { stopped('the browser stopped with ' + (signal ?? code)); resolve() })
  })
  const kill = () => { child.kill('SIGKILL') }
  // Without its pipe the browser is of no use. Its end then says why, and until then nothing is written.
  function lostPipe() { if (!broken) { broken = true; kill() } }
  input.on('error', lostPipe)
  output.on('error', lostPipe)
  // A clean EOF can precede process exit. No more replies can arrive on this pipe.
  function disconnected() {
    if (gone || broken) return
    stopped('Browser transport closed')
    lostPipe()
  }
  output.once('end', disconnected)
  output.once('close', disconnected)
  process.once('exit', kill)
  function send(method: string, params: object = {}, sessionId?: string, deadline = sessionId ? loads.get(sessionId)?.deadline : undefined) {
    if (gone) return Promise.reject(new Error(gone))
    if (broken) return closed.then(() => { throw new Error(gone) })
    const remaining = deadline === undefined ? patience : Math.min(startupBudget, deadline - Date.now())
    if (remaining <= 0) return Promise.reject(new Stall(method, deadline !== undefined))
    const id = ++last, reply = Promise.withResolvers<Record<string, unknown>>()
    const timer = setTimeout(() => {
      waiting.delete(id)
      reply.reject(new Stall(method, deadline !== undefined, answered > id))
    }, remaining)
    waiting.set(id, reply)
    input.write(JSON.stringify({ id, method, params, sessionId }) + '\0')
    return reply.promise.finally(() => clearTimeout(timer))
  }
  output.setEncoding('utf8').on('data', (text: string) => {
    const parts = (rest + text).split('\0')
    rest = parts.pop()!
    for (const part of parts) {
      let message: Message
      try {
        message = JSON.parse(part)
        if (!message || typeof message !== 'object') throw new Error()
      } catch { stopped('Browser protocol failed'); lostPipe(); return }
      const { id, sessionId, method, params, result, error } = message
      const load = sessionId ? loads.get(sessionId) : undefined
      if (load && method === 'Runtime.exceptionThrown') load.failure ??= 'Browser fixture failed'
      if (method === 'Fetch.requestPaused') {
        const requestId = params?.requestId, url = (params?.request as { url?: string })?.url
        if (typeof requestId !== 'string' || typeof url !== 'string') { stopped('Browser protocol failed'); lostPipe(); return }
        const found = files[url]
        if (found === undefined) {
          refused.push(url)
          if (load) load.failure ??= 'Browser fixture missing'
        }
        const answer = found !== undefined ? send('Fetch.fulfillRequest', { requestId, responseCode: 200, body: Buffer.from(found).toString('base64'),
          responseHeaders: [{ name: 'content-type', value: (types[url.split('.').at(-1)!] ?? 'text/html') + '; charset=utf-8' }] }, sessionId)
          : send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' }, sessionId)
        answer.catch(() => { if (load) load.failure ??= 'Browser protocol failed' })
      }
      if (id === undefined || !waiting.has(id)) continue
      answered = Math.max(answered, id)
      if (error || !result) waiting.get(id)?.reject(new Error('Browser protocol failed'))
      else waiting.get(id)?.resolve(result)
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
  return { send, refused, loads, close: () => closing ??= end() }
}

const names = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']
/** The browser of this computer. A missing one is a failure, because a skipped test would look like a checked page. */
export function findBrowser() {
  const found = process.env.AIUR_BROWSER ?? (process.env.PATH ?? '').split(delimiter).flatMap(dir => names.map(name => join(dir, name))).find(path => existsSync(path))
  if (!found) throw new Error('Browser startup failed')
  return found
}
/** Start the browser with its own empty home, and open one page first. A browser that cannot show it fails here once, and not again in every test. */
export async function startBrowser(files: Readonly<Record<string, string>>) {
  const program = findBrowser(), started = Date.now()
  let home: string, browser: Browser
  try { home = mkdtempSync(join(tmpdir(), 'aiur-browser-')) } catch { throw new Error('Browser startup failed') }
  function clear() {
    try { rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) }
    catch { throw new Error('Browser transport closed') }
  }
  try { browser = launch(program, join(home, 'profile'), files) } catch { clear(); throw new Error('Browser startup failed') }
  async function close() {
    try { await browser.close() } finally { clear() }
  }
  try { await firstPage(browser, started) } catch (error) {
    await close()
    if (error instanceof Error && error.message.startsWith('Browser ')) throw error
    throw new Error('Browser transport closed')
  }
  return { ...browser, home, close }
}

/** A single deadline covers process startup, the first fixture and its disposal. */
export async function firstPage(browser: Browser, started: number) {
  const end = started + startupBudget
  try {
    const page = await openPage(browser, 390, false, address, end)
    await page.close(end)
  } catch (error) {
    // Shared before hooks forward only this allowlisted category. Keep the stage for direct callers.
    if (error instanceof Stall) throw new Error('Browser protocol stalled', { cause: error })
    throw error
  }
}

const codes: Record<string, number> = { Tab: 9, Enter: 13, Escape: 27 }
export type Browser = ReturnType<typeof launch>
/** Open the test page, or fail with the reason. The page is ready when it has a global `kit`. */
export async function openPage(browser: Browser, width: number, reduced = false, url = address, end = Date.now() + patience) {
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' }, undefined, end)
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true }, undefined, end)
  if (typeof sessionId !== 'string') throw new Error('Browser protocol failed')
  const load: Load = { deadline: end }
  const send = (method: string, params?: object) => browser.send(method, params, sessionId)
  async function run<A extends unknown[], R>(step: (...args: A) => R, ...args: A) {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression: `(${step})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true }) as
      { result: { value: Awaited<R> }, exceptionDetails?: unknown }
    if (exceptionDetails) throw new Error('Browser fixture failed')
    return result.value
  }
  const resize = (width: number) => send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: false })
  browser.loads.set(sessionId, load)
  try {
    await resize(width)
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: reduced ? 'reduce' : 'no-preference' }, { name: 'prefers-color-scheme', value: 'light' }] })
    await send('Emulation.setFocusEmulationEnabled', { enabled: true })
    await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] })
    await send('Runtime.enable')
    const { errorText } = await send('Page.navigate', { url })
    if (errorText) throw new Error(load.failure ?? 'Browser fixture failed')
    while (true) {
      const status = await run(() => location.protocol === 'chrome-error:' ? 'failed' :
        document.readyState === 'complete' && 'kit' in globalThis ? 'ready' : 'loading')
      if (load.failure) throw new Error(load.failure)
      if (status === 'failed') throw new Error('Browser fixture failed')
      if (status === 'ready') break
      await sleep(Math.min(10, end - Date.now()))
      if (Date.now() >= end) throw new Error('Browser fixture timed out')
    }
  } catch (error) {
    void browser.send('Target.closeTarget', { targetId }).catch(() => {})
    throw error
  } finally { browser.loads.delete(sessionId) }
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
    close: (deadline?: number) => browser.send('Target.closeTarget', { targetId }, undefined, deadline),
  }
}
