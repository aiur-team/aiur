import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'

const { plan, saved } = JSON.parse(readFileSync('../public/build/snapshot.json', 'utf8'))
const edges = plan.tickets.reduce((n: number, t: {need: number[]}) => n+t.need.length, 0)
const total = plan.tickets.length

// These fixtures serve an incremental public feed. Their meaning must stay
// the same when this revision is rebuilt long after its snapshot was saved.
test.beforeEach(async ({page})=>{
  await page.clock.setFixedTime(new Date(Date.parse(saved.checked)+60_000))
})

for (const width of [1440, 390]) test('Build progress stays navigable at ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: width===390 ? 844 : 925 })
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  await page.route('https://api.github.com/**', r => r.abort())
  await page.goto('./v1/build-order')
  const frame = page.frameLocator('.build-example iframe')
  await expect(frame.locator('.ms')).toHaveCount(plan.stages.length)
  await expect(frame.locator('.tile')).toHaveCount(total)
  await expect(frame.locator('#totals strong')).toHaveText(saved.issues.filter((i:{complete:boolean})=>i.complete).length + ' / ' + total)
  expect(await frame.locator('body').evaluate(el=>el.scrollWidth <= el.clientWidth)).toBe(true)
  if (process.env.AIUR_DOC_CAPTURE) await page.screenshot({path:process.env.AIUR_DOC_CAPTURE+'/docs-board-'+width+'.png'})
  await frame.locator('[data-pick="9064"]').first().click()
  await expect(frame.getByRole('dialog')).toBeVisible()
  await expect(frame.getByRole('link',{name:'GitHub issue'})).toHaveAttribute('href','https://github.com/aiur-team/aiur/issues/9064')
  await expect(frame.locator('[data-chain="9064"]')).toBeVisible()
  await expect(page).toHaveURL(/ticket=9064/)
  await frame.locator('[data-chain]').click()
  await expect(frame.locator('.mark[data-id="9064"]')).toHaveCount(1)
  await expect(frame.locator('.mark[data-id="9061"]')).toHaveCount(1)
  await frame.locator('#active [data-reset]').click()
  await expect(frame.locator('.mark')).toHaveCount(total)
  await expect(frame.locator('[data-from]')).toHaveCount(edges)
  if (process.env.AIUR_DOC_CAPTURE) await page.screenshot({path:process.env.AIUR_DOC_CAPTURE+'/docs-map-'+width+'.png'})
  await frame.locator('#critical').click()
  await expect(frame.locator('.mark')).toHaveCount(plan.critical.length)
  await frame.locator('#critical').click()
  await frame.locator('[data-zoom="90"]').click()
  await expect(frame.locator('.mark[data-id="9061"]')).toContainText('#9061')
  await frame.locator('[data-mode="list"]').click()
  await expect(frame.locator('.ticket-line')).toHaveCount(total)
  await frame.locator('#query').fill('#9184')
  await expect(frame.locator('.ticket-line')).toHaveCount(1)
  await expect(frame.locator('.ticket-line')).toContainText('Analytics')
  await frame.locator('#refresh').click()
  await expect(frame.locator('#warn')).toContainText('last complete snapshot')
  await expect(frame.locator('.ticket-line')).toHaveCount(1)
  expect(errors).toEqual([])
})

test('A merged PR never closes an open issue, and partial refreshes keep prior evidence', async ({page})=>{
  let second=false
  const at='2099-12-26T00:00:00Z'
  await page.route('https://api.github.com/**', async r => {
    expect(r.request().method()).toBe('GET')
    const url=new URL(r.request().url())
    if(second && url.pathname.endsWith('/pulls')) return r.fulfill({status:429,body:'limited'})
    const json = url.pathname.endsWith('/issues') ? [{
      number:9064, state:second?'closed':'open', state_reason:second?'completed':null, updated_at:at,
      labels:[{name:'agent:blocked'}]
    }] : [{number:99999, base:{ref:'v1'}, head:{ref:'build/9064-fix'}, updated_at:at, merged_at:at, state:'closed'}]
    await r.fulfill({json})
  })
  await page.goto('./v1/build-order#build?ticket=9064')
  const frame=page.frameLocator('.build-example iframe')
  await expect(frame.getByRole('dialog')).toBeVisible()
  await frame.locator('[data-close]').click()
  await frame.locator('#refresh').click()
  await expect(frame.locator('#stamp')).toContainText('Updated')
  await frame.locator('#view [data-pick="9064"]').click()
  await expect(frame.locator('#detail .state')).toHaveText('Blocked')
  await expect(frame.locator('#detail')).toContainText('#99999 / Merged')
  await frame.locator('[data-close]').click()
  second=true
  await frame.locator('#refresh').click()
  await expect(frame.locator('#warn')).toContainText('rate limit')
  await expect(frame.locator('.tile[data-id="9064"] .state')).toHaveText('Blocked')
  await page.reload()
  await expect(frame.locator('#warn')).toContainText('rate limit')
  await frame.locator('#view [data-pick="9064"]').click()
  await expect(frame.locator('#detail')).toContainText('#99999 / Merged')
  await expect(frame.locator('#detail .state')).toHaveText('Blocked')
})

for (const width of [1440, 320]) test('Standalone dashboard and architecture guide at '+width, async ({page})=>{
  await page.setViewportSize({width,height:width===320?700:944})
  const errors:string[]=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('https://api.github.com/**', route=>route.fulfill({json:[]}))
  await page.goto('./build/index.html')
  await expect(page.locator('.tile')).toHaveCount(total)
  await expect(page.getByRole('heading',{level:1})).toHaveText('Build order')
  await expect(page.getByRole('link',{name:'How this works'})).toHaveAttribute('href','guide/index.html')
  await page.locator('#refresh').click()
  await expect(page.locator('#stamp')).toContainText('Updated')
  if(process.env.AIUR_DOC_CAPTURE)await page.screenshot({path:process.env.AIUR_DOC_CAPTURE+'/solo-board-'+width+'.png'})
  await page.locator('[data-mode="dag"]').click()
  await expect(page.locator('.mark')).toHaveCount(total)
  const viewport=page.locator('.bo-scroll')
  expect(await viewport.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(2)
  await page.locator('#tt').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme','light')
  if(process.env.AIUR_DOC_CAPTURE)await page.screenshot({path:process.env.AIUR_DOC_CAPTURE+'/light-map-'+width+'.png'})
  await page.goto('./build/guide/index.html')
  await expect(page.locator('details.sec')).toHaveCount(7)
  await expect(page.locator('body')).not.toContainText(/template|T-0[1-9]/i)
  await page.locator('#tt').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark')
  for(const section of await page.locator('details.sec').all()){
    const summary=section.locator(':scope > summary')
    if(await section.getAttribute('open')!==null)await summary.click()
    await summary.click()
    await expect(section).toHaveAttribute('open','')
    expect(await page.locator('html').evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(2)
  }
  await page.locator('button[data-proto=rpc]').click()
  await expect(page.locator('.ep summary .rpc').first()).toBeVisible()
  await page.locator('button[data-proto=http]').click()
  await expect(page.locator('.ep summary .http').first()).toBeVisible()
  const node=page.locator('.bo-node[data-id="9062"]')
  await node.hover()
  await expect(page.locator('.bo-wires .hl')).toHaveCount(2)
  await node.locator('button').click()
  await expect(node).toHaveClass(/pinned/)
  if(process.env.AIUR_DOC_CAPTURE)await page.screenshot({path:process.env.AIUR_DOC_CAPTURE+'/guide-'+width+'.png'})
  await node.locator('button').click()
  await expect(node).not.toHaveClass(/pinned/)
  if(width===320){
    await page.locator('.tk').first().locator('summary').click()
    await page.locator('.tk .tkb a').first().click()
    await expect(page.locator('dialog .drawer-controls')).toContainText('#9061')
  }else{
    await page.locator('.cta').first().click()
    await expect(page.locator('.mark')).toHaveCount(total)
  }
  expect(errors).toEqual([])
})
