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
  const cards = frame.locator('.tile')
  await expect(cards).toHaveCount(total)
  await expect(frame.locator('#warn')).toContainText('last complete snapshot')
  await expect(cards.first()).toBeInViewport({ ratio: .5 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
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
  const rows = frame.locator('.ticket-line')
  await expect(rows).toHaveCount(total)
  await rows.last().click()
  await expect(frame.getByRole('link',{name:'GitHub issue'})).toHaveAttribute('href',
    'https://github.com/aiur-team/aiur/issues/' + plan.tickets.at(-1).n)
  await frame.getByRole('button', {name:'Close ticket'}).click()
  await frame.locator('#query').fill('#9184')
  await expect(frame.locator('.ticket-line')).toHaveCount(1)
  await expect(frame.locator('.ticket-line')).toContainText('Analytics')
  await frame.locator('#refresh').click()
  await expect(frame.locator('#warn')).toContainText('last complete snapshot')
  await expect(frame.locator('.ticket-line')).toHaveCount(1)
  await frame.locator('#status').selectOption('done')
  const all = frame.getByRole('button', {name:'All tickets',exact:true})
  await expect(all).toHaveAttribute('aria-pressed','false')
  await all.click()
  await expect(all).toHaveAttribute('aria-pressed','true')
  await expect(frame.locator('#status')).toHaveValue('')
  await expect(rows).toHaveCount(total)
  await expect(frame.locator('#query')).toHaveValue('')
  await expect(page).toHaveURL(/#list$/)
  expect(errors).toEqual([])
})

test('Dashboard can return to the full list when the previous plan was filtered', async ({page})=>{
  await page.route('https://api.github.com/**', route=>route.abort())
  await page.goto('./v1/build-order#list?q=9064')
  const rows = page.frameLocator('.build-example iframe').locator('.ticket-line')
  await expect(rows).toHaveCount(1)
  await page.locator('.dashboard-header a[href="#dashboard"]').click()
  const all = page.getByRole('link', {name:'All tickets',exact:true})
  await expect(all).toHaveAttribute('href','#list')
  await all.click()
  await expect(page).toHaveURL(/#list$/)
  await expect(rows).toHaveCount(total)
})

test('On a phone, trace a single remaining prerequisite and see all four unfinished states', async ({page})=>{
  await page.setViewportSize({width:320,height:760})
  const open=new Set([9076,9119,9133,9064,9318])
  const issues=saved.issues.map(({n}:{n:number})=>({
    n, closed:!open.has(n), complete:!open.has(n), time:saved.checked, percent:null,
    tags:n===9064?['agent:blocked']:['human:todo']
  }))
  const prs=[{n:9076,number:10000,draft:true,merged:false}]
  await page.route('**/build/snapshot.json', r=>r.fulfill({json:{plan,saved:{...saved,issues,prs}}}))
  await page.route('https://api.github.com/**', r=>r.abort())
  await page.goto('./v1/build-order#list?ticket=9076')
  const frame=page.frameLocator('.build-example iframe')
  const dialog=frame.getByRole('dialog')
  await expect(dialog).toBeVisible()
  const stats=frame.locator('#totals .stats')
  await expect(frame.locator('#progress-details')).toBeHidden()
  await expect(stats.locator('button')).toHaveCount(4)
  const last=dialog.locator('section').filter({hasText:'Waiting only on #9076'})
  await expect(last.locator('[data-pick]')).toHaveCount(1)
  await last.locator('[data-pick="9119"]').click()
  await expect(page).toHaveURL(/ticket=9119/)
  await expect(dialog.getByRole('heading',{name:/Unfinished prerequisites/})).toHaveText(/1$/)
  await dialog.locator('[data-pick="9076"]').click()
  await expect(dialog.locator('[data-pick="9133"]')).toHaveCount(1)
  await dialog.getByRole('button',{name:'Close ticket'}).click()
  await frame.locator('#breakdown').click()
  await expect(stats).toBeVisible()
  expect(await stats.evaluate(el=>el.scrollWidth<=el.clientWidth && el.scrollHeight<=el.clientHeight)).toBe(true)
})

test('Additional review states never hide the other progress counts', async ({page})=>{
  const labels=['blocked','working','merging','paused','human-review','rework','todo','todo']
  const issues=saved.issues.map(({n}:{n:number},i:number)=>({
    n,closed:i>=labels.length,complete:i>=labels.length,time:saved.checked,percent:null,
    tags:i<labels.length?['agent:'+labels[i]]:[]
  }))
  const prs=[{n:issues[7].n,number:10000,draft:true,merged:false}]
  await page.route('**/build/snapshot.json', r=>r.fulfill({json:{plan,saved:{...saved,issues,prs}}}))
  await page.route('https://api.github.com/**', r=>r.abort())
  await page.goto('./build/index.html')
  const stats=page.locator('#totals .stats')
  await expect(stats.locator('button')).toHaveCount(8)
  for(const width of [320,390,590,768]){
    await page.setViewportSize({width,height:640})
    expect(await stats.evaluate(el=>el.scrollWidth<=el.clientWidth && el.scrollHeight<=el.clientHeight)).toBe(true)
  }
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

test('A pause survives the removal of a blocker and a later offline reload', async ({page})=>{
  await page.setViewportSize({width:320,height:650})
  const id=9061
  const checked=new Date(Date.parse(saved.checked)+30_000).toISOString()
  const fallback=(tags:string[])=>({
    ...saved, prs:[], issues:saved.issues.map((row:{n:number})=>row.n!==id ? row :
      {n:id,time:saved.checked,closed:false,complete:false,tags,percent:null}),
  })
  const legacy={sha:plan.sha,saved:{...fallback(['donate:open']),checked}}
  await page.addInitScript(value=>localStorage.setItem('aiur.build.status.v1',value),JSON.stringify(legacy))
  await page.route('**/build/snapshot.json', r=>r.fulfill({json:{
    plan,saved:fallback(['aiur:blocked','aiur:paused','donate:open'])
  }}))
  let online=false
  await page.route('https://api.github.com/**', r=>{
    if(!online)return r.fulfill({status:429,body:'limited'})
    const issue={number:id,state:'open',updated_at:checked,labels:['aiur:paused','donate:open']}
    return r.fulfill({json:new URL(r.request().url()).pathname.endsWith('/issues')?[issue]:[]})
  })
  await page.goto('./v1/build-order#list?ticket='+id)
  const frame=page.frameLocator('.build-example iframe')
  await expect(frame.locator('#warn')).toContainText('rate limit')
  await expect(frame.locator('#detail .state')).toHaveText('Blocked and Paused')
  await expect(frame.getByRole('dialog')).toContainText('Both holds must clear')
  await frame.locator('[data-close]').click()
  const row=frame.locator('.ticket-line[data-pick="9061"]')
  await expect(row).toHaveAccessibleName(/Blocked and paused/)
  await frame.locator('#breakdown').click()
  const stats=frame.locator('.stats')
  await expect(stats.locator('[data-status=held]')).toHaveCount(1)
  const counts=await stats.locator('button b').allTextContents()
  const incomplete=fallback([]).issues.filter((i:{complete:boolean})=>!i.complete).length
  expect(counts.reduce((sum,n)=>sum+Number(n),0)).toBe(incomplete)
  await expect(stats.locator('[data-status=paused],[data-status=blocked]')).toHaveCount(0)
  await stats.locator('[data-status=held]').click()
  for(const condition of ['held','blocked','paused']){
    await frame.locator('#status').selectOption(condition)
    await expect(row).toHaveCount(1)
    await expect(row.locator('.state')).toHaveText('Blocked and Paused')
  }
  online=true
  await frame.locator('#refresh').click()
  await expect(row.locator('.state')).toHaveText('Paused')
  online=false
  await page.reload()
  await expect(frame.locator('#warn')).toContainText('rate limit')
  await expect(row.locator('.state')).toHaveText('Paused')
})

test('A short landscape screen can scroll past the filters to the graph', async ({page})=>{
  await page.setViewportSize({width:480,height:320})
  await page.route('https://api.github.com/**', r=>r.abort())
  await page.goto('./build/index.html#dag?chain=9076')
  await expect(page.locator('#warn')).toBeVisible()
  const canvas=page.locator('.bo-scroll')
  await expect(canvas).toBeAttached()
  await page.locator('.progress').hover()
  await page.mouse.wheel(0,640)
  await expect(canvas).toBeInViewport({ratio:0.8})
  expect(await canvas.locator('.axis div').evaluateAll(rows=>rows.every(row=>row.scrollHeight<=row.clientHeight))).toBe(true)
  await page.locator('.mark[data-id="9076"]').click()
  await expect(page.getByRole('dialog')).toBeVisible()
})

for (const width of [1440, 320]) test('Standalone dashboard and architecture guide at '+width, async ({page})=>{
  await page.setViewportSize({width,height:width===320?700:944})
  const errors:string[]=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('https://api.github.com/**', route=>route.fulfill({json:[]}))
  await page.goto('./build/index.html')
  await expect(page.locator('.tile')).toHaveCount(total)
  await expect(page.getByRole('heading',{level:1})).toHaveText('Build Order')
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

test.describe('Saved pull activity', () => {
  for (const width of [320, 1440]) test('Read every hour offline at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 820 })
    const requests: string[] = []
    await page.route('https://api.github.com/**', route => {
      requests.push(route.request().url())
      return route.abort()
    })
    await page.goto('./v1/build-order#activity')
    const view = page.getByRole('region', { name: 'Saved pull request activity' })
    const chart = view.getByRole('slider')
    await expect(chart).toHaveAttribute('aria-valuenow', '72')
    await expect(view.locator('figcaption')).toContainText(/\d+ merged in 72 h/)
    await expect(view.locator('time')).toContainText('UTC')
    await expect(page.locator('.build-example iframe,.aiur-verify')).toHaveCount(0)
    await chart.focus()
    await chart.press('Home')
    await expect(chart).toHaveAttribute('aria-valuenow', '1')
    await expect(chart).toHaveAttribute('aria-valuetext', /UTC, Aiur V1 \d+, Open \d+/)
    await chart.press('ArrowRight')
    await expect(chart).toHaveAttribute('aria-valuenow', '2')
    await chart.press('End')
    await expect(chart).toHaveAttribute('aria-valuenow', '72')
    await page.setViewportSize({ width: 375, height: 750 })
    await expect(view.getByRole('link', { name: 'Open PRs' })).toHaveAttribute('href', /base%3Av1\+is%3Aopen$/)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    expect(requests).toEqual([])
  })

  test('A touch selects an hour while switching views retains ticket and proof links', async ({ browser }) => {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
    try {
      await page.route('https://api.github.com/**', route => route.abort())
      await page.goto('./v1/build-order#list?q=%239184')
      const frame = page.frameLocator('.build-example iframe')
      const nav = page.getByRole('navigation', { name: 'Dashboard views' })
      await expect(frame.locator('#query')).toHaveValue('#9184')
      await nav.getByRole('link', { name: 'PR activity' }).tap()
      const chart = page.getByRole('slider')
      await expect(chart).toHaveAttribute('aria-valuenow', '72')
      await chart.tap()
      await expect(chart).not.toHaveAttribute('aria-valuenow', '72')
      await nav.getByRole('link', { name: 'Verify' }).tap()
      await page.getByRole('button', { name: 'Setup', exact: true }).tap()
      await expect(chart).toHaveCount(0)
      await page.goBack()
      await expect(chart).toHaveAttribute('aria-valuenow', '72')
      await expect(nav.getByRole('link', { name: 'Verify' })).toHaveAttribute('href', /#verify\?rule=setup/)
      await nav.getByRole('link', { name: 'Build Order' }).tap()
      await expect(frame.locator('#query')).toHaveValue('#9184')
    } finally { await page.close() }
  })
})

test('Ticket kinds keep their totals and combine with status and search', async ({ page }) => {
  await page.setViewportSize({ width:1440, height:960 })
  const tickets: { n: number, kind: string }[] = plan.tickets
  const done = new Set<number>(saved.issues.filter((i: { complete: boolean }) => i.complete).map((i: { n: number }) => i.n))
  const callers = tickets.filter(t => t.kind === 'consumer')
  const operation = tickets.find(t => t.kind === 'operation' && done.has(t.n))!
  await page.route('https://api.github.com/**', route => route.abort())
  await page.goto('./v1/build-order#list?kind=consumer')
  const frame = page.frameLocator('.build-example iframe')
  const kinds = frame.locator('#kinds')
  const button = (kind: string) => kinds.locator(`button[data-kind="${kind}"]`)
  const rows = frame.locator('.ticket-line')
  await expect(button('consumer')).toHaveAttribute('aria-pressed', 'true')
  await expect(rows).toHaveCount(callers.length)
  for (const [mode, selector] of [['dag', '.mark'], ['build', '.tile'], ['list', '.ticket-line']]) {
    await frame.locator(`[data-mode="${mode}"]`).click()
    await expect(frame.locator(selector)).toHaveCount(callers.length)
    await expect(page).toHaveURL(url => url.hash === '#' + mode + '?kind=consumer')
  }
  await rows.first().click()
  await expect(frame.getByRole('dialog')).toContainText('Caller checks')
  await frame.getByRole('button', { name: 'Close ticket' }).click()
  for (const [kind, label] of Object.entries({ contract: 'Contracts', operation: 'Operations', consumer: 'Caller checks' })) {
    const group = tickets.filter(t => t.kind === kind)
    const count = group.filter(t => done.has(t.n)).length
    await expect(button(kind)).toContainText(label)
    await expect(button(kind)).toContainText(new RegExp(String.raw`(?:^|\D)${count}\s*/\s*${group.length}\b`))
  }
  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 780 })
    await expect.poll(() => kinds.locator('button').evaluateAll(buttons => buttons.length === 3 && buttons.every(b => {
      const rect = b.getBoundingClientRect()
      return rect.width > 0 && rect.left >= 0 && rect.right <= innerWidth &&
        b.scrollWidth <= b.clientWidth + 1 && b.scrollHeight <= b.clientHeight + 1
    }))).toBe(true)
  }
  await frame.locator('[data-status="done"]').click()
  await expect(rows).toHaveCount(callers.filter(t => done.has(t.n)).length)
  await frame.locator('#query').fill('#' + operation.n)
  await expect(frame.locator('#view .empty')).toBeVisible()
  await button('operation').press('Enter')
  await expect(rows).toHaveAttribute('data-id', String(operation.n))
  await expect(button('consumer')).toHaveAttribute('aria-pressed', 'false')
  await expect(page).toHaveURL(url => {
    const params = new URLSearchParams(url.hash.split('?')[1])
    return url.hash.startsWith('#list?') && params.get('kind') === 'operation' &&
      params.get('status') === 'done' && params.get('q') === '#' + operation.n
  })
  await button('operation').press('Space')
  await expect(page).not.toHaveURL(/[?&]kind=/)
  await expect(rows).toHaveAttribute('data-id', String(operation.n))
  await button('contract').click()
  await expect(button('contract')).toHaveAttribute('aria-pressed', 'true')
  await frame.locator('#active [data-reset]').click()
  await expect(rows).toHaveCount(total)
  await expect(kinds.locator('[aria-pressed="true"]')).toHaveCount(0)
  await expect(page).toHaveURL(/#list$/)
})

test('A passive refresh keeps keyboard focus, and a partial read preserves the last totals', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const { n, complete } = saved.issues.find((row: { n: number }) => row.n === 9064)
  let release!: () => void
  const ready = new Promise<void>(resolve => { release = resolve })
  let now = Date.parse(saved.checked) + 60_000
  let limited = false, closed = !complete
  await page.route('https://api.github.com/**', async route => {
    await ready
    if (new URL(route.request().url()).pathname.endsWith('/pulls')) {
      return limited ? route.fulfill({ status: 429, body: 'limited' }) : route.fulfill({ json: [] })
    }
    const close = limited ? !closed : closed
    const updated_at = new Date(now - 30_000).toISOString()
    return route.fulfill({ json: [{
      number: n, updated_at, state: close ? 'closed' : 'open', state_reason: close ? 'completed' : null, labels: []
    }] })
  })
  await page.goto('./build/index.html#list?kind=consumer')
  const button = page.locator('[data-kind="consumer"]')
  await button.focus()
  const [done, total] = (await button.locator('b').innerText()).split('/').map(Number)
  const updated = () => (done + Number(closed) - Number(complete)) + '/' + total
  release()
  await expect(button).toContainText(updated())
  await expect(button).toBeFocused()
  for (const selector of ['[data-status="done"]', '#ruler [data-stage="0"]', '#milestones [data-stage="0"]', '[data-mode="dag"]']) {
    const control = page.locator(selector)
    await control.focus()
    await expect(control).toBeFocused()
    closed = !closed
    now += 300_001
    await page.clock.setFixedTime(new Date(now))
    await control.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(button).toContainText(updated())
    await expect(control).toBeFocused()
  }
  limited = true
  await page.locator('#refresh').click()
  await expect(page.locator('#warn')).toContainText('rate limit')
  await page.reload()
  await expect(page.locator('#warn')).toContainText('rate limit')
  await expect(button).toContainText(updated())
  await expect(button).toHaveAttribute('aria-pressed', 'true')
})

test('the comparison controls wait for the page to be interactive', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 760 })
  let resume!: () => void
  const ready = new Promise<void>(resolve => { resume = resolve })
  await page.route(/\/assets\/v1_legacy\.md\.[^/]+\.js$/, async route => {
    await ready
    await route.continue()
  })
  const swap = page.getByRole('button', { name: 'V1 dashboard' })
  const cases = page.getByRole('searchbox', { name: /Search V0/ })
  await page.goto('./v1/legacy#comparison', { waitUntil: 'commit' })
  try {
    await expect(swap).toBeDisabled()
    await expect(cases).toBeDisabled()
  } finally {
    resume()
  }
  await swap.click()
  await expect(page.getByTitle('V1 timeline and ticket preview')).toBeVisible()
  await expect(cases).toBeEnabled()
})

for (const width of [1440, 320]) test('Separate ticket progress from V0 coverage at ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 844 })
  await page.goto('./v1/build-order')
  const link = page.getByRole('link', { name: 'Compare V0 and V1' })
  await expect(link).toHaveAttribute('href', '/docs/v1/legacy#comparison')
  await link.click()
  const heading = page.getByRole('heading', { name: 'V0 and V1 compared' })
  await expect(heading).toBeInViewport()
  const comparison = page.getByRole('region', { name: 'V0 and V1 compared' })
  await expect(comparison).toContainText('outside that count')
  const build = comparison.getByRole('article').filter({ hasText: 'Follow a build' })
  await expect(build).toContainText('Gantt')
  await expect(build).toContainText('access loss')
  const shot = comparison.getByRole('img', { name: /V0 Build/ })
  await expect(shot).toBeVisible()
  await expect.poll(() => shot.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0)
  const real = comparison.getByTitle('V1 timeline and ticket preview')
  await expect(real).toHaveCount(0)
  await comparison.getByRole('button', { name: 'V1 dashboard' }).click()
  await expect(real).toHaveAttribute('src', '/dashboard/?view=timeline')
  await expect(shot).toBeHidden()
  await comparison.getByRole('button', { name: 'V0 reference' }).click()
  await expect(real).toBeHidden()
  await expect(shot).toBeVisible()
  await expect(comparison).toContainText('14 of 14 ticket checks')
  await expect(comparison.locator('article')).toHaveCount(4)
  const baseline = comparison.getByRole('region', { name: '200 V0 scenarios' })
  await expect(baseline.locator('li')).toHaveText(['28 Replayed locally', '160 Partial', '3 Different', '7 Open', '2 Deferred'])
  await expect(baseline.getByRole('link', { name: /67 component/ })).toHaveAttribute('href', /v0-outcomes\/components\.md$/)

  const input = baseline.getByRole('searchbox')
  const rows = baseline.locator('.entry')
  await expect(rows).toHaveCount(4)
  await expect(baseline.getByRole('status')).toHaveText('1–4 of 200')
  await baseline.getByRole('button', { name: 'Next cases' }).click()
  await expect(baseline.getByRole('status')).toHaveText('5–8 of 200')
  await baseline.getByRole('button', { name: '3 Different' }).click()
  await expect(rows).toHaveCount(3)
  await input.fill('#9933')
  await expect(rows).toHaveCount(2)
  await input.fill('INT-06')
  await expect(rows).toHaveCount(1)
  await expect(rows.getByRole('link', { name: /#9092/ })).toHaveAttribute('href', 'https://github.com/aiur-team/aiur/issues/9092')
  await expect(rows.getByRole('link', { name: /INT-06/ })).toHaveAttribute('href', /history\/integration\.md#int-06$/)
  await expect(rows.getByRole('link', { name: '#9933' })).toHaveAttribute('href', 'https://github.com/aiur-team/aiur/pull/9933')
  await expect(rows).toContainText('Unrelated tickets can proceed')
  await input.fill('Unknown topic')
  await expect(baseline.getByRole('status')).toHaveText('No results')
  await baseline.getByRole('button', { name: 'Clear filters' }).click()
  await expect(baseline.getByRole('status')).toHaveText('1–4 of 200')
  const summary = await comparison.evaluate(node => {
    const columns = [...node.querySelectorAll('article:nth-of-type(1) p')].map(p => p.getBoundingClientRect())
    return { sideBySide: columns[1].left >= columns[0].right, overflow: node.scrollWidth > node.clientWidth + 1 }
  })
  expect(summary).toEqual({ sideBySide: width > 660, overflow: false })
})
