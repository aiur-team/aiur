const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {join}=require('node:path')
async function run(){
 const base=process.argv[2],url='https://local-fixture.invalid/controls'
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM||'/usr/bin/chromium'})
 try {
 for (const [width,height] of [[390,844],[844,390],[1440,900]]) {
   const ctx=await browser.newContext({viewport:{width,height},hasTouch:width!==1440,isMobile:width!==1440})
   const page=await ctx.newPage()
   const faults=[]
   page.setDefaultTimeout(3600)
   page.on('pageerror',error=>faults.push(error.message))
   await page.route('**/*',r=>{
     const request = new URL(r.request().url())
     if (request.origin+request.pathname===url) return r.fulfill({contentType:'text/html',body:readFileSync(join(base,'Flight-check.html'))})
     faults.push('unexpected transfer')
     return r.abort()
   })
   await page.goto(url)
   await page.locator('body[data-ready=yes]').waitFor()
   for(const [mode,x,moving,after] of [['combined',6,false,false],['forget',8,true,false],['skip-blur',6,true,true],['events',6,true,false]]){
     const old=page.url()
     await Promise.all([page.waitForURL(u=>u.href!==old),page.selectOption('#scenario',mode)])
     await page.locator('body[data-ready=yes]').waitFor()
     assert.equal(await page.locator('#scenario').inputValue(),mode)
     assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width)
     const press=id=>width===1440?page.click('#'+id):page.tap('#'+id)
     await press('fire')
     await press('move')
     await page.locator('body[data-frames="1"]').waitFor()
     await press('move')
     await page.locator('body[data-frames="2"]').waitFor()
     assert.equal(await page.locator('#position').textContent(),'Position '+x)
     assert.equal(await page.locator('#beam').isVisible(),moving)
     if(mode==='events')await page.screenshot({path:join(base,'companion-'+width+'.png'),fullPage:true})
     await press('pause')
     assert.equal(await page.locator('#beam').isVisible(),after)
     await Promise.all([page.waitForEvent('load'),press('again')])
     await page.locator('body[data-ready=yes]').waitFor()
     assert.equal(await page.locator('#position').textContent(),'Position 4')
     assert.equal(await page.locator('#beam').isVisible(),false)
   }
   assert.deepEqual(faults,[])
   console.log('Verified controls, selector and reset at',width)
   await ctx.close()
 }
 } finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
