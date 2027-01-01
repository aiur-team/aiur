// Ticket links of the installed Build, in Chromium. The reference table and all data are local fixtures.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve, sep } from 'node:path'
import { installedHost } from './installed.mjs'
import { operatorFrames } from './operator-frame.mts'

// The host owns the table. A reference is only a name in it.
const session=`
import { mountBuild } from '@aiur/dashboard/build'
import { buildLinks } from '@aiur/dashboard/build-links'
import { buildList } from '@aiur/dashboard/build-list'
import { operatorTicket } from 'sample-ticket'
window.start=(frame,table,shared)=>{
  const {signal}=new AbortController(), asked=[]
  let online=true, stamp=frame.stamp, until=0
  const same=(a,b)=>['project','repository','ticket','generation'].every(part=>a[part]===b[part])
  const tickets={
    refer:key=>Object.keys(table).find(name=>same(table[name],key))??null,
    resolve:name=>{ asked.push(name); return table[name]??null },
  }
  const runs={
    pin:({id,generation})=>id===frame.assigned.ticket&&generation===frame.assigned.generation?frame.assigned:null,
    read:()=>frame.evidence,
  }
  const view=mountBuild(document.querySelector('#build'),{
    path:'/build',binding:frame.binding,signal,ticket:operatorTicket(()=>frame,signal),runs,views:{List:buildList(runs)},
    history:buildLinks(window,shared?{tickets}:{}),
    now:()=>frame.now, current:()=>stamp,
    retain:stamp=>until?{stamp:{...stamp},untilMs:until}:null,
    read:filter=>!online?null:frame.answers.find(({result})=>JSON.stringify(result.state.scope)===JSON.stringify(filter))??null,
  })
  return { asked,
    lose(){online=false;until=frame.now+60_000;return view.refresh()},
    refuse(){until=0;return view.refresh()},
    grant(next){stamp={...frame.stamp,...next};return view.refresh()},
    load(){online=true;stamp=frame.stamp;return view.refresh()},
    forget(name){delete table[name];return view.refresh()},
  }
}`

const [consumer,toolsRoot,captures]=process.argv.slice(2)
assert(consumer&&toolsRoot,'Pass separate installed consumer and browser tools directories')
const root=resolve(consumer), tools=createRequire(resolve(toolsRoot,'package.json')), packages=createRequire(resolve(root,'package.json'))
const made=await tools('esbuild').build({
  stdin:{contents:session,resolveDir:root,loader:'js'}, absWorkingDir:root,
  plugins:[{name:'sample',setup(build) {
    build.onResolve({filter:/^sample-ticket$/},()=>({path:'ticket',namespace:'sample'}))
    build.onLoad({filter:/./,namespace:'sample'},()=>({
      contents:installedHost(resolve(import.meta.dirname,'operator-ticket.ts')),resolveDir:root,loader:'ts'}))
  }}],
  format:'iife', target:'es2024', bundle:true, minify:true, write:false, metafile:true,
})
const installed=resolve(root,'node_modules/@aiur')+sep
const inputs=Object.keys(made.metafile.inputs).filter(file=>!/^<stdin>$|^sample:ticket$/.test(file)).map(file=>resolve(root,file))
assert(inputs.every(file=>file.startsWith(installed)),'Every renderer must come from the consumer')
assert(inputs.some(file=>file.endsWith('dashboard/dist/build-links.js')))
const css=['build-fonts','build','build-list','build-ticket'].map(name=>readFileSync(packages.resolve('@aiur/dashboard/'+name+'.css'),'utf8')).join('\n')
const [frame]=await operatorFrames(root)
const {key}=frame.details.find(({key})=>key.ticket==='5')
const reference='sample-reference-five', reopened='sample-reference-old1', foreign='sample-reference-else'
const table={ [reference]:key, [reopened]:{...key,generation:key.generation+'-before'}, [foreign]:{...key,project:'other'} }
const origin='https://links.invalid', unknown='This ticket link cannot be opened here.'

const { chromium,expect }=tools('@playwright/test')
const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/chromium',
  args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']})

async function check(width) {
  const errors=[]
  // A separate context is another person's browser. Only the address moves between them.
  async function visit(address,shared=true) {
    const context=await browser.newContext({viewport:{width,height:844},offline:true,serviceWorkers:'block'}), page=await context.newPage()
    page.setDefaultTimeout(5000)
    page.on('pageerror',error=>errors.push(error.message))
    await page.route('**/*',route=>{
      if (route.request().isNavigationRequest()) return route.fulfill({contentType:'text/html',
        body:'<!doctype html><meta name="viewport" content="width=device-width"><link rel="icon" href="data:,"><div id="build"></div>'})
      errors.push('Network request')
      return route.abort()
    })
    async function start() {
      await page.addStyleTag({content:css})
      await page.addScriptTag({content:made.outputFiles[0].text})
      await page.evaluate(([frame,table,shared])=>{ window.host=window.start(frame,table,shared) },[frame,table,shared])
      await expect(page.locator('.bd-vp [data-id="5"]').first()).toBeAttached()
    }
    await page.goto(origin+address)
    await start()
    return { page, start, run:(method,...values)=>page.evaluate(([method,values])=>window.host[method](...values),[method,values]), close:()=>context.close(),
      // Ask the page itself. The driver hears about a changed address a little later.
      here:()=>page.evaluate(()=>location.pathname+location.search),
      tab:name=>page.getByRole('tab',{name,exact:true}), dialog:page.locator('dialog'),
      open:()=>page.locator('.bd-vp [data-id="5"]').first().click(),
      shows:async()=>{
        await expect(page.locator('.tk-title')).toHaveText('Refine the radar')
        await expect(page.locator('dialog')).toHaveCount(1)
      } }
  }

  const first=await visit('/build?view=kanban')
  await expect(first.dialog).toHaveCount(0)
  await first.tab('List').click()
  await first.open()
  await first.shows()
  const link=await first.here()
  assert.equal(link,'/build?view=list&ticket='+reference)
  assert.deepEqual(await first.page.evaluate(()=>Object.keys(history.state).sort()),['aiurBuild','cursor'])
  if (captures) await first.page.screenshot({path:join(captures,'link-'+width+'.png')})

  // Back leaves the ticket with its entry. Forward opens it again.
  await first.page.goBack()
  await expect(first.dialog).toHaveCount(0)
  assert.equal(await first.here(),'/build?view=kanban')
  await first.page.goForward()
  await first.shows()
  await first.page.reload()
  await first.start()
  await first.shows()
  await first.page.keyboard.press('Escape')
  await expect(first.dialog).toHaveCount(0)
  // Nobody pressed a card in this page, so the focus goes to the card of the linked ticket.
  await expect(first.page.locator('.bd-vp [data-id="5"]').first()).toBeFocused()
  assert.equal(await first.here(),'/build?view=list')
  await first.close()
  console.log(width+' own history passed')

  // A lost connection keeps the reference and reopens the ticket. A refusal ends both, also when access returns.
  const note=first=>first.page.getByText(unknown,{exact:true})
  const third=await visit('/build?view=list')
  await third.open()
  await third.shows()
  assert.equal(await third.run('lose'),false)
  await expect(third.dialog).toHaveCount(0)
  assert.equal(await third.here(),link)
  assert.equal(await third.run('load'),true)
  await third.shows()
  assert.equal(await third.here(),link)
  for (const [method,...values] of [['refuse'],['grant',{grantRevision:'replaced'}]]) {
    if (method==='refuse') await third.run('lose')
    await third.run(method,...values)
    await expect(third.dialog).toHaveCount(0)
    assert.equal(await third.here(),'/build?view=list')
    assert.equal(await third.run('load'),true)
    await expect(third.dialog).toHaveCount(0)
    await expect(note(third)).toHaveCount(0)
    assert.equal(await third.here(),'/build?view=list')
    await third.open()
    await third.shows()
    assert.equal(await third.here(),link)
  }
  await third.close()
  console.log(width+' loss and refusal passed')

  // Back reaches an older entry with a reference. It is checked again, and a refusal ends it there too.
  for (const refused of ['decision','table']) {
    const old=await visit('/build?view=list')
    await old.open()
    await old.shows()
    await old.page.keyboard.press('Escape')
    await expect(old.dialog).toHaveCount(0)
    await old.open()
    await old.shows()
    // A tab change keeps the ticket, so close it in the newer entry.
    await old.page.evaluate(()=>[...document.querySelectorAll('[role=tab]')].find(item=>item.getAttribute('aria-label')==='Kanban').click())
    await old.shows()
    await old.page.keyboard.press('Escape')
    await expect(old.dialog).toHaveCount(0)
    assert.equal(await old.here(),'/build?view=kanban')
    if (refused==='decision') await old.run('lose')
    else await old.run('forget',reference)
    await old.page.goBack()
    if (refused==='decision') {
      await expect.poll(old.here).toBe(link)
      await expect(old.dialog).toHaveCount(0)
      await old.run('refuse')
      assert.equal(await old.here(),'/build?view=list')
      assert.equal(await old.run('load'),true)
    }
    await expect(note(old)).toBeVisible()
    await expect(old.dialog).toHaveCount(0)
    assert.equal(await old.here(),'/build?view=list')
    await old.close()
  }
  console.log(width+' refusal after Back passed')

  // The copied address opens the ticket in a new view. Closed there, it stays closed after a reload.
  const second=await visit(link)
  await second.shows()
  assert.equal(await second.here(),link)
  await second.page.keyboard.press('Escape')
  await expect(second.dialog).toHaveCount(0)
  assert.equal(await second.here(),'/build?view=list')
  await second.page.reload()
  await second.start()
  await expect(second.dialog).toHaveCount(0)
  await second.close()
  console.log(width+' shared link passed')

  // Every reference that cannot be opened looks the same, whatever the reason.
  const seen=new Set()
  for (const name of ['sample-reference-none',reopened,foreign,'5']) {
    const page=await visit('/build?view=kanban&ticket='+name)
    const note=page.page.getByText(unknown,{exact:true})
    await expect(note).toBeVisible()
    await expect(page.dialog).toHaveCount(0)
    assert.equal(await page.here(),'/build?view=kanban')
    assert.equal((await page.page.evaluate(()=>window.host.asked)).includes('5'),false)
    assert(await note.evaluate(item=>item.scrollWidth<=item.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth))
    if (captures&&!seen.size) await page.page.screenshot({path:join(captures,'unknown-'+width+'.png')})
    seen.add(await page.page.locator('#build').evaluate(item=>item.textContent))
    await page.close()
  }
  assert.equal(seen.size,1)
  console.log(width+' unknown links passed')

  // Without the table the address never names a ticket.
  const plain=await visit('/build?view=kanban&ticket='+reference,false)
  await expect(plain.dialog).toHaveCount(0)
  await expect(plain.page.getByText(unknown)).toHaveCount(0)
  await plain.open()
  await plain.shows()
  assert.equal(await plain.here(),'/build?view=kanban')
  await plain.close()
  console.log(width+' private by default passed')
  assert.deepEqual(errors,[])
}

try { for (const width of [390,1280]) await check(width) } finally { await browser.close() }
