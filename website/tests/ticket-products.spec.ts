import { expect, test } from '@playwright/test'
import { groups, tools } from './support/groups'

test('Follow a ticket combines tool weights and announces the same names as the directory', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await page.locator('#followTicket').click()
  await expect(page.locator('#promptType')).toHaveText('Text prompt')
  const steps = page.locator('#routeStops li')
  for (const [i, weights] of [
    [2, 5, 3], [5, 5], [5, 6], [2, 5, 3], [3, 6, 2], [3, 2, 4]
  ].entries()) {
    const row = steps.nth(i)
    const button = row.locator('button')
    await button.click()
    const links = await row.locator('a').evaluateAll(nodes => nodes.map(node => ({
      id: node.dataset.part, label: node.querySelector('.partLabel')!.textContent,
      accessible: node.getAttribute('aria-label'), href: node.getAttribute('href'), weight: Number(node.style.flexGrow)
    })))
    expect(links.map(link => link.weight)).toEqual(weights)
    for (const link of links) {
      const group = groups.find(g => g.members[0] === link.id)!
      expect(link.label).toBe(group.name)
      expect(link.accessible).toBe(group.name)
      expect(link.href).toBe('#component/' + group.members[0])
    }
    const status = `Space combat. ${await button.textContent()}. ${links.map(link => link.label).join(', ')}.`
    await expect(page.locator('#factory')).toHaveAccessibleName(status)
    await expect(page.locator('#ticketUpdate')).toHaveText(status)
  }
})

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
    expect(intake.includes('voice-conversation'), prompt).toBe(type === 'Audio prompt')
    if (type === 'Image prompt') expect(parts).toContain('artifact-bridge')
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

test('either gateway and a guided segment open the matching card without leaving the homepage', async ({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.goto('/')
  const buildings=page.locator('#factory [data-chamber]')
  await expect(buildings).toHaveCount(12)
  for(let i=0;i<12;i++){
    const building=buildings.nth(i)
    const id=(await building.locator('use[href^="#yd-icon-"]').getAttribute('href'))!.slice('#yd-icon-'.length)
    await building.locator('use[href^="#yd-icon-"]').click()
    await expect(page).toHaveURL('/#component/'+tools[id].lead)
    await expect(page.locator('#componentName')).toHaveText(tools[id].group)
    await expect(page.locator('#componentName')).toBeInViewport()
  }
  await page.setViewportSize({width:390,height:844})
  await page.locator('#followTicket').click()
  const item=page.locator('#routeStops a[data-part]').first()
  const name=await item.getAttribute('aria-label')
  await item.press('Enter')
  await expect(page.locator('#componentName')).toHaveText(name!)
  await expect(page.locator('#componentName')).toBeInViewport()
  await page.keyboard.press('Escape')
  await expect(page.locator('#finder')).toBeHidden()
  await expect(item).toBeFocused()
  await expect(item).toBeInViewport()
})

test('a new factory choice replaces the card in view and Escape returns to the chosen station',async({page})=>{
  await page.setViewportSize({width:390,height:844})
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.goto('/')
  const links=page.locator('#factory a:not([tabindex="-1"])')
  await expect(links).toHaveCount(6)
  for(const index of [0,1,1]){
    const link=links.nth(index)
    await link.focus()
    await link.press('Enter')
    await expect(page.locator('#componentName')).toHaveText((await link.getAttribute('aria-label'))!)
    await expect(page.locator('#close')).toBeFocused()
    await expect(page.locator('#componentName')).toBeInViewport()
  }
  await page.keyboard.press('Escape')
  await expect(links.nth(1)).toBeFocused()
  await expect(links.nth(1)).toBeInViewport()
  await page.locator('#followTicket').click()
  await expect(links).toHaveCount(0)
  await expect(page.locator('#routeStops a[data-part]').first()).toBeVisible()
  await page.locator('#exitTour').click()
  await expect(links).toHaveCount(6)
})
