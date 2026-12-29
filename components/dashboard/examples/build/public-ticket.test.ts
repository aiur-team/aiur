import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire, stripTypeScriptTypes } from 'node:module'
import { resolve } from 'node:path'
import test from 'node:test'
import { address, openPage, startBrowser } from '../../../ui-kit/test/browser.ts'
import { conversation } from './public-conversation.ts'
import type { publicTicket, PublicRow } from './public-ticket.ts'

const runner = {
  n:9064, name:'Agent Runner', title:'Delegate from an isolated Node caller', state:'blocked',
  alsoPaused:false, percent:null, need:[9062,9063], prs:[], landed:[{number:9501,merged:true,draft:false}],
}
const sandbox = {
  n:9112, name:'Agent Sandbox', title:'Qualify one isolated worker consumer', state:'draft',
  alsoPaused:false, percent:null, need:[9110,9111], prs:[{number:9492,merged:false,draft:true}], landed:[],
}

test('one receipt per local version and a bounded history for the current ticket',()=>{
  const sample = conversation(runner,2_000_000)
  const key = {project:'Aiur V1',repository:'aiur-team/aiur',ticket:'9064',generation:'one'}
  const scope = {account:'public',project:key.project,thread:sample.attempt,attempt:sample.attempt}
  const message = {scope,draftId:'draft',version:1,text:'First note'}
  const before = sample.read(key)
  const receipt = sample.publish(message,2_001_000)
  assert.deepEqual(receipt,{status:'accepted',draftId:'draft',version:1,messageId:'local-2'})
  assert.deepEqual(sample.publish(message,2_002_000),receipt)
  assert.deepEqual(sample.lookup(message),receipt)
  const after = sample.read(key)
  assert.deepEqual(after.sources.lifecycle,before.sources.lifecycle)
  assert.equal(after.history.chat.entries.filter(entry=>entry.text==='First note').length,1)
  for (const text of ['', 'a'.repeat(601)]) {
    assert.deepEqual(sample.publish({...message,version:2,text},2_003_000),{status:'refused'})
  }
  for (let version=2; version<=9; version++) {
    sample.publish({...message,version,text:'Note '+version},2_004_000+version)
  }
  const history = sample.read(key).history.chat
  assert.equal(history.gap,true)
  assert.equal(history.entries.length,before.history.chat.entries.length+16)
  assert(!history.entries.some(entry=>entry.text==='First note'))
  assert.deepEqual(sample.lookup(message),{status:'uncertain'})
  sample.clear()
  assert.deepEqual(sample.lookup({...message,version:9}),{status:'uncertain'})
  assert.deepEqual(sample.read(key).history.chat,before.history.chat)
})

// The example stays source-only. Resolve each owner from a packed consumer when supplied.
function files() {
  const folder = process.env.AIUR_DASHBOARD_CONSUMER
  const installed = folder && createRequire(resolve(folder,'package.json'))
  const base = new URL('../../../',import.meta.url)
  const source = (name:string) => stripTypeScriptTypes(readFileSync(new URL(name+'.ts',base),'utf8')).replaceAll(".ts'",".js'")
  const result:Record<string,string> = {
    [address]: `<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,">
      <link rel="stylesheet" href="/build-fonts.css"><link rel="stylesheet" href="/build.css">
      <link rel="stylesheet" href="/build-ticket.css">
      <link rel="stylesheet" href="/public-ticket.css">
      <body class="public-build"><div class="aiur-build" data-theme="dark">
        <main class="build-body"><button id="open">Open</button><div id="panel"></div></main>
      </div>
      <script type="importmap">{"imports":{"@aiur/ticket-details/view":"/ticket-details/src/view.js",
        "@aiur/conversation-widget/bind":"/conversation-widget/src/bind.js"}}</script>
      <script type="module">
        import { publicTicket } from '/dashboard/examples/build/public-ticket.js'
        globalThis.kit = { publicTicket }
      </script>`,
  }
  result[address+'public-ticket.css'] = readFileSync(new URL('public-ticket.css',import.meta.url),'utf8')
  for (const name of ['build','build-ticket','build-fonts']) {
    const file = name+'.css'
    result[address+file] = readFileSync(installed ? installed.resolve('@aiur/dashboard/'+file)
      : new URL('dashboard/styles/'+file,base),'utf8')
  }
  for (const [owner,parts] of Object.entries({
    dashboard:['build-ticket','build-ticket-chat','build-ticket-views','build-ticket-reading','build-icons','build-dom'],
    'ticket-details':['view','controller','detail'],
    'conversation-widget':['bind'],
  })) {
    for (const name of parts) {
      const path = owner+'/src/'+name
      result[address+path+'.js'] = installed
        ? readFileSync(resolve(installed.resolve('@aiur/'+owner+'/'+parts[0]),'..',name+'.js'),'utf8')
        : source(path)
    }
  }
  for (const name of ['public-ticket','public-conversation']) {
    result[address+'dashboard/examples/build/'+name+'.js'] = source('dashboard/examples/build/'+name)
  }
  return result
}

declare const kit: {
  publicTicket:typeof publicTicket
  open(ticket:string, generation?:string, repository?:string, grant?:string, redraw?:boolean):void
  setProgress(value:number):void
  type(text:string):void
  opened:string[][]
  previous?:HTMLAnchorElement
  end():void
}

function install(rows:PublicRow[], fleet?:number) {
  const life = new AbortController()
  const mount = kit.publicTicket(rows,Date.now,life.signal,fleet===undefined ? undefined : n=>n===9064?fleet:undefined)
  kit.setProgress = value=>{ fleet = value }
  let active:AbortController
  let continuity = {}
  kit.opened = []
  window.open = (url,target,features)=>{
    kit.opened.push([String(url),target!,features!])
    return null
  }
  kit.type = text=>{
    const input = document.querySelector('textarea')!
    input.focus()
    input.value = text
    input.dispatchEvent(new Event('input'))
  }
  kit.end = () => life.abort()
  kit.open = (ticket,generation='one',repository='aiur-team/aiur',grant='static',redraw=false) => {
    active?.abort()
    if (!redraw) continuity = {}
    const visit = active = new AbortController()
    const row = rows.find(v=>String(v.n)===ticket)
    mount({
      root:document.querySelector('#panel')!, opener:document.querySelector('#open')!, continuity,
      title:row?.title ?? 'Unknown', signal:visit.signal, current:()=>!visit.signal.aborted, close:()=>visit.abort(),
      key:{project:'Aiur V1',repository,ticket,generation},
      viewer:{actor:'viewer',account:'public',grantRevision:'1',grant},
      plan:{qpos:null,wave:3,snapshot:undefined}, neighbors:{dependsOn:[],unblocks:[]},
    })
  }
  kit.open('9064')
}

test('Build ticket with public facts and a local conversation', async t => {
  const browser = await startBrowser(files())
  t.after(()=>browser.close())
  await t.test('a responsive redraw keeps Timeline only for the same opening and retires its old controls',async t=>{
    const page = await openPage(browser,1440,true)
    t.after(()=>page.close())
    await page.run(install,[runner,sandbox],46)
    const tab = ()=>page.run(()=>document.querySelector('.bm-tab[aria-selected=true]')?.textContent)
    await page.run(()=>document.querySelector<HTMLButtonElement>('.bm-tab')!.focus())
    await page.press('End')
    assert.equal(await tab(),'Timeline')
    await page.resize(390)
    await page.run(()=>{
      const stale = document.querySelector<HTMLButtonElement>('.bm-native button')!
      kit.setProgress(52)
      kit.open('9064','one','aiur-team/aiur','static',true)
      stale.click()
    })
    assert.equal(await tab(),'Timeline')
    assert.equal(await page.run(()=>document.querySelector('progress')!.value),52)
    assert.deepEqual(await page.run(()=>{
      document.querySelector<HTMLButtonElement>('.bm-native button')!.click()
      return kit.opened
    }),[['https://github.com/aiur-team/aiur/issues/9064','_blank','noopener,noreferrer']])
    await page.run(()=>kit.open('9064'))
    assert.equal(await tab(),'Conversation')
    for (const [generation,grant] of [['two','static'],['two','new']]) {
      await page.run(()=>document.querySelector<HTMLButtonElement>('.bm-tab')!.focus())
      await page.press('End')
      assert.equal(await tab(),'Timeline')
      await page.run((generation,grant)=>kit.open('9064',generation,'aiur-team/aiur',grant,true),generation,grant)
      assert.equal(await tab(),'Conversation')
    }
  })
  await t.test('the saved blocker and allowlisted links survive a sample handoff',async t=>{
    const page = await openPage(browser,390,true)
    t.after(()=>page.close())
    const bad:unknown[] = [0,-1,1.25,Number.MAX_SAFE_INTEGER+1,'12?private=1'].map(number=>({number,merged:false,draft:false}))
    bad.push({n:9112,number:9492,merged:false,draft:true})
    await page.run(install,[{...runner,prs:bad as PublicRow['prs']},sandbox])
    assert.equal(await page.run(()=>document.querySelector('dialog h2')?.textContent),'#9064 Delegate from an isolated Node caller')
    const transcript = await page.run(()=>document.querySelector('.cv-main .cv-log')?.textContent ?? '')
    assert.match(transcript,/Sample conversation/)
    assert.match(transcript,/Node/)
    assert.match(await page.run(()=>document.querySelector('dialog')!.textContent!),/Blocked/)
    assert.deepEqual(await page.run(()=>Array.from(document.links,a=>a.href)),['https://github.com/aiur-team/aiur/pull/9501'])
    assert.deepEqual(await page.run(()=>{
      kit.previous = document.querySelector('a')!
      document.querySelector<HTMLButtonElement>('.bm-native button')!.click()
      return kit.opened
    }),[['https://github.com/aiur-team/aiur/issues/9064','_blank','noopener,noreferrer']])
    await page.run(()=>kit.open('9112'))
    assert.equal(await page.run(()=>kit.previous!.hasAttribute('href')),false)
    assert.deepEqual(await page.run(()=>Array.from(document.links,a=>a.href)),['https://github.com/aiur-team/aiur/pull/9492'])
    for (const [id,repo] of [['9064','someone/else'],['09064','aiur-team/aiur'],['9064?','aiur-team/aiur']]) {
      await page.run((id,repo)=>kit.open(id,'one',repo),id,repo)
      assert.equal(await page.run(()=>document.querySelector('dialog')===null),true)
    }
  })
  await t.test('a local draft follows only its own ticket, generation and grant, and ends with access',async t=>{
    const page = await openPage(browser,1440,true)
    t.after(()=>page.close())
    await page.run(install,[runner,sandbox])
    const draft = ()=>page.run(()=>document.querySelector('textarea')?.value)
    assert.equal(await draft(),'')
    await page.run(()=>{ kit.type('Keep the receipt'); kit.open('9112') })
    assert.equal(await draft(),'')
    assert.doesNotMatch(await page.run(()=>document.querySelector('dialog')!.textContent!),/receipt/)
    await page.run(()=>{ kit.type('Check the workspace'); kit.open('9064') })
    assert.equal(await draft(),'Keep the receipt')
    await page.press('Escape')
    assert.equal(await page.run(()=>document.activeElement?.id),'open')
    await page.run(()=>kit.open('9064'))
    assert.equal(await draft(),'Keep the receipt')
    await page.run(()=>kit.open('9064','two'))
    assert.equal(await draft(),'')
    await page.run(()=>kit.open('9112','one','aiur-team/aiur','changed'))
    assert.equal(await draft(),'')
    await page.run(()=>kit.end())
    assert.equal(await page.run(()=>document.querySelector('dialog')===null),true)
    await page.run(()=>kit.open('9064'))
    assert.equal(await page.run(()=>document.querySelector('dialog')===null),true)
    assert.deepEqual(await page.run(()=>[localStorage.length,sessionStorage.length,location.href]),[0,0,address])
  })
  await t.test('closed without completion and simultaneous holds keep their exact plan status',async t=>{
    const page = await openPage(browser,390,true)
    t.after(()=>page.close())
    await page.run(install,[{...runner,alsoPaused:true},{...sandbox,state:'closed',percent:30}])
    const facts = ()=>page.run(()=>document.querySelector('.public-facts span')!.textContent)
    assert.equal(await facts(),'Public plan · Blocked · Paused')
    await page.run(()=>kit.open('9112'))
    assert.equal(await facts(),'Public plan · Closed · 30%')
    const visible = await page.run(()=>document.querySelector('dialog')!.innerText)
    assert.doesNotMatch(visible,/\bDone\b|Complete/)
    assert.match(visible,/workspace/)
  })
  await t.test('a sample reply uses the composer, advances its own timeline and leaves the ticket blocked',async t=>{
    const page = await openPage(browser,390,true)
    t.after(()=>page.close())
    await page.run(install,[runner,sandbox])
    const meter = ()=>page.run(()=>document.querySelector('progress[aria-label="Sample progress"]')?.getAttribute('value'))
    const facts = ()=>page.run(()=>document.querySelector<HTMLElement>('.public-facts')!.innerText)
    const before = await facts()
    assert.match(before,/Blocked/)
    assert.match(before,/Merged #9501/)
    assert.equal(await meter(),'85')
    const description = await page.run(()=>{
      const input = document.querySelector('textarea')!
      return document.getElementById(input.getAttribute('aria-describedby')!)?.innerText
    })
    assert.match(description!,/Sample conversation.*stay in this tab/)
    await page.run(()=>kit.type('Keep <img src="/private"> out of the handoff.'))
    await page.press('Enter')
    const reply = await page.run(async ()=>{
      for (let i=0;i<40 && document.querySelectorAll('.cv-op').length<4;i++)
        await new Promise(requestAnimationFrame)
      const log = document.querySelector('.cv-main .cv-log')!
      return Array.from(log.querySelectorAll('.cv-op'),row=>row.textContent!).at(-1)
    })
    assert.match(reply!,/Operator · consumed.*Keep <img src="\/private">/)
    assert.equal(await page.run(()=>document.querySelector('textarea')!.value),'')
    assert.equal(await facts(),before)
    assert.equal(await meter(),'100')
    await page.run(()=>document.querySelector<HTMLButtonElement>('.bm-tab')!.focus())
    await page.press('End')
    assert.equal(await page.run(()=>document.activeElement?.textContent),'Timeline')
    assert.deepEqual(await page.run(()=>Array.from(document.querySelectorAll('.cv-log[role=tabpanel]:not([hidden]) p'),
      row=>row.textContent!.split(' · ')[1])),['20%','65%','85%','100%'])
    await page.press('Home')
    assert.equal(await page.run(()=>document.activeElement?.textContent),'Conversation')
    await page.run(()=>kit.open('9112'))
    assert.equal(await meter(),'85')
    assert.equal(await page.run(()=>document.querySelector('dialog')!.textContent!.includes('/private')),false)
    await page.run(()=>kit.open('9064'))
    assert.equal(await page.run(()=>document.querySelector('dialog')!.textContent!.split('/private').length),2)
    assert.deepEqual(await page.run(()=>[localStorage.length,sessionStorage.length,location.href]),[0,0,address])
  })
  await t.test('a host sample stays at 46% after a reply, while an unlisted ticket keeps its own progress',async t=>{
    const page = await openPage(browser,390,true)
    t.after(()=>page.close())
    await page.run(install,[runner,sandbox],46)
    const percent = ()=>page.run(()=>document.querySelector('progress')!.value)
    assert.equal(await percent(),46)
    await page.run(()=>kit.type('Keep that trace for review.'))
    await page.press('Enter')
    assert.equal(await page.run(async ()=>{
      for (let i=0;i<40 && document.querySelectorAll('.cv-op').length<4;i++) await new Promise(requestAnimationFrame)
      return document.querySelectorAll('.cv-op').length
    }),4)
    assert.equal(await percent(),46)
    assert.deepEqual(await page.run(()=>Array.from(document.querySelectorAll('.cv-log[role=tabpanel] p'),
      row=>row.textContent!.split(' · ')[1])),['10%','35%','46%','46%'])
    await page.run(()=>kit.open('9112'))
    assert.equal(await percent(),85)
  })
  for (const width of [320,390,1440]) await t.test('the history boundary scrolls away from replies at '+width+'px',async t=>{
    const page = await openPage(browser,width,true)
    t.after(()=>page.close())
    await page.run(install,[runner,sandbox])
    const capture = async (name:string)=>{
      const dir = process.env.AIUR_DASHBOARD_CAPTURES
      if (dir) writeFileSync(resolve(dir,'public-'+width+'-'+name+'.png'),Buffer.from(await page.picture(),'base64'),{flag:'wx'})
    }
    const layout = ()=>page.run(async ()=>{
      await new Promise(requestAnimationFrame)
      await new Promise(requestAnimationFrame)
      const dialog = document.querySelector('dialog')!
      const log = dialog.querySelector('.cv-main .cv-log')!
      const first = log.querySelector('article')!, last = log.querySelector('article:last-child')!
      const visible = (element:Element,area:Element)=>{
        const rect = element.getBoundingClientRect(), box = area.getBoundingClientRect()
        return rect.width>0 && rect.height>0 && rect.left>=box.left-1 && rect.right<=box.right+1 &&
          rect.top>=box.top-1 && rect.bottom<=box.bottom+1
      }
      return {
        first:visible(first,log), last:visible(last,log), top:log.scrollTop,
        label:first.textContent, fade:getComputedStyle(first,'::before').backgroundImage,
        controls:['.public-facts','.public-notice','textarea','.cv-send','.tk-close'].every(s=>visible(dialog.querySelector(s)!,dialog)),
        spill:log.scrollWidth-log.clientWidth,
      }
    })
    const latest = await layout()
    assert(latest.controls && latest.last,JSON.stringify(latest))
    assert.equal(latest.spill,0)
    await capture('latest')
    await page.run(()=>{
      const log = document.querySelector<HTMLElement>('.cv-main .cv-log')!
      log.focus()
      log.scrollTop = 0
    })
    const boundary = await layout()
    assert.match(boundary.label!,/Sample conversation · Start of excerpt/)
    assert.match(boundary.fade,/gradient/)
    assert(boundary.controls && boundary.first && boundary.top===0,JSON.stringify(boundary))
    await capture('start')
    if (width===390) {
      await page.run(()=>kit.type('Save that result.'))
      await page.press('Enter')
      const jumped = await page.run(async ()=>{
        for (let i=0;i<40;i++) {
          await new Promise(requestAnimationFrame)
          const jump = document.querySelector<HTMLButtonElement>('.cv-jump:not([hidden])')
          if (!jump) continue
          const log = document.querySelector('.cv-main .cv-log')!
          const top = log.scrollTop
          jump.click()
          return {top,latest:log.scrollTop>0}
        }
      })
      assert.deepEqual(jumped,{top:0,latest:true})
    }
    await page.run(()=>{
      const log = document.querySelector<HTMLElement>('.cv-main .cv-log')!
      log.scrollTop = log.scrollHeight
    })
    assert((await layout()).last)
    if (width<500) {
      const typing = await page.run(async ()=>{
        kit.type('One more check')
        Object.defineProperty(visualViewport,'height',{value:320,configurable:true})
        visualViewport!.dispatchEvent(new Event('resize'))
        await new Promise(requestAnimationFrame)
        const bottom = (selector:string)=>document.querySelector(selector)!.getBoundingClientRect().bottom
        return {input:bottom('textarea'),send:bottom('.cv-send'),log:document.querySelector('.cv-main .cv-log')!.clientHeight}
      })
      await capture('keyboard')
      assert(typing.input<=320 && typing.send<=320 && typing.log>=60,JSON.stringify(typing))
    }
  })
  assert.deepEqual(browser.refused,[])
  const probe = await openPage(browser,390)
  await probe.run(async ()=>{ await fetch('/interceptor-check').catch(()=>{}) })
  assert.deepEqual(browser.refused,[address+'interceptor-check'])
  await probe.close()
})
