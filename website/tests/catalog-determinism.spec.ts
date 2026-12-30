import { expect, test } from '@playwright/test'
import { ratings } from './support/ratings'

test.use({ contextOptions: { reducedMotion: 'reduce' } })

test('the determinism labels and arrow gain violet saturation toward Code',async({page})=>{
  await page.goto('/#components')
  const scale=page.locator('.mapScale button')
  await expect(scale).toHaveCount(5)
  // Check hue ranges, so a palette refinement can keep the same visual meaning.
  const rgb=(s:string)=>s.match(/\d+/g)!.slice(0,3).map(Number)
  const hue=([r,g,b]:number[])=>{
    const high=Math.max(r,g,b),span=high-Math.min(r,g,b)
    const sector=high===r?(g-b)/span:high===g?2+(b-r)/span:4+(r-g)/span
    return (sector*60+360)%360
  }
  const luminance=(color:number[])=>{
    const [r,g,b]=color.map(c=>c/255).map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4)
    return .2126*r+.7152*g+.0722*b
  }
  for (const theme of ['dark','light']) {
    await page.evaluate(t=>{document.documentElement.dataset.theme=t},theme)
    const band=rgb(await page.locator('#components').evaluate(el=>getComputedStyle(el).backgroundColor))
    const contrast=(color:number[])=>{
      const a=luminance(color)+.05,b=luminance(band)+.05
      return Math.max(a,b)/Math.min(a,b)
    }
    const labels=page.locator('.mapSector .mapLabel')
    await expect(labels).toHaveText(['Plan','Orchestrate','Ship','Measure','Message','Integrate'])
    const categories=(await labels.evaluateAll(items=>items.map(item=>getComputedStyle(item).fill))).map(rgb)
    const angles=categories.map(hue)
    if(angles[0]>180)angles[0]-=360
    const ranges=[[-12,12],[18,36],[42,60],[120,165],[195,225],[232,258]]
    expect(angles.every((h,i)=>h>=ranges[i][0]&&h<=ranges[i][1])).toBe(true)
    const colors=(await scale.evaluateAll(items=>items.map(item=>getComputedStyle(item).color))).map(rgb)
    const spread=colors.map(c=>Math.max(...c)-Math.min(...c))
    if(theme==='dark')expect(colors[0]).toEqual([255,255,255])
    else expect(spread[0]).toBeLessThan(12)
    expect(colors.slice(1).every(c=>hue(c)>=260&&hue(c)<=290)).toBe(true)
    expect(spread.every((s,i)=>i===0||s>spread[i-1])).toBe(true)
    const arrow=page.locator('.scaleArrow')
    await expect(arrow.locator('path')).toHaveAttribute('fill','url(#mapScaleInk)')
    await expect(arrow.locator('linearGradient')).toHaveAttribute('y1','100%')
    await expect(arrow.locator('linearGradient')).toHaveAttribute('y2','0')
    const stops=await arrow.locator('stop').evaluateAll(items=>items.map(item=>getComputedStyle(item).stopColor))
    expect(stops.map(rgb)).toEqual(colors)
    const steps=colors.map(contrast)
    expect(Math.min(...steps,...categories.map(contrast))).toBeGreaterThanOrEqual(4.5)
  }
})

test('the circle shows determinism and keyboard access to product dependencies', async ({ page }) => {
  await page.goto('/#components')
  const map = page.getByRole('group', { name: 'Map of ' + ratings.length + ' components' })
  await expect(map.locator('.mapNode')).toHaveCount(ratings.length)
  await expect(map.locator('.mapSector')).toHaveCount(6)
  await expect(map.locator('.mapNode[tabindex="0"]')).toHaveCount(1)
  const runner = map.locator('[data-id="group-runner"]')
  await expect(runner).toHaveAccessibleName(/Determinism is Code-led\./)
  const card = page.locator('#mapTip')
  await runner.locator('circle').hover()
  await expect(card).toContainText('Runner')
  await expect(map.locator('#mapLinks path.in')).toHaveCount(8)
  expect(await map.locator('#mapLinks path.out').evaluateAll(paths =>
    paths.map(p=>p.getAttribute('data-to')).sort())).toEqual(['group-discovery','group-providers'])
  await expect(map.locator('.mapNode.near')).toHaveCount(11)
  await runner.locator('circle').click()
  await expect(runner).toHaveAttribute('aria-current', 'true')
  await expect(page.getByRole('article', { name: 'Runner' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.mouse.move(2, 2)
  await expect(map.locator('#mapLinks path.in')).toHaveCount(0)
  await expect(card).toBeHidden()
  await runner.focus()
  await page.keyboard.press('ArrowRight')
  await expect(runner).not.toBeFocused()
  await expect(card).toBeVisible()
  await page.keyboard.press('ArrowLeft')
  await expect(runner).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('article', { name: 'Runner' })).toBeVisible()
})

test('determinism sits with the category filters and leaves the circle keys clear', async ({ page }) => {
  await page.goto('/#components')
  const scale = page.getByRole('group', { name: 'Filter by determinism' })
  const picker = page.locator('.mapFilters').getByRole('combobox', { name: 'Determinism' })
  await expect(picker).toHaveText('Determinism')
  const name = scale.getByText('Determinism', {exact: true})
  await expect(name).toBeVisible()
  await expect(scale.getByRole('button')).toHaveCount(5)
  await page.evaluate(() => document.fonts.ready)
  for (const width of [320, 390, 1024, 1440]) {
    await page.setViewportSize({ width, height: 880 })
    const label = (await name.boundingBox())!
    const arrow = (await scale.locator('.scaleArrow').boundingBox())!
    expect(label.height).toBeGreaterThan(label.width * 4)
    expect(arrow.x - label.x - label.width).toBeGreaterThanOrEqual(-.5)
    expect(arrow.x - label.x - label.width).toBeLessThan(6)
    const filter = (await picker.boundingBox())!
    const ring = (await scale.boundingBox())!
    expect(filter.y + filter.height <= ring.y || ring.y + ring.height <= filter.y).toBe(true)
  }
})

test('filter by determinism and inspect the full proposed skill on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/?category=all#components')
  const shared = page.getByRole('button', { name: 'Shared', exact: true })
  await shared.click()
  await expect(shared).toHaveAttribute('aria-pressed', 'true')
  const matches = page.locator('#results .mapChip:not([data-muted])')
  const count = await matches.count()
  expect(count).toBeGreaterThan(0)
  await expect(matches.and(page.locator('[data-band="2"]'))).toHaveCount(count)
  await expect(page).toHaveURL(/level=3/)
  await page.reload()
  await expect(matches).toHaveCount(count)
  await shared.click()
  await expect(matches).toHaveCount(ratings.length)
  await page.locator('[data-entry="group-gateway"]').click()
  await expect(page.locator('#componentName')).toHaveText('Gateway')
  await expect(page.locator('#about code').first()).toContainText('/aiur-gateway')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
})
