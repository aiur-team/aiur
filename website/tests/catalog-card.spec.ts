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

test('determinism uses a neutral ramp apart from the six category hues',async({page})=>{
  await page.goto('/#components')
  const scale=page.locator('.mapScale button')
  await expect(scale).toHaveCount(5)
  for (const theme of ['dark','light']) {
    await page.evaluate(t=>{document.documentElement.dataset.theme=t},theme)
    const colors=await scale.evaluateAll(items=>items.map(item=>getComputedStyle(item).color.match(/\d+/g)!.map(Number)))
    expect(colors.every(rgb=>Math.max(...rgb)-Math.min(...rgb)<=26)).toBe(true)
    const steps=colors.map(([r])=>r)
    expect(new Set(steps).size).toBe(5)
    expect(steps).toEqual([...steps].sort((a,b)=>theme==='dark'?a-b:b-a))
    const hues=await page.locator('#results .mapGroup h3').evaluateAll(items=>items.map(item=>getComputedStyle(item).color))
    expect(new Set(hues).size).toBe(6)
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
  await expect(card.locator('code').last()).toHaveText('agent.resolveRole')
  await expect(card.locator('code').nth(1)).toHaveText('aiur agent run')
  await expect(card.getByLabel('Interfaces')).toHaveCount(0)
  const diagram=card.getByRole('img',{name:/prompt.*agent.*workspace.*events.*final answer.*exit record/i})
  await expect(diagram).toBeVisible()
  await expect(diagram.locator('.runRoom')).toContainText('Agent')
  await expect(diagram.locator('.runRoom')).toContainText('Workspace')
  await expect(diagram.locator('.runResults li')).toHaveText(['Events','Final answer','Exit record'])
  for(const width of [1440,1280,1200,860,640,390,320]){
    await page.setViewportSize({width,height:780})
    expect(await diagram.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.clientWidth<=innerWidth)).toBe(true)
  }
  expect(await diagram.evaluate(el=>el.getAnimations({subtree:true}).length)).toBe(0)
  await page.setViewportSize({width:1280,height:720})
  await page.locator('.mapNode[data-id=group-testing] circle').click()
  await expect(card.locator('[data-direction=out] a')).toHaveCount(39)
  await expect(card.locator('details')).not.toHaveAttribute('open')
  await card.locator('summary').click()
  await expect(card.locator('[data-direction=out] a').last()).toBeVisible()
  await expect(card).not.toContainText('\u00b7')
})
