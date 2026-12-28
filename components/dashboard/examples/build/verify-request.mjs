// Real installed browser widget and Request authority. One in-memory project stands in for the host.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { request as questions } from '@aiur/request-service/open'
import { request as answers } from '@aiur/request-service/respond'

const [root, toolsRoot] = process.argv.slice(2)
assert(root && toolsRoot, 'Pass separate installed consumer and browser tools directories')
const tools = createRequire(resolve(toolsRoot,'package.json'))
const { chromium, expect } = tools('@playwright/test')
const result = await tools('esbuild').build({
  stdin:{contents:"export {ticketRequest} from '@aiur/dashboard/build-ticket-request'",resolveDir:resolve(root)},
  bundle:true, globalName:'build', write:false, metafile:true, target:'es2024', format:'iife',
})
const files = Object.keys(result.metafile.inputs)
assert(files.some(path=>path.endsWith('request-widget/dist/card.js')))
assert(!files.some(path=>/request-service|conversation-widget|dist\/build\.js/.test(path)))

const selection = { key:{project:'P',repository:'game',ticket:'7',generation:'v2'},
  viewer:{ actor:'creator',account:'user',grant:'selected',grantRevision:'v1',instance:'build' },
  revision:3,attempt:'work' }
const link = { request_id:'review',revision:1,evidenceHash:'layout-1',step:'mock',answerAs:'creator' }
const target = {...selection,link}
const question = { request_id:link.request_id,revision:1,evidenceHash:link.evidenceHash,key:'ask',
  question:'Choose a layout',options:['Compact','Wide'],responder:{user:link.answerAs},
  blocking:true,requiredEffect:{step:'mock',reason:'Select the direction'} }
const evidence = { recommendation:'Wide',tradeoff:'Density or reach',previews:[
  { choice:'Compact',description:'More controls' },{ choice:'Wide',description:'Bigger targets' }] }
const browser = await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/chromium',
  args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']})
try {
  for (const width of [390,1440]) {
    const saved = { history:new Map(),receipts:new Map(),notifications:new Map(),gaps:[] }
    const owner={kind:'user',id:link.answerAs}
    let allowed=true, commits=0, reconciled=0
    const reads={transact:(_,apply)=>allowed ? apply(saved,owner.id,100,owner) : 'forbidden'}
    const writes={transact:(_,apply)=>allowed ? apply(saved,owner) : 'forbidden'}
    assert.equal(typeof questions.open(reads,question),'object')
    const page=await browser.newPage({offline:true,serviceWorkers:'block',viewport:{width,height:820},hasTouch:width===390})
    page.setDefaultTimeout(5500)
    const errors=[]
    page.on('pageerror',error=>errors.push(error.message))
    page.on('request',req=>errors.push(req.resourceType()))
    await page.exposeFunction('readCard',(selected,check)=>{
      assert.deepEqual(selected,target)
      const item=questions.read(reads,link.request_id,check ? link.revision : undefined,check)
      if (typeof item==='string') return item
      if (check) {
        assert.equal(item.submission,'matched')
        reconciled++
      }
      return {...item,...evidence}
    })
    await page.exposeFunction('sendChoice',(selected,answer)=>{
      assert.deepEqual(selected,target)
      assert.equal(answer.request_id,link.request_id)
      assert.equal(answer.revision,link.revision)
      assert.equal(typeof answers.respond(writes,answer),'object')
      commits++
      throw Error('The reply was lost after commit')
    })
    await page.setContent('<main></main>')
    await page.addScriptTag({content:result.outputFiles[0].text})
    const mount=()=>page.evaluate(async ({slot,reference})=>{
      window.session?.abort()
      const session=window.session=new AbortController()
      const attach=build.ticketRequest({
        link:()=>reference,
        read:(target,_signal,check)=>window.readCard(target,check),
        submit:(target,answer)=>window.sendChoice(target,answer),
      },'Choose a layout')
      const view=attach({...slot,root:document.querySelector('main'),current:()=>true,signal:session.signal})
      await view.ready
    },{slot:selection,reference:link})
    const activate=control=>width===390 ? control.tap() : control.click()
    const summary=page.locator('summary')
    const button=name=>page.getByRole('button',{name,exact:true})
    await mount()
    await activate(summary)
    await activate(button('Wide'))
    assert.equal(commits,0)
    await activate(button('Confirm choice'))
    await expect(page.getByRole('status')).toHaveText('Recorded choice · Wide')
    await mount()
    await expect(summary).toHaveText('Choose a layout · Wide')
    await activate(summary)
    await expect(button('Wide')).toBeDisabled()
    await expect(button('Confirm choice')).toHaveCount(0)
    assert.deepEqual([commits,reconciled,saved.receipts.size,saved.notifications.size],[1,1,2,2])
    allowed=false
    await mount()
    await expect(page.locator('main')).toBeEmpty()
    assert.deepEqual(errors,[])
    await page.close()
    console.log(width,'installed request passed')
  }
} finally { await browser.close() }
