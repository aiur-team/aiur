// The installed Build after a lost connection, in Chromium. The connection, grants, clock and decisions are local fixtures.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve, sep } from 'node:path'
import { installedHost } from './installed.mjs'
import { operatorFrames } from './operator-frame.mts'

// One session with a switch for every fact that the host decides.
const session=`
import { mountBuild } from '@aiur/dashboard/build'
import { buildList } from '@aiur/dashboard/build-list'
import { buildLinks } from '@aiur/dashboard/build-links'
import { operatorTicket } from 'sample-ticket'
window.start=(root,frames,theme,linked)=>{
  const life=new AbortController(), {signal}=life
  let frame=frames[0], shift=0, online=true, stamp=frame.stamp, until=0
  const tries=[], stopped=[]
  const runs={
    pin:({id,generation})=>id===frame.assigned.ticket&&generation===frame.assigned.generation?frame.assigned:null,
    read:()=>online?frame.evidence:null,
  }
  const ticket=operatorTicket(()=>frame,signal), list=buildList(runs)
  const host={
    path:'/build',binding:frame.binding,signal,theme,ticket,runs,view:'List',views:{List(view){window.board=view.signal;return list(view)}},
    history:linked?buildLinks(window):undefined,
    now:()=>frame.now+shift, current:()=>stamp,
    read:filter=>online?frame.answers.find(({result})=>JSON.stringify(result.state.scope)===JSON.stringify(filter))??null:null,
    retain:stamp=>until?{stamp:{...stamp},untilMs:until}:null,
    reconnect(signal){
      const wait=Promise.withResolvers(), n=tries.push(wait)-1
      signal.addEventListener('abort',()=>{stopped.push(n);window.onend?.()})
      return wait.promise
    },
  }
  const view=mountBuild(root,host)
  return {
    allow(ms){until=ms&&frame.now+shift+ms}, clock(ms){shift=ms}, left:()=>frame.stamp.expiresAtMs-frame.now,
    lose(){online=false;return view.refresh()}, grant(next){stamp=next?{...frame.stamp,...next}:null;return view.refresh()},
    load(){frame=frames[1];stamp=frame.stamp;online=true;shift=0;ticket.update()},
    again(){
      // A newer plan with the same content.
      const stamp={...frame.stamp,generation:frame.stamp.generation+1}
      frame={...frame,stamp,evidence:{...frame.evidence,stamp},
        answers:frame.answers.map(({result})=>({stamp,result:{...result,generation:stamp.generation}}))}
      window.a.show(stamp)
      return view.refresh()
    },
    show(next){stamp=next;online=true;shift=0},
    unreadable(){Object.defineProperty(host,'retain',{get(){throw Error('Host')}})},
    refresh:()=>view.refresh(), tries:()=>tries.length, stopped:()=>stopped,
    answer(ok){ok?tries.at(-1).resolve():tries.at(-1).reject(Error('Offline'))}, abort(){life.abort()},
  }
}`

// The ticket's reader counts its subscriptions and can call the page while one stops.
function observedStop(source) {
  const add='listeners.add(listener)', stop='return ()=>listeners.delete(listener)'
  assert(source.split(add).length===2&&source.split(stop).length===2,'The sample reader changed')
  return source.replace(add,'{ listeners.add(listener); window.peak=Math.max(window.peak??0,listeners.size) }')
    .replace(stop,'return ()=>{ if (listeners.delete(listener)) window.onstop5?.() }')
}

const [consumer,toolsRoot,captures]=process.argv.slice(2)
assert(consumer&&toolsRoot,'Pass separate installed consumer and browser tools directories')
const root=resolve(consumer), tools=createRequire(resolve(toolsRoot,'package.json')), packages=createRequire(resolve(root,'package.json'))
const made=await tools('esbuild').build({
  stdin:{contents:session,resolveDir:root,loader:'js'}, absWorkingDir:root,
  plugins:[{name:'sample',setup(build) {
    build.onResolve({filter:/^sample-ticket$/},()=>({path:'ticket',namespace:'sample'}))
    build.onLoad({filter:/./,namespace:'sample'},()=>({
      contents:observedStop(installedHost(resolve(import.meta.dirname,'operator-ticket.ts'))),resolveDir:root,loader:'ts'}))
  }}],
  format:'iife', target:'es2024', bundle:true, minify:true, write:false, metafile:true,
})
const installed=resolve(root,'node_modules/@aiur')+sep
const inputs=Object.keys(made.metafile.inputs).filter(file=>!/^<stdin>$|^sample:ticket$/.test(file)).map(file=>resolve(root,file))
assert(inputs.every(file=>file.startsWith(installed)),'Every renderer must come from the consumer')
assert(inputs.some(file=>file.endsWith('dashboard/dist/build-recovery.js')))
const code=made.outputFiles[0].text
assert(!/XMLHttpRequest|WebSocket|\bfetch\(|(?:local|session)Storage/.test(code))
const css=['build-fonts','build','build-list','build-ticket'].map(name=>readFileSync(packages.resolve('@aiur/dashboard/'+name+'.css'),'utf8')).join('\n')
const frames=await operatorFrames(root)

const { chromium,expect }=tools('@playwright/test')
const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/chromium',
  args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']})

async function check(width,theme) {
  const page=await browser.newPage({viewport:{width,height:844},offline:true,serviceWorkers:'block'}), errors=[]
  page.setDefaultTimeout(5000)
  page.on('pageerror',error=>errors.push(error.message))
  await page.route('**/*',route=>{
    if (route.request().isNavigationRequest()) return route.fulfill({contentType:'text/html',
      body:'<!doctype html><meta name="viewport" content="width=device-width"><link rel="icon" href="data:,"><div id="a"></div><div id="b"></div>'})
    errors.push('Network request')
    return route.abort()
  })
  await page.goto('https://recovery.invalid/build')
  await page.addStyleTag({content:css})
  // Count the timers that are still waiting.
  await page.evaluate(()=>{
    const { setTimeout:start,clearTimeout:stop }=window, open=window.waiting=new Set()
    window.setTimeout=(run,ms)=>{ const id=start(()=>{ open.delete(id); run() },ms); open.add(id); return id }
    window.clearTimeout=id=>{ open.delete(id); stop(id) }
  })
  await page.addScriptTag({content:code})
  await page.evaluate(({frames,theme})=>{
    const other=structuredClone(frames)
    for (const frame of other) for (const part of [frame.binding,frame.stamp,frame.evidence.stamp,
      ...frame.answers.flatMap(({stamp,result})=>[stamp,result])]) part.epoch='second'
    // One page has one history owner.
    window.a=window.start(document.querySelector('#a'),frames,theme,true)
    window.b=window.start(document.querySelector('#b'),other,theme)
  },{frames,theme})
  const $=(name,css)=>page.locator('#'+name+' '+css)
  const run=(name,method,...values)=>page.evaluate(([name,method,values])=>window[name][method](...values),[name,method,values])
  const card=(name='a')=>$(name,'.bd-vp [data-id="5"]').first()
  const words=$('a','.tk-body textarea'), bar=$('a','.bd-offline'), again=$('a','.bd-offline button')
  const frozen=async()=>{
    // The same eleven tickets that List showed.
    await expect($('a','.bd-vp .bd-card')).toHaveCount(11)
    await expect($('a','.bd-vp [role=button]')).toHaveCount(0)
    await expect($('a','.bd-vp').locator('a[href],input,textarea,button:enabled')).toHaveCount(0)
    await expect($('a','.bd-vp [role=progressbar]')).toHaveCount(0)
    await expect($('a','dialog')).toHaveCount(0)
    await expect(bar).toContainText(/\d+[smh] old/)
  }
  const gone=async()=>{
    await expect($('a','.bd-card')).toHaveCount(0)
    await expect(bar).toContainText('Build unavailable')
    assert.doesNotMatch(await $('a','.aiur-build').textContent(),/Refine the radar|snapshot/i)
    // No ticket, group or focus key stays in any attribute either.
    assert.doesNotMatch(await $('a','.aiur-build').evaluate(item=>item.outerHTML),/Refine the radar|data-id=/)
    assert.deepEqual(await bar.locator('[data-focus]').evaluateAll(items=>items.map(item=>item.dataset.focus)),['reconnect'])
  }
  try {
    // Two sessions each hold an unsent message. Only the first one loses its connection.
    for (const [name,text] of [['b','Second session'],['a','Not sent yet']]) {
      await card(name).click()
      await $(name,'.tk-body textarea').fill(text)
      if (name==='b') await page.keyboard.press('Escape')
    }
    await run('a','allow',60_000)
    assert.equal(await run('a','lose'),false)
    await frozen()
    await expect(bar).toContainText('Connection lost. Read-only snapshot.')
    await expect(again).toBeFocused()
    await expect($('b','.bd-list .lr').first()).toBeVisible()
    await expect($('b','.bd-offline')).toHaveCount(0)
    // The bar fits, the button is easy to press and nothing covers it.
    const fit=await again.evaluate(item=>{
      const at=item.getBoundingClientRect(), row=item.parentElement
      return { wide:document.documentElement.scrollWidth<=innerWidth&&row.scrollWidth<=row.clientWidth, high:at.height>=44,
        inside:at.left>=0&&at.right<=innerWidth, hit:document.elementFromPoint(at.x+at.width/2,at.y+at.height/2)===item }
    })
    assert.deepEqual(fit,{wide:true,high:true,inside:true,hit:true})
    if (captures) await page.screenshot({path:join(captures,`recovery-held-${width}-${theme}.png`)})
    // A pointer or key on a card opens nothing.
    await $('a','.bd-vp [data-id="5"]').click()
    await frozen()

    // Hiding or returning to the page never starts a try.
    await page.evaluate(()=>{ document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('pageshow')) })
    assert.equal(await run('a','tries'),0)

    // Pending, then a failed try. A second press counts for nothing and focus stays.
    await again.focus()
    await page.keyboard.press('Enter')
    await expect(again).toHaveText('Reconnecting…')
    await expect(again).toHaveAttribute('aria-disabled','true')
    await page.keyboard.press('Enter')
    assert.equal(await run('a','tries'),1)
    await run('a','answer',false)
    await expect(bar).toContainText('Could not reconnect. Read-only snapshot.')
    await expect(again).toBeFocused()
    await frozen()

    // A second try succeeds. The same view, ticket and unsent text return. Nothing was sent.
    await page.keyboard.press('Enter')
    await run('a','load')
    await run('a','answer',true)
    await expect(words).toHaveValue('Not sent yet')
    await expect($('a','dialog[open]')).toContainText('Refine the radar')
    await expect($('a','.cv-log article').filter({hasText:'Not sent yet'})).toHaveCount(0)
    await expect($('a','.bd-vp')).toHaveAttribute('data-view','List')
    await expect(bar).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(card()).toBeFocused()

    // Closed before the loss, so it stays closed. Focus returns to the same card.
    // Drawing the same reading again after ten seconds does not make it look new.
    await run('a','allow',60_000)
    await run('a','clock',10_000)
    assert.equal(await run('a','refresh'),true)
    await run('a','lose')
    await expect(bar).toContainText(/1\ds old/)
    await expect(again).toBeFocused()
    await run('a','load')
    assert.equal(await run('a','refresh'),true)
    await expect($('a','dialog[open]')).toHaveCount(0)
    await expect(card()).toBeFocused()

    // A late answer after a newer reading, then after the end of the session, changes nothing.
    await run('a','lose')
    await again.press('Enter')
    await run('a','load')
    await run('a','refresh')
    const before=await $('a','.bd-vp').textContent()
    await run('a','answer',false)
    assert.deepEqual(await run('a','stopped'),[2])
    assert.equal(await $('a','.bd-vp').textContent(),before)
    await expect(bar).toHaveCount(0)

    // The decision ends on time and a clock that moves back revives nothing.
    await run('a','allow',60_000)
    await card().focus()
    await run('a','lose')
    await frozen()
    await run('a','clock',60_000)
    await page.evaluate(()=>window.dispatchEvent(new Event('focus')))
    await gone()
    await expect(again).toBeFocused()
    if (captures) await page.screenshot({path:join(captures,`recovery-ended-${width}-${theme}.png`)})
    await run('a','allow',60_000)
    await run('a','clock',0)
    assert.equal(await run('a','refresh'),false)
    await gone()
    await run('a','load')
    assert.equal(await run('a','refresh'),false,'this reading had expired')
    await gone()

    // The new reading follows an address that Back changed while offline. The old ticket stays closed.
    await run('a','again')
    await $('a','').getByRole('tab',{name:'Kanban',exact:true}).click()
    await $('a','').getByRole('tab',{name:'List',exact:true}).click()
    await card().click()
    await expect($('a','dialog[open]')).toHaveCount(1)
    await run('a','allow',60_000)
    await run('a','lose')
    await frozen()
    await page.goBack()
    await expect(page).toHaveURL(/view=kanban$/)
    await frozen()
    await run('a','again')
    await expect($('a','.bd-vp')).toHaveAttribute('data-view','Kanban')
    await expect($('a','').getByRole('tab',{name:'Kanban',exact:true})).toBeFocused()
    await expect($('a','dialog[open]')).toHaveCount(0)
    await expect(page).toHaveURL(/view=kanban$/)
    await page.goForward()
    await expect($('a','.bd-vp')).toHaveAttribute('data-view','List')
    await expect($('a','dialog[open]')).toHaveCount(0)
    await expect(page).toHaveURL(/view=list$/)
    await run('a','lose')

    // The person closes the ticket as the first event after the reading expired. It stays closed.
    const close=$('a','dialog [part=close]'), late=()=>run('a','left').then(left=>run('a','clock',left))
    for (const how of ['Escape','Close','neither']) {
      await run('a','again')
      await card().click()
      await expect($('a','dialog[open]')).toHaveCount(1)
      await words.fill('Kept by the host')
      await run('a','allow',600_000)
      await late()
      if (how==='Escape') await page.keyboard.press('Escape')
      if (how==='Close') await close.click()
      if (how==='neither') await run('a','refresh')
      await frozen()
      await run('a','again')
      await expect(bar).toHaveCount(0)
      await expect($('a','dialog[open]')).toHaveCount(how==='neither'?1:0)
      if (how==='neither') {
        await expect(words).toHaveValue('Kept by the host')
        await page.keyboard.press('Escape')
      }
    }

    // The reader of a ticket refreshes Build while it stops. The person's close still counts, and the focus returns.
    for (const how of ['Escape','Close','refresh']) {
      await run('a','again')
      await card().click()
      await expect($('a','dialog[open]')).toHaveCount(1)
      await words.fill('Kept while closing')
      await page.evaluate(()=>{
        window.peak=0
        window.onstop5=()=>{ window.onstop5=undefined; window.a.refresh() }
      })
      if (how==='Escape') await page.keyboard.press('Escape')
      if (how==='Close') await close.click()
      if (how==='refresh') await run('a','refresh')
      assert.equal(await page.evaluate(()=>window.onstop5),undefined)
      await expect($('a','dialog[open]')).toHaveCount(how==='refresh'?1:0)
      if (how!=='refresh') {
        await expect(card()).toBeFocused()
        await run('a','refresh')
        await expect($('a','dialog[open]')).toHaveCount(0)
        await card().click()
      }
      await expect(words).toHaveValue('Kept while closing')
      assert.equal(await page.evaluate(()=>window.peak),1,'One subscription at a time')
      if (how!=='refresh') await page.keyboard.press('Escape')
    }

    // A board that ends refreshes Build. The old ticket has stopped its subscription by then.
    await words.click()
    await page.evaluate(()=>{
      window.peak=0
      window.board.addEventListener('abort',()=>window.a.refresh(),{once:true})
      window.a.refresh()
    })
    await expect($('a','dialog[open]')).toHaveCount(1)
    await expect(words).toHaveValue('Kept while closing')
    assert.equal(await page.evaluate(()=>window.peak),1,'One subscription at a time')

    // The connection fails again while a new reading ends the pending try. The same notice stays and draws nothing as live.
    await run('a','allow',600_000)
    await run('a','lose')
    await again.press('Enter')
    await again.evaluate(item=>{ window.button=item })
    assert.equal(await page.evaluate(()=>{
      window.onend=()=>{ window.onend=undefined; window.a.lose() }
      return window.a.again()
    }),false)
    await frozen()
    await expect(again).toHaveText('Reconnect')
    await expect(again).toBeFocused()
    assert(await again.evaluate(item=>item===window.button))
    await expect(bar).toContainText('Could not reconnect. Read-only snapshot.')
    // While the host still allows the snapshot, the next reading brings the ticket back. After a denial it does not.
    for (const allowed of [true,false]) {
      if (!allowed) {
        await run('a','lose')
        await run('a','allow',0)
      }
      assert.equal(await run('a','again'),true)
      await expect($('a','dialog[open]')).toHaveCount(allowed?1:0)
      if (allowed) await expect(words).toHaveValue('Kept while closing')
    }

    // The host shortens its decision. The snapshot ends by itself, long before the next five-second check.
    for (const how of ['refresh','Reconnect']) {
      await run('a','again')
      await run('a','allow',60_000)
      await run('a','lose')
      await frozen()
      await run('a','allow',600)
      if (how==='refresh') await run('a','refresh')
      else await again.press('Enter')
      await expect($('a','.bd-card')).toHaveCount(0,{timeout:2_000})
      await gone()
    }

    // Without a snapshot a try that finds nothing says so in the same live region. Focus stays.
    await run('a','allow',0)
    const said=bar.locator('[role=status]')
    await said.evaluate(item=>{ window.region=item })
    await again.focus()
    for (const ok of [true,false]) {
      await page.keyboard.press('Enter')
      await expect(again).toHaveText('Reconnecting…')
      await run('a','answer',ok)
      await expect(said).toHaveText('Could not reconnect. Build unavailable')
      await expect(again).toBeFocused()
      assert(await said.evaluate(item=>item===window.region))
    }

    // The other session kept its board and its text. It then loses its grant with no snapshot allowed.
    await card('b').click()
    await expect($('b','.tk-body textarea')).toHaveValue('Second session')
    await run('b','allow',60_000)
    assert.equal(await run('b','grant',{grantRevision:'changed'}),false)
    await expect($('b','.bd-card')).toHaveCount(0)
    await expect($('b','dialog')).toHaveCount(0)
    await expect($('b','.bd-offline')).toContainText('Build unavailable')

    // A decision that cannot be read clears the board and the open ticket too.
    await run('b','load')
    assert.equal(await run('b','refresh'),true)
    await card('b').click()
    await expect($('b','dialog[open]')).toHaveCount(1)
    await run('b','unreadable')
    assert.equal(await run('b','lose'),false)
    await expect($('b','.bd-card')).toHaveCount(0)
    await expect($('b','dialog')).toHaveCount(0)
    await expect($('b','.bd-offline')).toContainText('Build unavailable')
    await run('b','abort')
    await expect($('b','.aiur-build')).toHaveCount(0)

    // End the session during a try. Its ten-second limit and every other timer end too.
    await again.press('Enter')
    assert(await page.evaluate(()=>window.waiting.size)>0)
    await run('a','abort')
    await run('a','answer',true)
    await expect($('a','.aiur-build')).toHaveCount(0)
    assert.equal(await page.evaluate(()=>window.waiting.size),0)
    assert.deepEqual(errors,[])
    console.log(width,theme,'recovery passed')
  } catch(error) {
    console.error(width,theme,errors)
    if (captures) await page.screenshot({path:join(captures,`recovery-failure-${width}-${theme}.png`)})
    throw error
  } finally { await page.close() }
}
try { for (const width of [1440,390,320]) for (const theme of ['dark','light']) await check(width,theme) }
finally { await browser.close() }
