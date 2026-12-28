import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { installedHost } from './installed.mjs'
import { priorityFixture } from './priority-fixture.mts'

const [root,tools] = process.argv.slice(2)
assert(root && tools,'Pass the isolated consumer and reviewed tool directories')
const load = createRequire(resolve(root,'package.json'))
const tool = createRequire(resolve(tools,'package.json'))
const { chromium,expect } = tool('@playwright/test')
const { build } = tool('esbuild')
function installed(name,entry) {
  const dir = resolve(root,'node_modules','@aiur',name)
  const manifest = JSON.parse(readFileSync(join(dir,'package.json'),'utf8'))
  return load(join(dir,manifest.exports['./'+entry].import))
}
const { priorityQueue } = installed('dashboard','build-priority-owner')
const { projectPlanning } = installed('build-activity-board','planning')
const assets = ['build','build-fonts','build-list','build-priority']
const styles = assets.map(name=>readFileSync(load.resolve('@aiur/dashboard/'+name+'.css'),'utf8')).join('\n')
const compiler = { format:'iife',bundle:true,write:false,metafile:true,target:'es2024' }
const contents = installedHost(join(import.meta.dirname,'priority-host.ts'))
const app = await build({ ...compiler,stdin:{ loader:'ts',resolveDir:resolve(root),contents } })
const list = await build({ ...compiler,stdin:{ contents:"import '@aiur/dashboard/build-list'",resolveDir:resolve(root) } })
assert(!Object.keys(app.metafile.inputs).some(name=>/group-queue|priority-owner/.test(name)))
assert(!Object.keys(list.metafile.inputs).some(name=>/build-priority/.test(name)))

const browser = await chromium.launch({ executablePath:process.env.CHROME || '/usr/bin/chromium',
  args:['--disable-dev-shm-usage','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND'] })
async function run(width,theme,mode) {
  const grouped = mode.startsWith('groups')
  const owner = await priorityFixture(priorityQueue,projectPlanning,grouped)
  owner.access.edit = !mode.endsWith('reader')
  const mobile = width < 700
  const page = await browser.newPage({ viewport:{ width,height:860 },isMobile:mobile,hasTouch:mobile,
    offline:true,serviceWorkers:'block',reducedMotion:'reduce' })
  page.setDefaultTimeout(4000)
  const errors = [], requests = []
  const gate = Promise.withResolvers()
  const late = mode === 'late'
  await page.exposeFunction('submit',async input=>{
    requests.push(input)
    const outcome = owner.client.move(input)
    if (late || mode === 'move' && requests.length === 1) await gate.promise
    return { outcome, fresh:owner.frame() }
  })
  const url = 'https://build.invalid/build'
  const doc = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-offline-test'; style-src 'unsafe-inline'; font-src data:; img-src data:">
    <style>body{margin:0}${styles}</style><div id="host"></div>
    <script nonce="offline-test">${app.outputFiles[0].text}</script>`
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',e=>{ if (e.type()==='error') errors.push(e.text()) })
  page.on('websocket',()=>errors.push('socket'))
  await page.context().route('**/*',route=>{
    if (route.request().isNavigationRequest() && route.request().url() === url)
      return route.fulfill({ contentType:'text/html',body:doc })
    errors.push('unexpected network request')
    return route.abort()
  })
  const priority = page.locator('[data-list=priority]')
  const click = element => mobile ? element.tap() : element.click()
  const row = id=>page.locator('.pr-row').filter({ hasText:'Work '+id })
  const up = id=>page.getByRole('button',{ name:'Move Work '+id+' up' })
  const lower = id=>page.getByRole('button',{ name:'Move Work '+id+' down' })
  const order = () => page.locator('.pr-title').allTextContents()
  const first = ['Work 3','Work 2','Work 4']
  try {
    await page.goto(url)
    const frame = owner.frame()
    if (mode==='wrong') frame.priority.stamp.executor = 'another'
    if (mode==='partial') frame.priority.rows.pop()
    if (mode==='groups-hidden') frame.answers[0].result.sections.hist.pop()
    if (mode==='unseen') frame.answers[0].result.sections.plan.shift()
    await page.evaluate(args=>window.attach(...args),[frame,theme,mode!=='absent'])
    if (mode==='groups-hidden') {
      await click(priority)
      await expect(page.getByText('Build queue unavailable')).toBeVisible()
      assert.equal(await page.locator('.pr-row').count(),0)
    } else if (grouped) {
      await click(priority)
      const named = name => page.locator('.pr-row').filter({hasText:name})
      const names = ['Design','Editor','Tools']
      assert.deepEqual(await order(),names)
      await expect(named('Design').locator('.fp-left')).toHaveText('1/2 held')
      await expect(named('Editor').locator('.fp-count')).toHaveText('—')
      await expect(named('Tools').locator('.fp-count')).toHaveText('3/5')
      assert(await page.locator('.pr-list').evaluate(el=>el.scrollWidth<=el.clientWidth))
      if (mode==='groups-reader') {
        await expect(page.getByText('Read-only queue')).toBeVisible()
        await named('Tools').press('Alt+ArrowUp')
        assert.equal(await page.locator('.pr-mv, .pr-row[draggable=true]').count(),0)
        assert.deepEqual(await order(),names)
      } else if (mode==='groups-stale') {
        owner.source.head.groups.revision = 'sets-2'
        await named('Tools').press('Alt+ArrowUp')
        await expect(page.getByText('Build queue unavailable')).toBeVisible()
        assert.equal(owner.access.attempts,0)
      } else {
        await click(page.getByRole('button',{name:'Move Tools up'}))
        await expect(page.locator('.pr-live')).toContainText('Moved Tools to priority 2')
        await expect(named('Tools')).toBeFocused()
        assert.deepEqual(await order(),['Design','Tools','Editor'])
        await named('Tools').press('Alt+ArrowUp')
        await expect(page.locator('.pr-live')).toContainText('Moved Tools to priority 1')
        assert.deepEqual(await order(),['Tools','Design','Editor'])
        await expect(named('Tools')).toBeFocused()
        if (!mobile) {
          await named('Tools').dragTo(named('Editor'))
          await expect(page.locator('.pr-live')).toContainText('Moved Tools to priority 3')
          assert.deepEqual(await order(),names)
        }
        assert(requests.every(request=>request.group && !JSON.stringify(request).includes('admitted-')))
        assert.equal(owner.receipts.size,mobile ? 2 : 3)
        await click(page.locator('[data-list=tickets]'))
        await expect(page.locator('.lr.plan').first()).toHaveAttribute('data-id','3')
        await click(page.locator('[data-g=lane]'))
        await click(page.locator('.bd-opt').filter({hasText:'docs'}))
        await click(priority)
        await expect(page.getByText('Clear ticket filters to view the full queue.')).toBeVisible()
        assert.equal(await page.locator('.pr-mv').count(),0)
      }
    } else if (mode==='absent') {
      await expect(priority).toBeDisabled()
    } else {
      await click(priority)
      if (['wrong','partial','unseen'].includes(mode)) {
        await expect(page.getByText('Build queue unavailable')).toBeVisible()
        assert.equal(await page.locator('.pr-row').count(),0)
      } else {
        await expect(page.locator('.pr-row')).toHaveCount(3)
        assert.deepEqual(await order(),first)
        await expect(row(3).locator('.fp-left')).toHaveText('Held')
        await expect(row(3).locator('.fp-count')).toHaveText('3/7')
        await expect(row(2).locator('.fp-count')).toHaveText('—')
        await expect(row(4).locator('.fp-count')).toHaveText('0/4')
        await page.evaluate(()=>document.fonts.ready)
        assert(await page.evaluate(()=>document.body.scrollWidth)<=width)
        assert(await page.locator('.pr-list').evaluate(el=>el.scrollWidth<=el.clientWidth))
      }
    }
    if (mode==='reader') {
      await expect(page.getByText('Read-only queue')).toBeVisible()
      await row(3).press('Alt+ArrowDown')
      assert.equal(await page.locator('.pr-mv, .pr-row[draggable=true]').count(),0)
      assert.deepEqual(await order(),first)
    }
    if (mode==='move') {
      await expect(up(3)).toBeDisabled()
      await expect(lower(4)).toBeDisabled()
      await click(up(2))
      await expect(page.locator('.pr-live')).toContainText('Moving')
      await row(3).press('Alt+ArrowDown')
      assert.deepEqual(await order(),first)
      assert.equal(await page.locator('.pr-mv:enabled').count(),0)
      assert.equal(requests.length,1)
      gate.resolve()
      await expect(page.locator('.pr-live')).toContainText('Moved Work 2 to priority 1')
      assert.deepEqual(await order(),['Work 2','Work 3','Work 4'])
      await expect(row(2)).toBeFocused()
      await row(2).press('Alt+ArrowDown')
      await expect(page.locator('.pr-live')).toContainText('Moved Work 2 to priority 2')
      assert.deepEqual(await order(),first)
      if (!mobile) {
        await row(4).dragTo(row(3))
        await expect(page.locator('.pr-live')).toContainText('Moved Work 4 to priority 1')
        assert.deepEqual(await order(),['Work 4','Work 3','Work 2'])
      }
      assert.equal(owner.receipts.size,mobile ? 2 : 3)
      assert.deepEqual(owner.source.head.holds,['admitted-3'])
      await click(page.locator('[data-list=tickets]'))
      const firstId = mobile ? '3' : '4'
      await expect(page.locator('.lr.plan').first()).toHaveAttribute('data-id',firstId)
      await click(page.locator('[data-g=lane]'))
      await click(page.locator('.bd-opt').filter({hasText:'docs'}))
      await click(priority)
      await expect(page.getByText('Clear ticket filters to view the full queue.')).toBeVisible()
      await click(page.locator('.bd-fclear'))
      await expect(page.locator('.pr-row')).toHaveCount(3)
    }
    if (mode==='conflict') {
      owner.source.head = { ...owner.source.head,revision:'r6',order:[...owner.source.head.order].reverse() }
      owner.publish()
      await click(up(2))
      await expect(page.locator('.pr-live')).toContainText('Queue changed')
      assert.deepEqual(await order(),[...first].reverse())
      assert.equal(owner.access.attempts,0)
    }
    if (mode==='denied') {
      owner.access.writer = false
      await click(up(2))
      await expect(page.locator('.pr-live')).toHaveText('Move denied.')
      assert.equal(await page.locator('.pr-mv').count(),0)
      assert.deepEqual(await order(),first)
      assert.equal(owner.receipts.size,0)
      await click(page.locator('[data-list=tickets]'))
      await click(priority)
      await expect(page.getByText('Read-only queue')).toBeVisible()
      assert.equal(await page.locator('.pr-mv').count(),0)
    }
    if (mode==='lost') {
      owner.access.loseReply = true
      await click(up(2))
      await expect(page.locator('.pr-live')).toContainText('Move unconfirmed')
      assert.deepEqual(await order(),['Work 2','Work 3','Work 4'])
      assert.equal(owner.receipts.size,1)
    }
    if (mode==='expired') {
      await up(2).evaluate(button=>{ window.expire(); button.click() })
      await expect(page.getByText('Build unavailable')).toBeVisible()
    }
    if (late) {
      await click(up(2))
      await expect.poll(()=>requests.length).toBe(1)
      await click(page.locator('[data-list=tickets]'))
      await click(priority)
      await expect(page.getByText('Read-only queue')).toBeVisible()
      await expect(page.locator('.pr-live')).toContainText('Move unconfirmed')
      assert.equal(requests.length,1)
      await page.evaluate(()=>window.stop())
      gate.resolve()
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
      assert.equal(await page.locator('#host').innerText(),'')
    }
    if (['groups-hidden','groups-reader','reader','absent','expired','wrong','partial','unseen'].includes(mode)) assert.equal(requests.length,0)
    assert.deepEqual(errors,[])
    assert.equal(await page.evaluate(()=>performance.getEntriesByType('resource').filter(e=>!e.name.startsWith('data:')).length),0)
    console.log('Priority',width,theme,mode,'passed')
  } finally { gate.resolve(); await page.close() }
}
try {
  for (const width of [1440,390,320]) {
    for (const theme of ['dark','light']) {
      await run(width,theme,'move')
      await run(width,theme,'groups')
    }
    await run(width,'dark','reader')
  }
  for (const mode of ['groups-reader','groups-hidden','groups-stale','absent','wrong','partial','unseen','expired','conflict','denied','lost','late']) await run(1440,'dark',mode)
} finally { await browser.close() }
