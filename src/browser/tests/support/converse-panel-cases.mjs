// Keep state and lifecycle scenarios together so they exercise the same production panel fixture.
import { test, expect } from '@playwright/test'

async function open(page, { deferredMic = false, deferredJoin = false, denied = false, drawer = false } = {}) {
  await page.addInitScript(({ deferredMic, deferredJoin, denied }) => {
    window.__micRequests = 0
    window.__trackStops = 0
    window.__voiceChannels = []
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: {
      enumerateDevices: async () => [],
      getUserMedia: async () => {
        window.__micRequests++
        if (denied) throw new DOMException('denied', 'NotAllowedError')
        const stream = { getTracks: () => [{ stop() { window.__trackStops++ } }] }
        if (deferredMic) return new Promise(resolve => { window.__grantMic = () => resolve(stream) })
        return stream
      }
    } })
    window.AudioContext = class {
      constructor() { this.destination = {}; this.audioWorklet = { addModule: async () => {} } }
      createMediaStreamSource() { return { connect: node => node, disconnect() {} } }
      createGain() { return { gain: { value: 1 }, connect: node => node, disconnect() {} } }
      async resume() {}
      close() {}
    }
    window.AudioWorkletNode = class {
      constructor() { this.port = {}; window.__worklet = this }
      connect(node) { return node }
      disconnect() {}
    }
    window.AiurVoiceSocket = class {
      connect() {}
      disconnect() {}
      channel(topic, payload) {
        const channel = { topic, payload, handlers: {}, pushes: [], closed: false,
          on(name, callback) { this.handlers[name] = callback },
          onError(callback) { this.error = callback },
          onClose(callback) { this.close = callback },
          join() {
            const receivers = {}
            const result = { receive(name, callback) { receivers[name] = callback; return result } }
            this.admit = () => receivers.ok({ conversation_id: 'test-session' })
            if (!deferredJoin) queueMicrotask(() => this.admit())
            return result
          },
          push(event, frame) {
            this.pushes.push({ event, frame })
            const reply = { receive(name, callback) { if (name === 'ok' && event === 'request_briefing') callback({ text: 'Refresh requested.' }); return reply } }
            return reply
          },
          leave() { this.closed = true }
        }
        window.__voiceChannels.push(channel)
        return channel
      }
    }
  }, { deferredMic, deferredJoin, denied })
  await page.goto('/auth/writable')
  await page.goto(`/converse-panel-fixture${drawer ? '?drawer=1' : ''}`)
  await expect(page.locator('[data-phx-main].phx-connected')).toHaveCount(1)
  await page.getByRole('button', { name: 'Choose voice input' }).click()
  await page.getByRole('menuitem', { name: 'Converse', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Converse · Ticket 1110' })).toBeVisible()
}

async function start(page) {
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  await expect.poll(() => page.evaluate(() => window.__voiceChannels.length)).toBe(1)
}

async function frame(page, name, frame) {
  await page.evaluate(({ name, frame }) => window.__voiceChannels.at(-1).handlers[name](frame), { name, frame })
}

test('opening stays microphone free; Start joins the panel target and sends real capture samples', async ({ page }) => {
  await open(page)
  expect(await page.evaluate(() => window.__micRequests)).toBe(0)
  await page.getByRole('button', { name: 'Server patch' }).click()
  expect(await page.evaluate(() => window.__micRequests)).toBe(0)
  await start(page)
  expect(await page.evaluate(() => window.__voiceChannels[0].topic)).toBe('voice:converse')
  expect(await page.evaluate(() => window.__voiceChannels[0].payload)).toMatchObject({
    mode: 'converse', surface: 'conversation_panel', target: { kind: 'worker', ticket: '1110' }
  })
  await page.evaluate(() => window.__worklet.port.onmessage({ data: { samples: new Float32Array([0.5]), sampleRate: 16000 } }))
  expect(await page.evaluate(() => window.__voiceChannels[0].pushes)).toEqual([{ event: 'audio', frame: { data: '/z8=' } }])
  // No server state has arrived: capture activity must not claim Listening.
  await expect(page.locator('[data-converse-status]')).toContainText('Press Start')
})

test('server states, unknown fallback, context gaps and transcript survive patches and typed endings', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page)
  await start(page)
  await page.clock.install()
  for (const [state, text] of Object.entries({ connecting: 'Connecting', listening: 'Listening', thinking: 'preparing a reply', speaking: 'can interrupt', interrupted: 'because you spoke', consulting: 'keep talking', reconnecting: 'Reconnecting', error: 'encountered an error', future_state: 'state unknown' })) {
    await frame(page, 'state', { state })
    await expect(page.locator('[data-converse-status]')).toContainText(text)
    if (state === 'consulting') {
      await page.clock.runFor(2000)
      await expect(page.locator('[data-converse-consult-age]')).toHaveText('Waiting for the agent: 2 s')
    }
  }
  await frame(page, 'transcript', { kind: 'partial', text: 'hel' })
  await expect(page.locator('[data-converse-partial]')).toHaveText('You: hel')
  await frame(page, 'transcript', { kind: 'final', text: 'hello <script>bad()</script>' })
  await frame(page, 'assistant_text', { turn_id: 'one', text: 'Hello', final: false })
  await frame(page, 'assistant_text', { turn_id: 'one', text: 'Hello there.', final: true })
  await frame(page, 'context_gap', { source: 'commands', message: 'Command data unavailable' })
  await frame(page, 'context_gap', { source: 'live', message: 'Live updates unavailable' })
  await frame(page, 'context_gap', { source: 'commands', message: 'Command data unavailable' })
  await frame(page, 'session_info', { option_id: 'fake', label: 'Fake voice', interruption_supported: true, minutes_left_today: 12, fork_mode: 'replay' })
  await page.getByRole('button', { name: 'Server patch' }).click()
  await expect(page.locator('[data-converse-turns] li .aiur-chat__author')).toHaveText(['You', 'Assistant'])
  await expect(page.locator('[data-converse-turns] li .aiur-chat__text')).toHaveText(['hello <script>bad()</script>', 'Hello there.'])
  expect(await page.locator('[data-converse-turns] li').evaluateAll(turns => turns.map(turn => turn.dataset.role))).toEqual(['operator', 'assistant'])
  await expect(page.locator('[data-converse-gaps]')).toHaveText('Command data unavailable · Live updates unavailable')
  await expect(page.locator('[data-converse-info]')).toHaveText('Provider: Fake voice · 12 min left today · Agent answers use a saved summary')
  await page.getByRole('button', { name: 'Refresh briefing' }).click()
  await expect(page.locator('[data-converse-notice]')).toHaveText('Refresh requested.')
  expect(await page.evaluate(() => window.__voiceChannels.at(-1).pushes.filter(push => push.event === 'request_briefing'))).toEqual([{ event: 'request_briefing', frame: { mode: 'refresh' } }])
  await frame(page, 'ended', { reason: 'cost_cap' })
  await frame(page, 'state', { state: 'ended' })
  await expect(page.locator('[data-converse-notice]')).toHaveText('The daily conversation cap has been reached.')
  await expect(page.getByRole('button', { name: 'Retry', exact: true })).toBeHidden()
  await expect(page.getByRole('button', { name: 'Refresh briefing' })).toBeDisabled()
  await expect(page.getByRole('link', { name: 'Review transcript' })).toBeVisible()
  await expect(page.locator('[data-converse-turns] li')).toHaveCount(2)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await page.screenshot({ path: test.info().outputPath('converse-phone-ended.png'), fullPage: true })
})

test('every server error row controls copy and Retry; unknown reasons stay unknown', async ({ page }) => {
  await open(page)
  await start(page)
  const rows = await page.locator('[data-converse-copy]').evaluate(el => JSON.parse(el.dataset.converseCopy).reasons)
  for (const [code, row] of Object.entries(rows)) {
    await frame(page, 'error', { code })
    await expect(page.locator('[data-converse-notice]')).toHaveAttribute('data-copy-key', row.copy_key)
    await expect(page.locator('[data-converse-notice]')).toHaveText(row.text)
    const retry = page.locator('[data-converse-retry]')
    if (['now', 'later'].includes(row.retry)) await expect(retry).toBeVisible()
    else await expect(retry).toBeHidden()
  }
  await frame(page, 'error', { code: 'unexpected' })
  await expect(page.locator('[data-converse-notice]')).toHaveAttribute('data-copy-key', 'voice.error.unknown')
})

test('target switch ends one session, releases capture, and leaves the next target idle', async ({ page }) => {
  await open(page)
  await start(page)
  await page.getByRole('button', { name: 'Switch target' }).click()
  await expect(page.getByRole('heading', { name: 'Converse · Ticket 2220' })).toBeVisible()
  await expect.poll(() => page.evaluate(() => window.__trackStops)).toBe(1)
  expect(await page.evaluate(() => window.__voiceChannels[0].pushes)).toEqual([{ event: 'end', frame: {} }])
  expect(await page.evaluate(() => window.__voiceChannels[0].closed)).toBe(true)
  expect(await page.evaluate(() => window.__micRequests)).toBe(1)
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  await expect.poll(() => page.evaluate(() => window.__voiceChannels.length)).toBe(2)
  expect(await page.evaluate(() => window.__voiceChannels[1].payload.target.ticket)).toBe('2220')
})

test('closing during microphone permission cleans up the late stream', async ({ page }) => {
  await open(page, { deferredMic: true })
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  await page.getByRole('button', { name: 'Close Converse' }).click()
  await page.evaluate(() => window.__grantMic())
  await expect.poll(() => page.evaluate(() => window.__trackStops)).toBe(1)
  expect(await page.evaluate(() => window.__voiceChannels.length)).toBe(0)
})

test('closing while joining ends the late admitted session exactly once', async ({ page }) => {
  await open(page, { deferredJoin: true })
  await start(page)
  await page.getByRole('button', { name: 'Close Converse' }).click()
  await page.evaluate(() => window.__voiceChannels[0].admit())
  await expect.poll(() => page.evaluate(() => window.__voiceChannels[0].closed)).toBe(true)
  expect(await page.evaluate(() => window.__voiceChannels[0].pushes)).toEqual([{ event: 'end', frame: {} }])
})


test('microphone denial is specific and leaves typing available', async ({ page }) => {
  await open(page, { denied: true })
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  await expect(page.locator('[data-converse-notice]')).toContainText('Microphone permission was denied')
  await expect(page.getByRole('textbox', { name: 'Message' })).toBeEnabled()
  expect(await page.evaluate(() => window.__voiceChannels.length)).toBe(0)
})

test('End and hidden pages stop capture without inventing a server state', async ({ page }) => {
  await open(page)
  await start(page)
  await frame(page, 'state', { state: 'listening' })
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  expect(await page.evaluate(() => window.__trackStops)).toBe(1)
  expect(await page.evaluate(() => window.__voiceChannels[0].pushes)).toEqual([])
  await expect(page.locator('[data-converse-status]')).toContainText('Listening')
  await expect(page.locator('[data-converse-notice]')).toContainText('Microphone paused')
  await page.evaluate(() => Object.defineProperty(document, 'hidden', { configurable: true, value: false }))
  await page.getByRole('button', { name: 'Resume microphone' }).click()
  await expect.poll(() => page.evaluate(() => window.__micRequests)).toBe(2)
  await page.getByRole('button', { name: 'End', exact: true }).click()
  expect(await page.evaluate(() => window.__voiceChannels[0].pushes)).toEqual([{ event: 'end', frame: {} }])
  await frame(page, 'ended', { reason: 'user_end' })
  await frame(page, 'state', { state: 'ended' })
  await expect(page.getByRole('button', { name: 'Start', exact: true })).toBeEnabled()
})

test('Converse remains usable inside the real worker modal drawer on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page, { drawer: true })
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: 'Converse · Ticket 1110' })).toBeVisible()
  await dialog.getByRole('button', { name: 'Start', exact: true }).click()
  await expect.poll(() => page.evaluate(() => window.__voiceChannels.length)).toBe(1)
  await dialog.getByRole('button', { name: 'Close Converse' }).click()
  await expect(dialog.getByRole('button', { name: 'Choose voice input' })).toBeFocused()
  expect(await page.evaluate(() => window.__voiceChannels[0].pushes)).toEqual([{ event: 'end', frame: {} }])
})
