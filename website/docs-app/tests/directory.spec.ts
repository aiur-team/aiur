import { test, expect } from '@playwright/test'
import { resolve } from 'node:path'
import { catalog } from '../scripts/usage'

const { directory } = catalog(resolve('../..'))

test('one directory expands the chosen component and keeps its neighbors in reading order', async ({page}) => {
  await page.goto('./')
  const sidebar = page.locator('.group-nav')
  await expect(page.locator('h1')).toHaveText('All components')
  await expect(sidebar.getByRole('heading')).toHaveText('Components')
  const all = sidebar.getByRole('link', {name:'All', exact:true})
  await expect(all.locator('svg')).toHaveCount(1)
  await expect(all).toHaveAttribute('aria-current','page')
  const directory = page.locator('#browse')
  await expect(directory.locator('.atlas-card')).toHaveCount(48)
  const before = await directory.locator('.group-name').evaluateAll(items => items.map(el => el.id))
  await directory.evaluate(el => el.setAttribute('data-retained','yes'))
  await sidebar.getByRole('button', {name:'Orchestrate'}).click()
  await sidebar.getByRole('link', {name:'Runner',exact:true}).click()
  await expect(page.locator('#brief-title')).toHaveText('Runner')
  await expect(directory.locator('.atlas-card:visible')).toHaveCount(47)
  await expect(directory.locator('.catalog-family')).toHaveCount(6)
  const following = page.locator('#component-detail ~ .atlas-card:visible').first()
  const title = await following.locator('h3').getAttribute('id')
  await following.click()
  await expect(page.locator('#brief-title')).not.toHaveText('Runner')
  await expect(page.locator('.user-guide')).toHaveCount(1)
  await expect(page.locator('#component-detail')).toBeInViewport()
  await expect(sidebar.locator('a[aria-current]')).toHaveAttribute('href', '/docs/?group='+title!.slice(6)+'#component-detail')
  await page.goBack()
  await expect(page.locator('#brief-title')).toHaveText('Runner')
  await all.click()
  await expect(page.locator('.user-guide')).toHaveCount(0)
  await expect(directory).toHaveAttribute('data-retained','yes')
  expect(await directory.locator('.group-name').evaluateAll(items => items.map(el => el.id))).toEqual(before)
})

test('V0 overview, V1 status, skills and the directory share navigation and typography', async ({page}) => {
  await page.goto('./')
  const nav = page.locator('.VPSidebar')
  await expect(nav.locator('.VPSidebarItem.level-0 > .item .text')).toHaveText(['Aiur V0','Aiur V1'])
  await expect(nav.locator('.VPSidebarItem.level-1 > .item .text')).toHaveText(['Overview','Overview','Getting started','Build Order','Verified','All skills'])
  const heading = () => page.locator('h1').evaluate(el => {
    const s = getComputedStyle(el)
    return [s.fontFamily, s.fontSize, s.fontWeight, s.lineHeight, s.letterSpacing]
  })
  const style = await heading()
  for (const [label, title, path] of [
    ['Overview','Aiur V0','legacy'],['Overview','How Aiur works','overview'],
    ['Getting started','Getting started','quick-start'],['Build Order','Build Order','build-order'],
    ['Verified','Verified','verified'],['All skills','All skills','skills']
  ]) {
    const link=nav.locator('a[href="/docs/v1/'+path+'"]')
    await expect(link).toHaveAccessibleName(label)
    await link.click()
    await expect(page.locator('h1')).toHaveText(title)
    expect(await heading()).toEqual(style)
    if (path === 'legacy') await expect(page.locator('main a[href="/docs/v0/"]')).toBeVisible()
    if (label === 'Getting started') {
      await expect(page.locator('main')).toContainText('Coming soon')
      await expect(page.locator('main')).toContainText('one component at a time')
      await expect(page.locator('main blockquote')).toHaveCount(0)
    }
  }
  await nav.getByRole('button',{name:'Measure',exact:true}).click()
  await nav.getByRole('link',{name:'Donate',exact:true}).click()
  await expect(page.locator('#brief-title')).toHaveText('Donate')
  await expect(page.locator('.catalog-family')).toHaveCount(6)
  await expect(page.locator('.user-guide')).toBeInViewport()
})

test('direct references keep the directory and old V0 bookmarks still work', async ({ page }) => {
  await page.goto('components/group-runner')
  await expect(page.locator('.brief-single')).toBeInViewport()
  await expect(page.locator('.catalog-family')).toHaveCount(6)
  await page.getByRole('button',{name:'Close component details'}).click()
  await expect(page.locator('.atlas-card:visible')).toHaveCount(48)
  const area = directory.areas[0]
  await page.goto('components/?category='+encodeURIComponent(area))
  await expect(page.locator('.atlas-card')).toHaveCount(directory.rows.filter(r => r.area === area).length)
  await page.goto('./#the-label-lifecycle')
  await expect(page).toHaveURL(/\/docs\/v0\/#the-label-lifecycle$/)
  await expect(page.locator('#the-label-lifecycle')).toBeInViewport()
  await page.locator('.VPNavBarMenu').getByText('V1 docs', { exact:true }).click()
  await expect(page.locator('#overview')).toHaveText('All components')
})

test('component search accepts input only when ready', async ({page}) => {
  let resume!: () => void
  const boot = new Promise<void>(resolve => { resume = resolve })
  await page.route('**/assets/app.*.js', async route => { await boot; await route.continue() })
  const search = page.getByRole('searchbox',{name:'Search components'})
  await page.goto('components/',{waitUntil:'commit'})
  try {
    await expect(search).toBeVisible()
    await expect.soft(search).toBeDisabled({timeout:1000})
  } finally { resume() }
  await expect(search).toBeEnabled()
  await search.fill('Model Registry')
  await expect(page.locator('.atlas-card')).toHaveCount(1)
})

test('component search keeps typed text when leaving a direct reference', async ({page}) => {
  const search = page.getByRole('searchbox',{name:'Search components'})
  await page.goto('components/group-runner')
  await expect(page.locator('.brief-single')).toBeInViewport()
  await search.click()
  await page.keyboard.type('Host Capacity',{delay:65})
  await expect(search).toHaveValue('Host Capacity')
  await expect(search).toBeFocused()
  await expect(page.locator('.atlas-card h3')).toHaveText('Host Capacity')
  await expect(page.locator('h1')).toHaveText('All components')
  await expect(page.locator('.group-nav a[aria-current]')).toHaveText('All')
  await search.press('Enter')
  await expect(page.locator('#brief-title')).toHaveText('Host Capacity')
  await expect(page.locator('.catalog-family')).toHaveCount(6)
  await page.getByRole('button',{name:'Close component details'}).click()
  await expect(search).toHaveValue('Host Capacity')
  await expect(search).toBeFocused()
})

test('Donate keeps the live setup prompt and copies exactly the visible text', async ({page,request}) => {
  for (const path of ['donate','donate/']) {
    const response = await request.get(path)
    expect(response.ok()).toBe(true)
    const html = await response.text()
    expect(html).toContain('components/donate/SKILL.md')
    expect(html).toContain('node components/donate/donate.mjs preview')
  }
  await page.addInitScript(() => Object.defineProperty(navigator,'clipboard',{value:{
    writeText(text:string){ document.documentElement.dataset.copied = text }
  }}))
  await page.goto('donate')
  const install = page.locator('.aiur-command')
  await expect(page.locator('h1')).toHaveText('Donate')
  await expect(page).toHaveTitle('Donate | Aiur Docs')
  await expect(install).toBeVisible()
  await expect(page.locator('[data-diagram=donate]')).toBeVisible()
  await expect(install.getByRole('tablist')).toHaveCount(0)
  const prompt = install.locator('.aiur-command__text')
  const copy = install.locator('.aiur-command__copy')
  await expect(copy).toBeEnabled()
  await copy.click()
  await expect(page.locator('html')).toHaveAttribute('data-copied',(await prompt.textContent())!)
  await expect(install.getByRole('status')).toHaveText('Copied')
  await expect(prompt).toContainText('components/donate/SKILL.md')
  await expect(copy).toBeEnabled()
  await expect(install).not.toContainText('Coming soon')
  await expect(page.locator('.group-nav [aria-current]')).toHaveText('Donate')
  await page.getByRole('button',{name:'Close component details'}).click()
  await expect(page.locator('.atlas-card')).toHaveCount(48)
  await expect(page).toHaveTitle('All components | Aiur Docs')
  await page.locator('#browse').getByRole('link',{name:/^Donate Determinism/}).click()
  await expect(page).toHaveTitle('Donate | Aiur Docs')
  await expect(install.getByRole('button',{name:'Copy prompt'})).toBeEnabled()
  await expect(page.locator('.catalog-family')).toHaveCount(6)
})

test('architecture sits beside the brief or above references, with a motion-free reading mode', async ({page}) => {
  await page.emulateMedia({reducedMotion:'reduce'})
  for (const [path, slug] of [
    ['./?group=runner#component-detail','runner'], ['components/fleet-view','fleet'],
    ['./?group=release#component-detail','release'], ['./?group=github#component-detail','github'],
    ['./?group=gateway#component-detail','gateway']
  ]) {
    await page.goto(path)
    const map = page.locator('[data-diagram='+slug+']')
    await expect(map).toBeVisible()
    await expect(page.locator('.guide-intro .aiur-command, .user-guide .installation')).toHaveCount(0)
    await expect(map.locator('.pulse').first()).toHaveCSS('animation-name','none')
    for (const width of [320,768,1440]) {
      await page.setViewportSize({width,height:800})
      const layout = await map.evaluate(el=>{
        const guide=el.closest('article')!
        const box=(sel:string)=>guide.querySelector(sel)!.getBoundingClientRect()
        const map=el.getBoundingClientRect(), intro=box('.intro-copy')
        return {
          first:map.bottom<=box('.reference-grid').top+1,
          summaryBesideFeatures:box('.guide-features').left>=box('.guide-summary').right-1,
          side:map.left>=intro.right-1, below:map.top>=intro.bottom-1,
          clipped:[...el.querySelectorAll('.map-point, .map-rank, .point-copy')].some(n=>n.scrollWidth>n.clientWidth+2)
        }
      })
      expect(layout).toEqual({first:true,side:width===1440,below:width!==1440,summaryBesideFeatures:width===768,clipped:false})
    }
    if (slug==='release') {
      const tops = await page.locator('.reference-grid :is(#proposed-skill .topic-title,#configuration-and-data .topic-title,.build-links dt)')
        .evaluateAll(heads=>heads.map(h=>h.getBoundingClientRect().y))
      expect(tops).toHaveLength(4)
      expect(Math.max(...tops)-Math.min(...tops)).toBeLessThan(3)
    }
    if (slug==='gateway') {
      await expect(map.locator('[data-point=host-capacity]')).toContainText('Two tools share one slot')
      await expect(map.locator('[data-point=cloud]')).toContainText('Free slots unknown')
      await expect(map.locator('[data-point=job]')).toContainText('Keep the request ID')
      await expect(map.locator('[data-point=status]')).toContainText('Check the original job')
      await expect(map.locator('figcaption a')).toHaveAttribute('href','/docs/v1/overview#launch')
    }
    if (slug==='github') {
      await expect(map.locator('[data-point=shared]')).toContainText('Shared cache')
      await expect(map.locator('[data-point=current]')).toContainText(/Live check.*Claim, review or merge/)
      await expect(map.locator('figcaption a')).toHaveAttribute('href','/docs/v1/overview#launch')
    }
  }
})

test('opening and closing a card moves its neighbors and respects reduced motion', async ({page}) => {
  await page.emulateMedia({reducedMotion:'no-preference'})
  await page.goto('./')
  await expect(page.getByRole('searchbox',{name:'Search components'})).toBeEnabled()
  await page.evaluate(() => {
    const animate = Element.prototype.animate
    Element.prototype.animate = function(...args) {
      if (this.hasAttribute('data-guide-key')) this.setAttribute('data-moved','yes')
      return animate.apply(this,args)
    }
  })
  const target = page.locator('a.atlas-card[href*="group=runner"]')
  await target.click()
  await expect(page.locator('.expanded-guide[data-moved]')).toBeInViewport()
  await expect(page.locator('a.atlas-card[data-moved]').first()).toBeAttached()
  await page.getByRole('button',{name:'Close component details'}).click()
  await expect(target).toHaveAttribute('data-moved','yes')
  await expect(target).toBeFocused()
  await page.emulateMedia({reducedMotion:'reduce'})
  await target.click()
  await expect(page.locator('.expanded-guide')).toBeInViewport()
  await expect(page.locator('.expanded-guide')).not.toHaveAttribute('data-moved','yes')
  await page.goBack()
  await expect(target).toBeFocused()
  await expect(target).toBeInViewport()
})

test('a quick reversal leaves one settled card and returns keyboard focus', async ({page}) => {
  await page.setViewportSize({width:360,height:740})
  await page.emulateMedia({reducedMotion:'no-preference'})
  await page.goto('./')
  await expect(page.getByRole('searchbox',{name:'Search components'})).toBeEnabled()
  const target = page.locator('a.atlas-card[href*="group=runner"]')
  // Reverse from the first frame, independent of how fast the test host is.
  await target.focus()
  const active = await target.evaluate(async (link) => {
    link.click()
    await new Promise(requestAnimationFrame)
    const card = document.querySelector<HTMLElement>('.expanded-guide[data-guide-moving]')
    card?.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))
    return !!card
  })
  expect(active).toBe(true)
  await expect(target).toBeFocused()
  await page.keyboard.press('Enter')
  const guide = page.locator('.expanded-guide')
  await expect(guide).toHaveCount(1)
  await expect(guide).toBeFocused()
  await expect(guide.locator('#brief-title')).toHaveText('Runner')
  await expect(page.locator('[data-guide-moving]')).toHaveCount(0)
  await expect(guide).toHaveCSS('transform','none')
  await page.keyboard.press('Escape')
  await expect(target).toBeFocused()
  await expect(page.locator('[data-guide-moving]')).toHaveCount(0)
  await expect(target).toBeInViewport()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('opening, switching and returning cards keep a legible title in view from the first frame', async ({page}) => {
  await page.emulateMedia({reducedMotion:'no-preference'})
  await page.goto('./')
  await expect(page.locator('#browse input')).toBeEnabled()
  const frames = await page.evaluate(async () => {
    await document.fonts.ready
    // Inspect the same frame even when a slow test host misses a paint.
    const directory = document.querySelector<HTMLElement>('#browse')!
    // Only card transitions have an end frame. The Aiur badge cycles continuously.
    const animations = () => directory.getAnimations({subtree:true})
      .filter(animation => !(animation instanceof CSSAnimation && animation.animationName === 'aiurOrbit'))
    async function firstFrame(trigger: string, title: string) {
      for (const animation of animations()) animation.finish()
      document.querySelector<HTMLElement>(trigger)!.click()
      await new Promise(requestAnimationFrame)
      for (const animation of animations()) {
        animation.pause()
        animation.currentTime = 0
      }
      const heading = directory.querySelector<HTMLElement>(title)!
      let opacity = 1
      for (let el: HTMLElement|null = heading; el; el = el.parentElement) opacity *= Number(getComputedStyle(el).opacity)
      const rect = heading.getBoundingClientRect()
      return {opacity, scale:rect.height / heading.offsetHeight, visible:rect.top >= 0 && rect.bottom <= innerHeight,
        overflow:document.documentElement.scrollWidth > innerWidth}
    }
    const runner = '[data-guide-key="runner"]'
    directory.querySelector(runner)!.scrollIntoView({block:'center',behavior:'instant'})
    const open = await firstFrame(runner, '#brief-title')
    const close = await firstFrame('.expanded-guide .close', '#group-runner')
    await firstFrame(runner, '#brief-title')
    const swap = await firstFrame('.group-nav a[href*="group=voice"]', '#brief-title')
    return {open,close,swap}
  })
  for (const [action, frame] of Object.entries(frames)) {
    expect.soft(frame.opacity,action).toBeGreaterThan(.35)
    expect.soft(frame.scale,action).toBeGreaterThan(.85)
    expect.soft(frame.scale,action).toBeLessThan(1.15)
    expect.soft(frame.visible,action).toBe(true)
    expect.soft(frame.overflow,action).toBe(false)
  }
})

test('tool loads keep the previous content until the new guide is mounted', async ({page}) => {
  await page.goto('./?group=gateway#component-detail')
  await expect(page.locator('#brief-title')).toHaveText('Gateway')
  const directory = page.locator('#browse')
  await directory.evaluate(el => {
    new MutationObserver(() => {
      if (!el.querySelector('.expanded-guide #brief-title')) el.setAttribute('data-blank','yes')
    }).observe(el,{childList:true,subtree:true})
  })
  const capacity = directory.locator('#tool-host-capacity').getByRole('link',{name:'Host Capacity guide'})
  await expect(capacity).toBeVisible()
  await capacity.click()
  await expect(page.locator('#brief-title')).toHaveText('Host Capacity')
  expect(await directory.getAttribute('data-blank')).toBeNull()
  await expect(page.locator('.expanded-guide')).toBeFocused()
})

test('old area bookmarks have one destination and follow the visible categories', async ({ page }) => {
  const areas = directory.areas
  const oldAreas = page.locator('.catalog-family > [id^="category-"]')
  const numbers = () => oldAreas.evaluateAll(anchors => anchors.map(a => a.id).sort())
  const id = (area: string) => 'category-' + (areas.indexOf(area) + 1)
  await page.goto('./')
  expect(await numbers()).toEqual(areas.map(id).sort())

  // A former area may now belong to more than one product category.
  const shared = areas.find(area => new Set(directory.rows.filter(r => r.area === area).map(r => r.family)).size > 1)!
  const target = page.locator('#' + id(shared))
  const first = await target.locator('..').getAttribute('data-family')
  const other = directory.rows.find(r => r.area === shared && r.family !== first)!.family
  await page.goto('./?category=' + other + '#' + id(shared))
  await expect(page.locator('.catalog-family')).toHaveCount(1)
  await expect(target.locator('..')).toHaveAttribute('data-family', other)
  await expect(page.locator('#family-' + other)).toBeInViewport()

  await page.goto('components/group-runner')
  await expect(page.locator('.brief-single')).toBeVisible()
  expect(await numbers()).toEqual(areas.map(id).sort())
})
