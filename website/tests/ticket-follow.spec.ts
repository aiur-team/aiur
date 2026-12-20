import { expect, test, type Page } from '@playwright/test'

test.beforeEach(async ({page}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
})

async function expectIdleTitle(page:Page) {
  await expect.poll(() => page.evaluate(() => {
    const spans = [...document.querySelectorAll<HTMLElement>('.yardTitle span')]
    if (innerWidth>800) spans.push(document.querySelector('#followTicket')!)
    const sizes = spans.map(s=>s.getBoundingClientRect().width)
    return Math.max(...sizes)-Math.min(...sizes)
  })).toBeLessThan(1)
}

async function expectExploreLink(page:Page) {
  const link=page.locator('.hero a.exploreComponents')
  await expect(link).toBeVisible()
  await expect(link).toHaveAccessibleName('Explore components')
  await expect(link).toHaveAttribute('href','#components')
  const {offset,inset,separate}=await link.evaluate(node=>{
    const hero=node.closest('.hero')!.getBoundingClientRect()
    const button=document.querySelector('#followTicket')!.getBoundingClientRect()
    const box=node.getBoundingClientRect()
    return {
      offset:Math.abs(box.x+box.width/2-hero.x-hero.width/2),
      inset:hero.bottom-box.bottom,
      separate:box.top>=button.bottom||box.left>=button.right
    }
  })
  expect(offset).toBeLessThan(1)
  expect(inset).toBeGreaterThanOrEqual(0)
  expect(inset).toBeLessThan(8)
  expect(separate).toBe(true)
}

test('the headline and primary button align with Explore components centered separately', async ({page}) => {
  await page.goto('/')
  const actions=page.locator('.yardActions')
  const primary=actions.getByRole('button',{name:'Follow a ticket'})
  await expect(primary).toBeVisible()
  await expect(primary).toHaveClass(/\bprimary\b/)
  await expect(actions.getByRole('link')).toHaveCount(0)
  await page.evaluate(() => document.fonts.ready)
  await expect(page.locator('#ticketStory')).toBeHidden()
  await expect(page.locator('.hero #motion')).toHaveCount(0)
  for (const width of [320,390,810,1024,1280,1440,1920]) {
    await page.setViewportSize({width,height:width===1280?720:900})
    await expectIdleTitle(page)
    await expectExploreLink(page)
    const [unit,runtime] = await page.locator('#pitch span').evaluateAll(lines=>lines.map(l=>parseFloat(getComputedStyle(l).fontSize)))
    expect(unit).toBeGreaterThan(runtime)
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  }
})

const labels=['Ingest','Integrate','Plan','Implement','Verify & ship','Measure']

// Revealing a caption must leave every track and the controls in place.
function routeGeometry(page:Page) {
  return page.locator('#routeStops li, .partTrack, .tripControls').evaluateAll(nodes=>nodes.map(node=>{
    const {x,y,width,height}=node.getBoundingClientRect()
    return [x+scrollX,y+scrollY,width,height]
  }))
}

// Compare the painted meter, screen reader values, live machine, selected
// link and caption in one animation frame. Each component has its own weight.
async function progress(page:Page) {
  const state=await page.locator('#routeStops .active').evaluate(row=>{
    const links=[...row.querySelectorAll<HTMLAnchorElement>('[data-part]')]
    const ratio=(e:HTMLElement)=>new DOMMatrixReadOnly(e.style.transform).a
    const total=document.querySelector('#ticketProgress')!
    const chamber=document.querySelector('#factory [data-active]')!
    const caption=row.querySelector('.ticketParts a.now .partLabel')!
    const segments=links.map(link=>({
      weight:Number(link.style.flexGrow),value:ratio(link.querySelector<HTMLElement>('.partTrack span')!)
    }))
    return {
      index:[...row.parentElement!.children].indexOf(row),
      chamber:chamber.getAttribute('data-chamber'),
      working:chamber.querySelector('[data-work]')!.getAttribute('opacity'),
      beacon:document.querySelector('#ticketBeacon')!.textContent,
      footer:document.querySelector('#ticketBeat')!.textContent,
      step:row.querySelector('button')!.getAttribute('aria-current'),
      current:row.querySelector('.now')?.getAttribute('aria-label'),
      caption:getComputedStyle(caption).visibility==='visible'?caption.textContent:null,
      fraction:segments.reduce((n,s)=>n+s.weight*s.value,0)/segments.reduce((n,s)=>n+s.weight,0),
      stage:Number(row.querySelector('[role=progressbar]')!.getAttribute('aria-valuenow')),
      machine:Number(chamber.querySelector('[data-fill]')!.getAttribute('width'))/42,
      overall:Number(total.getAttribute('aria-valuenow')),meter:ratio(total.firstElementChild as HTMLElement),
      percent:document.querySelector('#ticketPercent')!.textContent,
      tread:document.querySelector('#factory [data-tread]')!.getAttribute('patternTransform'),
      otherLoads:[...document.querySelectorAll('#factory [data-load]:not([data-follow-ticket])')]
        .filter(node=>node.getClientRects().length).map(node=>node.getAttribute('transform'))
    }
  })
  expect(state.current).toBeTruthy()
  expect(state.caption).toBe(state.current)
  expect(state.fraction).toBeCloseTo(state.machine,3)
  expect(Math.abs(state.stage-state.fraction*100)).toBeLessThanOrEqual(.501)
  expect(state.meter).toBeCloseTo((state.index+state.fraction)/labels.length,5)
  expect(Math.abs(state.overall-state.meter*100)).toBeLessThan(1.01)
  expect(state.percent).toBe(state.overall+'%')
  return state
}

// Check the actual ink and track layout while the longest names are visible.
async function expectTicketRows(page:Page) {
  await page.locator('#routeStops').evaluate(list=>Promise.all(list.getAnimations({subtree:true}).map(a=>a.finished)))
  const errors=await page.locator('#routeStops li').evaluateAll(rows=>rows.flatMap(row=>{
    const problems:string[]=[]
    const card=row.getBoundingClientRect(),parts=row.querySelector('.ticketParts')!.getBoundingClientRect()
    const summary=row.querySelector('.stepName > span')!.getBoundingClientRect()
    const stage=row.querySelector('.stepName > svg')!.getBoundingClientRect()
    if(parts.width<card.width*.8||summary.bottom>parts.top+1||stage.right>parts.left+1)
      problems.push('Stage layout: '+row.querySelector('button')!.textContent)
    const complete=row.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow')==='100'
    const links=row.querySelectorAll<HTMLAnchorElement>('a[data-part]')
    if(links.length<2)problems.push('Missing component segments')
    for(const link of links){
      const id=link.dataset.part!,entries=document.querySelectorAll(`[data-entry="${id}"]`),entry=entries[0]
      if(entries.length!==1||link.getAttribute('href')!=='/docs/components/'+id){
        problems.push(id+' guide')
        continue
      }
      const label=link.querySelector<HTMLElement>('.partLabel')!
      const icons=link.querySelectorAll('svg'),glyph=icons[0].getBoundingClientRect()
      if(icons.length!==1||!glyph.width||icons[0].querySelector('path')?.getAttribute('d')!==entry.querySelector('path')?.getAttribute('d'))
        problems.push(id+' icon')
      if(label.textContent!==entry.getAttribute('aria-label')||label.textContent!==link.getAttribute('aria-label'))
        problems.push(id+' name')
      if(!complete&&!link.matches('.now,.past'))continue
      const box=link.getBoundingClientRect(),text=label.getBoundingClientRect()
      if(!text.width||getComputedStyle(label).visibility!=='visible'||getComputedStyle(label).opacity!=='1')
        problems.push(id+' hidden')
      if(glyph.left<box.left-1||text.left<glyph.right-1||text.right>box.right+1||text.top<box.top-1||text.bottom>box.bottom+1||
        label.scrollWidth>label.clientWidth+1||label.scrollHeight>label.clientHeight+1)
        problems.push(`${id} clipped at ${innerWidth}px (text ${label.scrollWidth} × ${label.scrollHeight}, space ${label.clientWidth} × ${label.clientHeight})`)
    }
    return problems
  }))
  expect(errors).toEqual([])
}

test('ticket rows keep completed names beside their icons while reading later components', async ({page}) => {
  await page.goto('/')
  await page.locator('#followTicket').click()
  await page.evaluate(()=>document.fonts.ready)
  const first=page.locator('#routeStops li').first()
  const shown=first.locator('.partLabel:visible')
  const names=['Shared Chat','Request','Message Delivery']
  await expect(shown).toHaveText(names.slice(0,2))
  const layout=await routeGeometry(page)
  const upcoming=first.getByRole('link',{name:names[2]})
  await upcoming.hover()
  await expect(shown).toHaveText(names)
  const spacing=await upcoming.evaluate(link=>{
    const box=link.getBoundingClientRect()
    const icon=link.querySelector('svg')!.getBoundingClientRect()
    const label=link.querySelector('.partLabel')!.getBoundingClientRect()
    const track=link.querySelector('.partTrack')!.getBoundingClientRect()
    return Math.min(icon.left-box.left,box.right-label.right,label.top-box.top,box.bottom-track.bottom)
  })
  expect(spacing).toBeGreaterThanOrEqual(3)
  expect(await routeGeometry(page)).toEqual(layout)
  await page.mouse.move(0,0)
  await expect(shown).toHaveText(names.slice(0,2))
  await first.locator('button').focus()
  for(const _ of names)await page.keyboard.press('Tab')
  await expect(upcoming).toBeFocused()
  await expect(shown).toHaveText(names)
  await expect(first.locator('a.now')).toHaveAccessibleName(names[1])
  expect(await routeGeometry(page)).toEqual(layout)
  await page.locator('#routeStops button').last().click()
  await page.mouse.move(0,0)
  await expect(shown).toHaveText(names)
  for(const width of [1280,810,390,320]){
    await page.setViewportSize({width,height:800})
    await expectTicketRows(page)
  }
})

test('reduced motion follows both incoming wagons through all six stations and restores focus', async ({page}) => {
  await page.goto('/')
  const open=page.getByRole('button',{name:'Follow a ticket'})
  const svg=page.locator('#factory > svg')
  const active=svg.locator('[data-active]')
  await expect(open).toBeVisible()
  const original=await svg.evaluateHandle(node=>({
    node,box:node.getAttribute('viewBox'),loads:[...node.querySelectorAll('[data-load]')]
  }))
  await page.evaluate(()=>document.fonts.ready)
  for(const slot of [0,1]){
    await open.click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.locator('#examples')).toHaveCount(0)
    await expect(page.locator('#factory')).toHaveClass(/still/)
    await expect(page.locator('#exitTour')).toBeFocused()
    await expect(page.locator('#promptType')).toHaveText(slot?'Audio prompt':'Text prompt')
    await expect(page.locator('#promptText')).toContainText(slot?'city transit app':'space combat')
    expect(await page.evaluate(()=>document.getAnimations().some(a=>a.id==='guide'))).toBe(false)
    const route=page.locator('#routeStops button')
    await expect(route).toHaveCount(labels.length)
    await expect(page.locator('#routeStops .bypass')).toHaveCount(0)
    const layout=await routeGeometry(page)
    await expect(page.locator('#previousStep')).toBeDisabled()
    const tracked=svg.locator('[data-follow-ticket]')
    await expect(tracked).toHaveCount(1)
    await expect(tracked.locator('use')).toHaveAttribute('href','#yd-cargo-'+slot)
    expect(await original.evaluate(({loads})=>loads.some(e=>e.hasAttribute('data-follow-ticket')))).toBe(true)
    let last=0
    for(const [station,name] of labels.entries()){
      await route.nth(station).click()
      const state=await progress(page)
      expect(state).toMatchObject({
        index:station,chamber:`0 ${Math.floor(station/2)} ${station%2}`,working:'1',
        beacon:name,footer:`Step ${station+1} of 6 ${name}`,step:'step',stage:50
      })
      expect(state.overall).toBe(Math.floor(100*(station+.5)/labels.length))
      expect(state.overall).toBeGreaterThan(last)
      last=state.overall
      expect(await routeGeometry(page)).toEqual(layout)
    }
    await expectTicketRows(page)
    await expect(page.locator('#nextStep')).toBeDisabled()
    await page.keyboard.press('ArrowLeft')
    await expect(route.nth(labels.length-2)).toHaveAttribute('aria-current','step')
    await page.keyboard.press('ArrowRight')
    await expect(route.last()).toHaveAttribute('aria-current','step')
    // Leave at the first midpoint to capture the next wagon’s audio input.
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
  await expect(page.locator('#promptText')).toContainText('city transit app')
  await page.getByRole('button',{name:'Next step'}).click()
  await expect(page.locator('#ticketBeacon')).toHaveText('Integrate')
  await expect(page.locator('#ticketBeat')).toHaveText('Step 2 of 6 Integrate')
  await page.getByRole('button',{name:'Next step'}).click()
  await expect(page.locator('#ticketBeacon')).toHaveText('Plan')
  await page.getByRole('button',{name:'Next step'}).click()
  await expect(page.locator('#ticketBeacon')).toHaveText('Implement')
  await expect(page.locator('#ticketBeat')).toHaveText('Step 4 of 6 Implement')
  await expectTicketRows(page)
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
  await expect(open).toBeFocused()
  await expect(page.locator('#factory')).toHaveClass(/still/)
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
})

// Step the real frame callbacks in a batch so slow painters cannot advance
// the factory between a click and its assertions. Web Animations stay native.
type FrameClock=typeof window & {advanceFrames(ms:number):void}
async function controlFrames(page:Page){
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

test('the factory moves on each display frame and keeps the rails aligned through a tour',async ({page})=>{
  await page.setViewportSize({width:466,height:678})
  await page.emulateMedia({reducedMotion:'no-preference'})
  const advance=await controlFrames(page)
  await page.goto('/')
  const host=page.locator('#factory')
  await expect(host).not.toHaveClass(/still/)
  await advance(1920) // Let the gateways open and the belts start.
  const frames=await host.evaluate(factory=>{
    const tread=factory.querySelector('[data-tread]')!
    const position=()=>tread.getAttribute('patternTransform')
    const positions=[position()]
    for(const hz of [60,60,120,120]){
      (window as FrameClock).advanceFrames(1000/hz)
      positions.push(position())
    }
    return new Set(positions).size
  })
  expect(frames).toBe(5)
  const camera=async ()=>{
    const [floor,train]=await host.evaluate(factory=>['[data-platform]','[data-axle]'].map(selector=>
      factory.querySelector(selector)!.closest('svg')!.getAttribute('viewBox')))
    expect(floor).toBe(train)
    return train
  }
  const wide=await camera()
  await page.locator('#followTicket').click()
  await page.locator('#routeStops button').nth(2).click()
  const stop=await camera()
  expect(stop).not.toBe(wide)
  await page.keyboard.press('Escape')
  await advance(160)
  const returning=await camera()
  expect(returning).not.toBe(stop)
  expect(returning).not.toBe(wide)
  await advance(560)
  expect(await camera()).toBe(wide)
})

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
  // The incoming train has moved, but Ingest has not processed any work yet.
  expect(await progress(page)).toMatchObject({index:0,stage:0,overall:0,meter:0,percent:'0%'})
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
  await page.evaluate(()=>Promise.all(document.getAnimations().filter(a=>a.id==='guide').map(a=>a.finished)))
  await expect(page.locator('.yardTitle p')).toBeVisible()
  await expect(page.locator('#followTicket')).toBeVisible()
  await expectIdleTitle(page)
  await expectExploreLink(page)
  await page.locator('#followTicket').click()
  await expect(page.locator('#promptType')).toHaveText('Image prompt')
  await expect(host.locator('[data-follow-ticket] use')).toHaveAttribute('href','#yd-cargo-2')
  await page.locator('#routeStops button').last().click()
  const painted=()=>page.locator('#ticketProgress').evaluate(bar=>
    bar.firstElementChild!.getBoundingClientRect().width/bar.getBoundingClientRect().width)
  await advance(6400)
  await expect(page.locator('#routeStops li.complete')).toHaveCount(6)
  await expect(page.locator('#ticketPercent')).toHaveText('99%')
  await expect(page.locator('#ticketProgress')).toHaveAttribute('aria-valuenow','99')
  expect(await painted()).toBeCloseTo(.99,4)
  // Observe the first frame the pallet actually sits on a flatcar. The
  // progress display must change on that frame, while the train is stopped.
  const handoff=await host.evaluate(factory=>{
    const clock=window as FrameClock
    const load=factory.querySelector('[data-follow-ticket]')!
    const cars=[...factory.querySelectorAll('[data-axle="44"]')]
    const position=(el:Element)=>el.getAttribute('transform')
    const percent=document.querySelector('#ticketPercent')!
    const beat=document.querySelector('#ticketBeat')!
    for(let i=0;i<60;i++){
      const car=cars.find(c=>position(c)===position(load))
      if(car){
        const landed=position(car),result={percent:percent.textContent,beat:beat.textContent}
        clock.advanceFrames(1600)
        return {...result,departed:position(car)!==landed&&position(car)===position(load)}
      }
      if(percent.textContent!=='99%'||beat.textContent==='Delivered')return 'delivered in midair'
      clock.advanceFrames(40)
    }
    return 'missed the train'
  })
  expect(handoff).toEqual({percent:'100%',beat:'Delivered',departed:true})
  await expect(page.locator('#ticketPercent')).toHaveText('100%')
  await expect(page.getByRole('progressbar',{name:'Ticket progress'})).toHaveAttribute('aria-valuenow','100')
  await expect(page.locator('#ticketBeat')).toHaveText('Delivered')
  expect(await painted()).toBeCloseTo(1,4)
  await expectTicketRows(page)
  await expect(page.locator('#routeStops a.now')).toHaveCount(0)
  await page.getByRole('button',{name:'Replay ticket'}).click()
  await expect(page.locator('#ticketPercent')).toHaveText('0%')
  await expect(page.locator('#routeStops a.past')).toHaveCount(0)
})

test('renamed components keep their guide URLs and aliases in the published directory',async ({page})=>{
  await page.goto('/#components')
  const {components}=await (await page.request.get('/directory.json')).json()
  for(const [id,name,...aliases] of [
    ['main-branch-health','Branch Health','Main Branch Health'],
    ['pr-evidence-check','PR Check','PR Evidence Check'],
    ['build-activity-board','Build UI','Build Activity Board'],
    ['repository-mirror','Repo Events','Repository Mirror','Repository Events'],
    ['elevenlabs-adapter','Voice Adapters','ElevenLabs Adapter','/aiur-voice elevenlabs']
  ]){
    const row=components.find((entry:{id:string})=>entry.id===id)
    expect(row.also).toEqual(expect.arrayContaining(aliases))
    const match=page.locator(`#results [data-entry="${id}"]`)
    await expect(match).toHaveAccessibleName(name)
    await match.click()
    await expect(page.locator('#componentName')).toHaveText(name)
    await expect(page.locator('#results')).toBeHidden()
    await expect(page.getByRole('link',{name:'Read docs',exact:true})).toHaveAttribute('href','/docs/components/'+id)
    if(id==='elevenlabs-adapter')await expect(page.locator('#about code').first()).toHaveText('/aiur-voice adapters')
    await page.getByRole('button',{name:'Close component'}).click()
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
  await expect(page.locator('#results')).toBeHidden()
  await expect(page.locator('#mapLegend')).toBeVisible()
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
  await expect(page.locator('#results')).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(page.locator('#results')).toBeVisible()
  await expect(page.locator('#mapSvg [data-id="group-discovery"]')).toBeFocused()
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
