import { expect, type Page } from '@playwright/test'
import { ratings } from './ratings'

// Read the displayed order independently of the card pager.
export async function stackOrder(page: Page) {
  const tiles = page.locator('#stackMap [data-entry]')
  await expect(tiles).toHaveCount(ratings.length)
  return tiles.evaluateAll(items => items.filter(el => !el.hasAttribute('data-muted'))
    .map(el => el.getAttribute('data-entry')!))
}

export async function expectStackPosition(page: Page, id: string, filter?: { category: string, level: number }) {
  const order = await stackOrder(page)
  if (filter) {
    const matches = ratings.filter(r => r.category === filter.category && r.level === filter.level)
    expect([...order].sort()).toEqual(matches.map(r => r.id).sort())
  }
  expect(order).toContain(id)
  await expect(page.locator('.stepCount')).toHaveText((order.indexOf(id) + 1) + ' / ' + order.length)
}
