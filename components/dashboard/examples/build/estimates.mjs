// Known values on Kanban cards, through the installed packages. The same reader serves Gantt.
import assert from 'node:assert/strict'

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
  assert.deepEqual(await Promise.all([1,2,3,4,5,6,7].map(mark)),['❶','❺','❸','—','❹','❷','—'])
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
  assert.equal(await mark(2),'❺')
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
