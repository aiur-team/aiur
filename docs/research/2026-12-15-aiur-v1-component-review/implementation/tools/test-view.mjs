// Run from aiur's repository root. Requires website/node_modules and Chromium.
// All graph and HTML data are read from the worktree. No network or tracker access.
import {readFileSync, existsSync} from 'node:fs'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {resolve, join} from 'node:path'
const root=resolve(process.argv[2] || '.')
const dir=join(root,'docs/research/2026-12-15-aiur-v1-component-review/implementation')
const {chromium}=createRequire(join(root,'website/package.json'))('playwright')
const html=readFileSync(join(dir,'review.html'),'utf8')
const graph=JSON.parse(readFileSync(join(dir,'graph.json'),'utf8'))
const {tickets,critical_path,product_features}=graph
const byId=new Map(tickets.map(t=>[t.id,t]))
const count=tickets.length
assert.equal(byId.size,count)
assert(html.split('\n').length<500)
const mapped=tickets.filter(t=>t.tracker!==null)
assert.equal(new Set(mapped.map(t=>t.tracker)).size,mapped.length)
console.log({count,mapped:mapped.length,bytes:Buffer.byteLength(html),lines:html.split('\n').length-1})
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH})
const errors=[]
try {
  for (const [name,width,height,colorScheme] of [
    ['desktop',1440,1024,'light'],['mobile',390,844,'dark'],['narrow',320,720,'light']
  ]) {
    const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:name==='mobile'?2:1,colorScheme})
    page.setDefaultTimeout(5000)
    page.on('pageerror',e=>errors.push(String(e)))
    page.on('request',r=>errors.push(r.url()))
    page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text())})
    await page.setContent(html)
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width)
    assert.equal(await page.locator('li').count(),count)
    if(name==='desktop'){
      const ids=await page.locator('[id]').evaluateAll(els=>els.map(el=>el.id))
      assert.equal(ids.length,new Set(ids).size)
      const links=await page.locator('a').evaluateAll(els=>els.map(el=>el.getAttribute('href')))
      for (const href of links){
        if(href.startsWith('#')) assert(ids.includes(href.slice(1)),href)
        else if(href.startsWith('https://')) assert(mapped.some(t=>href==='https://github.com/aiur-team/aiur/issues/'+t.tracker),href)
        else {
          const [file,section]=href.split('#')
          const path=join(dir,file)
          assert(existsSync(path),href)
          if(section)assert(readFileSync(path,'utf8').includes('\n### '+section.toUpperCase()+'\n'),href)
        }
      }
      const rows=await page.locator('li').evaluateAll(els=>els.map(el=>({
        id:el.id,lane:el.dataset.lane,phase:Number(el.dataset.wave),label:el.dataset.feature,
        status:el.querySelector('.status').textContent,
        critical:el.dataset.critical==='true',
        title:el.querySelector('h3').textContent,
        doc:el.querySelector('h3 a').getAttribute('href'),
        component:el.querySelector('.meta a').getAttribute('href'),
        gates:[...el.querySelectorAll('.gate')].map(e=>e.textContent),
        paths:[...el.querySelectorAll('code')].map(e=>e.textContent),
        prereqs:[...el.querySelectorAll('.jump')].map(a=>a.getAttribute('href').slice(1)),
        issue:el.querySelector('a[href^="https"]')?.href??null
      })))
      for(const row of rows){
        const t=byId.get(row.id)
        assert.deepEqual(row,{id:t.id,lane:t.lane,phase:t.phase,label:product_features.find(f=>f.ticket_ids.includes(t.id)).label,
          status:'Parked',critical:critical_path.includes(t.id),title:t.title,doc:'components/'+t.component+'.md#'+t.id.toLowerCase(),
          component:'components/'+t.component+'.md',gates:t.gates,paths:t.owner_paths,prereqs:t.depends_on,
          issue:t.tracker===null?null:'https://github.com/aiur-team/aiur/issues/'+t.tracker})
      }
      const phases=[...new Set(tickets.map(t=>t.phase))].sort((a,b)=>a-b)
      const waves=await page.locator('.chart b').allTextContents()
      assert.deepEqual(waves,phases.map(n=>String(tickets.filter(t=>t.phase===n).length)))
      assert.deepEqual(await page.locator('.chain a').allTextContents(),critical_path)
      assert.equal(await page.locator('#path + p .jump').textContent(),graph.capstone)
      console.log({links:links.length,prerequisites:rows.reduce((acc,r)=>acc+r.prereqs.length,0),waves,critical_path})
      await page.keyboard.press('Tab')
      assert.equal(await page.evaluate(()=>document.activeElement.className),'skip')
      await page.keyboard.press('Enter')
      assert.equal(await page.evaluate(()=>document.activeElement.id),'tickets')
    }
    const visible=()=>page.locator('li:visible').evaluateAll(els=>els.map(e=>e.id))
    const cap=byId.get(graph.capstone)
    const prereq=cap.depends_on[0]
    await page.locator('#search').fill(cap.id.toLowerCase())
    assert.deepEqual(await visible(),[cap.id])
    await page.locator('li:visible summary').click()
    assert(await page.locator('li:visible code').first().isVisible())
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width)
    await page.locator('li:visible .jump').first().click()
    assert.equal(await page.locator('li:target').getAttribute('id'),prereq)
    assert.equal((await visible()).length,count)
    await page.locator('#lane').selectOption(tickets[0].lane)
    assert.equal((await visible()).length,tickets.filter(t=>t.lane===tickets[0].lane).length)
    await page.locator('#only-path').check()
    assert.equal((await visible()).length,critical_path.filter(id=>byId.get(id).lane===tickets[0].lane).length)
    await page.locator('#feature').selectOption(product_features.find(f=>f.ticket_ids.includes(tickets[0].id)).label)
    await page.locator('#wave').selectOption('1')
    assert.deepEqual(await visible(),[tickets[0].id])
    await page.locator('#search').fill('no-such-ticket-1001')
    assert(await page.locator('#empty').isVisible())
    await page.locator('#clear').click()
    assert.equal((await visible()).length,count)
    await page.locator('#search').fill(tickets[1].owner_paths[0])
    assert.deepEqual(await visible(),[tickets[1].id])
    await page.locator('#clear').click()
    await page.locator('.chart a').last().click()
    assert.equal(await page.locator('li:target').getAttribute('id'),cap.id)
    assert.deepEqual(errors,[])
    console.log('pass',name,width,height,colorScheme)
    await page.close()
  }
  const plain=await browser.newPage({javaScriptEnabled:false})
  await plain.setContent(html)
  assert.equal(await plain.locator('li:visible').count(),count)
  assert.equal(await plain.locator('h3 a[href^="components/"][href*="#v1-"]').count(),count)
  assert.equal(await plain.locator('.meta a[href^="components/"]').count(),count)
  assert(!(await plain.locator('form').isVisible()))
  console.log('pass static document without JavaScript')
} finally {
  await browser.close()
}
