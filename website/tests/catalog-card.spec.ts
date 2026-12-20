import { expect, test } from '@playwright/test'

test('the selected component has a still glass card with its own illustrated example', async ({ page })=>{
  await page.goto('/#component/notification-rules')
  const card = page.getByRole('article',{name:'Notification Rules'})
  await expect(card).toBeInViewport()
  await expect(card).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(card.getByRole('button',{name:'Close component'})).toBeFocused()
  const effect=await card.evaluate(el=>{
    const style=getComputedStyle(el)
    const backdrop=document.querySelector('#drift')!
    return {still:backdrop.getBoundingClientRect().bottom <= el.getBoundingClientRect().top,
      blur:style.backdropFilter,edge:parseFloat(style.borderRadius),image:style.backgroundImage,fill:style.backgroundColor,
      border:style.borderWidth,shadow:style.boxShadow}
  })
  expect(effect.still).toBe(true)
  expect(effect.blur).toContain('blur(')
  expect(effect.edge).toBeGreaterThan(10)
  expect(effect.image).toBe('none')
  expect(effect.shadow).toBe('none')
  expect(effect.border).toBe('0px')
  expect(parseFloat(effect.fill.split(',')[3])).toBeLessThan(.35)
  await expect(card.getByRole('list',{name:'Example'}).getByRole('listitem')).toHaveText([
    'Build passed','Quiet hours','Phone stays quiet'
  ])
  await expect(card.locator('code')).toHaveText(['/aiur-devices notify'])
  await expect(card).not.toContainText('Proposed skill')
  await expect(card.locator('[data-direction="out"] a')).toHaveText('Message Bus')
  await expect(card.locator('[data-direction="in"] a')).toHaveText('Push Relay')
  for(const width of [1440,820,390,320]){
    await page.setViewportSize({width,height:850})
    const positions=await card.evaluate(el=>{
      const box=el.getBoundingClientRect()
      const left=el.querySelector('code')!.getBoundingClientRect()
      const right=el.querySelector('ol')!.getBoundingClientRect()
      return {fits:el.scrollWidth<=el.clientWidth+1&&box.width<=innerWidth,
        layout:right.left>=left.right?'beside':right.top>=left.bottom?'below':'overlapping'}
    })
    expect(positions).toEqual({fits:true,layout:width>820?'beside':'below'})
  }
})

test('proposed routes stay distinct from the skill and follow the selected component',async({page})=>{
  await page.goto('/#component/request')
  const card=page.locator('#finder')
  await expect(card.locator('code')).toHaveText(['/aiur-request','aiur request open'])
  await expect(card.getByLabel('Interfaces')).toContainText('Dashboard')
  await expect(card.getByLabel('Interfaces')).toContainText('SDK')
  await page.locator('[data-entry=group-runner]').click()
  await expect(card.locator('code').last()).toHaveText('aiur agent run')
  await expect(card.getByLabel('Interfaces')).not.toContainText('Dashboard')
  const diagram=card.getByRole('img',{name:/prompt.*agent.*workspace.*events.*final answer.*exit record/i})
  await expect(diagram).toBeVisible()
  await expect(diagram.locator('.runRoom')).toContainText('Agent')
  await expect(diagram.locator('.runRoom')).toContainText('Workspace')
  await expect(diagram.locator('.runResults li')).toHaveText(['Events','Final answer','Exit record'])
  for(const width of [1440,860,640,390,320]){
    await page.setViewportSize({width,height:780})
    expect(await diagram.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.clientWidth<=innerWidth)).toBe(true)
  }
  await page.emulateMedia({reducedMotion:'reduce'})
  expect(await diagram.evaluate(el=>el.getAnimations({subtree:true}).length)).toBe(0)
  await page.setViewportSize({width:1280,height:720})
  await page.locator('[data-entry=group-testing]').click()
  await expect(card.locator('[data-direction=out] a')).toHaveCount(39)
  await expect(card.locator('details')).not.toHaveAttribute('open')
  await card.locator('summary').click()
  await expect(card.locator('[data-direction=out] a').last()).toBeVisible()
  await expect(card).not.toContainText('\u00b7')
})
