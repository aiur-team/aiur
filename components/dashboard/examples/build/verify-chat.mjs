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
    if (!same(selected,key)) return {status:'denied'}
    const exchange = readExchange({source,limit:10},{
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
    return {key,status:'read',revision,history:{chat:{entries,cursor:null,gap:exchange.gaps.length>0}},
      sources:{lifecycle:field({state:'Active',revision:String(revision)}),
        attempt:field({id:attempt,worker,outcome:'running'}),replies:field(replies)}}
  }

  return {
    read, issued, lookups,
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
    let sends = 0, late, lookupFailure
    const pause = Promise.withResolvers()
    await page.exposeFunction('readTicket',local.read)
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
        read:key=>window.readTicket(key),earlier:async()=>({status:'unavailable'}),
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
      window.reopen = ()=>{
        window.life?.abort()
        const life = window.life = new AbortController()
        selected = true
        retire = window.interruptEdit = window.interruptSend = false
        open({key,viewer,root:document.querySelector('main'),title:'Layout',signal:life.signal,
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

    await input.fill('Late draft')
    await press('Send')
    await expect.poll(()=>sends).toBe(2)
    await notify(local.revoke())
    pause.resolve()
    await expect.poll(()=>late).toEqual({status:'denied'})
    await expect(input).toHaveCount(0)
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
