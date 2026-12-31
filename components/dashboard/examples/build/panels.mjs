// Offline browser check using the extracted local packages. See panels.md.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { installedHost } from './installed.mjs'
import { snapshot } from './owner.mts'
import { panelOwners, panelData, logins } from './panel-data.mts'

const [root, toolRoot] = process.argv.slice(2)
assert(root && toolRoot, 'Pass the isolated consumer and tools directories')
const packages = createRequire(resolve(root, 'package.json'))
const tools = createRequire(resolve(toolRoot, 'package.json'))
const { chromium, expect } = tools('@playwright/test')
const esbuild = tools('esbuild')
const owners = panelOwners(root)
const frame = async second => panelData(owners, await snapshot(owners.planning, second, 0, 1, {run:owners.run}))
const frames = [await frame(false),await frame(true)]
const dashboard = name => name.endsWith('.css') ? packages.resolve('@aiur/dashboard/' + name)
  : resolve(root,'node_modules','@aiur','dashboard','dist',name+'.js')
const styles = ['build','build-fonts','build-fleet','build-usage'].map(n => readFileSync(dashboard(n+'.css'),'utf8')).join('\n')
const compiler = { bundle:true,format:'iife',target:'es2024',write:false,minify:true,metafile:true }
for (const name of ['build','build-usage','build-fleet','build-pause','build-links']) {
  const bundle = await esbuild.build({ ...compiler, entryPoints:[dashboard(name)] })
  for (const input of Object.keys(bundle.metafile.inputs)) {
    assert(!/fleet-view|group-quota|run-snapshots|ticket-details|build-activity-board/.test(input))
    for (const absent of ['build','build-usage','build-fleet','build-pause','build-links'])
      if (absent !== name) assert(!input.endsWith('/'+absent+'.js'))
  }
  console.log(name, gzipSync(bundle.outputFiles[0].contents).length,'gzip bytes')
}
const input = installedHost(join(import.meta.dirname,'panels-host.ts'))
const js = (await esbuild.build({ ...compiler, stdin:{contents:input,resolveDir:resolve(root),loader:'ts'} })).outputFiles[0].text
const html = `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';script-src 'nonce-local';font-src data:;img-src data:;connect-src 'none'">
<style>body{margin:0}${styles}</style><div id=host></div><script nonce=local>${js}</script>`
const browser = await chromium.launch({ executablePath:process.env.CHROME || '/usr/bin/chromium',
  args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND'] })

/** Several logins of one provider. Each keeps its own balance and pause, and the count covers neither. */
async function counts({page,show,phone}) {
  const names=['Workspace A','Workspace B','Workspace C'], used=[40,70,95], {now,usage}=frames[0]
  const box=page.locator('.ax-usage'), saved=usage.accounts[0].windows[0], full=page.viewportSize()
  const reads=()=>page.evaluate(()=>window.demo.calls.usage)
  const start=await reads()
  // Both sides of each width at which the usage rows, the page or the navigation change layout.
  const widths=phone ? [full.width] : [1440,961,960,700,699,...await edges(page,[520,290])]
  await page.setViewportSize(full)
  // Measuring crossed 700 px twice. Wait for those repaints before counting reads.
  await expect.poll(reads).toBe(start+(phone ? 0 : 2))
  const open=async()=>{
    for (const name of ['api','mdl']) {
      const button=box.locator('.'+name).getByRole('button',{expanded:false})
      if (await button.count()) await button.press('Enter')
    }
  }
  if (phone) await open()
  for (const logins of [3,2,1]) for (const paused of [false,true]) {
    const accounts=[['api','GitHub','REST','GraphQL'],['model','Codex','5h','7d']].flatMap(([type,provider,...kinds])=>
      names.slice(0,logins).map((alias,i)=>({type,provider,alias,
        windows:kinds.map((kind,k)=>({...saved,kind,usedPercent:used[i]+k})),
        ...(paused && type==='api' && i!==1 && {cooldownUntilMs:now+(i+1)*30_000})})))
    await show({usage:{...usage,accounts}})
    const before=await reads()
    for (const [group,provider,...kinds] of [['api','GitHub','REST','GraphQL'],['mdl','Codex','5h','7d']]) {
      const card=box.locator('.'+group)
      const holds=paused && group==='api' ? [0,2].filter(i=>i<logins).map(i=>names[i]+' · calls paused · '+(i+1)*30+'s left') : []
      await expect(card.locator('.ax-hold')).toHaveText(holds)
      for (const [i,name] of names.slice(0,logins).entries()) for (const [k,kind] of kinds.entries()) {
        const row=card.getByRole('img',{name:provider+' · '+name+' · '+kind})
        await expect(row.locator('.ax-pc')).toHaveText(100-used[i]-k+'% left')
        await expect(row).toHaveAccessibleName(new RegExp('resets in 2h 00m'+(holds.find(h=>h.startsWith(name))?.slice(name.length) ?? '')+'$'))
      }
      if (phone) {
        const button=card.getByRole('button')
        await button.press('Enter')
        await expect(card.locator('.ax-rows2')).not.toBeVisible()
        await button.press('Enter')
        await page.keyboard.press('Tab')
        await expect(card.locator('.ax-ln').first()).toBeFocused()
      }
    }
    assert.equal(await reads(),before,'keys read nothing')
    for (const width of widths) {
      await page.setViewportSize({...full,width})
      await expect(page.locator('.aiur-shell__meters')).toHaveCount(width<961 ? 0 : 1)
      // Build repaints below 700 px. Measure the new rows, not the ones it replaces.
      if (!phone) {
        const narrow=await page.locator('.bd-root').evaluate(el=>el.clientWidth<700)
        await expect.poll(reads).toBe(before+Number(narrow))
      }
      if (width<961) await open()
      const faults=await box.evaluate((area,logins)=>{
        const rect=el=>el.getBoundingClientRect(), found=[], rail=!!area.closest('.aiur-shell__meters')
        const apart=(a,b)=>a.right<=b.left || b.right<=a.left || a.bottom<=b.top || b.bottom<=a.top
        for (const row of area.querySelectorAll('.ax-r2')) {
          const at=row.querySelector('.ax-who').dataset.provider+' ', [mark,lines]=['.ax-mono','.ax-lns'].map(s=>rect(row.querySelector(s)))
          const badge=row.querySelector('.ax-x'), count=badge && rect(badge)
          if (!mark.width || !apart(mark,lines)) found.push(at+'symbol')
          if ((badge?.textContent ?? '') !== (logins>1 ? '×'+logins : '')) found.push(at+'wrong count')
          // The navigation has no room for the count.
          if (badge && rail !== !count.width) found.push(at+'count visibility')
          if (count?.width) {
            if (!apart(count,lines)) found.push(at+'count over readings by '+(count.right-lines.left).toFixed(1))
            if (!apart(count,mark)) found.push(at+'count over symbol')
            if (badge.scrollWidth>badge.clientWidth || count.top<rect(row).top || count.bottom>rect(row).bottom) found.push(at+'count cut')
          }
          for (const text of row.querySelectorAll('.ax-acc,.ax-hold,.ax-worst,.ax-pc'))
            if (rect(text).width && text.scrollWidth>text.clientWidth) found.push(at+'text cut')
        }
        if (document.documentElement.scrollWidth>innerWidth) found.push('page overflow')
        return found
      },logins)
      assert.deepEqual(faults,[],[width,logins,paused].join(' '))
    }
    await page.setViewportSize(full)
    // Build repaints from saved data once each time it crosses 700 px. The panel adds no read.
    await expect.poll(reads).toBe(before+(phone ? 0 : 2))
  }
}

/** Page widths that put the panel exactly at a limit and one pixel above it. */
async function edges(page, limits) {
  await page.setViewportSize({width:600,height:900})
  const margin=600-await page.locator('.bd-root').evaluate(el=>el.clientWidth)
  for (const limit of limits) {
    await page.setViewportSize({width:limit+margin,height:900})
    assert.equal(await page.locator('.bd-root').evaluate(el=>el.clientWidth),limit)
  }
  return limits.flatMap(limit=>[limit+margin+1,limit+margin])
}

/** Enlarged text and forced colors. One sample holds grouped, single, empty and unknown readings, with short and long resets. */
async function legible({page,show,phone}) {
  const {now,usage}=frames[0], box=page.locator('.ax-usage'), saved=usage.accounts[0].windows[0]
  const long=[{resetMs:null,usedPercent:null},{freshness:'missing',resetMs:null,observedMs:null,usedPercent:null},
    {resetMs:now-1000},{kind:'12h',usedPercent:20.9,resetMs:now+41_400_000}].map((x,i)=>({...saved,limitId:'limit '+i,...x}))
  const accounts=[['api','GitHub','Workspace A',40,90_000],['api','GitHub','Workspace B',100],['api','GitHub','Workspace C',null],
    ['api','Linear','Team',70],['model','Codex','Primary',85],['model','Claude','Studio',20],['model','Claude','Second',95]]
    .map(([type,provider,alias,usedPercent,wait])=>({type,provider,alias,windows:[{...saved,usedPercent},...(['Workspace B','Primary'].includes(alias) ? long : [])],
      ...(wait && {cooldownUntilMs:now+wait})}))
  await show({usage:{...usage,accounts}})
  const reads=()=>page.evaluate(()=>window.demo.calls.usage), before=await reads()
  await expect(box.locator('.ax-pc')).toHaveText(['60% left','0% left','unknown','unknown','unknown','unknown','79.1% left',
    '30% left','15% left','unknown','unknown','unknown','79.1% left','80% left','5% left'])
  await expect(box.locator('.ax-rs')).toHaveText(['2h 00m ↻','2h 00m ↻','reset unknown','not observed','window ended','2h 00m ↻','11h 30m/12h ↻',
    '2h 00m ↻','2h 00m ↻','reset unknown','not observed','window ended','11h 30m/12h ↻','2h 00m ↻','2h 00m ↻'])
  await expect(box.locator('.ax-hold')).toHaveText('Workspace A · calls paused · 90s left')
  // A focused row in the navigation shows its reset in place of its label.
  if (!phone) await box.getByRole('img',{name:/79.1% left/}).first().focus()
  const full=page.viewportSize()
  // The desktop page also shows the wide rows. At 820 px Build stays above its 700 px repaint at every text size.
  for (const width of phone ? [full.width] : [full.width,820]) for (const scale of [100,150,200]) {
    await page.setViewportSize({...full,width})
    await expect(page.locator('.aiur-shell__meters')).toHaveCount(width<961 ? 0 : 1)
    await page.evaluate(x=>{document.documentElement.style.fontSize=x+'%'},scale)
    const faults=await box.evaluate((area,scale)=>{
      const rail=!!area.closest('.aiur-shell__meters'), found=[], drawn=[], walk=document.createTreeWalker(area,NodeFilter.SHOW_TEXT)
      for (let text;text=walk.nextNode();) {
        const el=text.parentElement, style=getComputedStyle(el), size=parseFloat(style.fontSize), own=el.getBoundingClientRect()
        const row=(el.closest('.ax-ln') ?? el.closest('.ax-uc')).getBoundingClientRect()
        if (el.matches('.ax-mono') || style.visibility==='hidden') continue
        const range=document.createRange()
        range.selectNodeContents(text)
        const lines=new Map([...range.getClientRects()].map(r=>[r.top,r]).reverse())
        for (const r of lines.values()) {
          // A line box is taller than its glyphs, so take one font size around its middle.
          const middle=(r.top+r.bottom)/2, right=style.overflowX==='hidden' ? Math.min(r.right,own.right) : r.right
          drawn.push({el,name:text.data,left:r.left,right,top:middle-size/2,bottom:middle+size/2})
          if (r.left<row.left-1 || right>row.right+1 || middle-size/2<row.top-1 || middle+size/2>row.bottom+1) found.push(text.data+' leaves its place')
        }
      }
      for (const el of area.querySelectorAll(!rail ? '.ax-hold,.ax-pc,.ax-rs,.ax-acc' : '.ax-hold,.ax-pc,.ax-ln:focus .ax-rs,.ax-ln:not(:focus) .ax-short'))
        if (!drawn.some(d=>d.el===el)) found.push(el.textContent+' hidden')
      for (const el of area.querySelectorAll('.ax-r2')) if (el.scrollWidth>el.clientWidth) found.push('row too wide by '+(el.scrollWidth-el.clientWidth))
      for (const bar of area.querySelectorAll('.ax-bar')) {
        const {left,width}=bar.getBoundingClientRect(), value=drawn.find(d=>d.el===bar.parentElement.querySelector('.ax-pc'))
        if (width<12) found.push('bar of '+width+' px')
        if (value && value.top<bar.getBoundingClientRect().bottom && left>=value.left && left-value.right<3) found.push(value.name+' touches its bar')
      }
      // The navigation shortens labels at the usual size only.
      if (rail && scale>100) for (const el of area.querySelectorAll('.ax-short,.ax-ln:focus .ax-rs'))
        if (el.scrollWidth>el.clientWidth || el.scrollHeight>el.clientHeight) found.push(el.textContent+' shortened')
      for (const el of area.querySelectorAll('.ax-mono,.ax-x,.ax-bar')) {
        const {left,right,top,bottom}=el.getBoundingClientRect()
        if (right>left) drawn.push({el,name:el.className,left,right,top,bottom})
      }
      const inside=(a,b)=>a.el===b.el ? a.name!==b.name : a.el.contains(b.el)
      for (const [i,a] of drawn.entries()) for (const b of drawn.slice(i+1))
        if (!inside(a,b) && Math.min(a.right,b.right)-Math.max(a.left,b.left)>1 &&
          Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1) found.push(a.name+' over '+b.name)
      // The panel fits, and adds no width to any element up to the one that scrolls the page.
      const hosts=[]
      for (let el=area.parentElement;el;el=el.parentElement) hosts.push(el)
      const widths=()=>hosts.map(el=>el.scrollWidth), filled=widths()
      if (area.scrollWidth>area.clientWidth) found.push('panel too wide')
      area.style.display='none'
      if (widths().some((width,i)=>width<filled[i])) found.push('panel widens the page')
      area.style.display=''
      return found
    },scale)
    assert.deepEqual(faults,[],[page.viewportSize().width,scale+'%',faults.length].join(' '))
    // Usual text keeps the reset beside its bar, except on panels of 290 px and below.
    if (phone && scale===100) assert.equal(await box.evaluate(area=>{
      const [bar,reset]=['.ax-bar','.ax-rs'].map(s=>area.querySelector(s).getBoundingClientRect())
      return reset.left>=bar.right === area.closest('.bd-root').clientWidth>290
    }),true,'usual row layout')
  }
  await page.setViewportSize(full)
  await expect(page.locator('.aiur-shell__meters')).toHaveCount(phone ? 0 : 1)
  await page.evaluate(()=>{document.documentElement.style.fontSize=''})
  await page.emulateMedia({forcedColors:'active',reducedMotion:'reduce'})
  const seen=await box.evaluate(area=>{
    const probe=document.body.appendChild(document.createElement('i')), color=name=>{probe.style.color=name;return getComputedStyle(probe).color}
    const ink=color('CanvasText'), page=color('Canvas'), css=(el,...names)=>names.map(n=>getComputedStyle(el)[n]), found=[]
    if (ink===page) found.push('no forced colors')
    for (const who of area.querySelectorAll('.ax-who')) {
      const mark=who.querySelector('.ax-mono'), [text,back,image,mask]=css(mark,'color','backgroundColor','backgroundImage','maskImage')
      // A drawn mark needs a transparent letter. Otherwise the browser paints a page-colored box over it.
      const clear=text==='rgba(0, 0, 0, 0)'
      const visible=mask!=='none' ? clear && back===ink : image!=='none' ? clear : text===ink && back!==ink
      if (!visible) found.push(who.dataset.provider+' symbol')
    }
    for (const bar of area.querySelectorAll('.ax-bar')) {
      const value=bar.previousSibling.textContent, fill=bar.firstChild
      if (value==='unknown') {
        if (fill || css(bar,'borderTopStyle')[0]!=='dashed') found.push('unknown bar')
        continue
      }
      const [style,edge,back]=css(bar,'outlineStyle','outlineColor','backgroundColor')
      if (style!=='solid' || edge!==ink || back===ink) found.push(value+' track')
      if (css(fill,'backgroundColor')[0]!==ink) found.push(value+' fill')
      if (Math.abs(fill.offsetWidth/bar.clientWidth*100-parseFloat(value))>2) found.push(value+' length')
    }
    probe.remove()
    return found
  })
  assert.deepEqual(seen,[],'forced colors')
  const row=box.locator('.ax-ln').first()
  await row.focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  await expect(row).toBeFocused()
  assert.equal(await row.evaluate(el=>getComputedStyle(el).outlineStyle),'solid')
  await expect(row).toHaveAccessibleName(/Workspace A .*60% left · resets in 2h 00m · calls paused · 90s left$/)
  await page.emulateMedia({forcedColors:'none',reducedMotion:'reduce'})
  assert.equal(await reads(),before,'text size and colors read nothing')
}

async function exercise(width, theme) {
  const phone = width<700, errors = []
  const page = await browser.newPage({viewport:{width,height:phone?844:900},isMobile:phone,hasTouch:phone,
    offline:true,serviceWorkers:'block',reducedMotion:'reduce',timezoneId:'UTC'})
  page.setDefaultTimeout(5000)
  const url = 'https://build.invalid/build'
  await page.route('**/*',route => {
    if (route.request().url()===url && route.request().isNavigationRequest())
      return route.fulfill({status:200,contentType:'text/html',body:html})
    errors.push('unexpected network request')
    return route.abort()
  })
  page.on('pageerror',e=>errors.push(e.message))
  page.on('websocket',()=>errors.push('socket'))
  const get = selector => page.locator(selector)
  const show = (changes,index=0) => page.evaluate(([i,x])=>window.demo.show(i,x),[index,changes])
  const worker = '.bd-fleet .bd-card'
  try {
    await page.goto(url)
    await page.evaluate(([frames,theme])=>{window.demo=window.start(frames,theme)},[frames,theme])
    await expect(get(worker)).toContainText('Designer')
    await expect(get(worker)).toContainText('42%')
    await expect(get('.bd-gateways')).toContainText('1 gateway')
    await expect(get('.ax-usage')).toContainText('100% left')
    await expect(get('.ax-usage')).toContainText('0% left')
    await expect(get('.ax-usage')).toContainText('unknown')
    await expect(get('.ax-usage')).toContainText('Primary')
    await expect(get('.ax-usage')).toContainText('Second')
    await page.evaluate(()=>document.fonts.ready)
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    const commands = get('.aiur-shell__nav [title="Commands"]')
    await expect(commands).toHaveAttribute('aria-description', '2 open requests for you')
    await expect(get('.aiur-shell__nav .attn')).toHaveText('2')
    await commands.click()
    const calls = await page.evaluate(()=>window.demo.calls)
    assert.equal(calls.commands, 1)
    assert.deepEqual([calls.fleet,calls.usage],[1,1])
    await get(worker).press('Enter')
    assert.deepEqual(await page.evaluate(()=>window.demo.calls.opened),['5/'+frames[0].assigned.generation])
    await expect(get(worker)).toBeFocused()
    await get('.bd-fleet .bd-now-min').click()
    await expect(get(worker)).not.toBeVisible()
    await get('.bd-fleet .bd-now-min').click()
    await expect(get(worker)).toBeVisible()
    await page.evaluate(()=>{window.old=window.demo.old()})
    await show({usage:'forbidden'})
    await expect(get('.ax-usage')).toContainText('Usage locked')
    await expect(get('.ax-usage')).not.toContainText('Primary')
    await page.evaluate(()=>window.old())
    assert.equal(await page.evaluate(()=>window.demo.calls.opened.length),1)
    const sample = () => structuredClone(frames[0].fleet)
    for(const change of [
      f=>f.stamp.grantRevision='changed', f=>f.stamp.actor='different', f=>f.stamp.epoch='old',
      f=>f.stamp.executor='different', f=>f.expiresAtMs--, f=>f.assignments[0].generation='old',
      f=>f.assignments[0].attempt='other', f=>f.rows[0].children[0].stopAckMs=frames[0].now,
      f=>f.rows[0].children[0].observedMs=0, f=>f.rows[0].source.fresh=false,
      f=>f.rows[0].conflictingChildren=['A'], f=>f.rows[0].project='other',
    ]) {
      const f=sample()
      change(f)
      await show({fleet:f})
      await expect(get('.bd-fleet')).toContainText('Agent states unavailable')
      await expect(get('.bd-fleet')).not.toContainText('Designer')
      await expect(get(worker)).toHaveCount(0)
    }
    // The host adds the pause that the broker saved. Balances and resets stay as they are.
    const held=structuredClone(frames[0].usage), hold='Core · calls paused · 90s left'
    held.accounts[0].cooldownUntilMs=frames[0].now+90_000
    await show({usage:held})
    const apis=get('.ax-usage .api'), line=apis.locator('.ax-hold')
    if (phone) {
      await expect(line).not.toBeVisible()
      const open=apis.getByRole('button',{name:'APIs 1 of 1 account paused'})
      await expect(open).toBeVisible()
      await open.press('Enter')
    }
    await expect(line).toHaveText(hold)
    await expect(line).toBeInViewport({ratio:1})
    await expect(apis.locator('.ax-pc')).toHaveText('60% left')
    await expect(apis.getByRole('img',{name:/Core .*60% left.*resets in 2h 00m · calls paused · 90s left$/})).toBeVisible()
    await expect(get('.ax-usage .mdl')).not.toContainText('paused')
    assert(await line.evaluate(el=>el.scrollWidth<=el.clientWidth && document.documentElement.scrollWidth<=innerWidth))
    const second={...structuredClone(held.accounts[0]),alias:'Second app'}
    held.accounts.push(second)
    const day=86_400_000, wait=['Core · calls paused · 90s left','Second app · calls paused · 1d 1h left']
    for (const [first,other,label] of [[90_000,day+59*60_000,'2 of 2 accounts paused'],[90_000,0,'1 of 2 accounts paused'],[0,0,'1 API']]) {
      held.accounts[0].cooldownUntilMs=frames[0].now+first
      second.cooldownUntilMs=frames[0].now+other
      await show({usage:held})
      await expect(line).toHaveText(wait.filter((_,i)=>[first,other][i]))
      assert(await line.evaluateAll(all=>all.every(el=>el.scrollWidth<=el.clientWidth)))
      if (!phone) continue
      const text=apis.getByRole('button',{name:'APIs '+label,exact:true}).locator('span')
      await expect(text).toBeInViewport({ratio:1})
      assert(await text.evaluate(el=>el.getClientRects().length===1 && el.scrollWidth<=el.clientWidth &&
        document.documentElement.scrollWidth<=innerWidth))
    }
    held.accounts.pop()
    if (phone) await apis.getByRole('button').press('Enter')
    await show({usage:held})
    await expect(line).toHaveCount(0)
    await expect(get('.ax-usage')).not.toContainText('paused')
    held.accounts[0].cooldownUntilMs=null
    await show({usage:held})
    await expect(get('.ax-usage')).toContainText('Usage unavailable')
    const u=structuredClone(frames[0].usage)
    u.stamp.account='someone else'
    await show({usage:u})
    await expect(get('.ax-usage')).not.toContainText('Primary')
    const usage = logins(frames[0],owners.mergeReadings)
    await show({usage})
    await expect(get('.ax-worst')).toHaveText('worst 12% left')
    await expect(get('.ax-pc')).toHaveText(['90% left','70% left','71% left','12% left','unknown'])
    await expect(get('.ax-ln.stale .ax-acc')).toHaveText(['second · 5h · stale · 2h 00m ago','second · 7d · stale · 2h 00m ago'])
    await expect(get('.ax-acc').first()).toHaveText('default · 5h · fresh · 42s ago')
    await expect(get('.ax-acc').last()).toHaveText('unread · unavailable · age unknown')
    if (!phone) {
      const stale = get('.aiur-shell__meters .ax-ln.stale .ax-short')
      await expect(stale).toHaveText(['second · 5h · stale','second · 7d · stale'])
      assert(await stale.evaluateAll(labels=>labels.every(el=>el.clientWidth >= el.scrollWidth && el.clientHeight >= el.scrollHeight)))
    }
    usage.accounts[0].windows[0].resetMs=frames[0].now
    usage.accounts[1].alias='<b>literal</b>'
    await show({usage})
    await expect(get('.ax-ln').first()).toContainText('window ended')
    await expect(get('.ax-ln').first()).not.toContainText('90% left')
    await expect(get('.ax-acc b')).toHaveCount(0)
    await counts({page,show,phone})
    await legible({page,show,phone})
    const stale = structuredClone(frames[0].evidence)
    stale.key.attempt='another'
    await show({evidence:stale})
    await expect(get(worker)).toContainText('Designer')
    await expect(get(worker)).not.toContainText('42%')
    const missing=sample()
    missing.partial=true
    missing.missing=[...missing.sources]
    await show({fleet:missing})
    await expect(get('.bd-gateways')).toContainText('1 unavailable')
    await expect(get(worker)).toHaveCount(0)
    await show({fleet:'denied'})
    await expect(get('.bd-fleet')).toContainText('Agent states unavailable')
    await show()
    await expect(get(worker)).toContainText('Designer')
    await page.evaluate(()=>{window.demo.hold();window.demo.show()})
    await show({},1)
    await page.evaluate(()=>window.demo.release())
    await expect(get(worker)).toContainText('68%')
    assert(await page.evaluate(()=>window.demo.calls.aborts>0))
    await page.evaluate(()=>{window.demo.hold();window.demo.show(1);window.demo.lose();window.demo.release()})
    await expect(get('#host')).toContainText('Build unavailable')
    await expect(get('#host')).not.toContainText('Designer')
    await expect(get('#host')).not.toContainText('Primary')
    await page.evaluate(()=>window.demo.dispose())
    await page.clock.install()
    await page.evaluate(([frames,theme])=>{window.demo=window.start(frames,theme)},[frames,theme])
    await expect(get(worker)).toContainText('Designer')
    await page.evaluate(()=>window.demo.expire())
    await page.clock.fastForward(30_001)
    await expect(get('#host')).toContainText('Build unavailable')
    await expect(get('#host')).not.toContainText('Primary')
    await page.evaluate(()=>window.demo.dispose())
    await expect(get('#host')).toBeEmpty()
    assert.deepEqual(errors,[])
    assert.equal(await page.evaluate(()=>performance.getEntriesByType('resource').filter(r=>!r.name.startsWith('data:')).length),0)
    console.log(width, theme, 'passed')
  } finally { await page.close() }
}
try {
  for (const width of [1440,520,390,320]) for (const theme of ['dark','light']) await exercise(width,theme)
} finally { await browser.close() }
