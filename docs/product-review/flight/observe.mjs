// Offline browser consumer. All document and module responses are supplied from local files.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { bytes, control, player, home, read, sha, fixture, save } from './shared.mjs'
const { chromium } = createRequire(import.meta.url)('playwright')
const out = process.argv[2]
const agreement=read(join(out,'agreement.json'))
assert(Date.now()>=agreement.when)
assert.equal(agreement.host,sha(JSON.stringify(['flight.html','input.mjs'].map(name=>sha(bytes(name))))))
const { tip, H1, H3 }=read(fixture)
const codes={new:tip,old:H1,prior:H3}
const files = ['index.mjs','package.json','source.json']
const sources = tag => {
  const table = new Map()
  const hashes = [control, player].map(name=>{
    const root=join(home,'installed',tag,'node_modules',name)
    assert.deepEqual(readdirSync(root).sort(),files)
    assert.equal(read(join(root,'source.json')).commit,codes[tag])
    const file=bytes(join(root,'index.mjs'))
    table.set(name===control?'/controls.mjs':'/player.mjs', file)
    return [name,...files.map(file=>[file,sha(bytes(join(root,file)))])]
  })
  table.set('/input.mjs',readFileSync('input.mjs'))
  return {table,source:codes[tag],digest:'sha512:'+sha(JSON.stringify(hashes))}
}
const configs = [
  ['keyboard',1440,900],['touch',390,844],['touch',844,390]
]
const variants=[
  ['new','events'],['old','events'],['prior','events'],
  ['new','combined'],['new','forget'],['new','skip-blur']
]
const app = readFileSync('flight.html')
const root='https://local-fixture.invalid'
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM||'/usr/bin/chromium'})
assert.deepEqual(configs,agreement.config.inputs)
const report=[]
async function test(path,config,tag,mode) {
  const [input,width,height]=config
  const touch=input==='touch'
  const url=root+path+'?mode='+mode
  const context=await browser.newContext({viewport:{width,height},hasTouch:touch,isMobile:touch,
    deviceScaleFactor:1,serviceWorkers:'block'})
  const {table,digest,source}=sources(tag)
  if(tag==='new') assert.equal(digest,agreement.modules)
  const served=[],errors=[]
  let step='boot'
  try {
    const page=await context.newPage()
    const observedMs=Date.now()
    page.setDefaultTimeout(4400)
    page.on('pageerror',error=>errors.push(error.message))
    await context.route('**/*', async route=>{
      const link=new URL(route.request().url())
      if (link.href===url) return route.fulfill({contentType:'text/html',body:app})
      if(link.origin!==root || !table.has(link.pathname)) {
        errors.push('unexpected URL '+link.pathname)
        return route.abort()
      }
      served.push(link.pathname)
      return route.fulfill({contentType:'text/javascript',body:table.get(link.pathname)})
    })
    await page.goto(url)
    assert.deepEqual(errors,[])
    assert.deepEqual(served.sort(),[...table.keys()].sort())
    await page.locator('body[data-ready=yes]').waitFor()
    const focused = key=>page.locator('#'+key+':focus').count()
    const get=async()=>{
      const beam=await page.locator('#beam').isVisible()
      const firing=await page.locator('#fire').getAttribute('aria-pressed')
      assert.equal(firing,String(beam))
      const position=Number((await page.locator('#position').innerText()).split(' ').at(-1))
      const hull=await page.locator('#ship').boundingBox()
      const stage=await page.locator('#stage').boundingBox()
      const scale=Math.min((stage.width-2)/720,(stage.height-2)/320)
      const center=(hull.x+hull.width/2-stage.x-stage.width/2)/scale+360
      assert(Math.abs(center-position*40)<1,'ship at '+center+' for '+position)
      return [position,beam]
    }
    const tab=()=>page.keyboard.press('Tab')
    const tap=id=>page.locator('#'+id).tap()
    assert.equal(await page.locator('#route').innerText(),path.slice(1).toUpperCase())
    const bounds=await page.locator('main').boundingBox()
    assert(bounds.width<=width && bounds.x>=0)
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width)
    for(const id of ['fire','move','pause']){
      const b=await page.locator('#'+id).boundingBox()
      assert(b.x>=0 && b.x+b.width<=width && b.height>=44 && b.y+b.height<=height,id+' outside viewport')
    }
    const before=await get()
    step='fire'
    if (touch) await tap('fire')
    else {
      await tab()
      assert.equal(await focused('fire'),1)
      await page.keyboard.down('Space')
    }
    const down=await get()
    const moves=[]
    for(const n of [1,2]){
      step='move '+n
      if (touch) await tap('move')
      else await page.keyboard.press('ArrowRight')
      await page.locator('body[data-frames="'+n+'"]').waitFor()
      moves.push(await get())
    }
    assert.equal(await page.locator('body').getAttribute('data-left'),'0')
    const trace=JSON.parse(await page.locator('body').getAttribute('data-trace'))
    const photo = tag==='new'&&path==='/play'&&['events','combined'].includes(mode)
    if (photo) await page.screenshot({path:join(out,mode+'-'+width+'-held.png')})
    step='leave flight controls'
    if (touch) await tap('pause')
    else {
      await tab()
      assert.equal(await focused('move'),1)
      assert.deepEqual(await get(),moves.at(-1))
      await tab()
    }
    assert.equal(await focused('pause'),1)
    assert.equal(await page.locator('body').getAttribute('data-left'),'1')
    const lost=await get()
    if(photo && mode==='events') await page.screenshot({path:join(out,mode+'-'+width+'-blur.png')})
    if (!touch) await page.keyboard.up('Space')
    assert.deepEqual(errors,[])
    const once = JSON.stringify(trace.map(p=>p.map(a=>a[0])))==='[[5,5],[6,6]]' &&
      moves[0][0]===5 && moves[1][0]===6 && lost[0]===6
    const sustained = down[1]&&moves.every(m=>m[1])&&trace.flat().every(reading=>reading[1])
    const released = !lost[1]
    const passed = once && sustained && released
    assert.deepEqual(before,[4,false])
    assert.deepEqual(down,[4,true])
    assert.equal(once,tag!=='old' && mode!=='forget')
    assert.equal(sustained,mode!=='combined')
    assert.equal(released,tag!=='old' && mode!=='skip-blur')
    return {path,input,width,height,observedMs,tag,mode,source,digest,before,down,moves,trace,lost,once,sustained,released,passed}
  } catch(error) {
    console.error({path,input,width,tag,mode,step,errors})
    throw error
  } finally { await context.close() }
}

try {
  for(const config of configs) for(const path of agreement.config.paths) {
    for (const [tag,mode] of variants) report.push(await test(path,config,tag,mode))
    console.log('Completed',config[1],path)
  }
  assert.equal(report.length,36)
  console.log('Browser',browser.version(),'readings',report.length)
  save(join(out,'observations.json'),report)
} finally {await browser.close()}
