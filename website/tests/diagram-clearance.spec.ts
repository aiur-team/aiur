import { expect, test } from '@playwright/test'
import { ratings } from './support/ratings'

test.use({ contextOptions: { reducedMotion: 'reduce' } })

// Measure the drawn SVG endpoints in the same viewport coordinates as the HTML
// labels and arrowheads. The SVG can extend beyond its grid cell.
function inspectDiagrams(tiles: Element[], zoom: number) {
  const midX = (b: DOMRect) => b.left + b.width / 2
  const midY = (b: DOMRect) => b.top + b.height / 2
  const runner = tiles.find(tile => tile.getAttribute('data-entry') === 'group-runner')!
  for (const tile of [runner, ...tiles.filter(t => t !== runner)]) {
    if (tile.getAttribute('aria-expanded') !== 'true') (tile as HTMLButtonElement).click()
    const route = '#component/' + tile.getAttribute('data-entry')
    if (location.hash !== route) return { route, errors: ['opened ' + location.hash] }
    const diagram = document.querySelector('#about .flowDiagram')!
    const box = (selector: string) => diagram.querySelector(selector)!.getBoundingClientRect()
    const unit = box('.flowUnit')
    const errors: string[] = []
    // Allow for the arrowhead protruding past its shaft and subpixel rounding.
    const aligned = (name: string, actual: number, target: number) => {
      const delta = (actual - target) / zoom
      if (Math.abs(delta) > 1.5) errors.push(name + ' offset ' + delta.toFixed(2) + 'px')
    }
    const clear = (name: string, gap: number) => {
      if (gap / zoom <= 2) errors.push(name + ' gap ' + (gap / zoom).toFixed(2) + 'px')
    }
    function wire(direction: string, index = 0) {
      const group = diagram.querySelector('.flowWire.' + direction)!
      const path = group.querySelectorAll<SVGPathElement>('path:not(.flow)')[index]
      const point = (distance: number) => path.getPointAtLength(distance).matrixTransform(path.getScreenCTM()!)
      const tip = group.querySelectorAll('.tip')[index].getBoundingClientRect()
      const start = point(0), end = point(path.getTotalLength())
      aligned(direction + ' arrow x', direction === 'up' ? midX(tip) : tip.right, end.x)
      aligned(direction + ' arrow y', direction === 'up' ? tip.top : midY(tip), end.y)
      return { start, end, tip }
    }

    const input = wire('input')
    const gap = unit.left - input.end.x
    const unitGap = (side: string, actual: number) => {
      clear(side, actual)
      aligned(side + ' gap', actual, gap)
    }
    clear('input start', input.start.x - box('.flowInput').right)
    clear('input tip', unit.left - input.tip.right)
    aligned('input', input.start.y, midY(box('.flowInput')))
    aligned('left', input.end.y, midY(unit))
    diagram.querySelectorAll('.flowOutputs li').forEach((item, i) => {
      const output = wire('finish', i)
      const row = item.getBoundingClientRect()
      unitGap('right', output.start.x - unit.right)
      aligned('right', output.start.y, midY(unit))
      aligned('output ' + i, output.end.y, midY(row))
      clear('output ' + i, row.left - output.tip.right)
    })
    if (diagram.querySelector('.flowRecipient')) {
      const up = wire('up')
      const target = box('.flowRecipient')
      unitGap('upper', unit.top - up.start.y)
      aligned('upper start', up.start.x, midX(unit))
      aligned('upper end', up.end.x, midX(target))
      clear('upper tip', up.tip.top - target.bottom)
      clear('signal', box('.flowSignal').left - up.tip.right)
    }
    const down = diagram.querySelector('.flowWire.down')?.getBoundingClientRect()
    if (down?.width && down.height) {
      const work = box('.flowWork')
      unitGap('lower', down.top - unit.bottom)
      aligned('lower start', midX(down), midX(unit))
      aligned('lower end', midX(down), midX(work))
      clear('work', work.top - down.bottom)
    } else errors.push('missing work connector')
    if (errors.length) return { route, errors }
  }
  return null
}

test('homepage wires clear all four sides of Agent and align with every card target', async ({page}, info) => {
  test.slow() // 225 real card layouts in a single browser session.
  await page.goto('/#component/group-runner')
  const tiles = page.locator('#stackMap [data-entry]')
  await expect(tiles).toHaveCount(ratings.length)
  await expect(page.locator('#about .flowUnit')).toHaveText('Agent')
  await expect(page.locator('#about .flowWire.up')).toBeVisible()
  for (const [width, zoom] of [[1280, 1], [1024, 1], [390, 1], [320, 1], [1440, 1.25]]) {
    await page.setViewportSize({width, height: 850})
    await page.locator('#finder').evaluate(async (el, scale) => {
      el.style.zoom = String(scale)
      await document.fonts.ready
    }, zoom)
    const failure = await tiles.evaluateAll(inspectDiagrams, zoom)
    const label = width + 'px at ' + zoom * 100 + '%'
    if (failure) await info.attach(label + ' ' + failure.route, {
      body: await page.locator('#about .componentGraphic').screenshot(), contentType: 'image/png'
    })
    expect(failure, label).toBeNull()
  }
})
