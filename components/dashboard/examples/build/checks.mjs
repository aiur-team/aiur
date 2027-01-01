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

async function desktopRail(page,$) {
  const grip=$('.ax-drag')
  const width=async()=>(await $('.aiur-shell__sidebar').boundingBox()).width
  for(const [key,size] of [['ArrowLeft',60],['ArrowRight',188],['Enter',60],['Space',188]]) {
    await grip.press(key)
    assert.equal(await width(),size,'Rail width after '+key)
  }
  await grip.click()
  assert.equal(await width(),60,'A click toggles the rail')
  const {x,y}=await grip.boundingBox()
  await page.mouse.move(x+5,y+20)
  await page.mouse.down()
  await page.mouse.move(x+57,y+20)
  assert.equal(await width(),112,'The rail follows the pointer before release')
  await page.mouse.move(x+94,y+20)
  await page.mouse.up()
  assert.equal(await width(),188)
  assert.equal(await grip.getAttribute('aria-valuenow'),'188')
  await grip.hover()
  await page.mouse.down()
  await grip.evaluate(el=>el.addEventListener('pointermove',event=>el.releasePointerCapture(event.pointerId),{once:true}))
  await page.mouse.move(x+32,y+20)
  await page.mouse.up()
  assert.equal(await width(),188,'Lost pointer capture cancels the preview')
  assert.equal(await grip.getAttribute('aria-valuenow'),'188')
}

async function narrowShell(page,$,hit,mobile) {
  const gear=$('.ax-cog')
  await gear.press('Enter')
  await $('.aiur-shell__menu-item').press('Tab')
  assert.equal(await gear.getAttribute('aria-expanded'),'false','Tab out of Settings closes the menu')
  const rail=$('.aiur-shell__sidebar')
  if(!mobile) {
    await $('.ax-drag').press('ArrowLeft')
    assert.equal((await rail.boundingBox()).width,60)
  }
  await page.setViewportSize({width:320,height:390})
  // The media query listener can run after setViewportSize resolves. The grip is hidden on phones.
  await $('.ax-drag[aria-valuenow="188"]').waitFor({state:'attached'})
  assert.equal((await rail.boundingBox()).width,320)
  const fits=el=>el.clientWidth>0&&el.scrollWidth<=el.clientWidth&&el.getBoundingClientRect().right<=innerWidth
  assert(await gear.isVisible(),'A collapsed desktop rail must not hide phone Settings')
  assert(await $('.ax-title b').evaluate(fits),'The full Build title fits beside its snapshot state')
  assert(await $('.brand-live').evaluate(fits))
  assert.equal(await $('.snav').count(),5)
  assert.equal(await $('.snav:disabled').count(),4)
  for(const label of await $('.snav-label').all())assert(await label.evaluate(fits),await label.textContent())
  const body=$('.build-body')
  await body.evaluate(el=>el.scrollTo(0,el.scrollHeight))
  assert(await body.evaluate(el=>el.scrollTop>0))
  await hit('.snav[aria-current="page"]')
  assert.equal(await body.evaluate(el=>el.scrollTop),0,'Build returns the phone scroll owner to the top')
  await page.evaluate(()=>window.view.missing())
  assert.equal(await $('.brand-live').innerText(),'Unavailable')
  assert(await $('.brand-live').evaluate(fits))
  assert(await $('.ax-title b').evaluate(fits),'The failure badge must not displace Build')
  if(!mobile) {
    await page.setViewportSize({width:1440,height:900})
    await $('.ax-drag[aria-valuenow="60"]').waitFor({state:'visible'})
    assert.equal((await rail.boundingBox()).width,60)
  }
}

export async function controls({page,$,hit,mobile}) {
  assert.deepEqual(await ids($,'plan'),['3','2','4'])
  assert.deepEqual(await ids($,'now'),['5'])
  assert.equal(await count($,'.aiur-shell__count'),0,'No run reader')
  assert.equal(await count($,'.kb-col'),2)
  assert.equal(await count($,mobile?'.kb .line':'.kb .full'),4)
  assert.equal(await count($,'.bd-seg.vw button:disabled'),5)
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
  if(!mobile)await desktopRail(page,$)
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
  await narrowShell(page,$,hit,mobile)
  await page.evaluate(()=>window.view.dispose())
  assert.equal(await count($,'.aiur-build'),0)
}

function filterMenu({page,$,hit,mobile}) {
  const trigger=key=>'[data-g="'+key+'"]'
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
  return {trigger,menu,pick}
}

export async function triage({page,$,hit,mobile}) {
  const {pick}=filterMenu({page,$,hit,mobile})
  const rows=()=>$('.lr[data-id]').evaluateAll(items=>items.map(row=>row.dataset.id))
  await hit('[data-v=list]')
  await pick('ticket','Not queued')
  assert.deepEqual(await rows(),['1','7'])
  await pick('ticket','In progress')
  await pick('ticket','Held')
  await page.keyboard.press('Escape')
  assert.equal(await page.evaluate(()=>document.activeElement.dataset.g),'ticket')
  assert.deepEqual(await rows(),['5','3','1','7'])
  await hit('[data-v=kanban]')
  assert.deepEqual(await ids($,'now'),['5'])
  assert.deepEqual(await ids($,'plan'),['3'])
  assert.deepEqual(await ids($,'nq'),[])
  await hit(col('nq'))
  assert.deepEqual(await ids($,'nq'),['1','7'])
  await hit('[data-v=list]')
  await hit('.bd-fclear')
  await pick('ticket','Queued')
  await page.keyboard.press('Escape')
  assert.deepEqual(await rows(),[])
  assert(await page.evaluate(()=>window.view.update()))
  assert.deepEqual(await rows(),['1'])
  assert.match(await text($,'.lr[data-id="1"] .c-pg'),/^Q2/)
}

export async function assignments({page,$,hit,mobile}) {
  const {trigger,menu,pick}=filterMenu({page,$,hit,mobile})
  const now=async()=> (await ids($,'now')).sort()
  const reads=await page.evaluate(()=>{
    const before=window.view.status().samples
    window.view.refresh()
    return window.view.status().samples-before
  })
  assert.equal(reads,3,'One local sample per assignment supplies filters, progress and navigation')
  const build=$('.aiur-shell__item[aria-current=page]')
  const badge=build.locator('.aiur-shell__count')
  assert.deepEqual(await badge.allTextContents(),['1'],'Only the running ticket counts, excluding paused and waiting')
  const desktop=page.viewportSize().width>960
  assert.equal(await badge.isVisible(),desktop)
  assert.match(await build.getAttribute('aria-description'),/1 ticket running/)
  if(desktop) {
    await $('.ax-drag').press('Home')
    const chip=await badge.boundingBox(),parent=await build.boundingBox()
    assert(chip && chip.x>=parent.x && chip.x+chip.width<=parent.x+parent.width)
    await $('.ax-drag').press('End')
  }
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
  assert.equal(await text($,'.lr-live .lh em'),'1 running · 1 paused')
  for (const [id,model] of [['5','Aurora'],['7','Sol']]) {
    const row=$('.lr.now[data-id="'+id+'"]')
    assert.equal(await row.locator('.c-ag').textContent(),model)
    assert((await row.getAttribute('aria-label')).includes(model))
  }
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
  assert.deepEqual(await badge.allTextContents(),['1'],'Filtering the board does not narrow the Build badge')
  await hit('.bd-fclear')
  assert(await page.evaluate(()=>window.view.alter('incomplete-roster')))
  assert.equal(await $(trigger('agent')).isEnabled(),true)
  assert.equal(await badge.count(),0,'A mismatched assignment makes the whole count unknown')
  assert(await page.evaluate(()=>window.view.update(4)))
  await pick('model','Aurora')
  for(const failure of ['wrong-grant','wrong-attempt','wrong-position','short','partial','stale','finished']){
    assert(await page.evaluate(which=>window.view.alter(which),failure))
    assert.equal(await $(trigger('model')).isEnabled(),false,failure)
    assert.equal(await $(trigger('agent')).isEnabled(),false,failure)
    assert.equal(await badge.count(),0,failure)
    assert.equal(await build.getAttribute('aria-description'),null,failure)
  }
  assert.equal(await count($,'.bd-fclear'),0)
  assert.doesNotMatch(await $('.aiur-build').innerText(),/Aurora|Sol/)
  await page.evaluate(()=>window.view.update(4))
  await pick('model','Aurora')
  await menu('model')
  assert(await page.evaluate(()=>window.view.update()))
  assert.equal(await count($,'.bd-pop,.bd-fclear'),0)
  assert.equal(await $(trigger('model')).isEnabled(),false)
  assert.deepEqual(await badge.allTextContents(),['0'],'A complete snapshot with only paused work is different from unavailable')
  assert(await $(trigger('agent')).evaluate(button=>{
    if(button.disabled) return false
    window.view.lose()
    button.click()
    return true
  }))
  assert.equal(await count($,'.bd-card,.bd-pop,.bd-filters'),0)
  assert.equal(await badge.count(),0)
  assert.equal(await build.getAttribute('aria-description'),null)
  // The host clock stands still here. The browser's own timer still ends the reading.
  await page.clock.install()
  assert(await page.evaluate(()=>window.view.update()))
  await page.clock.fastForward(30_001)
  await $('.kb-unavailable').waitFor()
  assert.equal(await badge.count(),0,'Expired snapshot')
  assert.equal(await page.evaluate(()=>window.view.update()),false,'An expired reading stays expired')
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
  assert.match(await text($,'dialog [part=announcement]'),/Loading/)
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
  assert.match(await text($,'dialog [part=announcement]'),/newer version/)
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
  await page.clock.install()
  assert.equal(await page.evaluate(()=>window.view.update(0)),true)
  await page.evaluate(()=>window.view.expire())
  await page.clock.fastForward(30_001)
  await $('.kb-unavailable').waitFor()
  assert.equal(await count($,'.bd-card'),0)
  // The clock moves back with this update. Only a newer reading returns.
  assert.equal(await page.evaluate(()=>window.view.update(0)),false,'An expired reading stays expired')
  assert.equal(await count($,'.bd-card'),0)
  assert.equal(await page.evaluate(()=>window.view.update(1)),true,'A newer reading returns')
  assert(await count($,'.bd-card')>0)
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
