import { test, expect } from '@playwright/test'

for (const width of [320, 1440]) test('Verify loads saved examples in isolation at ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 850 })
  const requests: string[] = []
  await page.route('https://api.github.com/**', route => {
    requests.push(route.request().url())
    return route.abort()
  })
  await page.goto('./v1/build-order?view=agent#verify')
  const rules = page.getByRole('group', { name: 'Rules' })
  await expect(rules.getByRole('button', { name: 'PR review' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.av-qualifier')).toContainText('Saved result')
  await expect(page.getByRole('link', { name: 'Compare revisions' }))
    .toHaveAttribute('href', 'https://github.com/aiur-team/aiur/compare/01dae92b9a02d2768f5bcee699c11d9e1b47ab4b..65b0cea5ae92d1f37305aca4b3406348a7c3eb4f')
  await expect(page.locator('.build-example iframe')).toHaveCount(0)
  for (const name of ['Setup', 'Events', 'Ownership', 'PR review', 'Branch Health', 'Runner']) {
    await rules.getByRole('button', { name }).click()
    await expect(page.locator('.av-main h2')).toBeVisible()
    expect(await page.locator('.aiur-verify').evaluate(el =>
      el.scrollWidth <= el.clientWidth && document.documentElement.scrollWidth <= innerWidth
    )).toBe(true)
  }

  const broken = page.getByRole('button', { name: /Broken variant/ })
  await broken.focus()
  await page.keyboard.press('Enter')
  await expect(broken).toBeFocused()
  await expect(page).toHaveURL(/\?view=agent#verify\?rule=runner&path=challenge$/)
  await page.reload()
  await expect(broken).toHaveAttribute('aria-pressed', 'true')
  await expect(rules.getByRole('button', { name: 'Runner' })).toHaveAttribute('aria-pressed', 'true')
  expect(requests).toEqual([])
})

for (const width of [320, 1440]) test('Branch Health separates a missing check from a false pass at ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 850 })
  await page.goto('./v1/build-order#verify?rule=branch&path=challenge')
  await expect(page.getByRole('button', { name: 'Branch Health' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.av-status.av-passed')).toContainText('Bounded check passed')
  await expect(page.locator('.av-count strong')).toHaveText('70')
  await expect(page.getByRole('link', { name: 'Compare revisions' }))
    .toHaveAttribute('href', 'https://github.com/aiur-team/aiur/compare/22c563933a73b1e19ca1cf12ddbe0eb2fdcdf41d..de35e9d1431bcc668362248b5e754c06659e76a8')
  const selected = page.locator('.av-path[aria-pressed="true"] .av-end')
  await expect(selected).toHaveText('False pass')
  await expect(page.locator('.av-note')).toContainText('Main looks green too soon')
  await page.getByRole('button', { name: /Checked path/ }).click()
  await expect(selected).toHaveText('Check missing')
  await expect(page.locator('.av-note')).toContainText('Wait for its own result')
  await expect(page).toHaveURL(/#verify\?rule=branch$/)
})

test('An unavailable rule keeps the board and unrelated results out of view', async ({ page }) => {
  await page.goto('./v1/build-order#verify?rule=retired')
  await expect(page.locator('.av-note')).toContainText('This rule is unavailable')
  await expect(page.locator('.av-main h2, .build-example iframe')).toHaveCount(0)
  await page.getByRole('button', { name: 'Runner', exact: true }).click()
  await expect(page).toHaveURL(/#verify\?rule=runner$/)
  await expect(page.locator('.av-main h2')).toBeVisible()
})

test('Switching views and browser history preserve both selections', async ({ page }) => {
  await page.route('https://api.github.com/**', route => route.abort())
  await page.goto('./v1/build-order#list?q=%239184')
  const nav = page.getByRole('navigation', { name: 'Dashboard views' })
  const frame = page.frameLocator('.build-example iframe')
  await expect(frame.locator('#query')).toHaveValue('#9184')
  await nav.getByRole('link', { name: 'Verify' }).click()
  await page.getByRole('button', { name: 'Setup', exact: true }).click()
  await expect(page.locator('.build-example iframe')).toHaveCount(0)
  await page.evaluate(() => window.postMessage({ type: 'aiur-build-view', hash: '#dag' }, location.origin))
  await expect(page).toHaveURL(/#verify\?rule=setup$/)
  await nav.getByRole('link', { name: 'Build Order' }).click()
  await expect(frame.locator('#query')).toHaveValue('#9184')
  await expect(page.locator('.verify-slot')).toHaveCount(0)
  await page.goBack()
  await expect(page.getByRole('button', { name: 'Setup', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.goForward()
  await expect(frame.locator('#query')).toHaveValue('#9184')
})

for (const hash of ['#verify?rule=runner', '#list?q=%239184']) {
  test('Skip to content preserves the selection in ' + hash, async ({ page }) => {
    await page.route('https://api.github.com/**', route => route.abort())
    await page.goto('./v1/build-order' + hash)
    const verify = hash.startsWith('#verify')
    const runner = page.getByRole('button', { name: 'Runner', exact: true })
    const query = page.frameLocator('.build-example iframe').locator('#query')
    if (verify) await expect(runner).toHaveAttribute('aria-pressed', 'true')
    else await expect(query).toHaveValue('#9184')

    const skip = page.getByRole('link', { name: 'Skip to content' })
    await skip.focus()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/#VPContent$/)
    if (verify) {
      await expect(runner).toHaveAttribute('aria-pressed', 'true')
      await page.getByRole('button', { name: 'Setup', exact: true }).click()
      await expect(page).toHaveURL(/#verify\?rule=setup$/)
    } else {
      await expect(query).toHaveValue('#9184')
      await query.fill('#9185')
      await expect(page).toHaveURL(/#list\?.*%239185/)
    }
    await page.evaluate(() => history.back())
    await expect(page).toHaveURL(url => url.hash === hash)
    if (verify) await expect(runner).toHaveAttribute('aria-pressed', 'true')
    else await expect(query).toHaveValue('#9184')
    await page.evaluate(() => history.forward())
    if (verify) {
      await expect(page).toHaveURL(/#verify\?rule=setup$/)
      await expect(runner).toHaveAttribute('aria-pressed', 'false')
    } else {
      await expect(page).toHaveURL(/#list\?.*%239185/)
      await expect(query).toHaveValue('#9185')
    }
  })
}
