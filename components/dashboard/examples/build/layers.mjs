import assert from 'node:assert/strict'
const ticket=id=>'.bd-vp [data-id="'+id+'"]'
const tab=view=>'[data-v='+view+']'
const ids=($,key)=>$('.bd-vp '+key+'[data-id]').evaluateAll(rows=>rows.map(row=>row.dataset.id))
const active=page=>page.evaluate(()=>document.activeElement.dataset.focus)

async function choose($,hit,key,label){
  await hit('[data-g='+key+']')
  await $('.bd-opt').filter({hasText:label}).first().click()
}
async function select(page,$,hit,key,id) {
  await $(ticket(id)).focus()
  await page.keyboard.press(key)
  await $('.tk-body').getByText('Open',{exact:true}).waitFor()
  assert.equal(await $('.tk-title').textContent(),'Work '+id)
  await page.keyboard.press('Escape')
  assert.equal(await active(page),JSON.stringify([String(id),'created']))
}

export async function list({page,width,$,hit}) {
  await hit(tab('list'))
  assert.deepEqual(await ids($,'.lr'),['5','3','2','4','1','7','6'])
  assert.equal(await $('.bd-list .lr-h [role=columnheader]').count(),7)
  assert.equal(await $('.bd-list .lr-live [role=progressbar]').getAttribute('aria-valuenow'),'42')
  assert.equal(await $(ticket(5)+' .lst').textContent(),'Paused')
  assert.equal(await $('.lr-live .lh em').textContent(),'0 running · 1 paused')
  assert.equal(await $(ticket(5)+' .c-ag').textContent(),'Model unknown')
  assert.match(await $(ticket(6)+' .c-pg').textContent(),/Dec 22/)
  assert.doesNotMatch(await $('.bd-list').textContent(),/Merged|secret-|Not for export/)
  assert.equal(await $(ticket(2)+' .lst').textContent(),'Blocked')
  assert.match(await $(ticket(2)+' .c-dp').getAttribute('aria-label'),/incomplete/)
  assert.equal(await $('[data-list=priority]').isDisabled(),true)
  await select(page,$,hit,'Space',2)
  await hit('[data-list=lanes]')
  assert.equal(await $('.ep-row').count(),2)
  await hit('.ep-row[data-lane=docs]')
  assert.deepEqual(await ids($,'.lr'),['2'])
  assert.match(await $(ticket(2)+' .c-pg').textContent(),/^Q2/)
  await hit(tab('graph'))
  assert.deepEqual(await ids($,'.bd-card'),['2'])
  await hit(tab('list'))
  await hit('.bd-fclear')
  await hit('[data-list=features]')
  assert.equal(await $('.fp-go').count(),1)
  await $('.fp-go').press('Enter')
  assert.deepEqual(await ids($,'.lr'),['5','3','2','4','1','7','6'])
  await hit('.bd-fclear')
  assert(await page.evaluate(()=>window.view.update()))
  assert.deepEqual(await ids($,'.lr.plan'),['2','1','4'])
  assert.equal(await $('.lr-live .lr-pg b').textContent(),'68%')
  assert(await page.evaluate(()=>document.body.scrollWidth)<=width)
}

export async function timeline({page,width,$,hit}) {
  await hit(tab('graph'))
  assert.equal(await $('.bd-lane').count(),2)
  assert.equal(await $('.bd-now').count(),1)
  assert.equal(await $('.bd-now .lr-pg b').textContent(),'42%')
  assert.match(await $(ticket(5)).textContent(),/4s/)
  assert.equal(await $('.bd-content .bd-card').count(),7)
  const a=await $(ticket(3)).boundingBox(), b=await $(ticket(2)).boundingBox()
  assert(a.width>91 && b.width>91)
  assert(Math.abs(a.y-b.y)<1)
  assert(a.x+a.width<=b.x || b.x+b.width<=a.x)
  await select(page,$,hit,'Enter',2)
  await hit('[data-span="7"]')
  assert.equal(await $('.bd-zv').textContent(),'14%')
  assert.equal(await active(page),'span:7')
  await hit('[data-z="1"]')
  assert.equal(await $('.bd-zv').textContent(),'10%')
  await hit('[data-span="30"]')
  assert.equal(await $('[data-z="1"]').isDisabled(),true)
  await hit('.bd-now-min')
  assert.equal(await $('.bd-now-min').getAttribute('aria-expanded'),'false')
  assert.equal(await $('.bd-now .bd-card').count(),0)
  await hit('.bd-now-min')
  await hit(tab('kanban'))
  await hit(tab('graph'))
  assert.equal(await $('.bd-zv').textContent(),'3%')
  await choose($,hit,'ticket','Held')
  assert.deepEqual(await ids($,'.bd-card'),['3'])
  await hit('.bd-fclear')
  assert(await page.evaluate(()=>window.view.update()))
  assert.equal(await $('.bd-now .lr-pg b').textContent(),'68%')
  assert.deepEqual(await ids($,'.bd-card.plan'),['2','1','4'])
  assert(await page.evaluate(()=>document.body.scrollWidth)<=width)
}
async function pausedCard($) {
  const row=$(ticket(5))
  const label=await row.getAttribute('aria-label')
  assert.match(label,/^#5 · Work 5 · /)
  assert.equal((label.match(/\bPaused\b/g)??[]).length,1)
  assert.doesNotMatch(label,/\bActive\b/)
  assert.equal(await row.locator('.bd-in').getAttribute('title'),label)
  assert.doesNotMatch(await row.innerText(),/\bActive\b/)
}

export async function progress({page,$,hit,mobile}) {
  const row=ticket(5), bar=row+' [role=progressbar]'
  assert.equal(await $('[role=progressbar]').count(),1)
  assert.equal(await $(bar).getAttribute('aria-valuenow'),'42')
  await pausedCard($)
  assert.match(await $(row).getAttribute('aria-label'),/Paused.*42%/)
  assert.doesNotMatch(await $(row).getAttribute('aria-label'),/Progress unknown/)
  const bounds=await $(row).boundingBox()
  for(const child of [bar,bar+' i',row+' .lr-pg b']){
    const box=await $(child).boundingBox()
    assert(box && box.width>0 && box.height>0)
    assert(box.x>=bounds.x-1 && box.x+box.width<=bounds.x+bounds.width+1)
    assert(box.y>=bounds.y-1 && box.y+box.height<=bounds.y+bounds.height+1)
  }
  if(!mobile)assert.match(await $(row).textContent(),/4s/)
  assert.equal(await $('.bd-live').evaluate(button=>getComputedStyle(button).borderRadius),'999px')
  await hit('[data-kcol=now]')
  assert.equal(await $('.bd-live').count(),0)
  assert.equal(await $('[role=progressbar]').count(),0)
  await hit('[data-kcol=now]')
  await $(row).focus()
  assert(await page.evaluate(()=>window.view.update()))
  assert.equal(await $(bar).getAttribute('aria-valuenow'),'68')
  assert.equal(await $(row+' .lr-pg b').textContent(),'68%')
  await page.evaluate(()=>window.view.revoke())
  assert.equal(await $('[role=progressbar],.kb').count(),0)
}

export async function absent({page,$,hit}){
  for(const name of ['kanban','graph','gantt','list']){
    await hit(tab(name))
    assert.equal(await $('[role=progressbar]').count(),0)
    if(name!=='list')await pausedCard($)
    if(name==='graph'||name==='gantt')assert.equal(await $('.bd-now-st').textContent(),'1 paused')
    assert.match(await $(ticket(5)).textContent(),/Paused/)
    assert.doesNotMatch(await $(ticket(5)).textContent(),/0%|[0-9]s/)
  }
}
export async function scope({page,$,hit}) {
  for(const name of ['kanban','list','graph']) {
    await hit(tab(name))
    for(const variant of ['wrong-repo','wrong-executor','wrong-attempt','wrong-generation','wrong-position','short',
      'wrong-ticket','wrong-grant','wrong-epoch','partial','stale','future','negative','too-high','missing','old','finished']){
      assert(await page.evaluate(which=>window.view.alter(which),variant))
      assert.equal(await $('[role=progressbar]').count(),0,variant)
      assert.equal(await $(ticket(5)).count(),1)
    }
    await page.evaluate(()=>window.view.alter('zero'))
    assert.equal(await $('[role=progressbar]').getAttribute('aria-valuenow'),'0')
    await page.evaluate(()=>window.view.alter('untimed'))
    assert.equal(await $('[role=progressbar]').getAttribute('aria-valuenow'),'42')
    assert.doesNotMatch(await $(ticket(5)).textContent(),/4s/)
  }
  await page.evaluate(()=>window.view.delay())
  await hit(ticket(2))
  await page.evaluate(()=>{window.view.revoke();window.view.release()})
  assert.equal(await $('.bd-card,.bd-list,dialog').count(),0)
  assert.equal(await page.evaluate(()=>window.view.status().aborted),1)
}
export async function isolated({page,$,hit,extra}) {
  const only=extra==='only-list'?'list':'graph'
  assert.equal(await $(tab(only)).getAttribute('aria-selected'),'true')
  assert.equal(await $(tab(only==='list'?'graph':'list')).isDisabled(),true)
  await page.evaluate(()=>window.view.evil())
  assert.match(await $(ticket(3)).textContent(),/<img/)
  assert.equal(await $('img').count(),0)
  await hit(ticket(2))
  await $('.tk-body').getByText('Open',{exact:true}).waitFor()
  assert(await page.evaluate(()=>window.view.update()))
  await page.keyboard.press('Escape')
  assert.equal(await active(page),JSON.stringify(['2','created']))
  const old=await $(ticket(3)).elementHandle()
  assert(await page.evaluate(()=>window.view.generationChange()))
  await old.evaluate(el=>el.click())
  assert.equal(await $('dialog').count(),0)
  const losing=await $(ticket(2)).elementHandle()
  await page.evaluate(()=>window.view.lose())
  await losing.evaluate(el=>el.click())
  assert.equal(await $('.bd-vp').count(),0)
}

export async function dense({page,$,hit}) {
  await hit(tab('graph'))
  const history=$('.bd-sec[data-sec=hist]')
  assert.equal(await history.locator('.bd-card.full').count(),38)
  const expanded=(await history.boundingBox()).height
  assert(expanded>4400)
  const pinned=async()=>$('.bd-vp').evaluate(el=>Math.abs(el.scrollTop-Number(el.dataset.origin))<2)
  assert(await pinned())
  await hit('[data-span="7"]')
  assert.equal(await history.locator('.bd-card.bar').count(),38)
  assert((await history.boundingBox()).height<expanded/3)
  assert(await pinned())
  await hit('[data-span="1"]')
  assert(await pinned())
  await $('.bd-vp').evaluate(el=>el.scrollTop=0)
  await hit(ticket(137))
  await $('.tk-body').getByText('Done',{exact:true}).waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await active(page),JSON.stringify(['137','created']))
  await hit(tab('list'))
  assert.equal(await $('.lr.hist').count(),38)
  assert.equal((await ids($,'.lr.hist'))[0],'6')
}

export async function returnToList({page,$,hit}) {
  await choose($,hit,'lane','general')
  await page.keyboard.press('Escape')
  const row=$('.lr[data-id="116"]')
  const y=()=>row.evaluate(el=>el.getBoundingClientRect().top-el.closest('.bd-vp').getBoundingClientRect().top)
  await row.evaluate(el=>el.scrollIntoView({block:'center'}))
  const before=await y()
  await row.press('Enter')
  await $('.tk-body').getByText('Done',{exact:true}).waitFor()
  assert(await page.evaluate(()=>window.view.update()))
  await $('.tk-body').getByText('Done',{exact:true}).waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await active(page),JSON.stringify(['116','created']))
  assert.equal(await $('.lr.hist').count(),56)
  assert.equal(await $('.lr[data-id="2"]').count(),0,'Lane filter should survive')
  assert(Math.abs(await y()-before)<=1,'Escape must return to the same visible ticket after new closures')
  for(const key of ['repository','actor','project','grantRevision']){
    assert.equal(await page.evaluate(k=>window.view.mutate(k,'foreign'),key),false)
    assert.equal(await row.count(),0)
    assert(await page.evaluate(()=>window.view.update()))
    assert.equal(await $('.bd-vp').evaluate(el=>el.scrollTop),0,'An unavailable board must forget its anchor')
  }
}

export async function jumpLive({page,$,hit,width}){
  for(const mode of ['graph','gantt','kanban','list']){
    await hit(tab(mode))
    if(mode==='kanban')await hit('[data-kcol=hist]')
    if(mode!=='list')await pausedCard($)
    const live=$('button.bd-live'), vp=$('.bd-vp')
    assert.equal(await live.count(),1)
    assert.equal(await live.getAttribute('aria-label'),'Jump to live')
    const box=await live.boundingBox()
    assert(box.x>=0 && box.x+box.width<=width)
    const axis=mode==='graph'||mode==='gantt'
    const origin=axis?await vp.evaluate(el=>el.scrollTop):0
    if(axis)assert(origin>0)
    const away=async()=>{
      await vp.evaluate((el,axis)=>el.scrollTop=axis?0:el.scrollHeight,axis)
      assert.notEqual(await vp.evaluate(el=>el.scrollTop),origin)
    }
    await away()
    assert.equal(await live.locator('i').evaluate(el=>el.getAnimations().length),0)
    await live.press('Enter')
    assert.equal(await vp.evaluate(el=>el.scrollTop),origin)
    assert.equal(await active(page),'live')

    await page.emulateMedia({reducedMotion:'no-preference'})
    await away()
    await hit('.bd-live')
    await page.waitForFunction(y=>document.querySelector('#host .bd-vp').scrollTop===y,origin)
    await page.emulateMedia({reducedMotion:'reduce'})
  }
  for(const group of ['lanes','features']){
    await hit('[data-list='+group+']')
    assert.equal(await $('.bd-live').count(),0)
  }
  await hit('[data-list=tickets]')
  await choose($,hit,'ticket','Held')
  assert.equal(await $('.bd-live').count(),0)
  await hit('.bd-fclear')
  assert.equal(await $('.bd-live').count(),1)
}

export async function axisKeys({page,$,hit}){
  const stop='.bd-vp .bd-card[tabindex="0"]'
  const key=async (input,id)=>{
    await page.keyboard.press(input)
    assert.equal(await active(page),JSON.stringify([String(id),'created']),input)
    assert.equal(await $(stop).getAttribute('data-id'),String(id))
    assert(await $(stop).evaluate(el=>{
      const r=el.getBoundingClientRect()
      return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
    }),'Focused ticket obscured after '+input)
  }
  for(const mode of ['graph','gantt']){
    await hit(tab(mode))
    assert.equal(await $(stop).count(),1)
    await $('.bd-vp').evaluate(el=>el.scrollTop=0)
    await $(stop+'[data-id="137"]').waitFor()
    await $('.bd-live').focus()
    await key('Tab',137)
    await key('End',7)
    await key('ArrowDown',7)
    await key('Home',137)
    await key('ArrowRight',136)
    await key('ArrowLeft',137)
    await hit('.bd-live')
    await hit(ticket(2))
    await $('.tk-body').getByText('Open',{exact:true}).waitFor()
    await key('Escape',2)
    await key('ArrowLeft',3)
    await key('ArrowUp',5)
    await key('ArrowDown',3)
    await page.keyboard.press('Space')
    await $('.tk-body').getByText('Open',{exact:true}).waitFor()
    assert.equal(await $('.tk-title').textContent(),'Work 3')
    await key('Escape',3)
  }
  assert(await page.evaluate(()=>window.view.update()))
  assert.equal(await $(stop).getAttribute('data-id'),'3')
  await page.evaluate(()=>window.view.lose())
  await page.keyboard.press('End')
  assert.equal(await $('.bd-vp').count(),0)
}
