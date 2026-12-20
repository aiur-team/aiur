import { expect, test } from '@playwright/test'

test.beforeEach(async ({page}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
})

test('the idle headline, subtitle and links align after resizing', async ({page}) => {
  await page.goto('/')
  await expect(page.locator('#followTicket')).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  await expect(page.locator('#ticketStory')).toBeHidden()
  await expect(page.locator('.hero #motion')).toHaveCount(0)
  for (const width of [320,390,810,1024,1280,1440,1920]) {
    await page.setViewportSize({width,height:width===1280?720:900})
    await expect.poll(() => page.evaluate(() => {
      const spans = [...document.querySelectorAll<HTMLElement>('.yardTitle span')]
      if (innerWidth>800) spans.push(document.querySelector('.yardActions')!)
      const sizes = spans.map(s=>s.getBoundingClientRect().width)
      return Math.max(...sizes)-Math.min(...sizes)
    })).toBeLessThan(1)
    const [unit,runtime] = await page.locator('#pitch span').evaluateAll(lines=>lines.map(l=>parseFloat(getComputedStyle(l).fontSize)))
    expect(unit).toBeGreaterThan(runtime)
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  }
})

test('one scene follows six or three stops with the matching building, links and preserved focus', async ({page}) => {
  await page.goto('/')
  const open = page.getByRole('button',{name:'Follow a ticket'})
  const svg=page.locator('#factory > svg')
  const active=page.locator('#factory [data-active]')
  await expect(svg).toHaveCount(1)
  await svg.evaluate(node=>node.setAttribute('data-same','true'))
  const idle=await svg.getAttribute('viewBox')
  await open.click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('#factory')).toHaveClass(/still/)
  await expect(svg).not.toHaveAttribute('viewBox',idle!)
  await expect(page.locator('#ticketPrompt')).toContainText('space combat')
  const names=['Message','Integrate','Plan','Orchestrate','Ship','Measure']
  for (const short of [false,true]) {
    if (short) await page.getByRole('button',{name:'HUD fix'}).click()
    const selected=short?[2,3,4]:[0,1,2,3,4,5]
    const route=page.locator('#routeStops button')
    await expect(route).toHaveCount(selected.length)
    await expect(page.locator('#routeStops .bypass')).toHaveCount(6-selected.length)
    for (const [step,station] of selected.entries()) {
      await route.nth(step).click()
      await expect(active).toHaveAttribute('data-chamber',`0 ${Math.floor(station/2)} ${station%2}`)
      await expect(active.locator('[data-work]')).toHaveAttribute('opacity','1')
      await expect(page.locator('#ticketBeacon')).toHaveText(names[station])
      await expect(page.locator('#ticketBeat .stageName')).toContainText(names[station])
      await expect(route.nth(step)).toHaveAttribute('aria-current','step')
      await expect(page.locator('#factory [data-follow-ticket]')).toHaveCount(1)
      const links=await page.locator('.ticketParts a').evaluateAll(a=>a.map(x=>x.getAttribute('href')))
      expect(links.length).toBeGreaterThan(1)
      for (const target of links) {
        expect(target).toMatch(/^\/docs\/components\/[a-z-]+$/)
        await expect(page.locator(`[data-entry="${target!.split('/').pop()}"]`)).toHaveCount(1)
      }
    }
    await expect(page.locator('#nextStep')).toBeDisabled()
    await page.keyboard.press('ArrowLeft')
    await expect(route.nth(selected.length-2)).toHaveAttribute('aria-current','step')
  }
  await page.keyboard.press('Escape')
  await expect(open).toBeFocused()
  await expect(svg).toHaveAttribute('data-same','true')
  await expect(svg).toHaveAttribute('viewBox',idle!)
  await expect(active).toHaveCount(0)
  await expect(page.locator('#factory [data-follow-ticket]')).toBeHidden()
})

test('manual ticket playback stays legible on a phone and leaves the idle motion setting alone',async ({page})=>{
  await page.setViewportSize({width:360,height:780})
  await page.goto('/')
  await page.locator('#followTicket').click()
  await page.getByRole('button',{name:'HUD fix'}).click()
  await expect(page.locator('#ticketPrompt')).toContainText('minimap')
  await page.getByRole('button',{name:'Next step'}).click()
  await expect(page.locator('#ticketBeacon')).toHaveText('Orchestrate')
  await expect(page.locator('#ticketBeat h2')).toBeInViewport()
  await expect(page.locator('.tripControls')).toBeInViewport()
  await expect(page.getByRole('link',{name:'Agent Runner'})).toHaveAttribute('href','/docs/components/group-runner')
  await page.getByRole('button',{name:'Play ticket'}).click()
  await expect(page.locator('#factory')).not.toHaveClass(/still/)
  await page.getByRole('button',{name:'Pause ticket'}).click()
  await expect(page.locator('#factory')).toHaveClass(/still/)
  await page.getByRole('button',{name:'Close ticket walkthrough'}).click()
  await expect(page.locator('#motion')).toBeChecked()
  await expect(page.locator('#factory')).toHaveClass(/still/)
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
})

test('hover can explore both dependency directions while a component stays open',async ({page})=>{
  await page.goto('/#components')
  const dot=(id:string)=>page.locator(`[data-id="${id}"] circle`)
  const tip=page.getByRole('tooltip')
  await dot('group-discovery').hover()
  await expect(tip.locator('strong')).toHaveText('Skill Directory')
  await expect(tip).not.toContainText('Skill-led')
  await expect(tip.getByRole('table',{name:'Prerequisites'})).toContainText('Shared Contracts')
  await expect(tip.getByRole('table',{name:'Dependents'})).toContainText('Documentation Site')
  await expect(page.locator('#mapFlow linearGradient')).toHaveCount(2)
  await expect(page.locator('#mapFlow animateTransform, #mapSvg marker')).toHaveCount(0)
  await dot('group-discovery').click()
  await expect(page.locator('#about [data-direction=out] a')).toHaveText('Shared Contracts')
  await expect(page.locator('#about [data-direction=in] a')).toHaveText('Documentation Site')
  await dot('group-runner').hover()
  await expect(tip.locator('strong')).toHaveText('Agent Runner')
  await expect(tip.getByRole('table')).toHaveCount(1)
  await expect(page.locator('#componentName')).toHaveText('Skill Directory')
  await page.mouse.move(2,2)
  await expect(tip).toBeHidden()
  await expect(page.locator('.mapNode.on')).toHaveAttribute('data-id','group-discovery')
  await dot('group-discovery').hover()
  await expect(tip).toBeVisible()
  await page.locator('#about a[href="#component/shared-contracts"]').click()
  await expect(page.locator('#componentName')).toHaveText('Shared Contracts')
  await expect(page).toHaveURL(/#component\/shared-contracts$/)
})

test('flow travels toward each prerequisite and the map stays readable without motion', async ({page})=>{
  await page.emulateMedia({reducedMotion:'no-preference'})
  await page.goto('/#components')
  await page.locator('[data-entry="group-discovery"]').hover()
  await expect(page.locator('#mapFlow animateTransform')).toHaveCount(2)
  const directed = await page.locator('#mapFlow linearGradient').evaluateAll(rows=>rows.every(g=>{
    const [dx,dy] = g.querySelector('animateTransform')!.getAttribute('to')!.split(' ').map(Number)
    const x = Number(g.getAttribute('x2'))-Number(g.getAttribute('x1'))
    const y = Number(g.getAttribute('y2'))-Number(g.getAttribute('y1'))
    return dx===x && dy===y && Math.hypot(x,y)>0
  }))
  expect(directed).toBe(true)
  await page.emulateMedia({reducedMotion:'reduce'})
  await expect(page.locator('#mapFlow animateTransform')).toHaveCount(0)
  await expect(page.locator('#mapFlow linearGradient')).toHaveCount(2)
  await expect(page.locator('#mapTip table')).toHaveCount(2)
  for(const width of [320,390,1024,1440]){
    await page.setViewportSize({width,height:860})
    const scale=page.locator('.mapScale')
    const centre=await scale.evaluate(e=>e.getBoundingClientRect().x+e.getBoundingClientRect().width/2)
    const keys=await scale.locator('button').evaluateAll(keys=>keys.map(k=>k.getBoundingClientRect()))
    for (const key of keys) expect(Math.abs(key.x+key.width/2-centre)).toBeLessThan(1)
    const pointer=await scale.locator('.scaleArrow').boundingBox()
    expect(pointer!.x+pointer!.width).toBeLessThan(Math.min(...keys.map(k=>k.left)))
  }
})
