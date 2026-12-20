import { expect, test } from '@playwright/test'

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
