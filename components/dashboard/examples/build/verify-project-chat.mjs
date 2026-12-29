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
const private_ = /studio|North|South|Robin|Kim|words|[0-9a-f]{8}-/i
const browser = await chromium.launch({
  executablePath:process.env.CHROME || '/usr/bin/chromium',
  args:['--disable-dev-shm-usage','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND'],
})

async function run(width, theme, exercise, { offered = ['North','South'], mixed = false, behind = false } = {}) {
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
      await h.one()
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
    // Change the project as a person would, after closing the ticket. Or let another part of the page ask while it is open.
    async leave(name) {
      if (!behind) {
        await h.close()
        return h.choose(name)
      }
      await expect(dialog).toHaveCount(1)
      await h.wiped(() => $('.bp-choice').filter({ hasText:name }).evaluate(button => button.click()))
      await expect($('.bp-name')).toHaveText('Radar · ' + name)
      await h.one()
      // The switch itself removed the open ticket and its composer.
      await h.none()
    },
    // An open input loses its words as well as its place, also for a script that still holds it.
    async wiped(act) {
      const fields = await page.locator('textarea').elementHandles()
      await act()
      for (const field of fields) assert.deepEqual(await field.evaluate(({ value,isConnected }) => [value,isConnected]),['',false])
    },
    // The switch ended the old opening and left nothing of it behind.
    async one() {
      await expect($('.aiur-build')).toHaveCount(1)
      assert.equal(await $('.bp-view > *').count(),1)
      assert.equal(await page.evaluate(() => window.sample.counts.opened - window.sample.counts.ended),1)
    },
    async none() {
      assert.deepEqual([await page.locator('dialog').count(),await page.locator('textarea').count()],[0,0])
    },
    // Each call that reached the wire, by owner. Key 1 is the first version of a draft that this owner saw.
    calls:step => page.evaluate(step => window.sample.calls.filter(call => call.step === step),step),
    async sent(...expected) {
      assert.deepEqual((await h.calls('send')).map(({ owner,key,status }) => [owner,key,status]),expected)
    },
    async asked(...expected) {
      assert.deepEqual((await h.calls('lookup')).map(({ owner,key,status }) => [owner,key,status]),expected)
    },
    // Release a call only after it reached its gate.
    waits:(step, project) => expect.poll(() => sample('waiting',step,project)).toBe(1),
    async free(step, project) {
      assert.equal(await sample('waiting',step,project),1,'A ' + step + ' waits')
      await sample('free',step,project)
      await h.settled(step)
    },
    // Every call, or every call of one step, has its answer. The page also had a turn and two frames to show it.
    async settled(step) {
      const of = { receipt:'send' }[step] ?? step
      await page.waitForFunction(of => window.sample.calls.every(call => call.done || of && call.step !== of),of)
      await page.evaluate(() => new Promise(done => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(done)))))
    },
    // Whatever a script can still read from the page, without the page's own source, styles and policy.
    left:() => page.evaluate(() => {
      const copy = document.documentElement.cloneNode(true), { calls,counts,kept } = window.sample
      copy.querySelectorAll('script,style,meta').forEach(part => part.remove())
      return copy.outerHTML + [...document.querySelectorAll('textarea')].map(field => field.value) + JSON.stringify([calls,counts,kept()])
    }),
    shot:name => shots && page.screenshot({ path:resolve(shots,[name,width,theme].join('-') + '.png') }),
  }
  try {
    await page.goto(url)
    await page.evaluate(() => document.fonts.ready)
    await exercise(h,behind)
    // The counters never held an identity, a draft key or a word.
    assert.doesNotMatch(await page.evaluate(() => JSON.stringify([window.sample.calls,window.sample.counts,window.sample.kept()])),private_)
    assert.deepEqual(errors,[])
    assert.deepEqual(await page.evaluate(() => [location.href,history.length,history.state,document.title,document.cookie]),
      [url,2,null,'Aiur · Project chat · Offline check',''])
    assert.deepEqual((await page.context().storageState()).origins,[])
    if (!mixed) console.log(width,theme,exercise.name,...behind ? ['with the ticket open'] : [],'passed')
  } catch (error) {
    throw Error([width,theme,exercise.name,errors[0],error.stack].join(' · ').slice(0,1500))
  } finally { await page.close() }
}

// An ordinary reply in each project reaches only its own conversation.
async function separate({ choose,open,leave,close,hit,shows,input,send,log,sent,asked,settled,shot }) {
  await choose('North')
  await open('North')
  await shows('North','')
  await input.fill('For the north')
  await hit(send)
  // The new transcript redraws the panel, so "Sent" can be gone at once.
  await expect(log).toContainText('For the north')
  await expect(input).toHaveValue('')
  await sent([1,1,'accepted'])
  await input.fill('Unsent north')
  await leave('South')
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
  await sent([1,1,'accepted'],[2,1,'accepted'])
  await asked()
}

// The list is empty, then unavailable, then has one project. Its board must really be there, not only be asked for.
async function late({ page,$,sample,open,shows,sent }) {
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
  await sent()
}

// North's ticket is still loading when the project changes. Its answer comes before and then after South's ticket opened.
async function read({ choose,open,leave,close,none,dialog,sample,waits,free,shows,input,log,sent }) {
  await choose('North')
  await sample('hold','read',0)
  await open('North')
  await expect(dialog).toContainText('Loading…')
  await waits('read',0)
  await leave('South')
  await free('read',0)
  await none()
  await choose('North')
  await sample('hold','read',0)
  await open('North')
  await waits('read',0)
  await leave('South')
  await open('South')
  await shows('South','')
  await input.fill('South words')
  const before = await log.innerHTML()
  await free('read',0)
  await shows('South','South words')
  assert.equal(await log.innerHTML(),before)
  await sent()
}

// North's send is stopped before its owner has it. Nothing was published, so one explicit retry may send it once.
async function unsent({ choose,open,leave,close,hit,sample,waits,free,shows,input,send,said,log,sent,asked,settled }) {
  await choose('North')
  await open('North')
  await input.fill('North words')
  await sample('hold','send',0)
  await hit(send)
  await expect(send).toHaveText('Sending…')
  await waits('send',0)
  await leave('South')
  await open('South')
  await shows('South','','North words')
  await input.fill('South words')
  await free('send',0)
  await shows('South','South words','North words')
  await expect(send).toHaveText('Send')
  await expect(said).toHaveText('')
  await sent([1,1,'denied'])
  await close()
  await choose('North')
  await open('North')
  await shows('North','North words','South words')
  await expect(send).toHaveText('Check & retry')
  await expect(log).not.toContainText('North words')
  await settled()
  // Opening the ticket again asks and sends nothing.
  await sent([1,1,'denied'])
  await asked()
  await hit(send)
  await expect(log).toContainText('North words')
  // The question uses the original key. After the refusal, the words go out once as a new version.
  await asked([1,1,'refused'])
  await sent([1,1,'denied'],[1,2,'accepted'])
  await expect(input).toHaveValue('')
  await close()
  await choose('South')
  await open('South')
  await shows('South','South words','North words')
}

// North's reply was published, but its receipt is lost in the switch. The retry finds it and sends nothing again.
async function receipt({ choose,open,leave,close,hit,sample,waits,free,shows,input,send,log,sent,asked,settled,shot }) {
  const reply = log.getByRole('article').filter({ hasText:'North words' })
  await choose('North')
  await open('North')
  await input.fill('North words')
  await sample('hold','receipt',0)
  await hit(send)
  await waits('receipt',0)
  await sent([1,1,'accepted'])
  await leave('South')
  await open('South')
  await shows('South','','North words')
  await input.fill('South words')
  await free('receipt',0)
  await shows('South','South words','North words')
  await close()
  await choose('North')
  await open('North')
  await shows('North','North words','South words')
  await expect(reply).toHaveCount(1)
  await expect(send).toHaveText('Check & retry')
  await shot('receipt')
  await settled()
  await asked()
  await hit(send)
  await expect(input).toHaveValue('')
  await settled()
  await asked([1,1,'accepted'])
  await sent([1,1,'accepted'])
  await expect(reply).toHaveCount(1)
}

// The grant of North ends while its ticket loads or its composer waits. Its words and draft keys go with it.
async function revoke({ $,choose,open,close,wiped,none,hit,dialog,sample,waits,free,shows,input,send,sent,left,shot },behind) {
  await choose('South')
  await open('South')
  await input.fill('South words')
  await close()
  await choose('North')
  await open('North')
  await input.fill('Pending north')
  await sample('hold','send',0)
  await hit(send)
  await waits('send',0)
  if (!behind) {
    await close()
    await sample('hold','read',0)
    await open('North')
    await expect(dialog).toContainText('Loading…')
    await waits('read',0)
  }
  // South keeps one draft. North keeps one draft and the key of its send.
  assert.deepEqual(await sample('kept'),[1,2])
  await wiped(() => sample('keep',['South']))
  await none()
  await expect($('.bp-note')).toHaveText('Access to that project ended. Choose another.')
  assert.deepEqual(await sample('kept'),[1,0])
  // Look before the first release too. A label could go away with a late answer.
  for (const step of [undefined,...behind ? [] : ['read'],'send']) {
    if (step) await free(step,0)
    await none()
    assert.doesNotMatch(await left(),/north|Robin|[0-9a-f]{8}-/i,'Nothing of North after ' + (step ?? 'the revocation'))
  }
  await shot('revoked')
  // The late answers saved nothing for the ended grant. South keeps its own words.
  assert.deepEqual(await sample('kept'),[1,0])
  await sent([2,1,'denied'])
  await choose('South')
  await open('South')
  await shows('South','South words','Pending north')
  await close()
  // The project comes back with a new grant and without the old words.
  await sample('keep',['North','South'])
  await choose('North')
  await open('North')
  await shows('North','','Pending north','South words')
  await sent([2,1,'denied'])
}

// A new name keeps the grant and its words. A new grant does not, and no later change brings an ended one back.
async function rotate({ choose,open,close,one,sample,shows,input,settled }) {
  await choose('North')
  await sample('rotate','North')
  await one()
  await open('North')
  await input.fill('Stale words')
  await close()
  await sample('names',[['Radar','Northern'],['Radar','South']])
  await one()
  // The first owner ended with the first grant. The second still has the draft, and the name made no third one.
  assert.deepEqual(await sample('kept'),[0,1],'A name is not a grant')
  await open('North')
  await shows('North','Stale words')
  await close()
  await sample('names',[['Radar','North'],['Radar','South']])
  for (const step of [['rotate','North'],['keep',['South']],['keep',['North','South']],['rotate','North']]) {
    await sample(...step)
    await settled()
    assert((await sample('kept')).every(size => size === 0),'Every ended grant is empty')
  }
  await choose('North')
  await open('North')
  await shows('North','','Stale words')
}

// The session ends while a reply waits in an open composer. Nothing stays, also after the late answer.
async function end({ page,choose,open,leave,wiped,none,hit,sample,waits,free,shows,input,send,sent,left }) {
  await choose('North')
  await open('North')
  await input.fill('North words')
  await leave('South')
  await open('South')
  await shows('South','','North words')
  await input.fill('South words')
  await sample('hold','receipt',1)
  await hit(send)
  await waits('receipt',1)
  await wiped(() => sample('end'))
  for (const answered of [false,true]) {
    if (answered) await free('receipt',1)
    await none()
    await expect(page.locator('#host')).toBeEmpty()
    assert.doesNotMatch(await left(),private_)
    assert.deepEqual(await sample('kept'),[0,0])
    await sent([2,1,'accepted'])
  }
}

// The session ends while a ticket loads and its saved words wait. The late answer must not bring anything back.
async function endRead({ page,choose,open,close,none,dialog,sample,waits,free,input,send,sent,left }) {
  await choose('North')
  await open('North')
  await input.fill('North words')
  await close()
  assert.deepEqual(await sample('kept'),[1])
  await sample('hold','read',0)
  await open('North')
  await expect(dialog).toContainText('Loading…')
  await waits('read',0)
  await sample('end')
  for (const answered of [false,true]) {
    if (answered) await free('read',0)
    await none()
    await expect(page.locator('#host')).toBeEmpty()
    assert.doesNotMatch(await left(),private_)
    assert.deepEqual(await sample('kept'),[0])
    await sent()
  }
  assert.deepEqual((await page.evaluate(() => window.sample.calls)).map(({ step,owner,done }) => [step,owner,done]),[['read',1,true],['read',1,true]])
}

// The Build host answers after its opening lost its place. That opening must not create an owner for drafts and sends.
async function stale({ page,$,sample,choose,open,shows,none,left }) {
  const pick = name => $('.bp-choice').filter({ hasText:name }).evaluate(button => button.click())
  const release = async () => {
    await page.evaluate(() => window.release())
    await page.evaluate(() => new Promise(done => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(done)))))
  }
  const late = () => page.evaluate(() => window.sample.counts.late)
  // The page hears that the grant ended, so it aborts the opening.
  await sample('delay')
  await pick('North')
  await sample('keep',['South'])
  await release()
  assert.deepEqual([await late(),await sample('kept')],[1,[]],'A revoked opening has no owner')
  assert.doesNotMatch(await left(),/north|Robin/i)
  // The grant ended, but nobody told the page. Only the host knows it before the answer.
  await sample('keep',['North','South'])
  await sample('delay')
  await pick('North')
  await sample('keep',['South'],false)
  await release()
  assert.deepEqual([await late(),await sample('kept')],[1,[]],'An opening without a grant has no owner')
  await expect($('.aiur-build')).toHaveCount(0)
  // The person chose another project. Only that one gets an owner.
  await sample('keep',['North','South'])
  await sample('delay')
  await pick('North')
  await pick('South')
  await release()
  await expect($('.aiur-build')).toHaveCount(1)
  assert.deepEqual([await late(),await sample('kept')],[2,[0]],'Only South has an owner')
  await open('South')
  await shows('South','')
  await page.keyboard.press('Escape')
  await none()
  // The grant of North changed, but nobody told the page. The page then opens it once more, with the new grant.
  // South keeps the draft of the ticket that was open.
  await sample('delay')
  await pick('North')
  await sample('rotate','North',false)
  await release()
  await expect($('.bp-name')).toHaveText('Radar · North')
  await expect($('.aiur-build')).toHaveCount(1)
  assert.deepEqual([await late(),await sample('kept')],[2,[1,0]],'Only the new grant has an owner')
  // The session ends before the answer.
  await sample('delay')
  await pick('South')
  await sample('end')
  await release()
  await expect(page.locator('#host')).toBeEmpty()
  assert.deepEqual([await late(),await sample('kept')],[3,[0,0]],'An ended session has no new owner')
}

try {
  for (const width of [320,390,1440]) for (const color of ['dark','light']) {
    for (const exercise of [separate,read,unsent,receipt,revoke,end]) for (const behind of [false,true]) {
      await run(width,color,exercise,{ behind })
    }
    for (const exercise of [endRead,stale,rotate]) await run(width,color,exercise)
    await run(width,color,late,{ offered:[] })
  }
  // This host finds a conversation by its ticket number. South then shows the one of North.
  await assert.rejects(run(390,'dark',separate,{ mixed:true }),/AssertionError.*: The conversation of South\n/)
  console.log('A host that mixes up the projects is caught')
} finally { await browser.close() }
