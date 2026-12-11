import { test, expect } from '@playwright/test'
import { dashboardCredentials } from './support/layout-worker.mjs'
import { exposeBuildHomeModules, buildHomeModulesReady } from './support/build-home-modules.mjs'

test.use({ httpCredentials: dashboardCredentials })

test('fixture dataset stays scoped to its page during a competing switch', async ({ browser }) => {
  const dense = await browser.newContext({ httpCredentials: dashboardCredentials })
  const other = await browser.newContext({ httpCredentials: dashboardCredentials })
  const densePage = await dense.newPage()
  const otherPage = await other.newPage()
  await exposeBuildHomeModules(densePage); await exposeBuildHomeModules(otherPage)

  await densePage.goto('/auth/read_only')
  await otherPage.goto('/auth/read_only')
  await densePage.goto('/build-fixture/dense')
  await buildHomeModulesReady(densePage)
  await expect.poll(() => densePage.evaluate(() => {
    const { ctx } = window.bh.state
    return ctx.snap?.sections.now.some(row => row.id === '1301')
  })).toBe(true)

  await otherPage.goto('/build-fixture/live')

  await buildHomeModulesReady(otherPage)
  await expect.poll(() => otherPage.evaluate(() => window.bh.state.ctx.snap != null)).toBe(true)
  await otherPage.goto('/build-fixture/unknowns')
  await buildHomeModulesReady(otherPage)
  await expect.poll(() => otherPage.evaluate(() => {
    const { ctx } = window.bh.state
    return ctx.snap?.sections.now.some(row => row.id === '9001')
  })).toBe(true)

  await densePage.goto('/build')

  await buildHomeModulesReady(densePage)
  await expect(densePage.locator('#bd-content')).toHaveCount(1)
  await expect.poll(() => densePage.evaluate(() => {
    const { ctx } = window.bh.state
    return ctx.snap?.sections.now.some(row => row.id === '1301')
  })).toBe(true)

  await dense.close()
  await other.close()
})
