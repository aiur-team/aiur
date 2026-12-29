// Installed Build and Chat in Chromium. Only the local Node host can see delivery and transcript sources.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { isDeepStrictEqual as same } from 'node:util'
import { readExchange } from '@aiur/conversations/history'
import { deliver } from '@aiur/message-delivery/receipts'

const [root,toolsRoot] = process.argv.slice(2)
assert(root && toolsRoot,'Pass separate installed consumer and browser tools directories')
const tools = createRequire(resolve(toolsRoot,'package.json'))
const consumer = createRequire(resolve(root,'package.json'))
const css = ['build','build-ticket'].map(name=>readFileSync(consumer.resolve('@aiur/dashboard/'+name+'.css'),'utf8')).join('\n')
const { chromium,expect } = tools('@playwright/test')
const bundle = await tools('esbuild').build({
  stdin:{resolveDir:resolve(root),contents:`
    export {ticketPanel} from '@aiur/dashboard/build-ticket'
    export {ticketChat} from '@aiur/dashboard/build-ticket-chat'
  `},
  bundle:true, globalName:'build', write:false, metafile:true, target:'es2024', format:'iife',
})
const inputs = Object.keys(bundle.metafile.inputs)
for (const path of ['conversation-widget/dist/bind.js','ticket-details/dist/controller.js'])
  assert(inputs.some(file=>file.endsWith(path)), 'Missing installed owner '+path)
assert(!inputs.some(file=>/message-delivery|conversations\/|request-widget|dist\/build\.js/.test(file)))

const key = {project:'P',repository:'game',ticket:'7',generation:'v2'}
const viewer = {actor:'creator',account:'operator',grant:'selected',grantRevision:'v1',instance:'build'}
const worker = 'Robin', attempt = 'work'
const scope = {project:key.project,account:viewer.account,thread:'layout',attempt}
const source = {project:key.project,repository:key.repository,ticket:'7:v2',run:'build',attempt,
  account:'worker-account',session:'selected-session'}
const now = 100

// One authorized viewer, one published message. Simulate storage, the wire and incoming evidence.
function host() {
  const observations = [], issued = [], lookups = []
  let reads = 0
  const rows = [
    {source,position:1,role:'assistant',excerpt:'Preview ready',visibility:'visible',toolArguments:'PRIVATE'},
    {source,position:2,role:'tool',excerpt:'PRIVATE',visibility:'hidden'},
    {source:{...source,session:'other'},position:3,role:'assistant',excerpt:'PRIVATE',visibility:'visible'},
  ]
  let revision = 1, allowed = true, saved, direction, publication
  const authorized = (target,draft) => allowed && same(target,{key,viewer,revision,attempt}) && same(draft.scope,scope)

  function delivery(operation) {
    const settings = {channel:scope.thread,listener:worker,mode:'sync',locked:true,revision:1}
    return deliver({...direction,operation,settingsRevision:settings.revision},{
      transact(_id,request,decide) {
        const step = decide({
          origin:direction,current:direction,lookup:saved?'existing':'first',saved,
          nowMs:now,readByMs:200,readUntilMs:allowed?300:0,sendUntilMs:allowed?300:0,
          target:'active',event:null,hold:false,settings,observations,
          adapter:{verified:true,queue:true,ping:false,steer:false,wake:false},
        })
        if (step.save) saved = structuredClone(step.save)
        if (step.dispatch) issued.push({action:step.dispatch,request})
        return step.result
      },
    })
  }

  function read(selected) {
    reads++
    if (!same(selected,key)) return {status:'denied'}
    const exchange = readExchange({source,limit:100},{
      grant:requested=>allowed && same(requested,source) ? {source,revision:String(revision),grant:viewer.grant} : undefined,
      load:scope=>({scope,rows,complete:true}),
    })
    if (typeof exchange==='string') return {status:'denied'}
    assert.doesNotMatch(JSON.stringify(exchange),/PRIVATE/)
    const entries = exchange.entries.map(row=>({
      id:row.recorded ?? String(row.position),attempt,text:row.excerpt,atMs:null,
    }))
    const replies = []
    if (publication) {
      const status = delivery('reconcile')
      const id = publication.messageId
      replies.push({id,attempt,worker,queued:status.receipt==='queued',
        endpoint:status.receipt==='delivered' ? {message:id,attempt,worker,observedMs:now} : null,
        receipt:status.receipt==='consumed' ? {message:id,attempt,turn:status.turn} : null})
    }
    const field = value=>({key,status:'read',observedMs:now,value})
    return {key,status:'read',revision,history:{chat:{entries,cursor:entries.length>60?'past':null,gap:exchange.gaps.length>0}},
      sources:{lifecycle:field({state:'Active',revision:String(revision)}),
        attempt:field({id:attempt,worker,outcome:'running'}),replies:field(replies)}}
  }

  return {
    read, issued, lookups,
    get reads() { return reads },
    append(count) {
      for (let i=0;i<count;i++) {
        const position = rows.length+1
        const excerpt = 'Reply '+position+' · '+'Check the layout. '.repeat(position%3===0 ? 14 : 1)
        rows.push({source,position,role:'assistant',excerpt,visibility:'visible'})
      }
      return this.change()
    },
    submit(target,message) {
      if (!authorized(target,message)) return {status:'denied'}
      assert(!publication,'unexpected second publication')
      const {draftId,version,text} = message
      const messageId = 'operator-note'
      publication = {status:'accepted',messageId,draftId,version}
      direction = {source:key.project,channel:scope.thread,recipient:worker,account:source.account,session:source.session,
        targetAttempt:attempt,route:'local',addressed:true,fromAgent:false,messageId,
        digest:createHash('sha256').update(text).digest('hex')}
      rows.push({source,position:4,role:'user',recorded:messageId,excerpt:text,visibility:'visible'})
      assert.equal(delivery('dispatch').receipt,'unknown')
      revision++
      return {status:'uncertain'} // Response lost after the host saved the publication.
    },
    lookup(target,query) {
      if (!authorized(target,query)) return {status:'denied'}
      lookups.push(query)
      return publication && publication.draftId===query.draftId && publication.version===query.version
        ? publication : {status:'uncertain'}
    },
    change(...facts) {
      observations.push(...facts)
      return {status:'changed',key,revision:++revision}
    },
    revoke() { allowed=false; return {status:'denied'} },
  }
}

async function checkMap(page,log,input,local,notify) {
  const map = page.locator('.cv-map'), ticks = map.locator('.mm-b'), tip = map.locator('.mm-tip')
  const bar = page.getByRole('scrollbar',{name:'Conversation map'})
  const top = ()=>log.evaluate(el=>el.scrollTop)
  const tail = ()=>log.evaluate(el=>el.scrollHeight-el.scrollTop-el.clientHeight)

  // A fixture the size of the public sample. The map does not copy the message text.
  await notify(local.append(4))
  await expect(ticks).toHaveCount(6)
  await expect(bar).toHaveCount(0)
  await map.locator('.k-op').hover()
  await expect(tip).toHaveText('Operator · 2 of 6')
  await expect(map).toHaveText('Operator · 2 of 6')
  await expect(tip).toBeInViewport()
  await expect(log).not.toContainText('PRIVATE')
  const prior = await map.elementHandle()
  await notify(local.append(70))
  await expect(bar).toBeInViewport()
  await expect(ticks).toHaveCount(60)
  await expect(map.locator('.k-op')).toHaveCount(0)
  assert.equal(await prior.evaluate(el=>el.isConnected || el.textContent!==''),false)
  await expect.poll(tail).toBe(0)
  await expect(bar).toHaveAttribute('aria-controls',await log.getAttribute('id'))
  const reads = local.reads
  await bar.focus()
  await expect(tip).toBeVisible()
  await bar.press('Home')
  await expect.poll(top).toBe(0)
  await expect(bar).toHaveAttribute('aria-valuenow','0')
  await expect(bar).toHaveAttribute('aria-valuetext','Agent · 1 of 60')
  await expect(tip).toHaveText('Agent · 1 of 60')
  await bar.press('ArrowDown')
  assert.equal(await top(),40)
  await bar.press('ArrowUp')
  assert.equal(await top(),0)
  await bar.press('PageDown')
  assert.equal(await top(),await log.evaluate(el=>el.clientHeight))
  await bar.press('PageUp')
  assert.equal(await top(),0)
  await bar.press('End')
  assert.equal(await tail(),0)
  await expect(bar).toBeFocused()
  const viewport = map.locator('.mm-vw')
  const bottom = (await viewport.boundingBox()).y
  await input.fill('Draft stays here')
  await ticks.nth(12).click()
  await expect(log.getByRole('article').nth(12)).toBeInViewport()
  await expect(input).toBeFocused()
  assert((await viewport.boundingBox()).y<bottom)
  const box = await map.boundingBox(), x = box.x+box.width/2
  await page.mouse.move(x,box.y+2)
  await page.mouse.down()
  assert.equal(await top(),0)
  await page.mouse.move(x-120,box.y+box.height+10)
  assert.equal(await tail(),0,'a drag outside the track still scrolls the transcript')
  await page.mouse.up()
  await page.mouse.move(x,box.y+2)
  assert.equal(await tail(),0,'pointer release ends the drag')

  await log.getByRole('button',{name:'Earlier'}).click()
  await expect(ticks).toHaveCount(16)
  await expect(map.locator('.k-op')).toHaveCount(1)
  await expect(log).toBeFocused()
  await expect(log.getByRole('button',{name:'Earlier'})).toBeVisible()
  await bar.press('Home')
  assert.equal(await top(),0)
  await log.getByRole('button',{name:'Newer'}).click()
  await expect(ticks).toHaveCount(60)
  await expect(map.locator('.k-op')).toHaveCount(0)
  await expect(input).toHaveValue('Draft stays here')
  assert.equal(local.reads,reads,'map navigation and local paging never request new evidence')

  await input.focus()
  await ticks.nth(25).click()
  const anchor = await log.evaluate(el=>{
    const top = el.getBoundingClientRect().top
    const row = Array.from(el.querySelectorAll('article')).find(row=>row.getBoundingClientRect().bottom>top)
    return {text:row.querySelector('p').textContent,offset:row.getBoundingClientRect().top-top}
  })
  const line = log.getByText(anchor.text,{exact:true})
  const displacement = ()=>line.evaluate((el,offset)=>Math.abs(
    el.parentElement.getBoundingClientRect().top-el.closest('.cv-log').getBoundingClientRect().top-offset
  ),anchor.offset)
  await page.setViewportSize({width:820,height:720})
  await expect.poll(displacement).toBeLessThanOrEqual(1)
  await notify(local.append(1))
  const jump = page.getByRole('button',{name:'New messages'})
  await expect(jump).toBeVisible()
  await expect.poll(displacement).toBeLessThanOrEqual(1)
  await expect(input).toHaveValue('Draft stays here')
  await expect(input).toBeFocused()
  await jump.click()
  await expect(log).toBeFocused()
  await expect(log).toContainText('Reply 79')
  await expect.poll(tail).toBe(0)
  await page.setViewportSize({width:1440,height:820})
  await expect.poll(tail).toBe(0)
  await bar.press('Home')
  await expect(tip).toBeVisible()
  const old = await map.elementHandle()
  await page.evaluate(()=>window.reopen({actor:'next viewer',grantRevision:'v2'}))
  await expect(input).toHaveValue('')
  await expect.poll(tail).toBe(0)
  await page.evaluate(()=>window.lateResize())
  assert.deepEqual(await old.evaluate(el=>[
    el.isConnected,el.textContent,el.querySelectorAll('.mm-b').length,
    el.dispatchEvent(new KeyboardEvent('keydown',{key:'Home',cancelable:true})),
  ]),[false,'',0,true])
  assert.equal(await page.evaluate(()=>window.observed()),1)
  await bar.press('Escape')
  await expect(map).toHaveCount(0)
  assert.equal(await page.evaluate(()=>window.observed()),0)
  await page.evaluate(()=>window.reopen())
  await expect(input).toHaveValue('Draft stays here')
  await expect.poll(tail).toBe(0)
}

async function check(browser,width,theme,interrupt=false) {
  const phone = width<=390, errors = [], local = host()
  const page = await browser.newPage({offline:true,serviceWorkers:'block',colorScheme:theme,
    viewport:{width,height:width===320 ? 568 : 820},hasTouch:phone,isMobile:phone})
  page.setDefaultTimeout(5000)
  try {
    const url = 'https://dashboard.invalid/build'
    const html = '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,">'+
      '<style>body{margin:0}'+css+'</style><body class="aiur-build" data-theme="'+theme+'"><main class="build-body"></main>'
    page.on('pageerror',error=>errors.push(error.message))
    await page.route('**/*',route=>{
      if (route.request().isNavigationRequest() && route.request().url()===url)
        return route.fulfill({body:html,contentType:'text/html'})
      errors.push('network request')
      return route.abort()
    })
    let sends = 0, late, lookupFailure, earlier = 0
    await page.addInitScript(()=>{
      const active = new Set(), Native = ResizeObserver
      window.ResizeObserver = class extends Native {
        constructor(report) { super(report); this.report = report }
        observe(target,options) { active.add(this);super.observe(target,options) }
        disconnect() {
          if (active.delete(this)) window.lateResize = ()=>this.report([],this)
          super.disconnect()
        }
      }
      window.observed = ()=>active.size
    })
    const pause = Promise.withResolvers()
    await page.exposeFunction('readTicket',local.read)
    await page.exposeFunction('readEarlier',()=>{ earlier++;return {status:'unavailable'} })
    await page.exposeFunction('lookupChat',(target,query)=>{
      const reply = local.lookup(target,query)
      if (lookupFailure==='lost') throw Error('Lookup reply lost')
      return lookupFailure==='denied' ? {status:'denied'} : reply
    })
    await page.exposeFunction('sendChat',async (target,message)=>{
      try {
        if (++sends===1) return local.submit(target,message)
        await pause.promise
        late = local.submit(target,message)
        return late
      } catch (error) { errors.push(error.message); throw error }
    })
    await page.goto(url)
    await page.addScriptTag({content:bundle.outputFiles[0].text})
    await page.evaluate(({key,viewer,thread,attempt,now})=>{
      const drafts = new Map()
      let selected, retire
      const open = build.ticketPanel({
        read:key=>window.readTicket(key),earlier:()=>window.readEarlier(),
        subscribe(_key,notify) { window.notify=notify; return ()=>{ delete window.notify } },
      },()=>now,{chat:build.ticketChat({
        drafts:{
          get(id) { if (window.interruptEdit) retire = true; return drafts.get(id) },
          set(id,draft) {
            drafts.set(id,draft)
            if (window.interruptSend && draft.sent) {
              window.pending = draft.sent
              retire = true
            }
          },
        },
        thread(target) {
          if (retire) selected = false
          return target.attempt===attempt ? thread : null
        },
        send:(target,message)=>window.sendChat(target,message),
        lookup:(target,query)=>window.lookupChat(target,query),
      })})
      window.reopen = (change={})=>{
        window.life?.abort()
        const life = window.life = new AbortController()
        selected = true
        retire = window.interruptEdit = window.interruptSend = false
        open({key,viewer:{...viewer,...change},root:document.querySelector('main'),title:'Layout',signal:life.signal,
          current:()=>selected && !life.signal.aborted,close:()=>life.abort()})
      }
      window.reopen()
    },{key,viewer,thread:scope.thread,attempt,now})

    const input = page.getByRole('textbox',{name:'Reply to agent'})
    const log = page.getByRole('region',{name:'Agent transcript'})
    const note = 'Check the layout'
    const reply = log.getByRole('article').filter({hasText:note})
    const notify = event=>page.evaluate(event=>window.notify(event),event)
    const press = name=>{
      const button = page.getByRole('button',{name,exact:true})
      return phone ? button.tap() : button.click()
    }
    await expect(log).toContainText('Preview ready')
    await expect(log).toContainText('Some entries are unavailable')
    await expect(log).not.toContainText('PRIVATE')
    const map = page.locator('.cv-map')
    await expect(map.locator('.mm-b')).toHaveCount(1)
    if (phone) await expect(map).toBeHidden()
    else {
      await expect(map).toBeVisible()
      await expect(map).not.toHaveRole('scrollbar')
    }
    await expect(page.locator('body')).toHaveCSS('color-scheme',theme)
    await expect(input).toBeInViewport()
    await input.fill('First draft')
    // Retire the selection between reading the saved draft and writing the next version.
    await input.evaluate(field=>{
      window.interruptEdit = true
      field.value = 'Retired edit'
      field.dispatchEvent(new Event('input'))
    })
    await expect(input).toHaveCount(0)
    await page.evaluate(()=>window.reopen())
    await expect(input).toHaveValue('First draft')
    // The composer's edit listener saves first. Retire during the browser's final input callback.
    await input.evaluate(field=>{
      const last = field.oninput
      field.oninput = event=>{
        window.interruptEdit = true
        last.call(field,event)
      }
    })
    await input.fill(note)
    await expect(input).toHaveCount(0)
    await page.evaluate(()=>window.reopen())
    await expect(input).toHaveValue(note)
    assert.equal(sends,0)
    if (interrupt) {
      await page.evaluate(()=>{ window.interruptSend = true })
      await press('Send')
      await expect(input).toHaveCount(0)
      await page.evaluate(()=>window.reopen())
      await expect(input).toHaveValue(note)
      assert.deepEqual([sends,local.lookups.length],[0,0])
      const pending = await page.evaluate(()=>window.pending)
      for (const [index,failure] of ['missing','denied','lost','missing'].entries()) {
        lookupFailure = failure
        const words = note+'!'.repeat(index)
        if (index) await input.fill(words)
        await press('Check & retry')
        await expect(page.getByRole('status')).toHaveText('Delivery unconfirmed')
        await expect(input).toHaveValue(words)
        await expect(reply).toHaveCount(0)
        assert.equal(local.lookups.length,index+1)
        assert.deepEqual(local.lookups[index],{scope,...pending})
        assert.deepEqual([sends,local.issued.length],[0,0])
      }
      assert.deepEqual(errors,[])
      console.log(width,theme,'missing, denied and lost lookup · same pending key after edits · no sends')
      return
    }
    await press('Send')
    await expect(page.getByRole('status')).toHaveText('Delivery unconfirmed')
    await page.evaluate(()=>window.reopen())
    await expect(input).toHaveValue(note)
    await expect(reply).toContainText('Operator · unknown')
    await press('Check & retry')
    await expect(input).toHaveValue('')
    await expect(page.getByRole('status')).toHaveText('Sent')
    await expect(reply).toContainText('Operator · unknown')
    assert.deepEqual([sends,local.lookups.length,local.issued.length],[1,1,1])
    const [{action,request}] = local.issued
    assert.equal(action,'queue')
    assert.deepEqual([request.account,request.session,request.targetAttempt],[source.account,source.session,attempt])
    const turn = {key:request,kind:'consumed',turn:'reply',atMs:now}
    const endpoint = {key:request,kind:'delivered',atMs:now}
    await notify(local.change({key:request,kind:'queued'},{...turn,key:{...request,targetAttempt:'other'}},
      {...endpoint,key:{...request,session:'other'}},{...endpoint,atMs:now-1}))
    await expect(reply).toContainText('Operator · queued')
    await notify(local.change(endpoint))
    await expect(reply).toContainText('Operator · delivered')
    await notify(local.change(turn))
    await expect(reply).toContainText('Operator · consumed')
    await expect(reply).toHaveCount(1)
    await expect(map.locator('.mm-b')).toHaveCount(2)
    await expect(map.locator('.k-op')).toHaveCount(1)
    if (!phone) await checkMap(page,log,input,local,notify)

    await input.fill('Late draft')
    await press('Send')
    await expect.poll(()=>sends).toBe(2)
    if (!phone) {
      await map.press('Home')
      await map.locator('.mm-b').first().hover()
      await page.mouse.down()
      await expect(map.locator('.mm-tip')).toBeVisible()
    }
    await notify(local.revoke())
    if (!phone) await page.mouse.up()
    pause.resolve()
    await expect.poll(()=>late).toEqual({status:'denied'})
    await expect(input).toHaveCount(0)
    await expect(map).toHaveCount(0)
    await page.evaluate(()=>window.lateResize())
    await expect(map).toHaveCount(0)
    assert.equal(await page.evaluate(()=>window.observed()),0)
    assert.equal(earlier,0)
    await expect(page.locator('dialog').getByRole('status')).toHaveText('You have no access to this ticket')
    assert.doesNotMatch(await page.locator('dialog').textContent(),/Preview ready|Check the layout|Late draft|PRIVATE/)
    assert.equal(local.read(key).status,'denied')
    assert.equal(local.issued.length,1)
    assert.deepEqual(await page.evaluate(()=>performance.getEntriesByType('resource').map(entry=>entry.name)),[])
    assert.deepEqual(errors,[])
    console.log(width,theme,'retired edit discarded · one publication, one lookup, one dispatch · unknown → queued → delivered → consumed · late send denied')
  } finally { await page.close() }
}

const browser = await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/chromium',
  args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']})
try {
  await check(browser,390,'dark',true)
  for (const width of [320,390,1440]) for (const theme of ['dark','light']) await check(browser,width,theme)
} finally { await browser.close() }
