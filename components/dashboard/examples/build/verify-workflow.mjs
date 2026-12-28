// Read a local Workflow route from the installed dashboard. No servers or provider sessions.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { gateReviewOperations } from '@aiur/group-workflow/review-http'
import { mountHttp } from '@aiur/web-api-host/routes'
import { validateOperation } from '@aiur/shared-contracts/declaration'
import { request } from '@aiur/request-service/open'
import { request as decisions } from '@aiur/request-service/respond'

const [root, toolsRoot] = process.argv.slice(2)
assert(root && toolsRoot, 'Pass the installed consumer and local browser tools')
const tools = createRequire(resolve(toolsRoot, 'package.json'))
const { chromium, expect } = tools('@playwright/test')
const result = await tools('esbuild').build({
  stdin:{contents:"export {workflowReviews} from '@aiur/dashboard/build-workflow'",resolveDir:resolve(root)},
  bundle:true,globalName:'build',write:false,metafile:true,target:'es2024',format:'iife',
})
const files=Object.keys(result.metafile.inputs)
assert(files.some(name=>name.endsWith('build-ticket-workflow.js')))
assert(!files.some(name=>/group-workflow|request-service|web-api-host|ticket-details|dist\/build\.js/.test(name)))

function host() {
  const state = { history:new Map(), receipts:new Map(), notifications:new Map(), gaps:[] }
  const requests = { project:'demo', transact:(_, apply)=>apply(state, 'creator', 1) }
  const gates=[]
  for (const [step,choice] of [['Artwork','approve'],['Prototype','revise'],['HUD layout']]) {
    const id='review-'+gates.length
    const question = { request_id:id, revision:1, question:'Private design notes', options:['approve','revise'],
      evidenceHash:'private-'+id, blocking:true, responder:{ user:'creator' }, key:'ask-'+id,
      requiredEffect:{ step, reason:'visual review' } }
    assert.equal(request.open(requests,question).request_id,id)
    const review = { request_id:id, revision:1, reviewer:'creator', evidenceHash:question.evidenceHash,
      approvingChoice:'approve', changesChoices:['revise'] }
    gates.push({ step, ref:id, review })
    if (choice) {
      const grant = { transact:(_, apply)=>apply(state,{ id:'creator', kind:'user' }) }
      assert.equal(decisions.respond(grant,{ request_id:id,revision:1,key:'choice-'+id,choice }).choice,choice)
    }
  }
  gates.push({ step:'Build', ref:'missing' })
  const installed=gateReviewOperations(scope=>({ requests, current:()=>({
    ...scope,ticket:'game/7',run:'run-1',definition:'design',version:9,gates,
  }) }))
  const handle=mountHttp({
    selected:['workflow.progress'],installed,validateOperation,
    authorize:(_,route)=>({ project:'demo',viewer:'creator',revision:'access',
      operation:route.operation,permission:route.permission }),
  })
  return { state, async load() {
    const reply=await handle(new Request('https://test.invalid/api/v1/workflow/progress?ticket=game%2F7&run=run-1'))
    assert.equal(reply.status,200)
    return reply.json()
  } }
}

const browser = await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/chromium',
  args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']})
try {
  for(const width of [320,390,1440]) {
    const app=host(), saved=structuredClone(app.state)
    const mobile=width<=390
    const page=await browser.newPage({offline:true,serviceWorkers:'block',
      viewport:{width,height:844},isMobile:mobile,hasTouch:mobile})
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    let reads=0
    await page.exposeFunction('loadGates',()=>{ reads++; return app.load() })
    await page.setContent('<meta name="viewport" content="width=device-width"><div class="aiur-build"><section class="bdm"><main></main></section></div>')
    const pkg=createRequire(resolve(root,'package.json'))
    await page.addStyleTag({path:pkg.resolve('@aiur/dashboard/build-ticket.css')})
    await page.addScriptTag({content:result.outputFiles[0].text})
    await page.evaluate(()=>{
      const life=window.life=new AbortController()
      const slot={ root:document.querySelector('main'), signal:life.signal, revision:4, attempt:'work', current:()=>true,
        key:{project:'demo',repository:'game',ticket:'7',generation:'second'},
        viewer:{ actor:'creator',account:'A',grant:'read',grantRevision:'access' } }
      window.opened=[]
      window.version=9
      window.refresh=build.workflowReviews({
        link:selection=>({...selection,ticket:'game/7',run:'run-1',definition:'design',version:window.version}),
        async read(target) { return { target,response:Response.json(await window.loadGates()) } },
      },(_slot,ref)=>window.opened.push(ref))(slot)
    })
    assert.equal(reads,0)
    await page.evaluate(()=>window.refresh())
    const main=page.locator('main')
    const control=main.getByRole('button',{name:'Open review for HUD layout'})
    for (const label of ['Approved','Needs changes','Pending','Unavailable']) await expect(main).toContainText(label)
    await expect(main.getByRole('button')).toHaveCount(3)
    assert.doesNotMatch(await main.innerHTML(),/Private design|private-|choice-|review-2/)
    assert(await main.evaluate(element=>element.scrollWidth<=element.clientWidth))
    if (mobile) await control.tap()
    else { await control.focus();await page.keyboard.press('Enter') }
    assert.deepEqual(await page.evaluate(()=>window.opened),[{step:'HUD layout',request_id:'review-2',revision:1}])
    const old=await control.elementHandle()
    await page.evaluate(()=>window.refresh())
    await old.evaluate(el=>el.click())
    await expect(control).toBeEnabled()
    await page.evaluate(()=>window.version++)
    await control.click()
    await expect(main.getByRole('button')).toHaveCount(0)
    assert.equal(await page.evaluate(()=>window.opened.length),1)
    await page.evaluate(()=>window.life.abort())
    await expect(main).toBeEmpty()
    assert.equal(reads,2)
    assert.deepEqual(app.state,saved)
    assert.deepEqual(errors,[])
    await page.close()
    console.log(width,'installed workflow passed')
  }
} finally { await browser.close() }
