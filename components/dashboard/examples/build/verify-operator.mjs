import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve, join } from 'node:path'
import { readFileSync } from 'node:fs'
import { executorDemo } from './executor.mjs'

const [preview, toolsRoot, captures] = process.argv.slice(2)
assert(preview && toolsRoot, 'Pass a generated operator preview and local browser tools')
const path = resolve(preview)
const source = readFileSync(path,'utf8')
const url = 'https://operator.invalid/build'
const { chromium, expect } = createRequire(resolve(toolsRoot,'package.json'))('@playwright/test')
const browser = await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/chromium',
  args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']})

async function checkOrderWidth(page,phone) {
  await expect(page.locator('.aiur-bo-table tbody tr')).toHaveCount(11)
  await expect(page.locator('.aiur-bo-hit')).toHaveCount(11)
  if (phone) {
    const filters = await page.locator('.bd-filters button[data-g]:enabled').all()
    await filters[0].focus()
    for (const key of ['Tab','Shift+Tab']) {
      for (const next of filters.slice(1)) {
        await page.keyboard.press(key)
        await expect(next).toBeFocused()
        await expect(next).toBeInViewport({ratio:1})
      }
      filters.reverse()
    }
  }
  const measure = narrow => page.locator('.bd-vp.bd-bo').evaluate((host, narrow)=>{
    const one = key => host.querySelector('.aiur-bo-'+key)
    const label = one('card-label')
    const previous = label.textContent, saved = host.style.maxWidth
    if (narrow) {
      host.style.maxWidth = '280px'
      label.textContent = 'BuildOrderWithAnExtremelyLongUnbrokenLaneNameForTheOperatorToRead'
    }
    function scrolls(el) {
      const before = el.scrollLeft
      el.scrollLeft = el.scrollWidth
      const reached = el.scrollLeft > 0 && el.scrollWidth - el.clientWidth - el.scrollLeft <= 1
      el.scrollLeft = before
      return reached && ['auto','scroll'].includes(getComputedStyle(el).overflowX)
    }
    try {
      const checks = [host,host.querySelector('.aiur-bo'),one('header'),one('meta'),one('summary'),
        one('counts'),one('cards'),one('card'),label,one('waves'),one('tickets')]
      return {
        overflow: checks.filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.className),
        table: scrolls(one('table-wrap')), graph: scrolls(one('graph-wrap')),
        stacked: one('card-count').getBoundingClientRect().top >= label.getBoundingClientRect().bottom,
      }
    } finally {
      host.style.maxWidth = saved
      label.textContent = previous
    }
  },narrow)
  const normal = {overflow:[],table:phone,graph:phone,stacked:phone}
  assert.deepEqual(await measure(false),normal)
  assert.deepEqual(await measure(true),{overflow:[],table:true,graph:true,stacked:true})
  assert.deepEqual(await measure(false),normal)
}

// The grip is as tall as the page. Its focus must not scroll Build, or the sticky header covers Live agents.
async function checkRailFocus(page,$) {
  const grip = $('.ax-drag'), toggle = $('.bd-fleet .bd-now-min')
  const scroll = () => $('.aiur-build').evaluate(el=>el.scrollTop)
  // Visible is not enough. The header covered a toggle that had a box in the viewport.
  const covered = () => page.evaluate(()=>['.bd-now-h','.bd-now-st','.bd-now-min'].filter(css=>{
    const el = document.querySelector('.bd-fleet '+css), box = el.getBoundingClientRect()
    return !el.contains(document.elementFromPoint(box.left+box.width/2,box.top+box.height/2))
  }))
  const stays = async (top,when) => {
    await expect(page.locator(':focus')).toBeVisible()
    assert.equal(await scroll(),top,when+' keeps the scroll position')
    if (!top) assert.deepEqual(await covered(),[],when+' leaves Live agents reachable')
  }
  for (const [width,height] of [[1440,900],[961,900],[1440,420]]) {
    const at = width+' × '+height+' · '
    await page.setViewportSize({width,height})
    // The first round starts at the top of a new page. Later rounds start at the first control.
    if (width!==1440 || height!==900) await $('.aiur-build button:visible').first().focus()
    await $('.aiur-build').evaluate(el=>{ el.scrollTop = 0 })
    for (let i=0; i<12 && !await grip.evaluate(el=>el===document.activeElement); i++) await page.keyboard.press('Tab')
    await expect(grip).toBeFocused()
    await stays(0,at+'Tab')
    for (const [key,size] of [['Enter','60'],['End','188']]) {
      await page.keyboard.press(key)
      await expect(grip).toHaveAttribute('aria-valuenow',size)
      await stays(0,at+key)
    }
    await page.keyboard.press('Tab')
    await expect($('.snav').first()).toBeFocused()
    await stays(0,at+'Tab to the navigation')
    const box = await grip.boundingBox(), x = box.x+box.width/2, y = height/2
    for (const size of ['60','188']) {
      await page.mouse.click(size==='60' ? x : x-128,y)
      await expect(grip).toHaveAttribute('aria-valuenow',size)
      await expect.poll(async()=>(await $('.aiur-shell__sidebar').boundingBox()).width).toBe(Number(size))
      await stays(0,at+'a click halfway down')
    }
    for (const open of ['false','true']) {
      await toggle.click()
      await expect(toggle).toHaveAttribute('aria-expanded',open)
    }
    // A person who scrolled down stays there, also at the end of the page.
    const max = await $('.aiur-build').evaluate(el=>el.scrollHeight-el.clientHeight)
    assert(max>60,'The page is long enough to scroll')
    for (const top of [30,Math.round(max/2),max]) {
      await $('.aiur-build').evaluate((el,top)=>{ el.querySelector('.snav').focus({preventScroll:true}); el.scrollTop = top },top)
      await page.keyboard.press('Shift+Tab')
      await expect(grip).toBeFocused()
      await stays(top,at+'Shift+Tab at '+top)
      await page.mouse.move(x,y)
      await page.mouse.down()
      await page.mouse.move(x-90,y)
      await expect($('.aiur-build')).toHaveClass(/nav-drag/)
      await page.keyboard.press('Escape')
      await page.mouse.up()
      await expect(grip).toHaveAttribute('aria-valuenow','188')
      await stays(top,at+'a cancelled drag at '+top)
    }
    await $('.aiur-build').evaluate(el=>{ el.scrollTop = 0 })
    await stays(0,at+'the way back')
  }
  await page.setViewportSize({width:1440,height:900})
}

async function checkInterruptedReply({$,input,transcript,hit,origin}) {
  for (const published of [false,true]) {
    const note = published ? 'Check the map' : 'Check the compass'
    await input.fill(note)
    const retired = await input.evaluate((field,published)=>{
      const send = document.querySelector('dialog .cv-send')
      const close = document.querySelector('.tk-close')
      // End the opening at the pending write, or after synchronous publication but before the reply.
      const set = Map.prototype.set
      try {
        if (!published) Map.prototype.set = function (key,value) {
          const result = set.call(this,key,value)
          if (value?.sent && value.text===field.value) {
            Map.prototype.set = set
            close.click()
          }
          return result
        }
        send.click()
        if (published) close.click()
      } finally { Map.prototype.set = set }
      return !field.isConnected && field.value===''
    },published)
    assert(retired)
    await hit(origin)
    await expect(input).toHaveValue(note)
    const row = transcript.getByRole('article').filter({hasText:note})
    await expect(row).toHaveCount(published ? 1 : 0)
    await expect($('dialog .cv-send')).toHaveText('Check & retry')
    await expect($('dialog .cv-feedback')).toHaveText('Delivery unconfirmed')
    await hit('dialog .cv-send')
    await expect(input).toHaveValue('')
    await expect(row).toHaveCount(1)
    await expect(row).toContainText('Operator · queued')
    await hit('dialog .tk-close')
    await hit(origin)
    await expect(input).toHaveValue('')
    await expect(row).toHaveCount(1)
  }
}

async function check(width,theme) {
  const phone = width<=390, errors=[]
  const page=await browser.newPage({offline:true,serviceWorkers:'block',reducedMotion:'reduce',timezoneId:'UTC',
    viewport:{width,height:phone?844:900},hasTouch:phone,isMobile:phone,colorScheme:theme})
  page.setDefaultTimeout(5500)
  const $ = selector => page.locator(selector)
  const hit = selector => phone ? $(selector).tap() : $(selector).click()
  try {
    await page.addInitScript(()=>{
      const active=new Set(), Native=ResizeObserver
      window.ResizeObserver = class extends Native {
        observe(target,options){ active.add(this);super.observe(target,options) }
        disconnect(){ active.delete(this);super.disconnect() }
      }
      window.observers=()=>active.size
      // The page creates its session first. Listen before Build does.
      const Controller=AbortController
      window.AbortController = class extends Controller {
        constructor(){
          super()
          window.AbortController=Controller
          this.signal.addEventListener('abort',()=>window.early?.(),{once:true})
        }
      }
    })
    page.on('pageerror', e=>errors.push(e.message))
    page.on('console', m=>{if(m.type()==='error')errors.push(m.text().slice(0,140))})
    page.on('websocket', ()=>errors.push('Socket'))
    const initial=url+'?view=list&list=epics&ticket=inactive&model=private'
    let expectedDocument=initial
    await page.route('**/*',route=>{
      if(route.request().isNavigationRequest() && route.request().url()===expectedDocument){
        expectedDocument=''
        return route.fulfill({status:200,body:source,contentType:'text/html'})
      }
      errors.push('Network request')
      return route.abort()
    })
    await page.goto(initial)
    await page.evaluate(()=>document.fonts.ready)
    await expect(page).toHaveURL(url+'?view=list&list=lanes')
    await expect($('[data-list="lanes"]')).toHaveAttribute('aria-pressed','true')
    if (!phone) await checkRailFocus(page,$)
    await hit('[data-list="features"]')
    await expect(page).toHaveURL(url+'?view=list&list=features')
    const depth=await page.evaluate(()=>history.length)
    await hit('[data-v="kanban"]')
    await expect(page).toHaveURL(url+'?view=kanban')
    for(const reload of [false,true]) {
      if(reload) {
        expectedDocument=url+'?view=kanban'
        await page.reload()
        await expect($('[data-v="kanban"]')).toHaveAttribute('aria-selected','true')
      }
      await page.goBack()
      await expect($('[data-v="list"]')).toBeFocused()
      await expect($('[data-list="features"]')).toHaveAttribute('aria-pressed','true')
      await expect(page).toHaveURL(url+'?view=list&list=features')
      await page.goForward()
      await expect($('[data-v="kanban"]')).toBeFocused()
      await expect(page).toHaveURL(url+'?view=kanban')
    }
    assert.equal(await page.evaluate(()=>history.length),depth+1)
    assert.deepEqual(await page.evaluate(()=>Object.keys(history.state).sort()),['aiurBuild','cursor'])
    const fleet='.bd-fleet [data-id="5"]'
    await expect($(fleet)).toContainText('Designer')
    await expect($(fleet)).toContainText('42%')
    assert(source.includes('Offline demo'))
    await expect($('.bd-gateways')).toContainText('1 gateway')
    await expect($('.ax-usage')).toContainText('Primary')
    await expect($('.aiur-build')).toHaveAttribute('data-theme',theme)
    assert.equal(await $('dialog').count(),0)
    const screen=async(name)=>{
      await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
      if (name !== 'paused') assert.equal((await $('.aiur-shell__topbar').boundingBox()).height,56)
      if (captures)await page.screenshot({path:join(captures,[name,width,theme].join('-')+'.png')})
    }
    const transcript=$('.cv-log:visible')
    const input=$('dialog textarea')
    const close=async origin=>{
      if(phone)await hit('.tk-close')
      else await page.keyboard.press('Escape')
      await expect($('dialog')).toHaveCount(0)
      await expect($(origin)).toBeFocused()
    }
    const api = '.ax-usage .api button', model = '.ax-usage .mdl button'
    const disclosure = async (selector, open) => {
      await expect($(selector)).toHaveAttribute('aria-expanded', String(open))
      await expect($(selector+' + .ax-rows2')).toBeVisible({visible:open})
    }
    const desktopMeters = async () => {
      const rail = '.aiur-shell__sidebar .aiur-shell__meters'
      await expect($(rail+' .ax-usage')).toHaveCount(1)
      await expect($('.bd-root .ax-usage')).toHaveCount(0)
      await expect($(rail+' .ax-ln:visible')).toHaveCount(4)
      const box=await $(rail).boundingBox()
      const footer=await $('.executor-footer').boundingBox()
      assert(footer.y-box.y-box.height>=0 && footer.y-box.y-box.height<=20)
      const line=$(rail+' .api .ax-ln')
      await line.focus()
      await expect(line.locator('.ax-rs')).toBeVisible()
      await expect(line).toHaveAccessibleName(/GitHub.*Core.*60% left.*resets/)
      await line.blur()
    }
    if (phone) {
      await expect($('.bd-root > :first-child .ax-usage')).toHaveCount(1)
      await disclosure(api,false)
      await disclosure(model,false)
      assert((await $('.ax-usage').boundingBox()).height<=110)
    } else {
      await desktopMeters()
      const grip = page.getByRole('separator',{name:'Resize navigation'})
      const size = async pixels => {
        await expect(grip).toHaveAttribute('aria-valuenow',String(pixels))
        await expect.poll(async () => (await $('.aiur-shell__sidebar').boundingBox()).width).toBe(pixels)
        await expect($('.aiur-shell__meters .ax-usage')).toHaveCount(1)
        await expect($('.bd-root .ax-usage')).toHaveCount(0)
      }
      await grip.click()
      await size(60)
      await page.setViewportSize({width:960,height:900})
      await expect(grip).toBeHidden()
      await expect($('.bd-root > :first-child .ax-usage')).toHaveCount(1)
      await disclosure(api,false)
      await disclosure(model,false)
      await page.setViewportSize({width:961,height:900})
      await size(60)
      await page.setViewportSize({width,height:900})
      await grip.press('End')
      await size(188)
      for (const cancel of [true,false]) {
        await grip.hover()
        await page.mouse.down()
        await page.mouse.move(80,400)
        await expect($('.aiur-build')).toHaveClass(/nav-drag/)
        if (cancel) await page.keyboard.press('Escape')
        await page.mouse.up()
        await size(cancel ? 188 : 60)
      }
      await grip.press('Enter')
      await size(188)
      await desktopMeters()
      await expect($('.aiur-build')).toHaveAttribute('data-theme',theme)
    }
    await screen('kanban')
    const settings = '.aiur-shell__cog', pause = '.ax-pause'
    await hit(settings)
    await expect($(pause)).toHaveAttribute('aria-checked','false')
    await hit(pause)
    await expect($(pause)).toHaveAttribute('aria-checked','true')
    await expect($('.ax-paused')).toHaveText('New starts paused')
    const checkPlacement = () => page.evaluate(()=>{
      const bounds = selector=>document.querySelector(selector).getBoundingClientRect()
      const [header,menu,notice,button,theme] = [
        '.aiur-shell__topbar','.aiur-shell__menu','.ax-paused','.ax-pause','.aiur-shell__menu-item:not(.ax-pause)',
      ].map(bounds)
      const fits = rect => rect.left >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight
      const compact = innerWidth > 640 || (bounds('#demo').bottom <= notice.top && header.height <= 88)
      return compact && [menu,notice,button,theme].every(fits) && notice.bottom <= header.bottom + 1 &&
        button.bottom <= theme.top + 1 && button.top >= notice.bottom - 1
    })
    await expect.poll(checkPlacement).toBe(true)
    await hit(settings)
    await expect($('.aiur-shell__menu')).toBeHidden()
    await expect($('.bd-fleet')).toContainText('1 paused')
    await screen('paused')
    await hit(settings)
    await hit(pause)
    await expect($(pause)).toHaveAttribute('aria-checked','false')
    await expect($('.ax-paused')).toBeHidden()
    await hit(settings)

    if (phone) {
      await hit(api)
      await disclosure(api,true)
      await disclosure(model,false)
      await $(model).press('Enter')
      await disclosure(model,true)
      await screen('meters')
      await hit(api)
      await page.setViewportSize({width:1440,height:900})
      await desktopMeters()
      await page.setViewportSize({width,height:844})
      await disclosure(api,false)
      await disclosure(model,true)
    }
    if (phone) assert.equal(await $(fleet).evaluate(el=>getComputedStyle(el).webkitTapHighlightColor),'rgba(0, 0, 0, 0)')
    await hit(fleet)
    await expect($('.tk-title')).toContainText('radar')
    await expect($('.cv-log:visible')).toContainText('Designer')
    if (phone) {
      const tabs = $('dialog .bm-tabs')
      assert.ok(await tabs.evaluate(bar=>bar.scrollWidth <= bar.clientWidth), 'Ticket tabs fit the phone')
      for (const tab of await tabs.getByRole('tab').all()) await expect(tab).toBeInViewport({ratio:1})
    }
    await screen('chat')
    await input.fill('Leave room for a thumb')
    await close(fleet)
    await hit('.bd-fleet .bd-now-min')
    await expect($(fleet)).not.toBeVisible()
    const tabs = [
      ['kanban','.kb [data-id="5"]'], ['graph','.bd-now [data-id="5"]'],
      ['gantt','.gnow[data-id="5"]'], ['list','.lr[data-id="5"]'],
      ['build-order','.aiur-bo-open[data-id="5"]'],
    ]
    for (const [tab,origin] of tabs) {
      await hit('[data-v="'+tab+'"]')
      await expect.poll(()=>new URL(page.url()).searchParams.get('view')).toBe(tab)
      assert.doesNotMatch(await page.evaluate(()=>location.href+JSON.stringify(history.state)),/actor|ticket|Leave room|private|#chat/)
      if (tab==='list') {
        await expect(page).toHaveURL(url+'?view=list&list=features')
        await expect($('[data-list="features"]')).toHaveAttribute('aria-pressed','true')
        await hit('[data-list="tickets"]')
        await expect(page).toHaveURL(url+'?view=list')
      }
      await expect($(origin)).toBeVisible()
      await expect($('.bd-vp')).toContainText('42%')
      if (tab==='build-order') await checkOrderWidth(page,phone)
      if (tab!=='kanban') await screen(tab)
      await hit(origin)
      await expect(input).toHaveValue('Leave room for a thumb')
      await expect($('.tk-title')).toHaveText('Refine the radar')
      if (phone) {
        const height = await $('dialog [part=header]').evaluate(node=>node.getBoundingClientRect().height)
        assert(height<=88, 'Phone ticket tools should fit beside a short title')
      }
      await expect($('dialog').getByRole('region',{name:'Build snapshot'})).toContainText('aiur:paused')
      await close(origin)
    }
    const node='.aiur-bo-hit[data-id="5"]'
    await hit(node)
    await expect(input).toHaveValue('Leave room for a thumb')
    await hit('dialog .cv-send')
    await expect(input).toHaveValue('')
    await expect(transcript).toContainText('Leave room for a thumb')
    await expect(transcript.getByText('Leave room for a thumb')).toHaveCount(1)
    await checkInterruptedReply({$,input,transcript,hit,origin:node})
    const tab=name=>$('dialog').getByRole('tab',{name,exact:true}).click()
    await tab('Review')
    const layout=$('dialog').getByRole('button',{name:'Open review for Layout'})
    await expect(layout).toHaveAccessibleDescription('Pending')
    await layout.click()
    await expect($('.tk-request summary')).toBeFocused()
    await expect($('.tk-request details')).toHaveAttribute('open','')
    await screen('request')
    await page.getByRole('button',{name:'Left',exact:true}).click()
    await page.getByRole('button',{name:'Confirm choice'}).click()
    await expect($('.tk-request summary')).toContainText('Left')
    await tab('Description')
    await expect($('.bm-side')).toContainText('42%')
    await screen('detail')
    await tab('Review')
    await expect(layout).toHaveAccessibleDescription('Approved')
    await expect(transcript).toContainText('Check visibility')
    await screen('workflow')
    await tab('Timeline')
    await expect(transcript).toContainText('42%')
    await close(node)
    await hit('.aiur-bo-open[data-id="4"]')
    await expect($('.tk-title')).toContainText('practice flight')
    await expect($('dialog')).not.toContainText('aiur:paused')
    await expect(input).toHaveCount(0)
    await expect($('dialog')).not.toContainText('Leave room for a thumb')
    const beforeJump = page.url()
    const go = async (label, target, title) => {
      await tab('Description')
      const group = $('dialog').getByRole('group',{name:label,exact:true})
      const jump = group.getByRole('button',{name:'Open #'+target+' '+title,exact:true})
      await expect(jump).toBeVisible()
      await jump.scrollIntoViewIfNeeded()
      await expect(jump).toBeInViewport({ratio:0.9})
      const slot = await jump.evaluate(el=>[el.clientWidth,el.scrollWidth,el.closest('dialog').scrollWidth,
        el.closest('dialog').clientWidth])
      assert(slot[1]<=slot[0]+1 && slot[2]<=slot[3]+1,'Ticket links should fit on a narrow screen')
      const retained = await jump.elementHandle()
      if (target===6) {
        if (phone) {
          const metrics=await $('dialog').evaluate(dialog=>{
            const title=dialog.querySelector('h2'), item=dialog.querySelector('.bm-sum')
            const side=dialog.querySelector('.bm-side')
            return { titleFits:title.scrollWidth<=title.clientWidth+1,
              gap:side.getBoundingClientRect().top-item.getBoundingClientRect().bottom }
          })
          assert(metrics.titleFits && metrics.gap<=34,'A short ticket should keep its full title and related links together')
        }
        await screen('neighbors')
      }
      if (phone) await jump.tap()
      else { await jump.focus(); await page.keyboard.press('Enter') }
      await expect($('.tk-title')).toHaveText(title)
      await expect($('dialog')).toHaveCount(1)
      await expect(page).toHaveURL(beforeJump)
      return retained
    }
    const first = await go('Depends on',6,'Load the flight deck')
    await go('Unblocks',4,'Add a practice flight')
    await first.evaluate(el=>el.click())
    await expect($('.tk-title')).toHaveText('Add a practice flight')
    await first.dispose()
    await close('.aiur-bo-open[data-id="4"]')
    await hit('[data-g=lane]')
    await $('.bd-opt').filter({hasText:'docs'}).click()
    await expect($('.aiur-bo-table tbody tr')).toHaveCount(1)
    await expect($('.bd-vp')).not.toContainText('Refine the radar')
    await hit('[data-g=ticket]')
    await $('.bd-opt').filter({hasText:'Paused'}).click()
    await expect($('.bd-vp')).toContainText('No matching tickets')
    await hit('.bd-fclear')
    await expect($('.aiur-bo-table tbody tr')).toHaveCount(11)
    const executor=await executorDemo({page,$,hit,expect,screen})
    await hit('#options summary')
    await screen('options')
    await hit('#advance')
    await expect($('.bd-vp')).toContainText('68%')
    if (phone) {
      await disclosure(api,false)
      await disclosure(model,true)
    } else await desktopMeters()
    await executor.updated()
    await hit('.bd-fleet .bd-now-min')
    await expect($(fleet)).toContainText('68%')
    await hit('.aiur-shell__cog')
    await hit('.aiur-shell__menu-item:not(.ax-pause)')
    await expect($('.aiur-build')).toHaveAttribute('data-theme',theme==='light'?'dark':'light')
    await hit(fleet)
    await expect(transcript).toContainText('Leave room for a thumb')
    await expect($('.tk-request summary')).toContainText('Left')
    await tab('Description')
    await expect($('.bm-side')).toContainText('68%')
    await tab('Conversation')
    await input.fill('Draft before revocation')
    assert.ok(await page.evaluate(()=>window.observers()>0))
    await page.evaluate(()=>{
      const retired=document.querySelector('.bd-fleet [data-id="5"]')
      const send=document.querySelector('dialog .cv-send'), input=document.querySelector('dialog textarea')
      const pause=document.querySelector('.ax-pause')
      let left=-1
      window.early=()=>{ pause.click(); send.click(); left=document.querySelector('#host').childElementCount }
      document.querySelector('#stop').click()
      if (left!==0) throw Error('Build outlived its session: '+left)
      retired.click()
      send.click()
      if (input.value!=='') throw Error('Retired composer still has text')
    })
    await expect($('#host')).toBeEmpty()
    await expect($('#ended')).toBeVisible()
    await expect($('dialog')).toHaveCount(0)
    await expect($('body')).not.toContainText('Leave room for a thumb')
    await expect($('body')).not.toContainText('Keep the radar on the left')
    assert.equal(await page.evaluate(()=>window.observers()),0)
    assert.equal(await page.evaluate(()=>performance.getEntriesByType('resource').filter(e=>!e.name.startsWith('data:')).length),0)
    assert.deepEqual(errors,[])
    console.log(width,theme,'passed')
  } catch (error) {
    if (captures)await page.screenshot({path:join(captures,'failure.png')})
    console.error(errors)
    console.error((await $('body').innerText()).slice(0,450))
    throw error
  } finally { await page.close() }
}

try { for (const width of [1440,390,320]) for (const theme of ['dark','light']) await check(width,theme) }
finally { await browser.close() }
