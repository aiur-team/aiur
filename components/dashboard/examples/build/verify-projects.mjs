// Open the installed project list and Build in Chromium. The page is offline and its grants are simulated.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { projectPage } from './projects.mts'

const [consumer,toolsRoot,shots] = process.argv.slice(2)
assert(consumer && toolsRoot,'Pass the isolated consumer and tools directories')
const { chromium,expect } = createRequire(resolve(toolsRoot,'package.json'))('@playwright/test')
const html = await projectPage(consumer,toolsRoot), url = 'https://build.invalid/build'
const browser = await chromium.launch({
  executablePath:process.env.CHROME || '/usr/bin/chromium',
  args:['--disable-dev-shm-usage','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND'],
})

async function run(width, theme, exercise) {
  const mobile = width < 700
  const page = await browser.newPage({ viewport:{ width,height:mobile ? 844 : 900 },isMobile:mobile,hasTouch:mobile,
    colorScheme:theme,offline:true,serviceWorkers:'block',reducedMotion:'reduce' })
  page.setDefaultTimeout(3000)
  const errors = []
  await page.context().route('**/*',request => {
    if (request.request().url() === url && request.request().isNavigationRequest()) return request.fulfill({ body:html,contentType:'text/html' })
    errors.push('request')
    return request.abort()
  })
  page.on('pageerror',error => errors.push(error.message))
  page.on('console',message => { if (message.type() === 'error') errors.push(message.text()) })
  const $ = css => page.locator('#host ' + css)
  const hit = target => mobile ? target.tap() : target.click()
  const pick = name => hit($('.bp-choice').filter({ hasText:name }))
  const sample = (name,...input) => page.evaluate(([name,input]) => window.sample[name](...input),[name,input])
  // The bar and every title come from one project only.
  async function shows(name, other) {
    await expect($('.bp-name')).toHaveText('Radar · ' + name)
    await expect($('.aiur-build')).toHaveCount(1)
    await expect($('.bd-title').filter({ hasText:name + ' 5' }).first()).toBeVisible()
    const text = await $('.aiur-build').innerHTML()
    assert(!text.includes(other + ' '),'Only ' + name)
    assert(!(await page.locator('#host').innerText()).includes('studio/'),'No identities on the page')
  }
  async function empty() {
    await expect($('.aiur-build')).toHaveCount(0)
    assert(!/(North|South) \d/.test(await page.locator('body').innerHTML()),'No ticket remains')
  }
  // Visible controls stay inside the page, are large enough and are not covered.
  async function fits() {
    const problems = await page.evaluate(() => {
      const all = [...document.querySelectorAll('.bp-bar, .bp-name, .bp-switch, .bp-choice')].filter(el => el.checkVisibility())
      return [document.documentElement.scrollWidth > innerWidth && 'page is too wide',...all.map(el => {
        const box = el.getBoundingClientRect(), control = el.tagName === 'BUTTON'
        if (box.left < 0 || box.right > innerWidth || el.scrollWidth > el.clientWidth) return el.className + ' is cut'
        if (!control) return
        if (box.height < 44) return el.className + ' is small'
        const top = document.elementFromPoint(box.left + box.width / 2,box.top + box.height / 2)
        if (!el.contains(top)) return el.className + ' is covered'
      })].filter(Boolean)
    })
    assert.deepEqual(problems,[])
  }
  const shot = name => shots && page.screenshot({ path:resolve(shots,[name,width,theme].join('-') + '.png') })
  try {
    await page.goto(url)
    await expect($('.bp-choice')).toHaveCount(2)
    await page.evaluate(() => document.fonts.ready)
    await exercise({ page,$,hit,pick,sample,shows,empty,fits,shot,mobile,theme })
    assert.deepEqual(errors,[])
    // No project, grant or ticket in the address, history, title or browser storage.
    assert.deepEqual(await page.evaluate(() => [location.href,history.length,history.state,document.title,document.cookie]),
      [url,2,null,'Aiur · Projects · Offline demo',''])
    assert.deepEqual((await page.context().storageState()).origins,[])
    console.log(width,theme,exercise.name,'passed')
  } catch (error) {
    throw Error([width,theme,exercise.name,errors[0],error.stack].join(' · ').slice(0,1200))
  } finally { await page.close() }
}

async function choose({ page,$,pick,shows,empty,fits,shot,theme }) {
  await expect($('.bp-note')).toHaveText('Choose a project to open Build.')
  await empty()
  await fits()
  await shot('list')
  await pick('North')
  await shows('North','South')
  await expect($('.bp-name')).toBeFocused()
  await fits()
  await expect($('.aiur-build')).toHaveAttribute('data-theme',theme)
  await shot('open')
  // Build shares the window with the bar. Neither the page nor its sidebar may slide under the edge.
  assert.deepEqual(await page.evaluate(() => {
    const build = document.querySelector('.aiur-build')
    return [document.documentElement.scrollHeight - innerHeight,build.scrollHeight - build.clientHeight]
  }),[0,0])
}

async function keyboard({ page,$,shows,fits,shot }) {
  await page.keyboard.press('Tab')
  await expect($('.bp-choice').first()).toBeFocused()
  await page.keyboard.press('Enter')
  await shows('North','South')
  await page.keyboard.press('Tab')
  await expect($('.bp-switch')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect($('.bp-menu ul')).toBeVisible()
  await fits()
  await shot('menu')
  await page.keyboard.press('Escape')
  await expect($('.bp-menu ul')).toBeHidden()
  await expect($('.bp-switch')).toBeFocused()
  await page.keyboard.press('Space')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Space')
  await shows('South','North')
}

// The project bar makes Build shorter than the window. Focus on the tall grip must still not scroll it.
async function rail({ page,$,shows,mobile }) {
  const grip = $('.ax-drag'), build = $('.aiur-build')
  if (!mobile) await page.setViewportSize({ width:961,height:900 })
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await shows('North','South')
  if (mobile) return expect(grip).toBeHidden()
  for (const [width,height] of [[961,900],[1440,420],[1440,900]]) {
    await page.setViewportSize({ width,height })
    await $('.bp-switch').focus()
    await build.evaluate(el => { el.scrollTop = 0 })
    for (let i = 0; i < 12 && !await grip.evaluate(el => el === document.activeElement); i++) await page.keyboard.press('Tab')
    for (const key of [undefined,'Enter','End','Tab']) {
      if (key) await page.keyboard.press(key)
      await expect(key === 'Tab' ? $('.snav').first() : grip).toBeFocused()
      const [top,covered] = await build.evaluate(el => {
        const first = el.querySelector('.bd-toolbar button:enabled'), box = first.getBoundingClientRect()
        return [el.scrollTop,!first.contains(document.elementFromPoint(box.left + box.width / 2,box.top + box.height / 2))]
      })
      assert.deepEqual([top,covered],[0,false],[width,height,key ?? 'focus'].join(' '))
    }
  }
}

async function turnover({ page,$,hit,pick,sample,shows,empty }) {
  await pick('North')
  await shows('North','South')
  // A new choice starts in the normal view.
  await hit($('[role=tab][aria-label=List]'))
  await expect($('.bd-list')).toBeVisible()
  await hit($('.bp-switch'))
  await pick('South')
  await shows('South','North')
  await expect($('.bd-list')).toHaveCount(0)
  // North asks and stays unanswered. South and a second North follow.
  await hit($('.bp-switch'))
  await sample('delay')
  await pick('North')
  await empty()
  await expect($('.bp-note')).toHaveText('Opening…')
  await hit($('.bp-switch'))
  await pick('South')
  await hit($('.bp-switch'))
  await pick('North')
  await page.evaluate(() => window.release())
  await shows('North','South')
  assert.deepEqual(await page.evaluate(() => window.sample.counts),{ opened:5,ended:4,late:2,details:0 })
}

async function details({ page,$,hit,pick,sample,shows }) {
  await pick('North')
  await shows('North','South')
  await sample('delay')
  await hit($('.bd-card[role=button]').filter({ hasText:'North 5' }).first())
  await expect.poll(() => page.evaluate(() => window.sample.counts.details)).toBe(1)
  // The ticket and its unanswered read end with the grant. Ticket 5 of South never shows the answer.
  await sample('keep',['South'])
  await expect($('.bp-note')).toHaveText('Access to that project ended. Choose another.')
  await pick('South')
  await page.evaluate(() => window.release())
  await shows('South','North')
  assert.equal(await page.getByRole('dialog').count(),0)
}

async function access({ page,$,pick,sample,shows,empty,fits,shot }) {
  await pick('North')
  await sample('rotate','North')
  await shows('North','South')
  assert.equal(await page.evaluate(() => window.sample.counts.opened),2)
  await sample('keep',['South'])
  await empty()
  await expect($('.bp-choice')).toHaveText(['Radar · South'])
  await expect($('.bp-name')).toHaveText('Projects')
  await fits()
  await shot('ended')
  await sample('keep',null)
  await expect($('.bp-note')).toHaveText('Projects unavailable.')
  await expect($('.bp-choice')).toHaveCount(0)
  assert(!(await page.locator('#host').innerText()).includes('Radar'))
  await sample('keep',['North','South'])
  await empty()
  // Access ends while North is still opening and nobody has told the page.
  await sample('delay')
  await pick('North')
  await sample('keep',['South'],false)
  await page.evaluate(() => window.release())
  await expect($('.bp-note')).toHaveText('Access to that project ended. Choose another.')
  await empty()
  await pick('South')
  await shows('South','North')
  await sample('dispose')
  await sample('dispose')
  await expect(page.locator('#host')).toBeEmpty()
}

async function names({ $,pick,sample,fits,shot }) {
  await sample('names',[['Radar'],['radar']])
  await expect($('.bp-choice:enabled')).toHaveCount(0)
  await fits()
  await shot('same-name')
  const long = 'A project with a name that needs more than one line on a small screen'
  await sample('names',[[long],['Averylongprojectnamewithoutanyspacesthatcannotbreakanywhere']])
  await fits()
  await pick(long)
  await expect($('.bp-name')).toHaveText(long)
  await $('.bp-switch').click()
  await fits()
  await shot('long')
}

async function theme({ page,$,hit,pick,shows,theme }) {
  await pick('North')
  const other = theme === 'dark' ? 'light' : 'dark', color = () => $('.bp-bar').evaluate(el => getComputedStyle(el).color)
  const before = await color()
  await hit($('.ax-cog'))
  await hit(page.getByRole('button',{ name:'Use ' + other + ' theme' }))
  assert.notEqual(await color(),before,'The bar follows Build')
  await hit($('.bp-switch'))
  await pick('South')
  await shows('South','North')
  await expect($('.aiur-build')).toHaveAttribute('data-theme',other)
}

try {
  for (const width of [320,390,1440]) for (const color of ['dark','light']) {
    for (const exercise of [choose,keyboard,rail,turnover,details,access,names,theme]) await run(width,color,exercise)
  }
} finally { await browser.close() }
