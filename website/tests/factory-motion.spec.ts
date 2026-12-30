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
    // Make the decorative crane hit-testable only while sampling paint order.
    crane.setAttribute('pointer-events', 'visiblePainted')
    const hits = document.elementsFromPoint(x, y)
    crane.removeAttribute('pointer-events')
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
    // Compare geometry. A redraw alone can serialize 295.00 as 295.
    return train!.split(' ').map(Number)
  }
  const wide=await camera()
  await page.locator('#followTicket').click()
  await page.locator('#routeStops button').nth(2).click()
  const stop=await camera()
  expect(stop).not.toEqual(wide)
  await page.keyboard.press('Escape')
  // The real layout can scroll the factory offscreen on a short display.
  // Start the controlled return while the camera is actually running.
  await host.scrollIntoViewIfNeeded()
  await expect(host).not.toHaveClass(/still/)
  await advance(160)
  const returning=await camera()
  expect(returning).not.toEqual(stop)
  expect(returning).not.toEqual(wide)
  await advance(560)
  expect(await camera()).toEqual(wide)
})

test('short landscape keeps the factory beside the first and last ticket stages', async ({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'})
  for(const [width,height] of [[844,390],[667,375]]){
    await page.setViewportSize({width,height})
    await page.goto('/')
    await page.locator('#followTicket').click()
    const steps=page.locator('#routeStops button')
    for(const step of [steps.first(),steps.last()]){
      await step.click()
      await expect(step).toHaveAttribute('aria-current','step')
      const mast=await page.locator('#mast').boundingBox()
      const stage=await page.locator('#factory').boundingBox()
      const list=await page.locator('#routeStops').boundingBox()
      expect(stage!.x).toBeGreaterThan(list!.x+list!.width)
      expect(stage!.y).toBeGreaterThanOrEqual(mast!.y+mast!.height)
      expect(stage!.y+stage!.height).toBeLessThanOrEqual(height)
      const label=page.locator('#ticketBeacon')
      await expect(label).toBeInViewport({ratio:1})
      expect((await label.boundingBox())!.y).toBeGreaterThanOrEqual(stage!.y)
    }
  }
})
