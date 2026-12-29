// Known values on Kanban cards, through the installed packages. The same reader serves Gantt.
import assert from 'node:assert/strict'

async function fullProgress(card,percent) {
  const bar=card.locator('[role=progressbar]')
  assert.equal(await bar.count(),1)
  assert.equal(await bar.getAttribute('aria-valuenow'),String(percent))
  assert.equal(await card.locator('.lr-pg b').textContent(),percent+'%')
  const name=await card.getAttribute('aria-label')
  assert.equal(await card.locator('.bd-in').getAttribute('title'),name)
  assert(name.includes('4s') && name.includes(percent+'%'))
  const layout=await card.evaluate((el,percent)=>{
    const box=s=>el.querySelector(s).getBoundingClientRect()
    const top=box('.bd-top'),state=box('.bd-status span'),time=box('.bd-status span:last-child')
    const pct=box('.lr-pg b'),bar=box('.bd-bar'),fill=box('.bd-bar i')
    const track=el.querySelector('.bd-bar'),ink=getComputedStyle(track.querySelector('i')).backgroundColor
    const near=(a,b)=>Math.abs(a-b)<1
    const middle=r=>(r.top+r.bottom)/2
    return {
      row:near(middle(state),middle(pct)) && near(middle(time),middle(pct)) &&
        state.width>0 && time.width>0 && state.right<=time.left && time.right<=pct.left,
      aligned:near(state.left,top.left) && near(pct.right,top.right),
      below:bar.top>Math.max(state.bottom,pct.bottom) && bar.height>0 && bar.bottom<=box('.bd-in').bottom,
      across:near(bar.left,top.left) && near(bar.right,top.right),
      filled:near(fill.width,track.clientWidth*percent/100),
      contrast:!matchMedia('(forced-colors: active)').matches ||
        ink===getComputedStyle(track).borderTopColor && ink!==getComputedStyle(track).backgroundColor,
    }
  },percent)
  assert.deepEqual(layout,{row:true,aligned:true,below:true,across:true,filled:true,contrast:true})
}

async function checkWorkerSpace(card) {
  const geometry=await card.evaluate(el=>{
    const mark=el.querySelector('.bd-ag'), originalWidth=el.style.width
    const occupants=[...el.querySelectorAll('.bd-id,.kb-meta,.bd-cx,.bd-status > span,.lr-pg b')]
    const clipped=()=>occupants.filter(part=>{
      const r=part.getBoundingClientRect(),box=mark.getBoundingClientRect()
      return !r.width || !r.height || part.scrollWidth>part.clientWidth+1 ||
        (r.right>box.left && r.top<box.bottom && r.bottom>box.top)
    }).map(part=>part.textContent)
    const cut=clipped()
    // Stress the same layout with a repository-sized number, then restore the host's labels.
    const id=el.querySelector('.bd-id'), name=el.querySelector('.kb-meta')
    const original=[id.textContent,name.textContent]
    try {
      id.textContent='#10213'
      if(!el.querySelector('.bd-cx'))name.textContent='Gemini 3'
      for(const width of [originalWidth,'134px','150px','150.25px','151px','152px','180.25px']){
        el.style.width=width
        cut.push(...clipped())
      }
    } finally {
      el.style.width=originalWidth
      id.textContent=original[0]
      name.textContent=original[1]
    }
    const box=mark.getBoundingClientRect()
    return {
      round:Math.abs(box.width-1.85*parseFloat(getComputedStyle(mark).fontSize))<.1 && box.height===box.width,
      interactive:getComputedStyle(mark).pointerEvents,cut,
    }
  })
  assert.deepEqual(geometry,{round:true,interactive:'none',cut:[]})
}

export async function workerMarks({page,$,hit,extra,usage}) {
  await hit('[data-ksize=full]')
  const card=$('.kb .bd-card[data-id="5"]')
  const mark=card.locator('.bd-ag'), symbol=mark.locator('.ax-mono')
  const size=()=>card.evaluate(el=>[el.offsetWidth,el.offsetHeight])
  const image=()=>symbol.evaluate(el=>getComputedStyle(el).backgroundImage)
  const original=await size()
  assert.equal(await mark.count(),1)
  assert.equal(await mark.getAttribute('aria-hidden'),'true')
  assert.equal(await symbol.textContent(),'C')
  assert.equal(await image(),'none')
  assert.equal(await card.locator('[tabindex],button,a').count(),0)
  assert.match(await card.getAttribute('aria-label'),/Paused.*Model Claude/)
  await fullProgress(card,42)
  if(extra==='estimates')assert.equal(await card.locator('.bd-cx').textContent(),'4')
  await checkWorkerSpace(card)
  await card.press('Enter')
  await $('dialog').waitFor()
  await page.keyboard.press('Escape')
  assert(await card.evaluate(el=>document.activeElement===el))

  // The optional meter stylesheet supplies the two bundled icons. A similar name is still a letter.
  await page.addStyleTag({content:usage})
  const first=await image()
  assert.match(first,/^url\("data:image\/svg\+xml/)
  const update=i=>page.evaluate(index=>window.view.update(index),i)
  assert(await update(1))
  assert.equal(await mark.getAttribute('title'),'Codex · Paused')
  assert.match(await image(),/^url\("data:image\/svg\+xml/)
  assert.notEqual(await image(),first)
  assert.deepEqual(await size(),original)
  assert(await update(2))
  assert.equal(await image(),'none')
  assert.equal(await symbol.textContent(),'C')
  assert(await update(3))
  assert.equal(await mark.count(),0)
  assert.deepEqual(await size(),original)
  for(const key of ['wrong-attempt','stale','wrong-grant','short']){
    assert(await update(0))
    assert.equal(await mark.count(),1)
    assert(await page.evaluate(name=>window.view.alter(name),key))
    assert.equal(await mark.count(),0)
    assert.equal(await card.locator('[role=progressbar],.lr-pg b').count(),0)
    assert.doesNotMatch(await card.getAttribute('aria-label'),/Claude|Model/)
  }
  for(const key of ['missing','old','too-high']){
    assert(await page.evaluate(name=>window.view.alter(name),key))
    assert.equal(await card.locator('.lr-pg').count(),0)
    assert.match(await card.locator('.bd-status').innerText(),/Paused/)
  }
  await card.focus()
  assert(await page.evaluate(()=>window.view.alter('zero')))
  await fullProgress(card,0)
  await page.emulateMedia({forcedColors:'active'})
  assert(await update(4))
  assert.equal(await mark.getAttribute('title'),'Aurora · Stalled')
  assert.match(await card.locator('.bd-status').innerText(),/Stalled/)
  assert.match(await card.getAttribute('aria-label'),/Stalled.*Model Aurora/)
  await fullProgress(card,42)
  await checkWorkerSpace(card)
  assert(await update(5))
  assert(await card.evaluate(el=>document.activeElement===el))
  await fullProgress(card,100)
  await checkWorkerSpace(card)
  assert(await update(6))
  assert.match(await card.getAttribute('aria-label'),/Stalled.*Paused.*12345h 59m/)
  assert.match(await card.locator('.bd-in').getAttribute('title'),/12345h 59m/)
  assert(await card.locator('.bd-cues').getByText('Stalled',{exact:true}).isVisible())
  assert(await card.locator('.bd-status').getByText('Paused',{exact:true}).isVisible())
  const clock=await card.locator('.bd-status').evaluate(line=>{
    const elapsed=line.lastElementChild.getBoundingClientRect(),bounds=line.getBoundingClientRect()
    if(elapsed.top>=bounds.bottom && getComputedStyle(line).overflow==='hidden')return 'hidden'
    return elapsed.bottom<=bounds.bottom+1 && elapsed.right<=bounds.right+1 ? 'shown' : 'cut'
  })
  assert.equal(clock,(await size())[0]<150?'hidden':'shown')
  const name=await card.getAttribute('aria-label')
  assert(await page.evaluate(()=>window.view.readOnly()))
  const group=$('.kb').getByRole('group',{name,exact:true})
  assert.equal(await group.getAttribute('data-id'),'5')
  assert.equal(await group.getAttribute('tabindex'),null)
  assert.equal(await group.getByRole('progressbar').count(),1)
  await page.evaluate(()=>window.view.revoke())
  assert.equal(await $('.kb .bd-ag,.kb .kb-meta').count(),0)
}

export async function estimates({page,width,$,hit}) {
  const card=id=>$('.kb [data-id="'+id+'"]')
  const mark=id=>card(id).locator('.bd-cx').textContent()
  const detail=id=>card(id).locator('.bd-status > span').last().textContent()
  const label=id=>card(id).getAttribute('aria-label')
  await hit('[data-kcol=nq]')
  await hit('[data-kcol=hist]')
  // Phones start with small cards.
  await hit('[data-ksize=full]')
  assert.equal(await $('.kb .bd-cx').count(),7,'Every card has a complexity mark')
  assert.deepEqual(await Promise.all([1,2,3,4,5,6,7].map(mark)),['1','5','3','—','4','2','—'])
  const circles=await $('.kb .bd-cx:not(.unk)').evaluateAll(items=>items.map(el=>{
    const rect=el.getBoundingClientRect()
    return rect.width>10 && rect.width===rect.height && getComputedStyle(el).borderRadius==='50%'
  }))
  assert.deepEqual(circles,[true,true,true,true,true])
  assert.deepEqual(await Promise.all([1,3,7].map(detail)),['2.5\u00a0pts','≈1.5h · 0\u00a0pts','5\u00a0pts'])
  assert.deepEqual([await detail(2),await card(2).locator('.kb-values').textContent()],['Outside this view','≈3h · 8\u00a0pts'])
  assert.equal(await $('.kb-values').count(),1)
  assert.equal(await card(3).locator('.bd-q.ovr').textContent(),'Estimate overridden')
  assert.match(await label(3),/Q1 · Held.*Complexity 3 of 5 · 0 points · Estimate 1\.5 hours, overridden$/)
  assert.match(await label(4),/Unranked.*Complexity unknown · Points unknown · Estimate unknown$/)
  assert.match(await label(5),/Paused.*42%.*Complexity 4 of 5 · 3 points$/)
  assert.equal(await card(5).getByRole('progressbar').getAttribute('aria-valuenow'),'42')
  // Every value is readable inside its card, also in the narrow phone columns.
  const cut=await $('.kb .bd-card').evaluateAll(cards=>cards.flatMap(card=>{
    const box=card.getBoundingClientRect()
    return [...card.querySelectorAll('.bd-cx,.kb-values,.bd-status > span:not(:empty),.bd-q.ovr')].filter(el=>{
      const own=el.getBoundingClientRect()
      return !own.width || (el.scrollWidth>el.clientWidth+1 && getComputedStyle(el).display!=='inline' ||
        own.left<box.left-1 || own.right>box.right+1 || own.bottom>box.bottom+1)
    }).map(el=>card.dataset.id+' '+el.className+' '+el.textContent)
  }))
  assert.deepEqual(cut,[])
  assert((await page.evaluate(()=>document.body.scrollWidth))<=width)

  await card(2).press('Enter')
  await $('dialog').waitFor()
  await page.keyboard.press('Escape')
  await hit('[data-ksize=line]')
  assert.equal(await $('.kb .bd-cx,.kb .kb-values').count(),0)
  assert.match(await label(2),/Complexity 5 of 5 · 8 points · Estimate 3 hours$/)
  await hit('[data-ksize=full]')

  for (const name of ['short','wrong','old','other']) {
    assert(await page.evaluate(key=>window.view.timing(key),name))
    assert.deepEqual([...new Set(await $('.kb .bd-cx').allTextContents())],['—'],name)
    assert.doesNotMatch(await $('.kb').innerText(),/pts|≈|overridden/i,name)
    assert.match(await label(2),/Q2 · Blocked · Outside this view/,name)
  }
  assert(await page.evaluate(()=>window.view.timing('invalid')))
  assert.equal(await detail(3),'0\u00a0pts')
  assert.equal(await $('.bd-q.ovr').count(),0)
  assert(await page.evaluate(()=>window.view.timing('valid')))
  assert.equal(await mark(2),'5')
  await hit('[data-v=gantt]')
  assert.match(await $('.gplan[data-id="2"]').getAttribute('aria-label'),/≈ 3h 0m/)
  await hit('[data-v=kanban]')
  // Long values next to a long status, through the tablet widths.
  assert(await page.evaluate(()=>window.view.timing('long')))
  const size=page.viewportSize()
  for (let step=width===1440?320:width;step<=(width===1440?1440:width);step+=20) {
    await page.setViewportSize({...size,width:step})
    const cut=await $('.kb .bd-card:is(.plan,.nq)').evaluateAll(cards=>cards.flatMap(card=>{
      const parts=[...card.querySelectorAll('.bd-status > span:not(:empty),.kb-values')], inner=card.querySelector('.bd-in')
      const box=inner.getBoundingClientRect(), pad=parseFloat(getComputedStyle(inner).paddingRight)
      return parts.filter(el=>{
        const own=el.getBoundingClientRect()
        return !own.width || el.scrollWidth>el.clientWidth+1 || own.left<box.left || own.right>box.right-pad+1 || own.bottom>box.bottom
      }).map(el=>Math.round(box.width)+'px '+card.dataset.id+' '+el.textContent)
    }))
    assert.deepEqual(cut,[],'viewport '+step)
  }
  await page.setViewportSize(size)
  assert(await page.evaluate(()=>window.view.timing('valid')))
  assert.equal(await card(2).getAttribute('role'),'button')
  // Without a ticket panel the cards have no action. The browser still computes their name.
  assert(await page.evaluate(()=>window.view.readOnly()))
  for (const size of ['full','line']) {
    await hit('[data-ksize='+size+']')
    const named=$('.kb').getByRole('group',{name:/^#2 · Work 2 · .*Complexity 5 of 5 · 8 points · Estimate 3 hours$/})
    assert.equal(await named.count(),1,size)
    assert.equal(await named.getAttribute('data-id'),'2')
    assert.equal(await $('.kb .bd-card[role=group]').count(),7)
    assert.equal(await $('.kb .bd-card[tabindex],.kb .bd-card[role=button]').count(),0)
  }
  assert.equal(await page.evaluate(()=>{ window.view.lose(); return window.view.refresh() }),false)
  assert.doesNotMatch(await page.locator('#host').innerText(),/pts|≈/)
}
