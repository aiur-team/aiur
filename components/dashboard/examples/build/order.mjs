import assert from 'node:assert/strict'

const graph = '[data-v=build-order]'
const clock = '[data-v=gantt]'
const text = ($,key) => $(key).textContent()
const next = p => p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
const table = '.aiur-bo-table tbody tr'
const active = p => p.evaluate(()=>document.activeElement.dataset.focus)

export async function order({page,$,hit,width,extra}) {
  if(extra!=='only-order') {
    const before=await page.evaluate(()=>window.view.status())
    assert.equal(before.orderReads,0)
    assert.equal(before.loads,0)
    await hit(graph)
  }
  await $('.aiur-bo-table').waitFor()
  assert.equal(await $(table).count(),7)
  assert.equal(await $('.aiur-bo-graph-node').count(),7)
  assert.equal(await $('.aiur-bo-graph-edge').count(),1)
  assert.equal(await $('.aiur-bo-graph-edge').getAttribute('data-edge'),'depends_on')
  const path=$('.aiur-bo-graph-edge .aiur-bo-edge')
  assert.notEqual(await path.evaluate(el=>getComputedStyle(el).stroke),'none')
  assert.equal(await text($,'.aiur-bo-legend-text'),'Depends on')
  assert.equal(await $('.aiur-bo-bar[data-unknown]').count(),3)
  assert.equal(await $('.aiur-bo-table [href]').count(),0)
  assert.match(await text($,table+'[data-ticket="5"]'),/paused.*42%/)
  assert.doesNotMatch(await text($,'.bd-vp'),/secret-|Not for export|admitted-|github\.test/)
  const complete=extra==='complete'
  assert.equal(await $('.aiur-bo-banner').count(),complete?0:1)
  if(complete) {
    assert(await $('.aiur-bo-wave').count()>0)
    assert.equal(await $('.aiur-bo-wave').first().getAttribute('data-wave'),'0')
  } else {
    assert.equal(await $('.aiur-bo-wave').count(),0)
    assert.match(await text($,'.bd-vp'),/waits for something you cannot see/)
  }
  assert(await page.evaluate(()=>document.body.scrollWidth)<=width)
  await hit('.aiur-bo-open[data-id="2"]')
  await $('.tk-body').getByText('Open',{exact:true}).waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await active(page),JSON.stringify(['2','created']))
  await hit('.aiur-bo-hit[data-id="3"]')
  await $('.tk-body').getByText('Open',{exact:true}).waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await active(page),JSON.stringify(['graph','3','created']))
  await hit('[data-g=lane]')
  await $('.bd-opt').filter({hasText:'docs'}).first().click()
  await $('.aiur-bo-table').waitFor()
  assert.equal(await $(table).count(),1)
  assert.equal(await $('.aiur-bo-hit').count(),1)
  assert.equal(await $('.aiur-bo-graph-edge').count(),0)
  assert.doesNotMatch(await text($,'.bd-vp'),/Work [134567]/)
  await hit('.bd-fclear')
  await $('.aiur-bo-table').waitFor()
  await hit('.aiur-bo-open[data-id="2"]')
  assert(await page.evaluate(()=>window.view.update()))
  await $('.aiur-bo-table').waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await active(page),JSON.stringify(['2','created']))
  assert.match(await text($,table+'[data-ticket="5"]'),/68%/)
}

async function historyTicks($) {
  const labels=await $('.bd-sec[data-sec=hist] .bd-lbl').evaluateAll(nodes=>nodes.map(el=>{
    const {top,bottom}=el.getBoundingClientRect()
    const clipped=Array.from(el.children).some(child=>child.scrollWidth>child.clientWidth)
    return {top,bottom,clipped,date:el.querySelector('b').textContent,time:el.querySelector('span').textContent}
  }))
  const history=await $('.bd-sec[data-sec=hist]').boundingBox()
  for(const [i,label] of labels.entries()){
    if(i)assert(label.top>=labels[i-1].bottom,'Overlapping Gantt times at '+label.time)
    assert(label.bottom<=history.y+history.height,'Gantt time under Live')
    assert(!label.clipped,'Clipped Gantt date or time')
  }
  const dates=labels.filter(row=>row.time==='00:00').map(row=>row.date)
  assert.deepEqual(dates,['Dec 21','Dec 22'])
}

export async function gantt({page,$,hit,width,extra}) {
  if(extra!=='only-gantt')await hit(clock)
  await $('.ghist').first().waitFor()
  assert.equal(await $('.gplan').count(),3)
  assert.equal(await text($,'.gnow .bd-time'),'42% · 4s')
  assert.equal(await text($,'.bd-lane-g'),'Time')
  assert.equal(await $('.ghist').count(),extra==='dense'?38:1)
  assert.match(await $('.gplan').first().getAttribute('aria-label'),/Estimate unknown/)
  assert.match(await $('.ghist').first().getAttribute('aria-label'),/Start unknown/)
  const a=await $('.gplan[data-id="2"]').boundingBox(), b=await $('.gplan[data-id="3"]').boundingBox()
  assert(Math.abs(a.y-b.y)<1)
  assert(a.x+a.width<=b.x || b.x+b.width<=a.x)
  if(extra==='dense') {
    const pair=await $('.ghist').evaluateAll(els=>els.slice(0,2).map(el=>el.getBoundingClientRect().x))
    assert.notEqual(pair[0],pair[1])
    await historyTicks($)
  }
  await hit('.gplan[data-id="2"]')
  await $('.tk-body').getByText('Open',{exact:true}).waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await active(page),JSON.stringify(['2','created']))
  await hit('[data-span="7"]')
  assert.equal(await text($,'.bd-zv'),'14%')
  assert.equal(await $('.gplan.bar').count(),3)
  if(extra==='dense'){
    await historyTicks($)
    await hit('[data-span="30"]')
    await historyTicks($)
  }
  await hit('[data-span="1"]')
  assert.equal(await $('.gplan.line').count(),3)
  assert(await page.evaluate(()=>document.body.scrollWidth)<=width)
  await hit('[data-g=ticket]')
  await $('.bd-opt').filter({hasText:'Held'}).first().click()
  assert.equal(await $('.bd-card').count(),1)
  assert.equal(await $('.gplan').getAttribute('data-id'),'3')
  assert(await page.evaluate(()=>window.view.update()))
  assert.equal(await $('.bd-card').count(),0)
}

export async function timing({page,$,hit}) {
  await hit(clock)
  assert.equal(await $('.unknown-time').count(),0)
  assert.match(await $('.ghist').first().getAttribute('aria-label'),/30m/)
  assert.match(await $('.gplan').first().getAttribute('aria-label'),/3h 0m/)
  for(const name of ['short','wrong','old','other','invalid']){
    assert(await page.evaluate(k=>window.view.timing(k),name))
    assert.equal(await $('.unknown-time').count(),5)
    assert.match(await $('.ghist').first().getAttribute('aria-label'),/Start unknown/)
    assert.match(await $('.gplan').first().getAttribute('aria-label'),/Estimate unknown/)
  }
}

async function graphReturn(page,$,hit,target) {
  const position = () => $('.bd-vp').evaluate(el => [el.scrollTop, el.querySelector('.aiur-bo-graph-wrap').scrollLeft])
  const key = JSON.stringify(['graph','3','created'])
  await $('.aiur-bo-graph-wrap').evaluate(el => {
    el.scrollIntoView({ block:'start' })
    el.scrollLeft = el.scrollWidth
  })
  await hit(target)
  await $('.tk-body').getByText('Open',{exact:true}).waitFor()
  const before = await position()
  assert(before[0]>0)
  await page.evaluate(()=>{ window.view.delayOrder(); window.view.update() })
  await $('.tk-body').getByText('Open',{exact:true}).waitFor()
  assert.equal(await $(target).count(),0)
  await page.evaluate(()=>window.view.allow())
  await $(target).waitFor()
  assert.equal(await $('dialog').count(),1)
  await page.keyboard.press('Escape')
  assert.deepEqual([await active(page),await position()],[key,before])

  await page.evaluate(()=>{ window.view.delayOrder(); window.view.refresh() })
  await next(page)
  await page.evaluate(()=>{ window.view.refresh(); window.view.allow() })
  await $(target).waitFor()
  assert.deepEqual([await active(page),await position()],[key,before])

  await page.keyboard.press('Enter')
  await $('.tk-body').getByText('Open',{exact:true}).waitFor()
  await page.evaluate(()=>{ window.view.delayOrder(); window.view.refresh() })
  await $('.tk-body').getByText('Open',{exact:true}).waitFor()
  await page.keyboard.press('Escape')
  await page.evaluate(()=>window.view.allow())
  await $(target).waitFor()
  assert.deepEqual([await active(page),await position()],[key,before])

  await page.evaluate(()=>{ window.view.delayOrder(); window.view.refresh() })
  await $(graph).focus()
  await page.evaluate(()=>window.view.allow())
  await $(target).waitFor()
  assert.equal(await active(page),'view:Build order')
}

export async function late({page,$,hit}) {
  await hit(graph)
  await next(page)
  assert.equal(await page.evaluate(()=>window.view.status().loads),1)
  assert.match(await text($,'.bd-vp'),/waits for/)
  await hit('[data-v=list]')
  await page.evaluate(()=>window.view.allow())
  await next(page)
  assert.equal(await $('.aiur-bo-graph-node').count(),0)
  assert.equal(await $('.lr[data-id]').count(),7)
  await hit(graph)
  await $('.aiur-bo-table').waitFor()
  const target = '.aiur-bo-hit[data-id="3"]'
  await graphReturn(page,$,hit,target)
  const old=await $(target).elementHandle()
  await page.evaluate(()=>{ window.view.delayOrder(); window.view.refresh() })
  await next(page)
  await page.evaluate(()=>{ window.view.revoke(); window.view.allow() })
  await next(page)
  await old.evaluate(el=>el.click())
  assert.equal(await $('.aiur-bo, dialog').count(),0)
}
export async function failed({page,$,hit}){
  await hit(graph)
  await next(page)
  assert.match(await text($,'.bd-vp'),/graph could not be shown/)
  assert.match(await text($,'.bd-vp'),/waits for something you cannot see/)
  assert.equal(await $('.aiur-bo-table').count(),0)
  await hit('[data-v=kanban]')
  assert.equal(await $('.bd-card').count(),4)
}
export async function authorized({page,$,hit}){
  await hit(graph)
  await $('.aiur-bo-table').waitFor()
  const old=await $('.aiur-bo-open').first().elementHandle()
  for(const key of ['revision','authority','executor','generation','duplicate']){
    assert(await page.evaluate(which=>window.view.corruptPlan(which),key))
    assert.match(await text($,'.bd-vp'),/Build order unavailable/)
    assert.equal(await $('.aiur-bo').count(),0)
  }
  await old.evaluate(el=>el.click())
  assert.equal(await $('dialog').count(),0)
  assert(await page.evaluate(()=>window.view.corruptPlan('invisible')))
  await $('.aiur-bo').waitFor()
  assert.doesNotMatch(await text($,'.bd-vp'),/must stay unknown|private-fake/)
  assert.equal(await $(table).count(),7)
}
export async function insets({page,$,hit}){
  await hit(clock)
  await next(page)
  const board=await $('.bd-board').boundingBox(), header=await $('.aiur-shell__topbar').boundingBox()
  const nav=await $('.aiur-shell__sidebar').boundingBox()
  assert(Math.abs(board.height+header.height+nav.height-844)<2)
  assert(await $('.gnow .bd-time').isVisible())
  await hit(graph)
  await $('.aiur-bo-graph-wrap').evaluate(el=>el.scrollIntoView({block:'start'}))
  await next(page)
  const after=await $('.aiur-shell__sidebar').boundingBox()
  assert(Math.abs(after.y-nav.y)<1)
  assert(Math.abs(after.y+after.height-844)<1)
}
export async function zoom({page,$,hit}){
  for(const tab of ['graph','gantt']){
    await hit('[data-v='+tab+']')
    await page.evaluate(()=>{
      const target=document.querySelector('.bd-vp')
      const send=(type,xs)=>{
        const touches=xs.map((x,i)=>new Touch({identifier:i,target,clientX:x,clientY:420}))
        return target.dispatchEvent(new TouchEvent(type,{touches,cancelable:true,bubbles:true}))
      }
      if(!send('touchstart',[125]))throw Error('one finger must remain native')
      send('touchend',[])
      if(send('touchstart',[55,335]))throw Error('missing gesture handler')
      send('touchmove',[140,180])
      send('touchend',[])
    })
    await next(page)
    assert.equal(await text($,'.bd-zv'),'14%')
  }
}
