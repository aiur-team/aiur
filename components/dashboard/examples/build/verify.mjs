import { order,gantt,timing,late,failed,authorized,insets,zoom } from './order.mjs'
import { list,timeline,dense,returnToList,jumpLive,axisKeys,scope,isolated,absent,progress } from './layers.mjs'
import { controls,assignments,triage,ticket,alternative,revoke,unsafe,invalid,permissions,retiredTicket } from './checks.mjs'
import { tracedWork,tracing } from './traces.mjs'
import { estimates, workerMarks } from './estimates.mjs'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { gzipSync } from 'node:zlib'
import { installedHost } from './installed.mjs'
import { snapshot } from './owner.mts'
// Supply preinstalled, reviewed tool and package directories. No install runs here.
const [pkgRoot,toolsRoot]=process.argv.slice(2)
assert(pkgRoot&&toolsRoot,'Pass the isolated consumer and tools directories')
const packages=resolve(pkgRoot,'node_modules')
const tools=createRequire(resolve(toolsRoot,'package.json'))
const { chromium,expect }=tools('@playwright/test')
const esbuild=tools('esbuild')
const file=name=>join(import.meta.dirname,name)
const consumer=createRequire(resolve(pkgRoot,'package.json'))
const operator=name=>join(packages,'@aiur',name)
const planning=consumer(operator('build-activity-board/dist/planning.js'))
const base=readFileSync(consumer.resolve('@aiur/dashboard/build.css'),'utf8')
const usage=readFileSync(consumer.resolve('@aiur/dashboard/build-usage.css'),'utf8')
const body=['build','build-fonts','build-list','build-timeline','build-gantt','build-order'].map(name=>readFileSync(consumer.resolve('@aiur/dashboard/'+name+'.css'),'utf8')).join('\n')+readFileSync(consumer.resolve('@aiur/group-build-order/review.css'),'utf8')
const compiler={nodePaths:[packages],format:'iife',bundle:true,target:'es2024',write:false,minify:true,metafile:true}
const compiled=await esbuild.build({...compiler,stdin:{contents:installedHost(file('host.ts')),resolveDir:resolve(pkgRoot),loader:'ts'}})
const solo=await esbuild.build({...compiler,entryPoints:[operator('dashboard/dist/build.js')]})
for(const name of ['build-list','build-timeline','build-gantt','build-order']) {
  const tab=await esbuild.build({...compiler,entryPoints:[operator('dashboard/dist/'+name+'.js')]})
  const touched=Object.keys(tab.metafile.inputs)
  for(const entry of ['build-list','build-timeline','build-gantt','build-order']) {
    if(entry!==name)assert(!touched.some(file=>file.endsWith('/'+entry+'.js')))
  }
  assert(!touched.some(file=>file.endsWith('/build.js')||/readOrder|analyzeOrder/.test(file)))
  assert.equal(touched.some(file=>file.endsWith('/build-trace.js')),name==='build-timeline'||name==='build-gantt')
  console.log(name,'js bytes, gzip',tab.outputFiles[0].contents.length,gzipSync(tab.outputFiles[0].contents).length)
}
assert(!Object.keys(solo.metafile.inputs).some(name=>/ticket-details|build-activity-board|group-delivery|build-list|build-timeline|build-layout|build-axis|build-trace|build-gantt|build-order|review-graph/.test(name)))
assert(Object.keys(solo.metafile.inputs).some(name=>name.endsWith('/build-readings.js')))
assert(!Object.keys(solo.metafile.inputs).some(name=>name.endsWith('/build-revision.js')))
assert(Object.keys(compiled.metafile.inputs).some(name=>name.endsWith('ticket-details/dist/controller.js')))
const code=compiled.outputFiles[0].text
async function assignedWork(){
  return snapshot(planning,false,0,1,{configure(read){
    for(const id of ['1','7']){
      const index=read.current.members.findIndex(member=>member.id===id)
      read.activity.data.tickets[index].lifecycle='Active'
      const changed=read.tracker.data[index]
      changed.lifecycle='Active'
      changed.values.launch='confirmed'
    }
  }})
}
const frames=await Promise.all([snapshot(planning),snapshot(planning,true),snapshot(planning,false,37),snapshot(planning,false,0,0),assignedWork()])
const workerPage=state=>snapshot(planning,false,0,1,{configure(read) {
  const i=read.current.members.findIndex(member=>member.id==='5')
  const title='Keep the assigned worker visible on a ticket with a title long enough to wrap across several lines'
  const ticket=read.activity.data.tickets[i]
  ticket.title=title
  read.tracker.data[i].values.title=title
  if(state!=='paused' && state!=='both')ticket.pauses=[]
  if(state==='stalled' || state==='both'){
    const {repository,grant,revision,executor}=read.current
    read.activity.data.attempts.push({repository,grant,revision,executor,kind:'ticket',
      id:ticket.id,generation:ticket.generation,stalled:true,provider:null})
  }
}})
const longTitle=await workerPage('paused')
const models=['Claude','Codex','Codex Preview',undefined].map(model=>({
  ...longTitle,evidence:{...longTitle.evidence,model},
}))
const stalled=await workerPage('stalled')
stalled.evidence.model='Aurora'
const running=await workerPage('running')
running.evidence.model='Claude'
running.evidence.source.phase='running'
running.evidence.source.progress.percent=100
const both=await workerPage('both')
both.evidence.model='Claude'
both.evidence.startedAtMs=both.now-(12345*60+59)*60_000
both.evidence.source.progress.percent=100
models.push(stalled,running,both)
const closures=await snapshot(planning,true,55,1,{configure(read) {
  // Seventeen new closures above the viewport. One more immediately above the selected ticket.
  for(const [index,row] of read.tracker.data.slice(-18).entries()) {
    const age=index===17 ? 16.5*3_600_000 : index*1_000
    row.history.find(event=>event.event==='closed').at=new Date(read.tracker.observedMs-age).toISOString()
  }
}})
console.log('isolated Build js bytes, gzip',solo.outputFiles[0].contents.length,gzipSync(solo.outputFiles[0].contents).length)
const browser=await chromium.launch({
  executablePath:process.env.CHROME||'/usr/bin/chromium',
  args:['--disable-dev-shm-usage','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND'],
})
const run=async (width,theme,route,exercise,extra=false,example=frames)=>{
  const mobile=width<700
  const page=await browser.newPage({
    viewport:{width,height:mobile?844:900},isMobile:mobile,hasTouch:mobile,
    offline:true,serviceWorkers:'block',reducedMotion:'reduce',timezoneId:'America/Los_Angeles',
  })
  page.setDefaultTimeout(3000)
  const errors=[]
  const url='https://build.invalid'+route
  const doc='<!doctype html><html><head><meta charset=utf-8><meta name=viewport content="width=device-width, initial-scale=1"><meta http-equiv=Content-Security-Policy content="default-src \'none\'; style-src \'unsafe-inline\'; script-src \'nonce-offline-test\'; font-src data:; img-src data:; connect-src \'none\'; base-uri \'none\'"><style>body{margin:0}'+(extra==='only-kanban'?base:body)+'</style></head><body><div id="host"></div><div id="other"></div><script nonce="offline-test">'+code+'</script></body></html>'
  await page.context().route('**/*',r=>{
    if(r.request().url()===url&&r.request().isNavigationRequest())
      return r.fulfill({status:200,body:doc,contentType:'text/html'})
    errors.push(r.request().url().slice(0,100));return r.abort()
  })
  page.on('pageerror',e=>errors.push(e.stack?.slice(0,340)))
  page.on('popup',()=>errors.push('popup'))
  page.on('websocket',()=>errors.push('socket'))
  page.on('console',m=>{ if(m.type()==='error') errors.push(m.text().slice(0,200)) })
  const $=selector=>page.locator('#host '+selector)
  const hit=selector=>mobile ? $(selector).tap() : $(selector).click()
  try {
    await page.goto(url)
    await page.evaluate(([items,appearance,installed])=>window.start(items,appearance,installed),[example,theme,extra])
    const initial=extra==='only-order'?'.aiur-bo-table':extra==='only-gantt'?'.bd-card.ghist':extra==='only-list'?'.bd-list .lr[data-id]':extra==='only-graph'?'.bd-content .bd-card':'.kb .bd-card'
    await expect($(initial).first()).toBeVisible()
    await page.evaluate(()=>document.fonts.ready)
    await exercise({page,width,$,hit,mobile,theme,extra,usage})
    assert.deepEqual(errors,[])
    assert.equal(page.url(),url)
    assert.equal(await page.evaluate(()=>performance.getEntriesByType('resource').filter(e=>!e.name.startsWith('data:')).length),0)
    console.log(width,route,theme,exercise.name,'passed')
  }catch(e){
    console.error(width,errors.slice(0,3))
    console.error((await page.locator('body').innerText()).slice(0,320))
    throw Error(e.stack.slice(0,900))
  }finally{await page.close()}
}
async function compare({page,width,$,mobile}) {
  const box=await $('.aiur-shell__sidebar').boundingBox()
  assert.equal(box.width,mobile?390:188)
  if(mobile)assert(box.y+box.height<=845)
  assert((await page.evaluate(()=>document.body.scrollWidth))<=width)
}
async function loaded({page,width,$,mobile,hit}) {
  const show=mode=>page.evaluate(mode=>window.view.revision(mode),mode)
  const revision=$('.ax-revision'), gear=$('.ax-cog')
  await expect($('.ax-loaded')).toHaveCount(0)
  assert(await show('behind'))
  await expect(revision).toHaveCount(1)
  if(!mobile) {
    await expect($('.aiur-shell__rail .ax-revision')).toBeInViewport()
    const meters=await $('.aiur-shell__meters').boundingBox()
    assert((await revision.boundingBox()).y>=meters.y+meters.height-1)
    await $('.ax-drag').press('Home')
    const logo=await $('.aiur-shell__logo').boundingBox(), cog=await gear.boundingBox()
    const heading=await $('.aiur-page__header b').boundingBox()
    assert(logo.x+logo.width<cog.x&&cog.x+cog.width<heading.x,'Collapsed navigation needs room for Settings')
  }
  await expect(revision).toBeHidden()
  for(const [mode,expected] of [['behind','18 behind main'],['diverged','Diverged from main'],['unknown','Comparison unknown']]) {
    if(mobile) await hit('.ax-cog')
    else await gear.press('Enter')
    assert(await show(mode))
    await expect($('.ax-menu .ax-revision')).toBeInViewport({ratio:0.99})
    await expect(revision).toContainText(expected)
    await expect(revision).toContainText('Aiur aaaaaaaa')
    assert(await revision.evaluate(el=>el.scrollWidth<=el.clientWidth+1))
    await page.keyboard.press('Escape')
    await expect(revision).toBeHidden()
    await expect(gear).toBeFocused()
  }
  if(!mobile) {
    await $('.ax-drag').press('End')
    await expect($('.aiur-shell__rail .ax-revision')).toBeVisible()
  }
  assert(await show('other'))
  await expect($('.ax-loaded')).toHaveCount(0)
  assert(await show('behind'))
  assert(await page.evaluate(()=>window.view.update(1)))
  await expect(revision).toHaveCount(0)
  await expect($('.brand-live')).toHaveText('Snapshot')
  assert(await page.evaluate(()=>document.body.scrollWidth)<=width)
}
async function filterAtScale(page,$) {
  const ticket=$('[data-g=ticket]'), first=$('.bd-pop .bd-opt').first()
  await ticket.press('Enter')
  await expect(first).toBeFocused()
  assert(await first.evaluate(el=>{
    const r=el.getBoundingClientRect()
    return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
  }),'A visible filter choice receives the click')
  const nav=$('.aiur-shell__sidebar')
  if(await nav.evaluate(el=>getComputedStyle(el).position==='fixed')) {
    const popup=await $('.bd-pop').boundingBox()
    assert(popup.y+popup.height<=(await nav.boundingBox()).y+1,'Menu clears the bottom navigation')
  }
  await page.keyboard.press('Escape')
  await expect(ticket).toBeFocused()
}
async function reflow({page,width,$,hit}) {
  const bar=$('.bd-toolbar'), gear=$('.ax-cog')
  const overlaps=()=>bar.evaluate(el=>{
    const blocked=[]
    for(const button of el.querySelectorAll('button:enabled')) {
      if(!button.offsetWidth) continue
      button.scrollIntoView({block:'center',inline:'center',behavior:'instant'})
      const {left,top,width,height}=button.getBoundingClientRect()
      const target=document.elementFromPoint(left+width/2,top+height/2)
      if(!button.contains(target)) blocked.push(button.ariaLabel||button.title||button.textContent)
    }
    return blocked
  })
  for(const scale of [100,150,200]) {
    await page.evaluate(n=>{document.documentElement.style.fontSize=n+'%'},scale)
    const top=$('.ax-top')
    assert(await top.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Header fits')
    assert(await $('.ax-title b').evaluate(el=>el.clientWidth>0&&el.scrollWidth<=el.clientWidth+1),'Build stays readable')
    for(const view of ['list','graph','gantt','build-order','kanban']) {
      const label=width+'px · '+scale+'% · '+view
      await hit('[data-v='+view+']')
      await expect($('[data-v='+view+']')).toHaveAttribute('aria-selected','true')
      assert(await bar.evaluate(el=>el.scrollWidth<=el.clientWidth+1),label+' toolbar')
      assert(await $(':is(.aiur-build,.build-body)').evaluateAll(els=>els.length===2&&els.every(el=>el.scrollWidth<=el.clientWidth+1)),label+' page')
      assert.deepEqual(await overlaps(),[],label)
    }
    await filterAtScale(page,$)
  }
  if(width>960) {
    assert(await page.evaluate(()=>window.view.revision('behind')))
    await $('.ax-drag').press('Home')
  }
  const settings=await gear.boundingBox(), title=await $('.ax-title b').boundingBox()
  assert(settings.x+settings.width<=title.x||settings.y+settings.height<=title.y,'Settings clear of Build')
  await $('[data-v=kanban]').press('End')
  await expect($('[data-v=build-order]')).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect($('[data-v=graph]')).toBeFocused()
  await expect($('[data-v=graph]')).toHaveAttribute('aria-selected','false')
  await page.keyboard.press('Enter')
  await expect($('[data-v=graph]')).toHaveAttribute('aria-selected','true')
  await expect($('.bd-zoom')).toBeVisible()
  await page.keyboard.press('ArrowRight')
  await expect($('[data-v=kanban]')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect($('[data-v=kanban]')).toHaveAttribute('aria-selected','true')
}
async function filteredViews({page,$,hit}) {
  const tabs=async live=>{
    for(const view of ['list','kanban']){
      await hit('[data-v='+view+']')
      assert.equal(await $('.bd-live').count(),live)
    }
  }
  await tabs(1)
  for(const [key,choices] of [['lane',['docs','general']],['ticket',['Held','Blocked']]]){
    await hit('[data-g='+key+']')
    for(const title of choices)await $('.bd-opt').filter({hasText:title}).first().press('Enter')
    await page.keyboard.press('Escape')
  }
  await tabs(0)
  await hit('.bd-fclear')
  await tabs(1)
}
async function cardSignals({page,width,$,hit}) {
  const card=id=>$('.kb [data-id="'+id+'"]')
  const hue=row=>row.evaluate(el=>el.style.getPropertyValue('--h'))
  const docs=await hue(card(2))
  assert(docs && docs!==await hue(card(3)),'Kanban distinguishes the two lanes')
  assert.equal(await $('.kb-h .lh-live').count(),1)
  assert.equal(await page.evaluate(()=>window.view.status().samples),3)
  for(const size of ['full','line']){
    await hit('[data-ksize='+size+']')
    assert.equal(await $('.kb .bd-cx').count(),0)
    assert.match(await card(2).getAttribute('aria-label'),/Lane docs/)
    const paint=row=>row.locator('.bd-ic,.bd-dot').evaluate(el=>
      getComputedStyle(el)[el.classList.contains('bd-dot')?'backgroundColor':'color'])
    assert.notEqual(await paint(card(2)),await paint(card(3)))
    if(size==='full'){
      assert((await card(2).locator('.bd-status span').evaluateAll(parts=>
        parts.every(el=>el.clientWidth>=el.scrollWidth))),'Queue rank and dependency both fit')
      assert.equal((await card(2).innerText()).match(/blocked/gi)?.length,1)
    }else if(width>=1000){
      assert.equal((await card(5).boundingBox()).height,(await card(7).boundingBox()).height)
    }
    for(const [id,state,model] of [[1,'Waiting','Aurora'],[5,'Paused','Aurora'],[7,'Running','Sol']]){
      const row=card(id)
      const label=await row.getAttribute('aria-label')
      assert(label.includes(state) && label.includes(model),label)
      assert.equal(await row.locator('[role=progressbar]').getAttribute('aria-valuenow'),'42')
      if(size==='full'){
        assert.equal(await row.locator('.kb-meta').textContent(),model)
        assert.equal(await row.locator('.bd-ag').getAttribute('title'),model+' · '+state)
        assert.equal(await row.locator('.bd-ag').textContent(),model[0])
        const text=await row.innerText()
        assert(text.includes(model) && text.includes(state),text)
      }else{
        assert.equal(await row.locator('.bd-ag').count(),0)
        assert.equal(await row.locator('.bd-lg').textContent(),model[0])
      }
      assert(await row.locator('.bd-title').evaluate(el=>el.clientWidth>24 && el.clientHeight>0))
    }
  }
  await hit('[data-v=graph]')
  assert.equal(await hue($('.bd-content [data-id="2"]')),docs)
  await hit('[data-v=kanban]')
  assert(await page.evaluate(()=>window.view.alter('wrong-attempt')))
  assert.equal(await $('.kb .ag-active,.kb .bd-lg,.kb .bd-ag,.kb [role=progressbar]').count(),0)
  assert.doesNotMatch(await card(5).getAttribute('aria-label'),/Aurora|Running/)
  assert.match(await card(5).getAttribute('aria-label'),/Paused/)
}
const pausedWorkers=phase=>async function pausedWorkers({page,width,$,hit}) {
  await hit('[data-v=list]')
  const row=id=>$('.bd-list [data-id="'+id+'"]'), cue=row(5).locator('.lst-worker')
  assert.equal(await cue.textContent(),'Worker '+phase)
  assert.equal(await row(5).locator('.lst').textContent(),'Paused')
  assert.equal(await $('.lr-live .lh em').textContent(),'1 running · 1 waiting · 1 paused')
  assert.equal(await $('.lst-worker').count(),1)
  await expect(page.getByRole('row',{name:new RegExp(' · Paused · Worker '+phase+' · Aurora · 42%$')})).toHaveCount(1)
  await expect(cue).toBeInViewport({ratio:0.99})
  const bounds=await row(5).locator('.c-st').boundingBox()
  for(const part of ['.lst','.lst-worker']){
    const box=await row(5).locator(part).boundingBox()
    assert(box.width>0 && box.x>=bounds.x-1 && box.x+box.width<=bounds.x+bounds.width+1,part+' fits its cell')
  }
  assert((await row(5).boundingBox()).height<=46,'The cue keeps the row height')
  assert(await page.evaluate(()=>document.body.scrollWidth)<=width)
  for(const [title,shown] of [['Aurora',1],['Sol',0]]) {
    await hit('[data-g=model]')
    await $('.bd-opt').filter({hasText:title}).first().press('Enter')
    await page.keyboard.press('Escape')
    assert.equal(await $('.lst-worker').count(),shown)
    await hit('.bd-fclear')
  }
  for(const lost of ['wrong-attempt','wrong-grant','stale','finished','partial']) {
    assert(await page.evaluate(which=>window.view.alter(which),lost))
    assert.equal(await $('.lst-worker').count(),0,lost)
    assert.equal(await row(5).locator('.lst').textContent(),'Paused')
    assert.doesNotMatch(await row(5).getAttribute('aria-label'),/Worker|Aurora/)
  }
}
try {
  const links=[await tracedWork(planning),frames[1]]
  for(const width of [1440,320,390,520,820]) await run(width,width===320||width===820?'light':'dark','/build',reflow,'filters')
  for(const width of [320,390,1440]) await run(width,width===390?'light':'dark','/build',loaded)
  for(const width of [320,390,1440]) for(const theme of ['dark','light']) await run(width,theme,'/build',estimates,'estimates')
  for(const width of [320,390,1440]) for(const theme of ['dark','light']){
    await run(width,theme,'/build',workerMarks,'estimates',models)
    await run(width,theme,'/build',workerMarks,'only-kanban',models)
  }
  await run(1182,'light','/build',filteredViews,'filters')
  const active=structuredClone(frames)
  active[4].evidence.source.phase='running'
  for(const width of [320,390,820,1440]) {
    await run(width,'dark','/build',pausedWorkers('waiting'),'filters')
    await run(width,'light','/build',pausedWorkers('running'),'filters',active)
  }
  for(const [width,path] of [[1440,'/'],[390,'/build']]) {
    for(const theme of ['dark','light'])await run(width,theme,path,compare)
    for(const theme of ['dark','light'])for(const check of [list,timeline])await run(width,theme,path,check,'layers')
    for(const single of ['only-list','only-graph'])await run(width,'light',path,isolated,single)
    await run(width,'dark',path,progress,'only-kanban')
    await run(width,'dark',path,absent,'no-runs')
    await run(width,'dark',path,scope,'layers')
    await run(width,'dark',path,assignments,'filters')
    await run(width,'light',path,triage,'layers')
    await run(width,'light',path,cardSignals,'filters')
    await run(width,'dark',path,dense,'dense')
    await run(width,'light',path,returnToList,'only-list',[frames[2],closures])
    await run(width,'light',path,jumpLive,'dense')
    await run(width,'dark',path,axisKeys,'dense')
    await run(width,'light',path,tracing,'layers',links)
    for(const mode of ['all','only-order','complete'])await run(width,'dark',path,order,mode)
    for(const mode of ['all','only-gantt','dense'])await run(width,'light',path,gantt,mode)
    await run(width,'dark',path,timing,'timing')
    await run(width,'dark',path,late,'deferred')
    await run(width,'light',path,failed,'fail')
    await run(width,'light',path,authorized,'all')
    if(width<700){
      await run(width,'dark',path,insets,'all')
      await run(width,'light',path,zoom,'all')
    }
    for(const check of [controls,ticket,alternative,revoke,unsafe,invalid,permissions,retiredTicket]){
      await run(width,width===1440?'dark':'light',path==='/'?'/build':'/',check,check===alternative)
    }
  }
}finally{await browser.close()}
