// The installed Executor panel in Chromium. All readings, grants and delivery below are local fixtures.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { operatorFrames } from './operator-frame.mts'

const bar='.executor-footer__bar', panel='.executor-footer__panel', toggle='.executor-footer__toggle'
const words='.executor-footer textarea', send='.executor-footer .cv-send', log='.executor-footer .cv-log'

/** Nothing overlaps the header, the phone navigation or the end of the page. */
async function placement(page,open) {
  const seen=await page.evaluate(({bar,panel,open})=>{
    const box=selector=>document.querySelector(selector).getBoundingClientRect()
    const phone=innerWidth<=960, edge=phone?box('.aiur-shell__sidebar').top:innerHeight
    const row=box(bar), body=open?box(panel):row
    const nav=[...document.querySelectorAll('.aiur-shell__nav button')].filter(item=>{
      const at=item.getBoundingClientRect()
      return at.bottom<=row.top || phone
    })
    return {
      edge:Math.abs(body.bottom-edge)<=1, header:row.top>=box('.aiur-shell__topbar').bottom, height:Math.round(row.height),
      wide:document.documentElement.scrollWidth<=innerWidth && document.querySelector('.executor-footer').scrollWidth<=innerWidth,
      nav:nav.length>0 && nav.every(item=>{
        const at=item.getBoundingClientRect()
        return item.contains(document.elementFromPoint(at.x+at.width/2,at.y+at.height/2))
      }),
    }
  },{bar,panel,open})
  assert.deepEqual(seen,{edge:true,header:true,height:44,wide:true,nav:true})
}

/** Exercise the offline operator demo. Leaves one sent message and a closed panel. */
export async function executorDemo({page,$,hit,expect,screen}) {
  await expect($(toggle)).toHaveAttribute('aria-expanded','false')
  await expect($(bar)).toContainText('Working · Checking the radar layout')
  await expect($(panel)).toBeHidden()
  await placement(page,false)
  await hit(toggle)
  await expect($(toggle)).toHaveAccessibleName('Collapse Executor panel')
  await expect($(log)).toContainText('Delivery is simulated on this page')
  await placement(page,true)
  await $(words).fill('Keep the radar on the left')
  await hit(send)
  await expect($(words)).toHaveValue('')
  const line=$(log+' article').filter({hasText:'Keep the radar on the left'})
  await expect(line).toContainText('Operator · queued')
  await expect($('.executor-footer .cv-feedback')).toHaveText('Sent')
  await $(words).fill('A second thought')
  await screen('executor')
  await page.keyboard.press('Escape')
  await expect($(panel)).toBeHidden()
  await expect($(toggle)).toBeFocused()
  return {
    async updated() {
      await expect($(bar)).toContainText('Idle')
      await hit(toggle)
      await expect(line).toHaveCount(1)
      await expect(line).toContainText('Operator · delivered')
      await expect($(words)).toHaveValue('A second thought')
      // There is no further update in the demo. A new message stays queued, also after the panel reads again.
      await hit(send)
      const next=$(log+' article').filter({hasText:'A second thought'})
      for (const again of [false,true]) {
        if (again) for (const open of ['false','true']) {
          await $(toggle).press('Enter')
          await expect($(toggle)).toHaveAttribute('aria-expanded',open)
        }
        await expect(next).toHaveCount(1)
        await expect(next).toContainText('Operator · queued')
        await expect(line).toContainText('Operator · delivered')
      }
      await $(toggle).press('Enter')
      await expect($(panel)).toBeHidden()
    },
  }
}

async function build(tools,root,contents) {
  const made=await tools('esbuild').build({ stdin:{contents,resolveDir:root,loader:'ts'}, absWorkingDir:root,
    bundle:true, format:'iife', target:'es2024', write:false, metafile:true })
  return { code:made.outputFiles[0].text, inputs:Object.keys(made.metafile.inputs) }
}

// A host with a switch for every fact that an owner can change.
const controls=`
import { mountBuild } from '@aiur/dashboard/build'
import { buildExecutor } from '@aiur/dashboard/build-executor'
window.start=({frame,theme,installed},root=document.querySelector('#host'))=>{
  const life=new AbortController(), errors=[]
  let stamp=frame.stamp, answers=frame.answers, now=frame.now, fault=false, opened=0
  const line=n=>({id:String(n),attempt:'one',atMs:frame.now-1000,text:'Line '+n+' · '+'words '.repeat(12)})
  let sample={stamp,expiresAtMs:stamp.expiresAtMs,observedAtMs:now,thread:'main',attempt:'one',state:'working',
    activity:'Reviewing',writable:true,gap:false,entries:Array.from({length:30},(_,n)=>line(n+1))}
  const sent=[]
  const executor=buildExecutor({
    read(){ if(fault)throw Error('Offline'); return sample },
    send(held,message,signal){ const wait=Promise.withResolvers(); sent.push({held,message,signal,...wait}); return wait.promise },
  })
  const host={ path:'/build',view:'Kanban',theme,binding:frame.binding,signal:life.signal,now:()=>now,current:()=>stamp,
    links:{Analytics(){opened++}}, executor:installed?executor:undefined,
    read:filter=>answers.find(({result})=>JSON.stringify(result.state.scope)===JSON.stringify(filter))??null }
  const view=mountBuild(root,host)
  return {
    sent, line, opened:()=>opened, refresh:()=>view.refresh(), dispose:()=>view.dispose(), clock(ms){now=ms}, expiresAtMs:stamp.expiresAtMs,
    set(next){sample=next&&sample?{...sample,...next}:next; return view.refresh()},
    quiet(next){sample={...sample,...next}},
    fail(on){fault=on; return view.refresh()}, grant(on){stamp=on?frame.stamp:null},
    install(on){host.executor=on?executor:undefined; return view.refresh()},
    advance(){
      stamp={...stamp,generation:stamp.generation+1}
      answers=answers.map(({result})=>({stamp,result:{...result,generation:stamp.generation}}))
      if(sample)sample={...sample,stamp}
      return view.refresh()
    },
    accept(n){const {draftId,version}=sent[n].message; sent[n].resolve({status:'accepted',messageId:'m'+n,draftId,version})},
  }
}`

// The sample coordinator with updates that share a clock tick or differ by 1 ms.
const delivery=readFileSync(new URL('operator-executor.ts',import.meta.url),'utf8')
  .replace("'../../src/build-executor.ts'","'@aiur/dashboard/build-executor'")+`
import { mountBuild } from '@aiur/dashboard/build'
window.start=(frame:any,ms:number)=>{
  let current=frame, view:any
  const { signal }=new AbortController()
  const executor=operatorExecutor(()=>current,signal,()=>view.refresh())
  view=mountBuild(document.querySelector<HTMLElement>('#host')!,{ path:'/build',binding:frame.binding,signal,executor,
    now:()=>current.now,current:()=>current.stamp,read:()=>frame.answers[0] })
  Object.assign(window,{ redraw:()=>view.refresh(), update(){ current={...current,now:current.now+ms}; return view.refresh() } })
}`

async function checkDelivery(browser,expect,code,frame) {
  for (const ms of [0,1]) {
    const page=await browser.newPage({offline:true,serviceWorkers:'block'}), errors=[]
    page.on('pageerror',error=>errors.push(error.message))
    try {
      page.setDefaultTimeout(5000)
      await page.route('**/*',route=>{
        if (route.request().isNavigationRequest())
          return route.fulfill({contentType:'text/html',body:'<!doctype html><link rel="icon" href="data:,"><div id="host"></div>'})
        errors.push('Network request')
        return route.abort()
      })
      await page.goto('https://executor.invalid/build')
      await page.addScriptTag({content:code})
      await page.evaluate(([frame,ms])=>window.start(frame,ms),[frame,ms])
      await page.locator(toggle).click()
      const status=async expected=>{
        for (const [text,delivery] of Object.entries(expected))
          await expect(page.locator(log+' article').filter({hasText:text})).toContainText('Operator · '+delivery)
      }
      const say=async text=>{
        await page.locator(words).fill(text)
        await page.locator(send).click()
        await expect(page.locator(words)).toHaveValue('')
      }
      const redraw=()=>page.evaluate(()=>window.redraw()), update=()=>page.evaluate(()=>window.update())
      await say('Message one')
      await status({'Message one':'queued'})
      await redraw()
      await status({'Message one':'queued'})
      await update()
      await status({'Message one':'delivered'})
      await say('Message two')
      await redraw()
      await status({'Message one':'delivered','Message two':'queued'})
      await update()
      await status({'Message one':'delivered','Message two':'delivered'})
      assert.deepEqual(errors,[])
      console.log('delivery',ms+' ms','passed')
    } finally { await page.close() }
  }
}

// A modal can receive light DOM controls through one or more open shadow roots.
async function projectedEscape(page,expect) {
  const outer=page.locator(panel), trigger=page.locator(toggle)
  for (const kind of ['modal','nested','menu','alertdialog','nonmodal','plain']) {
    await outer.evaluate((root,kind)=>{
      const fixture=root.appendChild(document.createElement('div'))
      fixture.id='projected'
      const opener=fixture.appendChild(document.createElement('button'))
      opener.textContent='Open'
      const host=fixture.appendChild(document.createElement('div'))
      let inside=host.attachShadow({mode:'open'})
      const field=host.appendChild(document.createElement(kind==='nested'?'input':'button'))
      if (kind==='nested') {
        const child=inside.appendChild(document.createElement('div'))
        child.append(document.createElement('slot'))
        inside=child.attachShadow({mode:'open'})
      }
      const native=['modal','nested','nonmodal'].includes(kind)
      const layer=inside.appendChild(document.createElement(native?'dialog':'div'))
      if (!native&&kind!=='plain') layer.setAttribute('role',kind)
      layer.append(document.createElement('slot'))
      opener.focus()
      if (native) kind==='nonmodal'?layer.show():layer.showModal()
      field.focus()
    },kind)
    await expect(page.locator('#projected div > :is(input,button)')).toBeFocused()
    await page.keyboard.press('Escape')
    if (kind!=='plain') {
      if (kind==='modal'||kind==='nested') {
        await expect(page.locator('#projected dialog')).toBeHidden()
        await expect(page.locator('#projected > button')).toBeFocused()
      }
      await expect(outer).toBeVisible()
      await page.locator('#projected > button').press('Escape')
    }
    await expect(outer).toBeHidden()
    await expect(trigger).toBeFocused()
    await page.locator('#projected').evaluate(node=>node.remove())
    await trigger.press('Enter')
    await expect(page.locator(words)).toHaveValue('Keep this draft')
  }
}

async function check({browser,expect,code,css,frame,captures},width,theme) {
  const phone=width<=390, errors=[], url='https://executor.invalid/build'
  const page=await browser.newPage({offline:true,serviceWorkers:'block',viewport:{width,height:phone?844:900},
    hasTouch:phone,isMobile:phone,reducedMotion:'reduce',colorScheme:theme})
  page.setDefaultTimeout(5000)
  const $=selector=>page.locator(selector), hit=selector=>phone?$(selector).tap():$(selector).click()
  const run=(name,...args)=>page.evaluate(([name,args])=>window.host[name](...args),[name,args])
  page.on('pageerror',error=>errors.push(error.message))
  page.on('console',entry=>{if(entry.type()==='error')errors.push(entry.text())})
  const load=async installed=>{
    await page.goto(url)
    await page.addStyleTag({content:css})
    await page.addScriptTag({content:code})
    await page.evaluate(options=>{window.host=window.start(options)},{frame,theme,installed})
    await expect($('.bd-card').first()).toBeVisible()
  }
  try {
    await page.route('**/*',route=>{
      if(route.request().isNavigationRequest()&&route.request().url()===url) return route.fulfill({contentType:'text/html',
        body:'<!doctype html><meta name="viewport" content="width=device-width"><link rel="icon" href="data:,"><style>body{margin:0}</style><div id="host"></div>'})
      errors.push('Network request')
      return route.abort()
    })
    const shape=()=>page.evaluate(()=>['.aiur-shell__topbar','.bd-root','.bd-board','.aiur-shell__sidebar']
      .map(name=>{const {x,y,width,height}=document.querySelector(name).getBoundingClientRect(); return [x,y,width,height]}))
    const navigate=async()=>{
      const before=await run('opened')
      await hit('.aiur-shell__nav button[title=Analytics]')
      assert.equal(await run('opened'),before+1)
    }

    // Without the contribution, without an Executor and after its removal, Build is the same page.
    await load(false)
    await expect($('.executor-footer')).toHaveCount(0)
    const plain=await shape()
    await run('install',true)
    await expect($(bar)).toBeVisible()
    await expect($(panel)).toBeHidden()
    await placement(page,false)
    await run('set',null)
    await expect($('.executor-footer')).toHaveCount(0)
    assert.deepEqual(await shape(),plain)
    await run('install',false)
    assert.deepEqual(await shape(),plain)

    // Keyboard only. Focus stays on the button and Escape returns to it.
    await load(true)
    await $(toggle).focus()
    await page.keyboard.press('Enter')
    await expect($(toggle)).toBeFocused()
    await expect($(toggle)).toHaveAttribute('aria-expanded','true')
    await expect($(panel)).toHaveId(await $(toggle).getAttribute('aria-controls'))
    await placement(page,true)
    await navigate()
    const navigation=$('.aiur-shell__nav button[title=Analytics]')
    await $(words).fill('Keep this draft')
    await run('advance')
    await navigation.focus()
    await navigation.dispatchEvent('keydown',{key:'Escape',isComposing:true})
    await expect($(panel)).toBeVisible()
    await navigation.evaluate(el=>el.addEventListener('keydown',event=>event.preventDefault(),{once:true}))
    await page.keyboard.press('Escape')
    await expect($(panel)).toBeVisible()
    await expect(navigation).toBeFocused()
    await page.keyboard.press('Escape')
    await expect($(panel)).toBeHidden()
    await expect($(toggle)).toHaveAttribute('aria-expanded','false')
    await expect($(toggle)).toBeFocused()
    await page.keyboard.press('Space')
    await expect($(words)).toHaveValue('Keep this draft')
    await $(log).focus()
    await page.keyboard.press('Escape')
    await expect($(toggle)).toBeFocused()
    await expect($(panel)).toBeHidden()
    await page.keyboard.press('Space')
    await expect($(panel)).toBeVisible()

    // Nested controls get first use of Escape. The next press belongs to Build.
    const dismissDialog=async build=>{
      await build.evaluate(root=>{
        const dialog=document.createElement('dialog')
        root.append(dialog)
        dialog.showModal()
      })
      await expect(build.locator('dialog')).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(build.locator('dialog')).toBeHidden()
    }
    await projectedEscape(page,expect)
    await $('#host').evaluate(root=>root.setAttribute('role','dialog'))
    await navigation.press('Escape')
    await expect($(panel)).toBeVisible()
    await $('#host').evaluate(root=>root.removeAttribute('role'))
    await dismissDialog($('.aiur-build'))
    await expect($(panel)).toBeVisible()
    for (const trigger of [$('.aiur-shell__cog'),$('[data-g=lane]')]) {
      await trigger.press('Enter')
      await expect(trigger).toHaveAttribute('aria-expanded','true')
      await page.keyboard.press('Escape')
      await expect(trigger).toBeFocused()
      await expect(trigger).toHaveAttribute('aria-expanded','false')
      await expect($(panel)).toBeVisible()
    }
    await page.keyboard.press('Escape')
    await expect($(toggle)).toBeFocused()
    await expect($(panel)).toBeHidden()
    await page.keyboard.press('Enter')

    // A filter menu opens clear of the bar, and of the open panel on a phone.
    for (const open of phone?[true,false]:[false]) {
      if (await $(panel).isVisible()!==open) await hit(toggle)
      await page.evaluate(()=>document.querySelector('.bd-filters').scrollIntoView({block:'start'}))
      await page.evaluate(()=>{document.querySelector('.build-body').scrollTop-=70})
      await hit('[data-g=lane]')
      for (const option of await $('.bd-opt:visible').all()) await option.click({trial:true})
      await page.keyboard.press('Escape')
      await expect($('.bd-opt:visible')).toHaveCount(0)
      assert.equal(await $(panel).isVisible(),open)
    }
    await hit(toggle)
    await expect($(panel)).toBeVisible()

    // The end stays in view. An earlier line keeps its place when more arrive.
    const end=()=>$(log).evaluate(el=>el.scrollHeight-el.clientHeight-el.scrollTop)
    assert(await end()<2)
    await page.evaluate(()=>window.host.quiet({entries:Array.from({length:31},(_,n)=>window.host.line(n+1))}))
    await run('advance')
    await expect($(log+' article')).toHaveCount(31)
    assert(await end()<2,'follows the last line')
    const early=$(log+' article').filter({hasText:/Line 9 /})
    const top=()=>early.evaluate(el=>Math.round(el.getBoundingClientRect().top-el.parentElement.getBoundingClientRect().top))
    await early.evaluate(el=>{el.parentElement.scrollTop+=el.getBoundingClientRect().top-el.parentElement.getBoundingClientRect().top-10})
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))))
    await $(log).focus()
    const place=await top()
    await page.evaluate(()=>window.host.quiet({entries:Array.from({length:33},(_,n)=>window.host.line(n+1))}))
    await run('advance')
    await expect($(log+' article')).toHaveCount(33)
    assert(Math.abs(await top()-place)<=1,'an earlier line keeps its place')
    await expect($(log)).toBeFocused()
    await expect($('.executor-footer .cv-jump')).toBeVisible()
    if (captures) await page.screenshot({path:join(captures,`executor-reading-${width}-${theme}.png`)})
    await hit(toggle)
    await hit(toggle)
    assert(Math.abs(await top()-place)<=1,'closing the panel keeps the place too')
    await hit('.executor-footer .cv-jump')
    assert(await end()<2)

    // Typing continues through a new snapshot, and so does a send.
    await $(words).fill('First message')
    await $(words).evaluate(el=>el.setSelectionRange(2,5))
    await run('advance')
    await expect($(words)).toBeFocused()
    assert.deepEqual(await $(words).evaluate(el=>[el.value,el.selectionStart,el.selectionEnd]),['First message',2,5])
    await page.keyboard.press('Enter')
    await expect($(send)).toHaveText('Sending…')
    await run('advance')
    await $(words).fill('Written while it was sending')
    await run('accept',0)
    await expect($('.executor-footer .cv-feedback')).toHaveText('Sent')
    await expect($(words)).toHaveValue('Written while it was sending')
    assert.deepEqual(await page.evaluate(()=>window.host.sent.map(({message,signal})=>[message.text,signal.aborted])),[['First message',false]])
    await expect($(log)).not.toContainText('First message')
    await run('set',{entries:[{id:'m0',attempt:'one',atMs:null,text:'First message',delivery:'consumed'}]})
    await expect($(log)).toContainText('Operator · consumed')

    // Another attempt starts closed and empty. The late answer belongs to the old one.
    await $(send).focus()
    await page.keyboard.press('Enter')
    await expect($(words)).toBeFocused()
    assert.equal(await page.evaluate(()=>window.host.sent.length),2)
    await run('set',{attempt:'two',entries:[]})
    await expect($(panel)).toBeHidden()
    await expect($(toggle)).toBeFocused()
    await hit(toggle)
    await $(words).fill('For the second attempt')
    await run('accept',1)
    await page.evaluate(()=>new Promise(done=>setTimeout(done)))
    await expect($(words)).toHaveValue('For the second attempt')
    await expect($('.executor-footer .cv-feedback')).toHaveText('')
    assert(await page.evaluate(()=>window.host.sent[1].signal.aborted))

    // The owner changed the attempt without an update. Opening asks again and shows neither conversation.
    await hit(toggle)
    await run('quiet',{attempt:'three',entries:[await page.evaluate(()=>window.host.line(3))]})
    await hit(toggle)
    await expect($(toggle)).toBeFocused()
    await expect($(panel)).toBeHidden()
    await expect($(log)).toHaveCount(0)
    await expect($(words)).toHaveValue('')
    await hit(toggle)
    await expect($(log)).toContainText('Line 3')

    // A read-only or ended session, an outage and a reading for someone else.
    await run('set',{state:'ended',entries:[await page.evaluate(()=>window.host.line(1))]})
    await expect($(words)).toHaveCount(0)
    await expect($(panel)).toContainText('Session ended · Read only')
    await expect($(log)).toContainText('Line 1')
    await $(toggle).focus()
    await run('fail',true)
    await expect($(bar)).toContainText('Unavailable')
    await expect($(toggle)).toHaveCount(0)
    await expect($('.executor-footer')).not.toContainText('Line 1')
    await placement(page,false)
    await navigate()
    await expect($('.bd-card').first()).toBeVisible()
    // The return of the panel does not take focus from the page.
    await $('.aiur-shell__nav button[title=Analytics]').focus()
    await run('fail',false)
    await expect($('.aiur-shell__nav button[title=Analytics]')).toBeFocused()
    await expect($(panel)).toBeHidden()
    await run('set',{state:'waiting',writable:false})
    await expect($(bar)).toContainText('Waiting for input')

    // The page scrolls in a short window. The last row is reachable above the bar, which stays at the edge.
    await page.setViewportSize({width,height:600})
    const clear=await page.evaluate(()=>{
      const areas=[document.querySelector('.aiur-build'),document.querySelector('.build-body')]
      for (const area of areas) area.scrollTop=area.scrollHeight
      const footer=document.querySelector('.executor-footer').getBoundingClientRect()
      const edge=innerWidth<=960?document.querySelector('.aiur-shell__sidebar').getBoundingClientRect().top:innerHeight
      return {scrolled:areas.some(area=>area.scrollTop>0),gap:footer.top-document.querySelector('.bd-board').getBoundingClientRect().bottom,edge:Math.abs(footer.bottom-edge)<=1}
    })
    assert(clear.gap>=-1 && clear.gap<=(phone?90:70),'the end of the board is covered or far from the bar: '+clear.gap)
    assert(clear.scrolled)
    assert(clear.edge,'the bar moved with the page')
    await page.setViewportSize({width,height:phone?844:900})

    // An expired grant removes the text before a retired control can act.
    await run('set',{writable:true})
    await hit(toggle)
    await expect($(log)).toContainText('Line 1')
    await $(words).fill('Before expiry')
    const retired=await page.evaluate(({words,send,toggle})=>{
      const input=document.querySelector(words), submit=document.querySelector(send), open=document.querySelector(toggle)
      window.host.clock(window.host.expiresAtMs)
      submit.click()
      const after=[input.value,document.querySelectorAll('.executor-footer').length,window.host.sent.length]
      input.value='Again'
      input.dispatchEvent(new Event('input'))
      input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'}))
      submit.disabled=false
      submit.click()
      open.click()
      return [after,window.host.sent.length,document.body.innerText.includes('Line 1')]
    },{words,send,toggle})
    assert.deepEqual(retired,[['',0,2],2,false])
    await expect($('.bd-root')).toContainText('Build unavailable')

    // The shortcut belongs to one live mount. It must not take focus from a neighbor.
    await load(true)
    await hit(toggle)
    await page.evaluate(()=>{
      const other=document.createElement('button')
      other.id='outside'
      document.body.append(other)
      other.focus()
    })
    await page.keyboard.press('Escape')
    await expect($('#outside')).toBeFocused()
    await expect($(panel)).toBeVisible()
    await navigation.focus()
    await run('grant',false)
    await page.keyboard.press('Escape')
    await expect($('.executor-footer')).toHaveCount(0)
    await expect(navigation).toBeFocused()
    await run('grant',true)
    await run('refresh')
    await hit(toggle)
    await page.evaluate(({frame,theme})=>{
      const other=document.body.appendChild(document.createElement('div'))
      other.id='second'
      frame.binding.epoch=frame.stamp.epoch='second'
      for (const {stamp,result} of frame.answers) stamp.epoch=result.epoch=frame.stamp.epoch
      window.neighbor=window.start({frame,theme,installed:true},other)
    },{frame,theme})
    for (const nested of [false,true]) {
      if (nested) await $('#host .aiur-build').evaluate(build=>{
        const host=build.appendChild(document.createElement('div'))
        host.attachShadow({mode:'open'}).append(document.querySelector('#second'))
      })
      await $('#second '+toggle).press('Enter')
      await expect($(panel+':visible')).toHaveCount(2)
      if (nested) {
        await dismissDialog($('#second .aiur-build'))
        await expect($(panel+':visible')).toHaveCount(2)
        await $('#second .aiur-build').evaluate(build=>{
          const host=build.getRootNode().host
          const control=host.appendChild(document.createElement('button'))
          control.id='nested-slot-action'
          build.append(document.createElement('slot'))
        })
        await $('#nested-slot-action').press('Escape')
        await expect($('#second '+panel)).toBeHidden()
        await expect($(panel+':visible')).toHaveCount(1)
        await expect($('#second '+toggle)).toBeFocused()
        await $('#second '+toggle).press('Enter')
        await expect($(panel+':visible')).toHaveCount(2)
      }
      await $('#second .aiur-shell__nav button[title=Analytics]').press('Escape')
      await expect($('#second '+panel)).toBeHidden()
      await expect($(panel+':visible')).toHaveCount(1)
      await expect($('#second '+toggle)).toBeFocused()
    }
    await page.evaluate(()=>window.neighbor.dispose())
    await run('dispose')
    await expect($('.aiur-build')).toHaveCount(0)
    await $('#outside').press('Escape')
    await expect($('#outside')).toBeFocused()
    assert.deepEqual(errors,[])
    console.log(width,theme,'executor passed')
  } catch(error) {
    console.error(errors)
    if (captures) await page.screenshot({path:join(captures,`executor-failure-${width}-${theme}.png`)})
    throw error
  } finally { await page.close() }
}

if (import.meta.main) {
  const [consumer,toolsRoot,captures]=process.argv.slice(2)
  assert(consumer&&toolsRoot,'Pass separate installed consumer and browser tools directories')
  const root=resolve(consumer), tools=createRequire(resolve(toolsRoot,'package.json')), packages=createRequire(resolve(root,'package.json'))
  // The entry works alone. Build, Requests and the ticket panel stay optional to it.
  const alone=await build(tools,root,"export { buildExecutor } from '@aiur/dashboard/build-executor'")
  assert(alone.inputs.some(file=>file.endsWith('conversation-widget/dist/bind.js')))
  assert(!alone.inputs.some(file=>/dist\/build\.js|build-ticket\.js|request-widget|ticket-details/.test(file)))
  assert(!/XMLHttpRequest|WebSocket|\bfetch\(|(?:local|session)Storage|setInterval/.test(alone.code))
  const board=await build(tools,root,"export { mountBuild } from '@aiur/dashboard/build'")
  assert(!board.inputs.some(file=>/build-executor|conversation-widget/.test(file)),'Build must not need the panel')
  const { code }=await build(tools,root,controls)
  const css=['build-fonts','build','build-executor'].map(name=>readFileSync(packages.resolve('@aiur/dashboard/'+name+'.css'),'utf8')).join('\n')
  const { code:sample }=await build(tools,root,delivery)
  const [frame]=await operatorFrames(root)
  const { chromium,expect }=tools('@playwright/test')
  const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/chromium',
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']})
  try {
    await checkDelivery(browser,expect,sample,frame)
    for(const width of [1440,390,320]) for(const theme of ['dark','light']) await check({browser,expect,code,css,frame,captures},width,theme)
  }
  finally { await browser.close() }
}
