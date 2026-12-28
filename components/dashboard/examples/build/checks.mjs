import assert from 'node:assert/strict'

const ids=($,name)=>$('.kb [data-col="'+name+'"] [data-id]').evaluateAll(nodes=>nodes.map(el=>el.dataset.id))
const text=($,target)=>$(target).textContent()
const count=($,target)=>$(target).count()
const col=name=>'[data-kcol="'+name+'"]'
const card=id=>'.kb .bd-card[data-id="'+id+'"]'
async function filter($,hit,key,label){
  await hit('[data-g="'+key+'"]')
  const popup=await $('.bd-pop').boundingBox(),nav=await $('.aiur-shell__sidebar').boundingBox()
  if(nav.width>250)assert(popup.y+popup.height<=nav.y,'phone popup must clear bottom navigation')
  await $('.bd-opt').filter({hasText:label}).first().click({timeout:1200})
}

export async function controls({page,$,hit,mobile}) {
  assert.deepEqual(await ids($,'plan'),['3','2','4'])
  assert.deepEqual(await ids($,'now'),['5'])
  assert.equal(await count($,'.kb-col'),2)
  assert.equal(await count($,mobile?'.kb .line':'.kb .full'),4)
  assert.equal(await count($,'.bd-seg.vw button:disabled'),4)
  assert.equal(await count($,'.bd-fg:disabled'),2)
  assert.equal(await count($,'.bd-card [href]'),0)
  assert.match(await text($,card(2)),/Blocked/)
  assert.match(await text($,card(3)),/Held/)
  assert.match(await text($,card(4)),/Unranked/)
  assert.match(await text($,card(5)),/Paused/)
  assert.equal(await count($,'[data-v=kanban][aria-selected=true]'),1)
  const initial=await $('.aiur-build').getAttribute('data-theme')
  await hit('.ax-cog')
  await hit('.aiur-shell__menu-item')
  assert.notEqual(await $('.aiur-build').getAttribute('data-theme'),initial)
  if(!mobile){
    const drag=$('.ax-drag')
    await drag.press('ArrowLeft')
    assert.equal((await $('.aiur-shell__sidebar').boundingBox()).width,60)
    await drag.press('ArrowRight')
    assert.equal((await $('.aiur-shell__sidebar').boundingBox()).width,188)
  }
  await hit(col('nq'));await hit(col('hist'))
  assert.deepEqual(await ids($,'nq'),['1','7'])
  assert.deepEqual(await ids($,'hist'),['6'])
  await hit('[data-ksize=full]')
  assert.match(await text($,card(6)),/Closed/)
  assert.doesNotMatch(await text($,card(6)),/Merged/)
  await hit(col('nq'));await hit(col('hist'));await hit(col('now'))
  assert.equal(await count($,'.kb-col'),1)
  assert.equal(await $(col('plan')).getAttribute('aria-disabled'),'true')
  await $(col('plan')).evaluate(e=>e.click())
  assert.equal(await count($,'.kb-col'),1)
  await hit(col('now'))
  await filter($,hit,'lane','docs')
  assert.deepEqual(await ids($,'plan'),['2'])
  assert.match(await text($,card(2)),/Q2/)
  await hit('.bd-fclear')
  await filter($,hit,'ticket','Held')
  assert.deepEqual(await ids($,'plan'),['3'])
  assert.deepEqual(await ids($,'now'),[])
  await hit('.bd-fclear')
  await filter($,hit,'ticket','Blocked')
  assert.deepEqual(await ids($,'plan'),['2'])
  await hit('.bd-fclear')
  await filter($,hit,'ticket','Stalled')
  assert.equal(await count($,'.kb-empty'),2)
  await hit('.bd-fclear')
  await hit('[data-ksize=line]')
  assert.equal(await count($,'.kb .line'),4)
  await page.evaluate(()=>window.view.dispose())
  assert.equal(await count($,'.aiur-build'),0)
}

export async function assignments({page,$,hit,mobile}) {
  const trigger=key=>'[data-g="'+key+'"]'
  const now=async()=> (await ids($,'now')).sort()
  const menu=async key=>{
    if(await $(trigger(key)).getAttribute('aria-expanded')!=='true') await hit(trigger(key))
    const box=await $('.bd-pop').boundingBox()
    const edge=await $('.aiur-shell__sidebar').boundingBox()
    const width=page.viewportSize().width
    assert(box.x>=0&&box.x+box.width<=width+1)
    if(mobile) assert(box.y+box.height<=edge.y)
    return $('.bd-opt').allTextContents()
  }
  const pick=async(key,name)=>{
    const labels=await menu(key)
    const choice=$('.bd-opt').nth(labels.indexOf(name))
    assert(labels.includes(name))
    if(mobile) await choice.tap()
    else await choice.press('Enter')
    assert.equal(await page.evaluate(()=>document.activeElement.textContent),name)
    assert.equal(await choice.getAttribute('aria-pressed'),'true')
  }
  const reads=await page.evaluate(()=>{
    const before=window.view.status().samples
    window.view.refresh()
    return window.view.status().samples-before
  })
  assert.equal(reads,3,'One local sample per current assignment supplies both filters and progress')
  assert.equal(await $(trigger('model')).isEnabled(),true)
  assert.deepEqual((await menu('model')).sort(),['Aurora','Sol'])
  await page.keyboard.press('Escape')
  assert.deepEqual((await menu('agent')).sort(),['Paused','Running','Waiting'])
  await page.keyboard.press('Escape')
  await pick('model','Aurora')
  assert.deepEqual(await now(),['1','5'])
  await pick('agent','Paused')
  assert.deepEqual(await now(),['5'])
  await pick('agent','Running')
  assert.deepEqual(await now(),['5'])
  await pick('model','Sol')
  assert.deepEqual(await now(),['5','7'])
  assert.equal(await text($,trigger('model')+' b'),'2')
  assert.equal(await text($,trigger('agent')+' b'),'2')
  await page.keyboard.press('Escape')
  assert.equal(await page.evaluate(()=>document.activeElement.dataset.g),'model')
  await hit('[data-v=list]')
  const rows=await $('.lr[data-id]').evaluateAll(items=>items.map(row=>row.dataset.id))
  assert.deepEqual(rows.sort(),['5','7'])
  await hit('[data-v=kanban]')
  await hit('.bd-fclear')
  await pick('lane','docs')
  assert.deepEqual(await ids($,'plan'),['2'])
  await pick('lane','general')
  assert.deepEqual(await ids($,'plan'),['3','2','4'])
  await pick('ticket','Held')
  await pick('ticket','Blocked')
  assert.deepEqual(await ids($,'plan'),['3','2'])
  assert.deepEqual(await now(),[])
  await hit('.bd-fclear')
  await pick('model','Aurora')
  for(const failure of ['wrong-grant','wrong-attempt','wrong-position','short','partial','stale','finished']){
    assert(await page.evaluate(which=>window.view.alter(which),failure))
    assert.equal(await $(trigger('model')).isEnabled(),false,failure)
    assert.equal(await $(trigger('agent')).isEnabled(),false,failure)
  }
  assert.equal(await count($,'.bd-fclear'),0)
  assert.doesNotMatch(await $('.aiur-build').innerText(),/Aurora|Sol/)
  await page.evaluate(()=>window.view.update(4))
  await pick('model','Aurora')
  await menu('model')
  assert(await page.evaluate(()=>window.view.update()))
  assert.equal(await count($,'.bd-pop,.bd-fclear'),0)
  assert.equal(await $(trigger('model')).isEnabled(),false)
  assert(await $(trigger('agent')).evaluate(button=>{
    if(button.disabled) return false
    window.view.lose()
    button.click()
    return true
  }))
  assert.equal(await count($,'.bd-card,.bd-pop,.bd-filters'),0)
}

export async function ticket({page,$,hit,mobile}){
  if (mobile) await hit(card(2))
  else await $(card(2)).press('Enter')
  await $('.tk-body').getByText('Open',{exact:true}).waitFor()
  assert.equal(await text($,'.tk-title'),'Work 2')
  assert.equal(await page.evaluate(()=>window.view.update()),true)
  await $('.tk-body').getByText('Open',{exact:true}).waitFor()
  assert.equal(await text($,'.tk-title'),'Work 2')
  assert.deepEqual(await ids($,'plan'),['2','1','4'])
  if(!mobile)assert.match(await text($,card(2)),/Q1/)
  const {count:reads,stopped,subscribed}=await page.evaluate(()=>window.view.status())
  assert.equal(reads,2);assert.equal(stopped,1);assert.equal(subscribed,2)
  if (mobile)await hit('.tk-close')
  else await page.keyboard.press('Escape')
  assert.equal(await count($,'.tk-backdrop'),0)
  assert.equal(await page.evaluate(()=>document.activeElement?.dataset.id),'2')
  await hit(col('nq'))
  assert.deepEqual(await ids($,'nq'),['3','7'])
  assert.equal(await page.evaluate(()=>window.view.update(0)),false,'cannot regress latest stamp')
  assert.equal(await count($,'.bd-card'),0)
}

export async function alternative({page,$,hit}){
  await filter($,hit,'lane','docs')
  await $('[data-v=kanban]').press('ArrowRight')
  assert.equal(await page.evaluate(()=>document.activeElement.dataset.v),'list')
  await page.keyboard.press('Enter')
  assert.equal(await count($,'.bd-list [role=row]'),2)
  await $('.bd-list [tabindex="0"]').press('Enter')
  await $('.tk-body').getByText('Open',{exact:true}).waitFor()
  assert.equal(await text($,'.tk-title'),'Work 2')
  await page.keyboard.press('Escape')
  await hit('[data-v=kanban]')
  assert.deepEqual(await ids($,'plan'),['2'])
  const result=await page.evaluate(()=>window.view.status())
  assert.equal(result.changes,1);assert.equal(result.gone,1)
}

export async function revoke({page,$,hit}){
  await page.evaluate(()=>{window.second();window.view.delay()})
  await hit(card(2))
  assert.match(await text($,'.tk-body'),/Loading/)
  await page.evaluate(()=>{window.view.revoke();window.view.release()})
  assert.equal(await count($,'.bd-card'),0)
  assert.equal(await page.locator('#other .bd-card').count(),4)
  assert.equal(await page.locator('dialog').count(),0)
  const {aborted,stopped}=await page.evaluate(()=>window.view.status())
  assert.equal(aborted,1);assert.equal(stopped,1)
  assert.equal(await page.evaluate(()=>window.view.refresh()),false)
}

export async function unsafe({page,$,hit}){
  await page.evaluate(()=>window.view.evil())
  assert.match(await text($,card(3)),/<img/)
  assert.equal(await count($,'img'),0)
  await page.evaluate(()=>window.view.wrongDetails())
  await hit(card(2))
  assert.match(await text($,'.tk-body'),/unavailable/)
  assert.doesNotMatch(await text($,'dialog'),/Work 2/)
  await page.keyboard.press('Escape')
  await page.evaluate(()=>window.view.delay())
  await hit(card(2))
  await page.evaluate(()=>{window.view.generationChange();window.view.release()})
  assert.equal(await count($,'dialog'),0)
  assert.equal(await count($,card(2)),1)
  assert.equal(await page.evaluate(()=>window.view.forged()),false)
  assert.equal(await count($,'.bd-card'),0)
}
export async function invalid({page,$}){
  for(const key of ['actor','account','project','repository','instance','grantRevision','executor','epoch','grant',
    'queueRevision','orderRevision','generation','expiresAtMs']) {
    assert.equal(await page.evaluate(k=>window.view.mutate(k,'foreign'),key),false,key)
    assert.equal(await count($,'.bd-card'),0)
    assert.equal(await page.evaluate(()=>window.view.update(0)),true)
  }
  assert.equal(await page.evaluate(()=>window.view.missing()),false)
  assert.equal(await count($,'.bd-card'),0)
  assert.equal(await page.evaluate(()=>window.view.update(0)),true)
  await page.evaluate(()=>window.view.expire())
  await $('.kb-unavailable').waitFor()
  assert.equal(await count($,'.bd-card'),0)
}

export async function permissions({page,$}) {
  const panels = mode => page.evaluate(key => window.view.panels(key),mode)
  assert.deepEqual(await panels('fail'),{ready:true,calls:['usage','workers','status']})
  assert.equal(await count($,'.bd-card'),4)
  assert.equal(await count($,'.kb-unavailable'),1)
  assert.deepEqual(await panels('change'),{ready:false,calls:['usage']})
  assert.equal(await count($,'.bd-card'),0)
  await page.evaluate(()=>{window.second();window.view=window.other})
  assert.deepEqual(await panels('clock'),{ready:false,calls:['usage']})
  await page.evaluate(()=>{window.second();window.view=window.other})
  assert.deepEqual(await panels('stop'),{ready:false,calls:['usage']})
}

export async function retiredTicket({page,hit,$}) {
  await page.evaluate(()=>window.view.revokeOnClose())
  await hit(card(2))
  await hit(card(3))
  assert.equal((await page.evaluate(()=>window.view.status())).count,1)
  assert.equal(await count($,'.bd-card'),0)
}
