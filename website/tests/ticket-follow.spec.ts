import { expect, test, type Page } from '@playwright/test'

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

const labels=['Ingest','Integrate','Plan','Implement','Verify & ship','Measure']

// Compare the painted meter, screen reader values, live machine, selected
// link and legend in one animation frame. Each component has its own weight.
async function progress(page:Page) {
  const state=await page.locator('#routeStops .active').evaluate(row=>{
    const links=[...row.querySelectorAll<HTMLAnchorElement>('[data-part]')]
    const ratio=(e:HTMLElement)=>new DOMMatrixReadOnly(e.style.transform).a
    const total=document.querySelector('#ticketProgress')!
    const segments=links.map(link=>({
      weight:Number(link.style.flexGrow),value:ratio(link.querySelector<HTMLElement>('.partTrack span')!)
    }))
    return {
      current:row.querySelector('.now')?.getAttribute('aria-label'),
      legend:document.querySelector('#ticketBeat .now')?.textContent,
      fraction:segments.reduce((n,s)=>n+s.weight*s.value,0)/segments.reduce((n,s)=>n+s.weight,0),
      stage:Number(row.querySelector('[role=progressbar]')!.getAttribute('aria-valuenow')),
      machine:Number(document.querySelector('#factory [data-active] [data-fill]')!.getAttribute('width'))/42,
      overall:Number(total.getAttribute('aria-valuenow')),meter:ratio(total.firstElementChild as HTMLElement),
      percent:document.querySelector('#ticketPercent')!.textContent,
      tread:document.querySelector('#factory [data-tread]')!.getAttribute('patternTransform'),
      otherLoads:[...document.querySelectorAll('#factory [data-load]:not([data-follow-ticket])')]
        .filter(node=>node.getClientRects().length).map(node=>node.getAttribute('transform'))
    }
  })
  expect(state.current).toBeTruthy()
  expect(state.legend).toBe(state.current)
  expect(state.fraction).toBeCloseTo(state.machine,3)
  expect(Math.abs(state.stage-state.fraction*100)).toBeLessThanOrEqual(.501)
  expect(Math.abs(state.overall-state.meter*100)).toBeLessThan(1.01)
  expect(state.percent).toBe(state.overall+'%')
  return state
}

test('reduced motion follows the actual next wagon through six or five stations and restores focus', async ({page}) => {
  await page.goto('/')
  const open=page.getByRole('button',{name:'Follow a ticket'})
  const svg=page.locator('#factory > svg')
  const active=svg.locator('[data-active]')
  await expect(open).toBeVisible()
  const original=await svg.evaluateHandle(node=>({
    node,box:node.getAttribute('viewBox'),loads:[...node.querySelectorAll('[data-load]')]
  }))
  for(const [slot,selected] of [[0,[0,1,2,3,4,5]],[1,[0,2,3,4,5]]] as const){
    await open.click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.locator('#examples')).toHaveCount(0)
    await expect(page.locator('#factory')).toHaveClass(/still/)
    await expect(page.locator('#exitTour')).toBeFocused()
    await expect(page.locator('#promptType')).toHaveText(slot?'Audio prompt':'Text prompt')
    await expect(page.locator('#promptText')).toContainText(slot?'minimap':'space combat')
    expect(await page.evaluate(()=>document.getAnimations().some(a=>a.id==='guide'))).toBe(false)
    const route=page.locator('#routeStops button')
    await expect(route).toHaveCount(selected.length)
    await expect(page.locator('#routeStops .bypass')).toHaveCount(6-selected.length)
    if(slot)await expect(page.locator('#routeStops li').nth(1)).toContainText('Skipped')
    await expect(page.locator('#previousStep')).toBeDisabled()
    const tracked=svg.locator('[data-follow-ticket]')
    await expect(tracked).toHaveCount(1)
    await expect(tracked.locator('use')).toHaveAttribute('href','#yd-cargo-'+slot)
    expect(await original.evaluate(({loads})=>loads.some(e=>e.hasAttribute('data-follow-ticket')))).toBe(true)
    let last=0
    for(const [step,station] of selected.entries()){
      await route.nth(step).click()
      await expect(active).toHaveAttribute('data-chamber',`0 ${Math.floor(station/2)} ${station%2}`)
      await expect(active.locator('[data-work]')).toHaveAttribute('opacity','1')
      await expect(page.locator('#ticketBeacon')).toHaveText(labels[station])
      await expect(route.nth(step)).toHaveAttribute('aria-current','step')
      const state=await progress(page)
      expect(state.stage).toBe(50)
      expect(state.overall).toBeGreaterThan(last)
      last=state.overall
    }
    const links=await page.locator('.ticketParts a').evaluateAll(nodes=>nodes.map(a=>({
      id:a.getAttribute('data-part'),href:a.getAttribute('href')
    })))
    expect(links.length).toBeGreaterThan(selected.length)
    for(const {id,href} of links){
      expect(href).toBe('/docs/components/'+id)
      await expect(page.locator(`[data-entry="${id}"]`)).toHaveCount(1)
    }
    await expect(page.locator('#nextStep')).toBeDisabled()
    await page.keyboard.press('ArrowLeft')
    await expect(route.nth(selected.length-2)).toHaveAttribute('aria-current','step')
    await page.keyboard.press('ArrowRight')
    await expect(route.last()).toHaveAttribute('aria-current','step')
    // Leaving at the first midpoint makes the next arriving wagon the HUD case.
    await route.first().click()
    await page.keyboard.press('Escape')
    await expect(open).toBeFocused()
    await expect(active).toHaveCount(0)
    await expect(tracked).toHaveCount(0)
    expect(await original.evaluate(({node,box,loads})=>
      node===document.querySelector('#factory > svg')&&node.getAttribute('viewBox')===box&&
      loads.length>1&&loads.every(load=>node.contains(load))
    )).toBe(true)
  }
})

test('manual playback fits a phone and preserves the reduced motion setting',async ({page})=>{
  await page.setViewportSize({width:360,height:780})
  await page.goto('/')
  const open=page.locator('#followTicket')
  await open.click()
  await page.keyboard.press('Escape')
  await open.click()
  await expect(page.locator('#promptText')).toContainText('minimap')
  await page.getByRole('button',{name:'Next step'}).click()
  await expect(page.locator('#ticketBeacon')).toHaveText('Plan')
  await page.getByRole('button',{name:'Next step'}).click()
  await expect(page.locator('#ticketBeacon')).toHaveText('Implement')
  await expect(page.locator('#ticketBeat')).toBeInViewport()
  await expect(page.locator('.tripControls')).toBeInViewport()
  await expect(page.locator('#routeStops .active').getByRole('link',{name:'Agent Runner',exact:true})).toHaveAttribute('href','/docs/components/group-runner')
  await page.getByRole('button',{name:'Previous step'}).click()
  await expect(page.locator('#ticketBeacon')).toHaveText('Plan')
  await page.getByRole('button',{name:'Play ticket'}).click()
  await expect(page.locator('#factory')).not.toHaveClass(/still/)
  await page.getByRole('button',{name:'Pause ticket'}).click()
  await expect(page.locator('#factory')).toHaveClass(/still/)
  await page.getByRole('button',{name:'Close ticket walkthrough'}).click()
  await expect(page.locator('#motion')).toBeChecked()
  await expect(page.locator('#factory')).toHaveClass(/still/)
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
})

// Step the real frame callbacks in a batch so slow painters cannot advance
// the factory between a click and its assertions. Web Animations stay native.
async function controlFrames(page:Page){
  type FrameClock=typeof window & {advanceFrames(ms:number):void}
  await page.addInitScript(()=>{
    const pending=new Map<number,FrameRequestCallback>()
    let id=0,time=0
    window.requestAnimationFrame=fn=>{pending.set(++id,fn);return id}
    window.cancelAnimationFrame=key=>{pending.delete(key)}
    const clock=window as FrameClock
    clock.advanceFrames=ms=>{
      const end=time+ms
      while(time<end){
        time=Math.min(end,time+80)
        const frame=[...pending.values()]
        pending.clear()
        for(const fn of frame)fn(time)
      }
    }
  })
  return (ms:number)=>page.evaluate(n=>(window as FrameClock).advanceFrames(n),ms)
}

test('a moving factory keeps the inbound load and animates the original title in place',async ({page})=>{
  await page.emulateMedia({reducedMotion:'no-preference'})
  const advance=await controlFrames(page)
  await page.goto('/')
  const host=page.locator('#factory')
  await expect(host).not.toHaveClass(/still/)
  await expect(page.locator('#followTicket')).toBeVisible()
  await page.evaluate(()=>document.fonts.ready)
  // The first animation frame must retain the same prompt, position and other work.
  const result=await page.locator('#followTicket').evaluate((button:HTMLButtonElement)=>{
    const svg=document.querySelector('#factory > svg')!
    const visible=()=>[...svg.querySelectorAll('[data-load]')].filter(e=>e.getClientRects().length&&getComputedStyle(e).visibility==='visible')
    const before=visible()
    // Another message can already be on the delivery side of the line.
    const incoming=before.filter(e=>e.querySelector('use')?.getAttribute('href')==='#yd-cargo-0')
      .sort((a,b)=>a.getBoundingClientRect().left-b.getBoundingClientRect().left)[0]
    const xform=incoming.getAttribute('transform')
    const title=[...document.querySelectorAll('#pitch span,.yardStage')]
    button.click()
    const changed=title.map(el=>{
      const animation=el.getAnimations().find(a=>a.id==='guide')
      const frames=(animation?.effect as KeyframeEffect)?.getKeyframes()??[]
      return el.isConnected&&frames.length>=2&&frames[0].translate!==frames.at(-1)?.translate&&
        Number(frames.at(-1)?.scale)===1&&Number(animation?.effect?.getTiming().duration)>0
    })
    const after=visible()
    return {
      changed,others:before.length>1&&before.every(e=>after.includes(e)),
      same:incoming===svg.querySelector('[data-follow-ticket]')&&xform===incoming.getAttribute('transform')
    }
  })
  expect(result).toEqual({changed:[true,true,true],others:true,same:true})
  await advance(960)
  await expect(page.locator('#playStory')).toHaveAccessibleName('Pause ticket')
  await page.locator('#routeStops button').first().click()
  const initial=await progress(page)
  await advance(1500)
  const moved=await progress(page)
  expect(moved.tread).not.toBe(initial.tread)
  expect(moved.otherLoads).not.toEqual(initial.otherLoads)
  expect(moved.stage).toBeGreaterThan(initial.stage)
  expect(moved.current).not.toBe(initial.current)
  expect(moved.overall).toBeGreaterThan(initial.overall)
  await page.getByRole('button',{name:'Pause ticket'}).click()
  await advance(450)
  expect(await progress(page)).toEqual(moved)
  await page.locator('#routeStops button').nth(3).click()
  await page.keyboard.press('Escape')
  await page.locator('#followTicket').click()
  await expect(page.locator('#promptType')).toHaveText('Image prompt')
  await expect(host.locator('[data-follow-ticket] use')).toHaveAttribute('href','#yd-cargo-2')
  await page.locator('#routeStops button').last().click()
  await advance(14000)
  await expect(page.locator('#ticketPercent')).toHaveText('100%')
  await expect(page.getByRole('progressbar',{name:'Ticket progress'})).toHaveAttribute('aria-valuenow','100')
  await expect(page.locator('#ticketBeat')).toHaveText('Delivered')
  await page.getByRole('button',{name:'Replay ticket'}).click()
  await expect(page.locator('#ticketPercent')).toHaveText('0%')
})

test('renamed components and their previous search terms open the same guides',async ({page})=>{
  await page.goto('/#components')
  const query=page.getByRole('searchbox')
  for(const [id,name,...aliases] of [
    ['main-branch-health','Branch Health','Main Branch Health'],
    ['pr-evidence-check','PR Check','PR Evidence Check'],
    ['build-activity-board','Build UI','Build Activity Board'],
    ['repository-mirror','Repo Events','Repository Mirror','Repository Events'],
    ['elevenlabs-adapter','Voice Adapters','ElevenLabs Adapter','/aiur-voice adapters','/aiur-voice elevenlabs']
  ]){
    for(const term of [name,...aliases]){
      await query.fill(term)
      const match=page.locator(`#results [data-entry="${id}"]`)
      await expect(match).toHaveAccessibleName(name)
      await match.click()
      await expect(page.locator('#componentName')).toHaveText(name)
      await expect(page.getByRole('link',{name:'Component guide',exact:true})).toHaveAttribute('href','/docs/components/'+id)
      if(id==='elevenlabs-adapter')await expect(page.locator('#about code')).toContainText('/aiur-voice adapters')
    }
  }
})

test('pinning the build graph keeps its selection and shows only other names on hover',async ({page})=>{
  await page.goto('/#components')
  const dot=(id:string)=>page.locator(`[data-id="${id}"] circle`)
  const tip=page.getByRole('tooltip')
  await dot('group-discovery').hover()
  await expect(tip.locator('strong')).toHaveText('Skill Directory')
  await expect(tip).not.toContainText('Skill-led')
  await expect(tip.getByRole('table',{name:'Dependencies'})).toContainText('Shared Contracts')
  await expect(tip.getByRole('table',{name:'Dependents'})).toContainText('Documentation Site')
  await expect(page.locator('#mapFlow linearGradient')).toHaveCount(2)
  await expect(page.locator('#mapFlow animateTransform, #mapSvg marker')).toHaveCount(0)
  await dot('group-discovery').click()
  await expect(page.locator('#about [data-direction=out] a')).toHaveText('Shared Contracts')
  await expect(page.locator('#about [data-direction=in] a')).toHaveText('Documentation Site')
  await dot('group-runner').hover()
  await expect(tip.locator('strong')).toHaveText('Agent Runner')
  await expect(tip.getByRole('table')).toHaveCount(0)
  await expect(page.locator('.mapNode.on')).toHaveAttribute('data-id','group-discovery')
  await expect(page.locator('#mapLinks .out')).toHaveAttribute('data-to','shared-contracts')
  await expect(page.locator('#mapLinks .in')).toHaveAttribute('data-from','documentation-site')
  await expect(page.locator('#componentName')).toHaveText('Skill Directory')
  await page.mouse.move(2,2)
  await expect(tip).toBeHidden()
  await expect(page.locator('.mapNode.on')).toHaveAttribute('data-id','group-discovery')
  await dot('group-discovery').hover()
  await expect(tip.getByRole('table')).toHaveCount(2)
  await dot('group-runner').click()
  await expect(page.locator('#componentName')).toHaveText('Agent Runner')
  await expect(page.locator('#about [data-direction=in] a')).toHaveCount(5)
  await expect(page.locator('.mapNode.on')).toHaveAttribute('data-id','group-runner')
  await dot('group-discovery').click()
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
