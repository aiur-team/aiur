// Switch between two installed projects while a ticket or reply is on its way. The page is offline and its wire is simulated.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve, sep } from 'node:path'
import { projectFrame } from './projects.mts'

const [consumer,toolsRoot,shots] = process.argv.slice(2)
assert(consumer && toolsRoot,'Pass the isolated consumer and tools directories')
const root = resolve(consumer), modules = resolve(root,'node_modules'), allowed = resolve(modules,'@aiur') + sep
const packages = createRequire(resolve(root,'package.json')), tools = createRequire(resolve(toolsRoot,'package.json'))
const { chromium,expect } = tools('@playwright/test')
const local = ['project-chat','project-host','operator-ticket']

// The example files come from the checkout, and everything that they import comes from the installed packages.
function source(name) {
  const text = readFileSync(resolve(import.meta.dirname,name + '.ts'),'utf8')
  // operatorTicket mounts the panel and the composer over the simulated wire.
  return (name === 'operator-ticket' ? text.replace(/'\.\.\/\.\.\/src\/build-ticket(-chat)?\.ts'/g,"'./project-chat.ts'") : text)
    .replace(/'\.\.\/\.\.\/src\/([\w-]+)\.ts'/g,"'@aiur/dashboard/$1'")
}
const built = await tools('esbuild').build({
  stdin:{ contents:"import './project-chat.ts'",resolveDir:root }, absWorkingDir:root, nodePaths:[modules],
  plugins:[{ name:'example',setup(build) {
    build.onResolve({ filter:/^\.\/[\w-]+\.ts$/ },({ path,importer }) =>
      local.includes(path.slice(2,-3)) && !importer.startsWith(modules) ? { path:path.slice(2,-3),namespace:'example' } : undefined)
    build.onLoad({ filter:/./,namespace:'example' },({ path }) => ({ contents:source(path),resolveDir:root,loader:'ts' }))
  } }],
  format:'iife', target:'es2024', bundle:true, minify:true, write:false, metafile:true, legalComments:'inline',
})
const inputs = Object.keys(built.metafile.inputs).filter(file => file !== '<stdin>' && !file.startsWith('example:')).map(file => resolve(root,file))
assert(inputs.every(file => file.startsWith(allowed)),'Every other module comes from an installed package')
const owners = ['dashboard/dist/build-projects.js','dashboard/dist/build.js','dashboard/dist/build-ticket.js','dashboard/dist/build-ticket-chat.js',
  'ticket-details/dist/controller.js','ticket-details/dist/view.js','conversation-widget/dist/bind.js']
for (const name of owners) assert(inputs.includes(allowed + name),'Missing ' + name)
const code = built.outputFiles[0].text
assert(!/<\/script|XMLHttpRequest|WebSocket|\bfetch\(|(?:local|session)Storage|document\.cookie/i.test(code))

const planning = packages(resolve(allowed,'build-activity-board/dist/planning.js'))
const workers = { North:'Robin',South:'Kim' }
const frames = await Promise.all(['North','South'].map(async name => {
  const frame = await projectFrame(planning,'studio/' + name.toLowerCase(),name)
  return { ...frame,worker:workers[name],progress:42,details:frame.details.map(detail => ({ ...detail,description:name + ' sample' })) }
}))
assert.deepEqual(frames.map(({ assigned }) => [assigned.ticket,assigned.generation,assigned.attempt]),
  Array(2).fill([frames[0].assigned.ticket,frames[0].assigned.generation,frames[0].assigned.attempt]),'Only the project differs')
const css = ['build-fonts','build','build-list','build-timeline','build-ticket','build-projects']
  .map(name => readFileSync(packages.resolve('@aiur/dashboard/' + name + '.css'),'utf8')).join('\n')
const policy = "default-src 'none'; script-src 'sha256-" + createHash('sha256').update(code).digest('base64') +
  "'; style-src 'unsafe-inline'; font-src data:; img-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'"
const page_ = (offered, mixed) => `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<title>Aiur · Project chat · Offline check</title>
<style>body{margin:0}${css}</style>
</head><body>
<div id="host"></div>
<script id="chat" type="application/json">${JSON.stringify({ frames,offered,mixed }).replaceAll('<','\\u003c')}</script>
<script>${code}</script>
</body></html>`

const url = 'https://build.invalid/build'
const browser = await chromium.launch({
  executablePath:process.env.CHROME || '/usr/bin/chromium',
  args:['--disable-dev-shm-usage','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND'],
})

async function run(width, theme, exercise, { offered = ['North','South'], mixed = false } = {}) {
  const mobile = width < 700, body = page_(offered,mixed)
  const page = await browser.newPage({ viewport:{ width,height:mobile ? 844 : 900 },isMobile:mobile,hasTouch:mobile,
    colorScheme:theme,offline:true,serviceWorkers:'block',reducedMotion:'reduce' })
  page.setDefaultTimeout(3000)
  const errors = []
  await page.context().route('**/*',request => {
    if (request.request().url() === url && request.request().isNavigationRequest()) return request.fulfill({ body,contentType:'text/html' })
    errors.push('request')
    return request.abort()
  })
  page.on('pageerror',error => errors.push(error.message))
  page.on('console',message => { if (message.type() === 'error') errors.push(message.text()) })
  const $ = css => page.locator('#host ' + css), dialog = page.locator('dialog[open]')
  const hit = target => mobile ? target.tap() : target.click()
  const sample = (name,...input) => page.evaluate(([name,input]) => window.sample[name](...input),[name,input])
  const input = page.getByRole('textbox',{ name:'Reply to agent' }), send = dialog.locator('.cv-send')
  const said = page.locator('dialog .cv-feedback'), log = page.getByRole('region',{ name:'Agent transcript' })
  const h = {
    page,$,dialog,hit,sample,input,send,said,log,
    async choose(name) {
      if (!await $('.bp-menu').isVisible()) await hit($('.bp-switch'))
      await hit($('.bp-choice').filter({ hasText:name }))
      await expect($('.bp-name')).toHaveText('Radar · ' + name)
      await expect($('.aiur-build')).toHaveCount(1)
      // The switch ended the old opening and left nothing of it behind.
      assert.equal(await $('.bp-view > *').count(),1)
      assert.equal(await page.evaluate(() => window.sample.counts.opened - window.sample.counts.ended),1)
    },
    // Ticket 5 exists in both projects.
    open:name => hit($('.bd-card[role=button]').filter({ hasText:name + ' 5' }).first()),
    close:() => hit(page.getByRole('button',{ name:'Close ticket' })),
    async shows(name, words, ...others) {
      const other = name === 'North' ? 'South' : 'North'
      await expect(dialog).toHaveCount(1)
      await expect(input).toHaveValue(words)
      const text = await dialog.textContent()
      assert(text.includes(name + ' 5'),'The ticket of ' + name)
      assert(text.includes(workers[name]),'The conversation of ' + name)
      for (const part of [other + ' ','studio/' + other.toLowerCase(),workers[other],...others]) assert(!text.includes(part),'Nothing from ' + other)
    },
    // Each send and lookup that reached the wire, with the answer of the project's own owner.
    calls:step => page.evaluate(step => window.sample.calls.filter(call => call.step === step),step),
    async sent(...expected) {
      assert.deepEqual((await h.calls('send')).map(({ project,status }) => [project.slice(7),status]),expected)
    },
    settled:() => page.evaluate(() => new Promise(done => setTimeout(done,50))),
    shot:name => shots && page.screenshot({ path:resolve(shots,[name,width,theme].join('-') + '.png') }),
  }
  try {
    await page.goto(url)
    await page.evaluate(() => document.fonts.ready)
    await exercise(h)
    assert.deepEqual(errors,[])
    assert.deepEqual(await page.evaluate(() => [location.href,history.length,history.state,document.title,document.cookie]),
      [url,2,null,'Aiur · Project chat · Offline check',''])
    assert.deepEqual((await page.context().storageState()).origins,[])
    if (!mixed) console.log(width,theme,exercise.name,'passed')
  } catch (error) {
    throw Error([width,theme,exercise.name,errors[0],error.stack].join(' · ').slice(0,1500))
  } finally { await page.close() }
}

// An ordinary reply in each project reaches only its own conversation.
async function separate({ choose,open,close,hit,shows,input,send,log,sent,calls,settled,shot }) {
  await choose('North')
  await open('North')
  await shows('North','')
  await input.fill('For the north')
  await hit(send)
  // The new transcript redraws the panel, so "Sent" can be gone at once.
  await expect(log).toContainText('For the north')
  await expect(input).toHaveValue('')
  await sent(['north','accepted'])
  await input.fill('Unsent north')
  await close()
  await choose('South')
  await open('South')
  await shows('South','','For the north','Unsent north')
  await input.fill('For the south')
  await hit(send)
  await expect(log).toContainText('For the south')
  await shot('separate')
  await close()
  await choose('North')
  await open('North')
  // Opening a ticket again restores the words and sends nothing.
  await shows('North','Unsent north','For the south')
  await expect(log).toContainText('For the north')
  await settled()
  await sent(['north','accepted'],['south','accepted'])
  assert.deepEqual(await calls('lookup'),[])
}

// The list is empty, then unavailable, then has one project. Its board must really be there, not only be asked for.
async function late({ page,$,sample,open,shows }) {
  await expect($('.bp-note')).toHaveText('No projects are available.')
  await sample('keep',null)
  await expect($('.bp-note')).toHaveText('Projects unavailable.')
  await expect($('.aiur-build')).toHaveCount(0)
  await sample('keep',['South'])
  await expect($('.aiur-build')).toHaveCount(1)
  await expect($('.bp-name')).toHaveText('Radar · South')
  await expect($('.bd-title').filter({ hasText:'South 5' }).first()).toBeVisible()
  assert.equal(await page.evaluate(() => window.sample.counts.opened),1)
  await open('South')
  await shows('South','')
}

// North's ticket is still loading when the project changes behind its dialog. Its answer comes after South's ticket opened.
async function read({ page,$,choose,open,dialog,sample,shows,input,log,sent,settled }) {
  await choose('North')
  await sample('hold','read','studio/north')
  await open('North')
  await expect(dialog).toContainText('Loading…')
  // An open dialog blocks the switch for a pointer. Another part of the page can still ask for it.
  await $('.bp-choice').filter({ hasText:'South' }).evaluate(button => button.click())
  await expect($('.bp-name')).toHaveText('Radar · South')
  await expect(page.locator('dialog')).toHaveCount(0)
  await sample('free','read','studio/north')
  await settled()
  await expect(page.locator('dialog')).toHaveCount(0)
  await choose('North')
  await sample('hold','read','studio/north')
  await open('North')
  await expect(dialog).toContainText('Loading…')
  await $('.bp-choice').filter({ hasText:'South' }).evaluate(button => button.click())
  await open('South')
  await shows('South','')
  await input.fill('South words')
  const before = await log.innerHTML()
  await sample('free','read','studio/north')
  await settled()
  await shows('South','South words')
  assert.equal(await log.innerHTML(),before)
  await sent()
}

// North's send is stopped before its owner has it. Nothing was published, so one explicit retry may send it once.
async function unsent({ choose,open,close,hit,sample,shows,input,send,said,log,sent,calls,settled }) {
  await choose('North')
  await open('North')
  await input.fill('North words')
  await sample('hold','send','studio/north')
  await hit(send)
  await expect(send).toHaveText('Sending…')
  await close()
  await choose('South')
  await open('South')
  await shows('South','','North words')
  await input.fill('South words')
  await sample('free','send','studio/north')
  await settled()
  await shows('South','South words','North words')
  await expect(send).toHaveText('Send')
  await expect(said).toHaveText('')
  await sent(['north','denied'])
  await close()
  await choose('North')
  await open('North')
  await shows('North','North words','South words')
  await expect(send).toHaveText('Check & retry')
  await expect(log).not.toContainText('North words')
  await settled()
  await sent(['north','denied'])
  assert.deepEqual(await calls('lookup'),[],'Opening the ticket again asks and sends nothing')
  await hit(send)
  await expect(log).toContainText('North words')
  await sent(['north','denied'],['north','accepted'])
  const [first,second] = await calls('send'), lookups = await calls('lookup')
  assert.deepEqual(lookups,[{ step:'lookup',project:'studio/north',key:first.key,status:'refused' }])
  assert.notEqual(second.key,first.key,'A retry after a refusal is a new version')
  await expect(input).toHaveValue('')
  await close()
  await choose('South')
  await open('South')
  await shows('South','South words','North words')
}

// North's reply was published, but its receipt is lost in the switch. The retry finds it and sends nothing again.
async function receipt({ choose,open,close,hit,sample,shows,input,send,log,sent,calls,settled,shot }) {
  await choose('North')
  await open('North')
  await input.fill('North words')
  await sample('hold','receipt','studio/north')
  await hit(send)
  await expect.poll(async () => (await calls('send'))[0]?.status).toBe('accepted')
  await close()
  await choose('South')
  await open('South')
  await shows('South','','North words')
  await input.fill('South words')
  await sample('free','receipt','studio/north')
  await settled()
  await shows('South','South words','North words')
  await close()
  await choose('North')
  await open('North')
  await shows('North','North words','South words')
  await expect(log.getByRole('article').filter({ hasText:'North words' })).toHaveCount(1)
  await expect(send).toHaveText('Check & retry')
  await shot('receipt')
  await settled()
  assert.deepEqual(await calls('lookup'),[])
  await hit(send)
  await expect(input).toHaveValue('')
  const [first] = await calls('send')
  assert.deepEqual(await calls('lookup'),[{ step:'lookup',project:'studio/north',key:first.key,status:'accepted' }])
  await sent(['north','accepted'])
  await expect(log.getByRole('article').filter({ hasText:'North words' })).toHaveCount(1)
}

// The grant of North ends during a read, and later the whole session. Its words and draft keys go with it.
async function access({ page,$,choose,open,close,hit,dialog,sample,shows,input,send,sent,settled,shot }) {
  const gone = async (...words) => {
    // Everything in the document except the page's own script, which names both samples.
    const text = await page.evaluate(() => {
      const copy = document.documentElement.cloneNode(true)
      copy.querySelector('script').remove()
      return copy.outerHTML + [...document.querySelectorAll('textarea')].map(field => field.value).join()
    })
    for (const word of words) assert(!text.includes(word),'Nothing of ' + word)
  }
  await choose('South')
  await open('South')
  await input.fill('South words')
  await close()
  await choose('North')
  await open('North')
  await input.fill('Pending north')
  await sample('hold','send','studio/north')
  await hit(send)
  await expect(send).toHaveText('Sending…')
  await close()
  await sample('hold','read','studio/north')
  await open('North')
  await expect(dialog).toContainText('Loading…')
  assert.deepEqual(await sample('drafts'),[['studio/south',1],['studio/north',1]])
  await sample('keep',['South'])
  await expect($('.bp-note')).toHaveText('Access to that project ended. Choose another.')
  await expect(page.locator('dialog')).toHaveCount(0)
  await sample('free','read','studio/north')
  await sample('free','send','studio/north')
  await settled()
  await expect(page.locator('dialog')).toHaveCount(0)
  await gone('North 5','Pending north','Robin','studio/north')
  await shot('revoked')
  // The late answer saves nothing for the ended grant. South keeps its own words.
  assert.deepEqual(await sample('drafts'),[['studio/south',1],['studio/north',0]])
  await sent(['north','denied'])
  await choose('South')
  await open('South')
  await shows('South','South words','Pending north')
  await close()
  // A new grant for the same project is another conversation owner. It starts without the old words.
  await sample('keep',['North','South'])
  await sample('rotate','North')
  await choose('North')
  await open('North')
  await shows('North','','Pending north','South words')
  await input.fill('New north')
  await close()
  // The grant changes while the project is open. It opens again by itself, without the words of the old grant.
  await sample('rotate','North')
  await expect($('.aiur-build')).toHaveCount(1)
  await open('North')
  await shows('North','','New north')
  await close()
  await sample('hold','read','studio/south')
  await choose('South')
  await open('South')
  await expect(dialog).toContainText('Loading…')
  await sample('end')
  await expect(page.locator('#host')).toBeEmpty()
  await sample('free','read','studio/south')
  await settled()
  await expect(page.locator('#host')).toBeEmpty()
  await expect(page.locator('dialog')).toHaveCount(0)
  await gone('North','South','Pending','Robin','Kim','studio/')
  assert((await sample('drafts')).every(([,size]) => size === 0))
  await sent(['north','denied'])
}

try {
  for (const width of [320,390,1440]) for (const color of ['dark','light']) {
    for (const exercise of [separate,read,unsent,receipt,access]) await run(width,color,exercise)
    await run(width,color,late,{ offered:[] })
  }
  // This host finds a conversation by its ticket number. South then shows the one of North.
  await assert.rejects(run(390,'dark',separate,{ mixed:true }),/AssertionError.*: The conversation of South\n/)
  console.log('A host that mixes up the projects is caught')
} finally { await browser.close() }
