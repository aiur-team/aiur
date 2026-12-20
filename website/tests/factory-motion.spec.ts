import { expect, test } from '@playwright/test'
import { controlFrames, type FrameClock } from './frame-clock'

test('the crane logo sits in front of the base link and behind the moving forearm', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  // At Implement the inbound crane folds across its own pivot. Closing
  // the tour restores the wide view without advancing the paused scene.
  await page.locator('#followTicket').click()
  await page.locator('#routeStops button').nth(3).click()
  await page.locator('#exitTour').click()

  const [forearm, logo, base] = await page.locator('[data-crane="0 0"]').evaluate(crane => {
    const link = crane.querySelector<SVGPathElement>('[data-lower] path')!
    const middle = link.getPointAtLength(link.getTotalLength() / 2)
    const { x, y } = middle.matrixTransform(link.getScreenCTM()!)
    const hits = document.elementsFromPoint(x, y)
    return ['[data-lower]', '[data-provider]', '[data-upper]'].map(selector => {
      const part = crane.querySelector(selector)!
      return hits.findIndex(hit => part.contains(hit))
    })
  })
  expect(forearm).toBe(0)
  expect(logo).toBeGreaterThan(forearm)
  expect(base).toBeGreaterThan(logo)
})

test('the factory moves on each display frame and keeps the rails aligned through a tour',async ({page})=>{
  await page.setViewportSize({width:466,height:678})
  await page.emulateMedia({reducedMotion:'no-preference'})
  const advance=await controlFrames(page)
  await page.goto('/')
  const host=page.locator('#factory')
  await expect(host).not.toHaveClass(/still/)
  await advance(1920) // Let the gateways open and the belts start.
  const frames=await host.evaluate(factory=>{
    const tread=factory.querySelector('[data-tread]')!
    const position=()=>tread.getAttribute('patternTransform')
    const positions=[position()]
    for(const hz of [60,60,120,120]){
      (window as FrameClock).advanceFrames(1000/hz)
      positions.push(position())
    }
    return new Set(positions).size
  })
  expect(frames).toBe(5)
  const camera=async ()=>{
    const [floor,train]=await host.evaluate(factory=>['[data-platform]','[data-axle]'].map(selector=>
      factory.querySelector(selector)!.closest('svg')!.getAttribute('viewBox')))
    expect(floor).toBe(train)
    return train
  }
  const wide=await camera()
  await page.locator('#followTicket').click()
  await page.locator('#routeStops button').nth(2).click()
  const stop=await camera()
  expect(stop).not.toBe(wide)
  await page.keyboard.press('Escape')
  await advance(160)
  const returning=await camera()
  expect(returning).not.toBe(stop)
  expect(returning).not.toBe(wide)
  await advance(560)
  expect(await camera()).toBe(wide)
})
