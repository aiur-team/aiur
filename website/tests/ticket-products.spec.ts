import { expect, test } from '@playwright/test'

// A visitor can close and reopen before even one frame of the railway runs.
// The same physical arrival must not keep offering the same story.
test('rapid ticket opens offer ten distinct prompts before returning to Space combat', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/')
  const start = page.locator('#followTicket')
  await expect(start).toBeVisible()
  const prompts = await start.evaluate((button: HTMLButtonElement) => {
    const close = document.querySelector<HTMLButtonElement>('#exitTour')!
    const prompt = document.querySelector('#promptText')!
    return Array.from({ length: 11 }, () => {
      button.click()
      const text = prompt.textContent
      close.click()
      return text
    })
  })
  expect(prompts[0]).toMatch(/space combat/i)
  expect(new Set(prompts.slice(0, 10)).size).toBe(10)
  expect(prompts[10]).toBe(prompts[0])
})

// The transit model follows Skyport. Greenhouse still rides the idle line.
const products = [
  [0, /space combat/i], [10, /transit/i], [2, /perps|perpetual/i], [1, /blocks?/i],
  [3, /wind/i], [4, /rover/i], [5, /lunar|moon/i], [6, /submarine/i],
  [7, /synth/i], [8, /lighthouse/i]
] as const

test('each guided load builds the matching 3D product and rewinds to its own input', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  const start = page.locator('#followTicket')
  await expect(start).toBeVisible()
  const tours = await start.evaluate((button: HTMLButtonElement) => {
    const close = document.querySelector<HTMLButtonElement>('#exitTour')!
    const yard = document.querySelector('#factory')!
    return Array.from({ length: 10 }, () => {
      button.click()
      const prompt = document.querySelector('#promptText')!.textContent!
      const type = document.querySelector('#promptType')!.textContent!
      const load = yard.querySelector('[data-follow-ticket]')!
      const model = load.getAttribute('data-model')
      const parts = [...document.querySelectorAll('#routeStops [data-part]')].map(el=>el.getAttribute('data-part'))
      const intake = [...document.querySelectorAll('#routeStops li:first-child [data-part]')].map(el=>el.getAttribute('data-part'))
      const stops = document.querySelectorAll<HTMLButtonElement>('#routeStops button')
      const snapshot = () => {
        if (yard.querySelector('[data-follow-ticket]') !== load) return 'load replaced'
        const href = load.querySelector('use')!.getAttribute('href')!
        return yard.querySelector(href) ? href : 'missing art ' + href
      }
      const frames = [snapshot()]
      for (const i of [1, 2, 3, 4, 5, 4, 3, 2, 1, 0]) {
        stops[i].click()
        frames.push(snapshot())
      }
      close.click()
      return { prompt, type, model, frames, parts, intake }
    })
  })
  for (const [i, { prompt, type, model, frames, parts, intake }] of tours.entries()) {
    expect(new Set(parts).size).toBe(parts.length)
    expect(parts, prompt).not.toContain('phone-app')
    expect(parts, prompt).not.toContain('watch-app')
    expect(intake.includes('speech-transcription'), prompt).toBe(type === 'Audio prompt')
    if (type !== 'Audio prompt') expect(intake).not.toContain('voice-conversation')
    const [id, theme] = products[i]
    expect(prompt).toMatch(theme)
    const input = ['Text prompt', 'Audio prompt', 'Image prompt'].indexOf(type)
    expect(input).toBeGreaterThanOrEqual(0)
    const cargo = '#yd-cargo-' + input
    const stages = [1, 2, 3, 4, 4, 4, 3, 2, 1].map(n => `#model-${id}-${n}`)
    expect(frames, prompt).toEqual([cargo, ...stages, cargo])
    expect(model).toBe(String(id))
  }
})
