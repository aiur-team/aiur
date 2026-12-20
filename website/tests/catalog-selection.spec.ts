import { expect, test } from '@playwright/test'

test.use({ reducedMotion: 'reduce' })

for (const theme of ['light', 'dark']) {
  test(`only the selected component has a solid category tile in ${theme} mode`, async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('aiur-theme', 'light'))
    await page.goto('/#components')
    const groups = page.locator('#results .mapGroup')
    await expect(groups).toHaveCount(6)
    // The light theme's foreground colors are the deeper shades of each family.
    const shades = await groups.locator('h3').evaluateAll(headings => headings.map(h => getComputedStyle(h).color))
    if (theme === 'dark') await page.locator('#themeToggle').click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)

    for (const [i, color] of shades.entries()) {
      const chip = groups.nth(i).locator('.mapChip').first()
      await chip.click()
      await expect(chip).toHaveCSS('background-color', color)
      await expect(chip.locator('svg')).toHaveCSS('stroke', 'rgb(255, 255, 255)')
      await expect(page.locator('.mapChip[aria-expanded=true]')).toHaveCount(1)
    }
  })
}

test('keyboard selection stays distinct from dependencies and previews until dismissed', async ({ page }) => {
  await page.goto('/#components')
  const dot = page.locator('.mapNode[data-id=group-runner]')
  const chip = page.locator('.mapChip[data-entry=group-runner]')
  await dot.focus()
  const preview = await chip.evaluate(el => getComputedStyle(el).backgroundColor)
  await page.keyboard.press('Enter')
  await page.keyboard.press('ArrowRight')
  await expect(dot).toHaveAttribute('aria-current', 'true')
  await expect(chip).not.toHaveCSS('background-color', preview)
  await expect(page.locator('.mapChip.related')).toHaveCount(5)
  const related = page.locator('.mapChip.related').first()
  await related.hover()
  await expect(related.locator('svg')).not.toHaveCSS('stroke', 'rgb(255, 255, 255)')
  await expect(chip.locator('svg')).toHaveCSS('stroke', 'rgb(255, 255, 255)')
  const radius = (selector: string) => page.locator(selector).first().evaluate(el => parseFloat(getComputedStyle(el).getPropertyValue('r')))
  expect(await radius('.mapNode[aria-current] circle')).toBeGreaterThan(await radius('.mapNode.linked circle'))
  await page.keyboard.press('Escape')
  await expect(page.locator('.mapNode[aria-current], .mapChip[aria-expanded=true]')).toHaveCount(0)
  await expect(chip.locator('svg')).not.toHaveCSS('stroke', 'rgb(255, 255, 255)')
})
