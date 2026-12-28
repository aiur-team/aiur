import assert from 'node:assert/strict'
import { snapshot } from './owner.mts'

export function tracedWork(planning) {
  return snapshot(planning,false,4,1,{configure(read){
    const links=read.order.data.view.links
    for(const [from,to] of [['5','6'],['3','5'],['2','3'],['4','5']])
      links.push({kind:'depends_on',from,to})
  }})
}

export async function tracing({page,$,hit,width,mobile}) {
  const row=id=>'.bd-vp .bd-card[data-id="'+id+'"]'
  const marked=()=>$('.bd-vp [data-chain]').evaluateAll(nodes=>nodes.map(el=>el.dataset.id).sort())
  const partial=async(id,visible,why)=>{
    await $(row(id)).press('Space')
    assert.deepEqual(await marked(),visible)
    const summary=$('.bd-trace-summary')
    assert.equal(await summary.locator('sup').count(),1,why)
    assert.match(await summary.getAttribute('aria-label'),/outside this view/i)
    await page.keyboard.press('Escape')
  }
  // A redraw can move content under a pointer at rest. The browser then reports it without a pointermove.
  const resting=async(other,visible)=>{
    for(const [type,target] of [['pointerover','.bd-content'],['pointerover',row(other)],['pointerleave','.bd-content']]) {
      await $(target).dispatchEvent(type,{pointerType:'mouse',bubbles:type==='pointerover'})
      assert.deepEqual(await marked(),visible,type+' at rest changes no trace')
    }
  }
  const dismissed=async(id,other,visible)=>{
    for(const pin of [false,true]) {
      if(pin) await $(row(id)).press('Space')
      await page.keyboard.press('Escape')
      await resting(other,[])
      assert(await page.evaluate(()=>window.view.update(0)))
      assert.equal(await page.evaluate(()=>document.activeElement.dataset.id),id)
      assert.deepEqual(await marked(),[],'A redraw keeps the dismissed trace closed')
      await resting(other,[])
      if(!mobile) {
        await $(row(other)).hover()
        assert.equal(await $(row(other)).getAttribute('data-chain'),'root','A moving pointer traces again')
        await $('.bd-trace').hover()
        assert.deepEqual(await marked(),[])
      }
      await $(row(other)).focus()
      await $(row(id)).focus()
      assert.deepEqual(await marked(),visible,'Fresh focus traces again')
    }
  }
  // The focus event of a redraw in a background tab arrives on return. Use a real second tab.
  const away=async work=>{
    const opened=page.context().waitForEvent('page'), cdp=await page.context().newCDPSession(page)
    const {targetInfo:{browserContextId}}=await cdp.send('Target.getTargetInfo')
    await cdp.send('Target.createTarget',{url:'about:blank',browserContextId})
    const other=await opened, tab=await page.context().newCDPSession(other)
    for(const session of [cdp,tab]) await session.send('Emulation.setFocusEmulationEnabled',{enabled:false})
    await other.bringToFront()
    await other.waitForFunction(()=>document.hasFocus())
    assert.equal(await page.evaluate(()=>document.hasFocus()),false)
    await work()
    assert.equal(await page.evaluate(()=>document.hasFocus()),false)
    await page.bringToFront()
    await page.waitForFunction(()=>document.hasFocus())
    assert.equal(await other.evaluate(()=>document.hasFocus()),false)
    await cdp.send('Emulation.setFocusEmulationEnabled',{enabled:true})
    await other.close()
    await cdp.detach()
  }
  // Browser Back also changes the view before focus leaves the ticket.
  const revisited=async(mode,id,visible)=>{
    const leave=async()=>{
      for(const view of ['kanban',mode]) await $('[data-v='+view+']').evaluate(tab=>tab.click())
    }
    for(const run of [leave,()=>away(leave)]) {
      await page.keyboard.press('Escape')
      await run()
      assert.deepEqual(await marked(),[])
      await $(row(id)).focus()
      assert.deepEqual(await marked(),visible,'Focus after a return is a new choice')
    }
  }
  const background=async(id,other,visible)=>{
    const update=()=>page.evaluate(()=>window.view.update(0))
    const twice=()=>page.evaluate(()=>window.view.update(0)&&window.view.update(0))
    // The third redraw runs after the check of the first and before that of the second.
    const between=()=>page.evaluate(async()=>{
      const done=[window.view.update(0)]
      queueMicrotask(()=>done.push(window.view.update(0)))
      done.push(window.view.update(0))
      await new Promise(resolve=>queueMicrotask(resolve))
      return done.length===3&&done.every(Boolean)
    })
    for(const refreshes of [[],[update],[update,update],[twice],[between],[between,between]]) {
      await page.keyboard.press('Escape')
      await away(async()=>{ for(const refresh of refreshes) assert(await refresh()) })
      assert.equal(await page.evaluate(()=>document.activeElement.dataset.id),id)
      assert.deepEqual(await marked(),[],'Refreshes in the background keep the trace closed')
      await $(row(other)).focus()
      await $(row(id)).focus()
      assert.deepEqual(await marked(),visible,'A choice after the return traces')
    }
  }
  // Another Build on the page can show the same opening of a ticket.
  const siblings=async(id,visible)=>{
    await page.evaluate(()=>{window.second()})
    const update=()=>window.view.update(0), move=()=>{
      const {focus}=document.activeElement.dataset
      ;[...document.querySelectorAll('#other .bd-card')].find(card=>card.dataset.focus===focus).focus()
    }
    const both=`(${update})();(${move})()`
    for(const steps of [[both],[update,move],[move],[move,update]]) {
      await page.keyboard.press('Escape')
      await away(async()=>{ for(const step of steps) await page.evaluate(step) })
      assert.equal(await page.evaluate(()=>document.activeElement.closest('#other .bd-card')?.dataset.id),id)
      assert.deepEqual(await marked(),[])
      await $(row(id)).focus()
      assert.deepEqual(await marked(),visible,'Focus from another Build is a new choice')
    }
    await page.evaluate(()=>window.other.dispose())
  }
  const replaced=async()=>{
    for(const returns of [false,true]) {
      await $(row(2)).focus()
      assert.equal(await $(row(2)).getAttribute('data-chain'),'root')
      await page.keyboard.press('Escape')
      if(returns) assert(await page.evaluate(()=>window.view.generationChange()))
      else await away(async()=>assert(await page.evaluate(()=>window.view.generationChange())))
      await resting(3,[])
      if(returns) assert(await page.evaluate(()=>window.view.update()))
      await $(row(2)).focus()
      assert.equal(await $(row(2)).getAttribute('data-chain'),'root','Another opening of a ticket was never dismissed')
      assert(await page.evaluate(()=>window.view.update()))
    }
  }
  const locked=()=>$('.bd-trace[data-lock]').count()
  for(const mode of ['graph','gantt']) {
    await hit('[data-v='+mode+']')
    const button=$('.bd-trace')
    assert.equal(await button.count(),1,'Timeline and Gantt offer dependency tracing')
    assert.equal(await button.getAttribute('aria-pressed'),'false')
    if(mobile) await hit('.bd-trace')
    else await button.press('Enter')
    assert.equal(await button.getAttribute('aria-pressed'),'true')
    assert.equal(await page.evaluate(()=>document.body.scrollWidth<=innerWidth),true)
    const rect=await button.boundingBox()
    assert(rect.x>=0&&rect.x+rect.width<=width)
    if(mobile) await hit(row(3))
    else await $(row(3)).hover()
    assert.deepEqual(await marked(),['2','3','5','6'],'Follow both directions but exclude sibling 4')
    assert.equal(await $(row(3)).getAttribute('data-chain'),'root')
    assert.equal(await $(row(6)).getAttribute('data-chain'),'up')
    assert.equal(await $(row(2)).getAttribute('data-chain'),'down')
    const info=await $('.bd-trace-summary').getAttribute('title')
    assert.match(info,/2 upstream.*1 downstream.*visible/i)
    assert.doesNotMatch(info,/secret|restricted-|private-/)
    assert.match(info,/outside this view/i)
    assert.equal(await $('.bd-trace-summary sup').textContent(),'*')
    const path=$('.bd-content > .bd-edges path')
    assert.equal(await path.evaluate(el=>getComputedStyle(el).pointerEvents),'none')
    assert.equal(await $('.bd-content').locator('.bd-edges path,.bd-now-e path').count(),2)
    const d=await path.getAttribute('d')
    assert(d.length>20&&!/NaN|Infinity/.test(d))
    assert.equal(await $('dialog').count(),0)
    if(mobile) {
      assert.equal(await locked(),1)
      await hit(row(3))
      await $('.tk-body').getByText('Open',{exact:true}).waitFor()
      await hit('.tk-close')
    } else {
      await $(row(3)).press('Space')
      assert.equal(await locked(),1)
      await $(row(3)).press('ArrowRight')
      assert.equal(await page.evaluate(()=>document.activeElement.dataset.id),'2')
      assert.equal(await $(row(3)).getAttribute('data-chain'),'root')
    }
    await page.keyboard.press('Escape')
    assert.equal(await locked(),0)
    assert.deepEqual(await marked(),[])
    await $(row(2)).focus()
    await $(row(3)).focus()
    assert.deepEqual(await marked(),['2','3','5','6'])
    await $(row(3)).press('Enter')
    await $('.tk-body').getByText('Open',{exact:true}).waitFor()
    await page.keyboard.press('Escape')
    await hit('.bd-trace')
    assert.equal(await button.getAttribute('aria-pressed'),'false')
    assert.deepEqual(await marked(),[])
    await $(row(3)).press('Space')
    await $('.tk-body').getByText('Open',{exact:true}).waitFor()
    await page.keyboard.press('Escape')
    await hit('.bd-trace')
    await hit('.bd-now-min')
    await $(row(3)).focus()
    assert.deepEqual(await marked(),['2','3'],'A collapsed band breaks links to hidden work')
    await resting(4,['2','3'])
    await dismissed('3','4',['2','3'])
    assert.doesNotMatch(await $('.bd-content').innerText(),/secret-/)
    await partial(4,['4','6'],'A collapsed Live card must mark a partial trace with no outside hold')
    await hit('.bd-now-min')
    await $(row(4)).focus()
    assert.deepEqual(await marked(),['4','5','6'])
    await resting(3,['4','5','6'])
    if(!mobile) {
      await $(row(3)).hover()
      assert.deepEqual(await marked(),['2','3','5','6'],'A moving pointer takes over')
      await $('.bd-trace').hover()
      assert.deepEqual(await marked(),['4','5','6'],'Leaving returns to the focused ticket')
    }
    await dismissed('4','3',['4','5','6'])
    await background('4','3',['4','5','6'])
    await siblings('4',['4','5','6'])
    await revisited(mode,'4',['4','5','6'])
    assert.equal(await $('.bd-trace-summary sup').count(),0,'A complete sibling chain needs no warning')
    await hit('[data-g=ticket]')
    await $('.bd-opt').filter({hasText:'Held'}).click()
    await page.keyboard.press('Escape')
    await partial(3,['3'],'A single owner filter can hide dependencies')
    await hit('[data-g=ticket]')
    await $('.bd-opt').filter({hasText:'Paused'}).click()
    await page.keyboard.press('Escape')
    await partial(3,['3','5'],'A filter union omits history outside both choices')
    await $(row(3)).press('Enter')
    await $('.tk-body').getByText('Open',{exact:true}).waitFor()
    assert.doesNotMatch(await $('.tk-body').innerText(),/Outside this view|Waiting for other work/)
    await page.keyboard.press('Escape')
    await hit('.bd-fclear')
    await hit('[data-g=lane]')
    await $('.bd-opt').filter({hasText:'general'}).click()
    await page.keyboard.press('Escape')
    await partial(3,['3','5','6'],'A hidden dependent also cuts the trace')
    await $(row(4)).focus()
    assert.equal(await $('.bd-trace-summary sup').count(),0,'A hidden sibling is not part of this trace')
    await hit('.bd-fclear')
    await hit('.bd-trace')
  }
  await hit('[data-v=graph]')
  if (!mobile) {
    await page.setViewportSize({width:1181,height:900})
    await hit('[data-g=lane]')
    await $('.bd-opt').filter({hasText:'general'}).click()
    await page.keyboard.press('Escape')
    const clear=await $('.bd-fclear').boundingBox(), tabs=await $('.bd-bar-l').boundingBox()
    assert(clear.x+clear.width<=tabs.x||clear.y>=tabs.y+tabs.height,'The filter row must clear the view selector')
    await hit('.bd-fclear')
  }
  await hit('.bd-trace')
  await hit(row(3))
  assert.equal(await locked(),1)
  assert(await page.evaluate(()=>window.view.update()))
  assert.equal(await locked(),0)
  await replaced()
  await hit('[data-v=gantt]')
  await hit('.bd-trace')
  await replaced()
  assert.doesNotMatch(await $('.bd-content').innerText(),/secret-/)
  await $('.bd-trace').evaluate(button=>{window.view.lose();button.click()})
  assert.equal(await $('.bd-vp,.bd-edges,.bd-trace').count(),0)
}
