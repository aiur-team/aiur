import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

test.use({ viewport: { width: 390, height: 844 }, isMobile: true })

test('ticket detail renders 20 media items and 100 timeline entries without horizontal overflow', async ({ page }) => {
  await page.setContent('<main id="host"></main>')
  const [controllerSource, viewSource] = await Promise.all([
    readFile(fileURLToPath(new URL('../../../packages/aiur-ticket-detail/src/controller.mjs', import.meta.url)), 'utf8'),
    readFile(fileURLToPath(new URL('../../../packages/aiur-ticket-detail/src/view.mjs', import.meta.url)), 'utf8')
  ])
  await page.addScriptTag({ content: `${controllerSource.replace('export class TicketDetailController', 'class TicketDetailController')}\n${viewSource.replace("import { TicketDetailController } from './controller.mjs';", '').replace('export class AiurTicketDetail', 'class AiurTicketDetail').replace('export function defineTicketDetail', 'function defineTicketDetail').replace('export function mountTicketDetail', 'function mountTicketDetail')}\nwindow.mountTicketDetail = mountTicketDetail` })
  await page.evaluate(async () => {
    const media = Array.from({ length: 20 }, (_, index) => ({ id: `m${index}`, kind: 'image', url: `data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>`, caption: `Screenshot ${index}` }))
    const timeline = Array.from({ length: 100 }, (_, index) => ({ kind: 'round_started', label: `Round ${index}`, at: '2026-11-30T12:00:00Z' }))
    window.mountTicketDetail(document.querySelector('#host'), { baseUrl: 'https://aiur.example', token: 'token', identifier: '644', adapters: { read: async () => ({ title: 'Embedded ticket', status: 'working', summary: { text: 'Summary' }, media, timeline, version: 'v1' }), subscribe: () => () => {} } })
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  const detail = page.locator('aiur-ticket-detail')
  await expect(detail.locator('[part=media-item]')).toHaveCount(20)
  await expect(detail.locator('[part=timeline-entry]')).toHaveCount(100)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
})

test('a slotted refresh control shares the default command and accessible state', async ({ page }) => {
  await page.setContent('<main id="host"></main>')
  const [controllerSource, viewSource] = await Promise.all([
    readFile(fileURLToPath(new URL('../../../packages/aiur-ticket-detail/src/controller.mjs', import.meta.url)), 'utf8'),
    readFile(fileURLToPath(new URL('../../../packages/aiur-ticket-detail/src/view.mjs', import.meta.url)), 'utf8')
  ])
  await page.addScriptTag({ content: `${controllerSource.replace('export class TicketDetailController', 'class TicketDetailController')}\n${viewSource.replace("import { TicketDetailController } from './controller.mjs';", '').replace('export class AiurTicketDetail', 'class AiurTicketDetail').replace('export function defineTicketDetail', 'function defineTicketDetail').replace('export function mountTicketDetail', 'function mountTicketDetail')}\nwindow.defineTicketDetail = defineTicketDetail` })
  await page.evaluate(() => {
    defineTicketDetail()
    const component = document.createElement('aiur-ticket-detail')
    const control = document.createElement('button')
    control.slot = 'controls'
    control.dataset.command = 'refresh'
    control.textContent = 'Update'
    component.append(control)
    window.readCount = 0
    component.configure({ identifier: '644', adapters: { read: async () => { window.readCount++; return { title: 'Ticket', version: String(window.readCount) } }, subscribe: () => () => {} } })
    document.querySelector('#host').append(component)
  })
  const component = page.locator('aiur-ticket-detail')
  const slottedRefresh = component.locator('[slot="controls"][data-command="refresh"]')
  await expect(slottedRefresh).toBeVisible()
  await slottedRefresh.click()
  await expect.poll(() => page.evaluate(() => window.readCount)).toBe(2)
})
