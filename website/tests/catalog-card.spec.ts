import { expect, test } from '@playwright/test'

test.use({ contextOptions: { reducedMotion: 'reduce' } })

test('the selected component replaces the list with a glass card and its own illustrated example', async ({ page })=>{
  await page.goto('/#component/notification-rules')
  const card = page.getByRole('article',{name:'Notification Rules'})
  await expect(card).toBeInViewport()
  await expect(card).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(card.getByRole('button',{name:'Close component'})).toBeFocused()
  const effect=await card.evaluate(el=>{
    const style=getComputedStyle(el)
    const rim=getComputedStyle(el,'::before')
    const backdrop=document.querySelector('#drift')!
    return {covers:backdrop.getBoundingClientRect().bottom >= el.getBoundingClientRect().bottom-1,
      blur:style.backdropFilter,edge:parseFloat(style.borderRadius),image:style.backgroundImage,fill:style.backgroundColor,
      border:style.borderWidth,shadow:style.boxShadow,
      rim:rim.backgroundImage.includes('linear-gradient')&&rim.padding==='1px'&&rim.pointerEvents==='none'&&rim.maskComposite.startsWith('exclude')}
  })
  expect(effect.covers).toBe(true)
  expect(effect.blur).toContain('blur(')
  expect(effect.edge).toBeGreaterThan(10)
  expect(effect.image).toBe('none')
  expect(effect.shadow).toBe('none')
  expect(effect.border).toBe('0px')
  expect(effect.rim).toBe(true)
  expect(parseFloat(effect.fill.split(',')[3])).toBeLessThan(.35)
  await expect(card.getByRole('list',{name:'Example'}).getByRole('listitem')).toHaveText([
    'Build passed','Quiet hours','Phone stays quiet'
  ])
  await expect(card.locator('code')).toHaveText(['/aiur-devices notify','previewNotice'])
  await expect(card.locator('.unitCommands dt')).toHaveText(['Skill','Library'])
  await expect(card).not.toContainText('Proposed skill')
  await expect(card.locator('[data-direction="out"] a')).toHaveText('Message Bus')
  await expect(card.locator('[data-direction="in"] a')).toHaveText('Push Relay')
  await expect(page.locator('#results')).toBeHidden()
  await expect(page.locator('.guideLink')).toBeHidden()
  const docs = card.getByRole('link',{name:'Read docs'})
  await expect(docs).toHaveAttribute('href','/docs/components/notification-rules')
  await expect(card.locator('a:not([href^="#"])')).toHaveCount(1)
  for(const width of [1440,1280,1024,820,390,320]){
    await page.setViewportSize({width,height:850})
    const positions=await card.evaluate(el=>{
      const box=el.getBoundingClientRect()
      const left=el.querySelector('.unitIntro')!.getBoundingClientRect()
      const right=el.querySelector('ol')!.getBoundingClientRect()
      const link=el.querySelector('.unitDocs')!.getBoundingClientRect()
      const map=document.querySelector('#mapStage')!.getBoundingClientRect()
      const bar=document.querySelector('.mapBar')!.getBoundingClientRect()
      const row=document.querySelector('#mapBody')!.getBoundingClientRect()
      const [outgoing,incoming]=Array.from(el.querySelectorAll('.edgeList>div'),node=>node.getBoundingClientRect())
      const labelsAbove=Array.from(el.querySelectorAll('.edgeList>div')).every(group=>
        group.querySelector('dt')!.getBoundingClientRect().bottom<=group.querySelector('a')!.getBoundingClientRect().top)
      return {fits:el.scrollWidth<=el.clientWidth+1&&box.width<=innerWidth,
        docs:link.top>=right.bottom&&Math.abs(link.right-right.right)<1&&box.bottom-link.bottom<28,
        inIntro:incoming.right<=left.right+1&&outgoing.top>=el.querySelector('code')!.getBoundingClientRect().bottom,
        edges:labelsAbove&&outgoing.right<incoming.left&&Math.abs(outgoing.width-incoming.width)<1,
        filters:bar.bottom<=box.top&&Math.abs(bar.left-box.left)<1,
        sideBySide:map.right<box.left&&Math.abs((map.top+map.bottom)-(row.top+row.bottom))<2,
        share:box.width/row.width,
        layout:right.left>=left.right?'beside':right.top>=left.bottom?'below':'overlapping'}
    })
    expect(positions).toMatchObject({fits:true,docs:true,inIntro:true,edges:true,filters:true,sideBySide:width>800,layout:width>=1280?'beside':'below'})
    if(width>=1024)expect(positions.share).toBeCloseTo(2/3,1)
    if(width<800)expect(positions.share).toBeCloseTo(1)
  }
})

test('skill and CLI have separate captions with no redundant interface list',async({page})=>{
  await page.goto('/#component/run-snapshots')
  const card=page.locator('#finder')
  const commands=card.locator('.unitCommands')
  await expect(commands.locator('dt')).toHaveText(['Skill','CLI'])
  await expect(commands.locator('code')).toHaveText(['/aiur-monitor snapshot','aiur run show'])
  await expect(commands.locator('svg')).toHaveCount(0)
  await expect(card.getByLabel('Interfaces')).toHaveCount(0)
  for(const width of [1280,390,320]){
    await page.setViewportSize({width,height:810})
    const columns=await commands.locator('div').evaluateAll(groups=>groups.map(group=>{
      const label=group.querySelector('dt')!.getBoundingClientRect()
      const code=group.querySelector('code')!.getBoundingClientRect()
      return {above:label.bottom<=code.top,left:code.left,right:code.right,top:label.top,bottom:code.bottom}
    }))
    expect(columns.every(c=>c.above)).toBe(true)
    if(width>=1280) expect(columns[0].right).toBeLessThan(columns[1].left)
    else expect(columns[0].right<columns[1].left || columns[0].bottom<columns[1].top).toBe(true)
  }
  await page.locator('.mapNode[data-id=configuration-optimizer] circle').click()
  const heading=await card.getByRole('heading').boundingBox()
  const close=await card.getByRole('button',{name:'Close component'}).boundingBox()
  expect(heading!.x+heading!.width).toBeLessThan(close!.x)
})

test('library functions have values and other interfaces are named pills',async({page})=>{
  await page.goto('/#component/host-capacity')
  const card=page.locator('#finder')
  await expect(card.locator('.unitCommands dt')).toHaveText(['Skill','Library'])
  await expect(card.locator('code')).toHaveText(['/aiur-run capacity','admit'])
  await expect(card.getByLabel('Interfaces')).toHaveCount(0)
  await page.locator('.mapNode[data-id=build-activity-board] circle').click()
  const interfaces=card.getByRole('group',{name:'Interfaces'})
  await expect(interfaces.locator('dt')).toHaveText('Interfaces')
  await expect(interfaces.locator('dd span')).toHaveText(['Dashboard','Embed'])
  await expect(card.locator('dt svg')).toHaveCount(0)
  await expect(interfaces.locator('dd span').first()).toHaveCSS('background-color',/^(?!rgba\(0, 0, 0, 0\))/)
  await expect(card.locator('.unitCommands dt')).toHaveText(['Skill'])
})

test('narrow cards wrap whole commands before splitting function names',async({page})=>{
  await page.goto('/#component/group-usage')
  for(const width of [320,390,1280]){
    await page.setViewportSize({width,height:830})
    const fields=page.locator('.unitCommands code')
    await expect(fields).toHaveCount(3)
    expect(await fields.evaluateAll(items=>items.filter(el=>{
      const range=document.createRange()
      range.selectNodeContents(el)
      return range.getClientRects().length>1
    }).map(el=>el.textContent))).toEqual([])
  }
})

test('categories follow the circle and five violet steps gain contrast toward Code',async({page})=>{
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
    expect(colors.every(c=>hue(c)>=265&&hue(c)<=290)).toBe(true)
    const steps=colors.map(contrast)
    expect(steps.every((c,i)=>i===0||c>steps[i-1])).toBe(true)
    expect(Math.min(...steps,...categories.map(contrast))).toBeGreaterThanOrEqual(4.5)
  }
})

test('Agent Runner separates its proposed features from workspace and ticket ownership',async({page})=>{
  await page.goto('/#component/group-runner')
  const card=page.locator('#finder')
  const features=card.locator('.runnerFeatures')
  await expect(card.locator('.previewTag')).toHaveText('V1 proposal')
  await expect(card.locator('.unitIntro p')).toHaveText(/workspace you provide/)
  const list=features.getByRole('list',{name:'Features'})
  await expect(list.getByRole('listitem')).toHaveText([/Launch once.*retry/,/Enforce tool and time limits/,/Reconnect or stop the same run/])
  await expect(features.locator('svg')).toHaveCount(0)
  await expect(features).toContainText('Workspace Manager can prepare a checkout.')
  await expect(features).toContainText('Ticket Handling tracks ticket status.')
  const progress=card.locator('.runEvents path')
  const telemetry=card.locator('.edgeList a[href="#component/group-telemetry"] path')
  await expect(progress).toBeVisible()
  await expect(telemetry).toBeVisible()
  expect(await progress.getAttribute('d')).not.toBe(await telemetry.getAttribute('d'))
  await page.evaluate(()=>document.fonts.ready)
  for(const width of [1440,1024,390,320]){
    await page.setViewportSize({width,height:770})
    const bounds=await card.evaluate(el=>{
      const box=(s:string)=>el.querySelector(s)!.getBoundingClientRect()
      const text=box('.runnerFeatures'),diagram=box('.runDiagram')
      return {fits:el.scrollWidth<=el.clientWidth+1&&el.clientWidth<=innerWidth,
        beside:diagram.left>=text.right,
        stacked:text.bottom<=diagram.top&&diagram.bottom<=box('.unitCommands').top,
        brief:[...el.querySelectorAll('.runnerFeatures li')].every(li=>
          li.getBoundingClientRect().height<=parseFloat(getComputedStyle(li).lineHeight)+1)}
    })
    expect(bounds).toMatchObject({fits:true,brief:true,...(width===1440?{beside:true}:{stacked:true})})
  }
  for(const [id,name] of [['workspace-manager','Workspace Manager'],['group-tickets','Ticket Handling']]){
    await features.getByRole('link',{name}).click()
    await expect(page).toHaveURL(new RegExp('#component/'+id+'$'))
    await expect(card.locator('h2')).toHaveText(name)
    await expect(features).toHaveCount(0)
    await page.goBack()
    await expect(card.locator('h2')).toHaveText('Agent Runner')
  }
})

test('proposed routes stay distinct from the skill and follow the selected component',async({page})=>{
  await page.goto('/#component/request')
  const card=page.locator('#finder')
  await expect(card.locator('code')).toHaveText(['/aiur-request','aiur request open'])
  await expect(card.getByLabel('Interfaces')).toContainText('Dashboard')
  await expect(card.getByLabel('Interfaces')).toContainText('SDK')
  await expect(card.getByLabel('Interfaces')).not.toContainText('CLI')
  await page.locator('.mapNode[data-id=group-runner] circle').click()
  await expect(card.locator('.unitCommands dt')).toHaveText(['Skill','CLI'])
  await expect(card.locator('code')).toHaveText(['/aiur-agent-run run','aiur agent run'])
  await expect(card.getByLabel('Interfaces')).toHaveCount(0)
  const diagram=card.getByRole('img',{name:/prompt.*workspace.*progress events.*reconnect.*cancel.*exit status/i})
  await expect(diagram).toBeVisible()
  await expect(diagram.locator('.runRoom')).toContainText('Agent')
  await expect(diagram.locator('.runRoom')).toContainText('Workspace')
  await expect(diagram.locator('.runCaller')).toHaveText('Your app')
  await expect(diagram.locator('.runEvents')).toHaveText('Progress')
  await expect(diagram.locator('.runWire .flow')).toHaveCount(5)
  await expect(diagram.locator('.runWire .tip')).toHaveCount(5)
  await expect(diagram).not.toContainText(/Edit files|Run tests|Role|limits|Live|Reconnect|Cancel/)
  const peers = card.locator('.edgeList a')
  const backgrounds = await peers.evaluateAll(nodes => nodes.map(el => getComputedStyle(el).backgroundColor))
  expect(new Set(backgrounds).size).toBe(3)
  expect(backgrounds[0]).not.toBe(backgrounds[1])
  expect(backgrounds[1]).toBe(backgrounds[2])
  await expect(diagram.locator('.runResults li')).toHaveText(['Output','Summary','Exit status'])
  for(const width of [1440,1280,1200,860,640,390,320]){
    await page.setViewportSize({width,height:780})
    expect(await diagram.evaluate(el=>{
      const box=(s:string)=>el.querySelector(s)!.getBoundingClientRect()
      const room=box('.runRoom')
      return el.scrollWidth<=el.clientWidth+1 && el.clientWidth<=innerWidth &&
        box('.runCaller').bottom<room.top && box('.runInput').right<room.left &&
        box('.runResults').left>room.right && box('.runEvents').bottom<=room.top
    })).toBe(true)
  }
  expect(await diagram.evaluate(el=>el.getAnimations({subtree:true}).length)).toBe(0)
  await page.emulateMedia({reducedMotion:'no-preference'})
  await expect.poll(() => diagram.evaluate(el => el.getAnimations({subtree:true})
    .filter(a => a instanceof CSSAnimation && a.animationName === 'runPulse').length)).toBe(5)
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.setViewportSize({width:1280,height:720})
  await page.locator('.mapNode[data-id=group-testing] circle').click()
  await expect(card.locator('[data-direction=out] a')).toHaveCount(39)
  await expect(card.locator('details')).not.toHaveAttribute('open')
  await card.locator('summary').click()
  await expect(card.locator('[data-direction=out] a').last()).toBeVisible()
  await expect(card).not.toContainText('\u00b7')
})
