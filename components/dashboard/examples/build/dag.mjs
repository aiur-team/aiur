// Exercise the installed DAG with the whole V1 plan. Offline, with simulated ticket states and grants.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'

// Supply preinstalled, reviewed package and tool directories. An optional third path receives screenshots.
const [consumer, toolsRoot, shots] = process.argv.slice(2)
assert(consumer && toolsRoot, 'Pass the isolated consumer and tools directories')
const tools = createRequire(resolve(toolsRoot, 'package.json')), packages = createRequire(resolve(consumer, 'package.json'))
const { chromium } = tools('@playwright/test')
const plan = join(import.meta.dirname, '../../../../docs/research/2026-12-15-aiur-v1-component-review/implementation')
const json = file => JSON.parse(readFileSync(join(plan, file), 'utf8'))
const source = new Map(json('graph.json').tickets.map(ticket => [ticket.id, ticket]))

// The graph and order are real. Every state below is a fixture.
function stateOf(n, wave, i) {
  if (n === 9064 || i % 97 === 0) return 'blocked'
  if (wave < 4) return i % 41 === 0 ? 'closed' : 'done'
  return ['waiting', 'done', 'paused', 'deferred', 'done'][i % 5]
}
const rows = json('launch/order.json').flatMap(stage => stage.tickets).map((id, i) => {
  const ticket = source.get(id), [name, ...title] = ticket.title.split(' — ')
  const state = stateOf(ticket.tracker, ticket.phase, i)
  return { n:ticket.tracker, name, title:title.join(' — '), area:ticket.lane, wave:ticket.phase, rank:i + 1, state, alsoPaused:false,
    need:ticket.depends_on.map(key => source.get(key).tracker),
    ...(state === 'done' || state === 'closed' ? { closedAt:'2026-12-26T00:45:33Z' } : {}) }
})

const host = `
import { mountBuild } from '@aiur/dashboard/build'
import { buildDag } from '@aiur/dashboard/build-dag'
import { buildLinks } from '@aiur/dashboard/build-links'
import { buildList } from '@aiur/dashboard/build-list'
import { buildOrder } from '@aiur/dashboard/build-order'
import { buildTimeline } from '@aiur/dashboard/build-timeline'
import { buildExecutor } from '@aiur/dashboard/build-executor'
import { publicPlan } from 'example:plan'
window.start = (rows, theme, options = {}) => {
  // One ticket for each state that the public plan does not have.
  const is = options.states
  if (is) window.prepare = ({ current, activity, tracker, queue }) => {
    const { executor, repository, grant, revision, members } = current
    for (const row of [...activity.data.tickets, ...tracker.data]) if ((row.ref ?? row.id) === is.active) row.lifecycle = 'Active'
    for (const row of tracker.data) {
      if (row.ref === is.active) row.values.launch = 'confirmed'
      if (row.ref === is.unranked) row.values.ready = true
      if (row.ref === is.dropped) row.reason = 'not_planned'
    }
    const { generation } = members.find(row => row.id === is.stalled)
    activity.data.attempts = [{ executor, repository, grant, revision, generation, kind:'ticket', id:is.stalled, stalled:true, provider:'codex' }]
    const out = [is.open, is.unranked]
    queue.data = { head:{ ...queue.data.head, order:queue.data.head.order.filter(id => !out.includes(id)) }, bindings:queue.data.bindings.filter(row => !out.includes(row.id)) }
  }
  const life = new AbortController(), page = publicPlan(rows, Date.parse('2026-12-29T18:39:26Z'), 'sample')
  const opened = []
  let grant = page.stamp, change = value => value
  const views = { DAG:buildDag(), Timeline:buildTimeline(), List:buildList(), 'Build order':buildOrder({ read:() => page.order }) }
  if (options.without) delete views.DAG
  const executor = options.executor ? buildExecutor({ send:() => new Promise(() => {}), read:stamp => ({ stamp, expiresAtMs:stamp.expiresAtMs,
    observedAtMs:page.now(), thread:'one', attempt:'one', state:'idle', writable:true, gap:false, entries:[] }) }) : undefined
  const build = mountBuild(document.querySelector('#host'), {
    ...page, path:'/build', signal:life.signal, theme, views, history:buildLinks(window), view:options.view, executor,
    current:() => grant,
    read:filter => { const value = page.read(filter); return value && change(structuredClone(value)) },
    ticket:options.readOnly ? undefined : ({ root, key, close }) => {
      opened.push(key.ticket)
      const panel = document.createElement('dialog'), end = document.createElement('button')
      end.textContent = 'Close'
      end.id = 'close'
      end.onclick = close
      panel.append('#' + key.ticket, end)
      root.append(panel)
      panel.showModal()
      panel.addEventListener('cancel', event => { event.preventDefault(); close() })
    },
  })
  return { opened, refresh:build.refresh, dispose:build.dispose, revoke() { life.abort() }, lose() { grant = null; return build.refresh() }, withdraw() { grant = null }, regain() { grant = page.stamp; return build.refresh() },
    alter(how) {
      change = value => {
        const all = Object.values(value.result.sections).flat()
        // The public plan gives each open ticket a position. Show the projection without them.
        if (how === 'projected') return { ...value, result:structuredClone(window.projected) }
        if (how === 'replaced') all.find(row => row.id === '9064').identity.generation = 'new'
        if (typeof how === 'object') {
          const name = id => how[id] ?? id
          for (const row of all) { row.id = row.identity.id = name(row.id); row.deps = row.deps.map(name) }
        }
        if (how === 'outside') for (const row of all) row.dependency = 'outside'
        if (how === 'partial') { value.result.orderComplete = false; for (const row of all) row.wave = undefined }
        return value
      }
      return build.refresh()
    } }
}`
const locals = { '../../../build-activity-board/src/planning.ts':'@aiur/build-activity-board/planning',
  '../../../group-build-order/planner/analyzeOrder.ts':'@aiur/group-build-order/analyzeOrder' }
let example = readFileSync(join(import.meta.dirname, 'public-plan.ts'), 'utf8')
for (const [path, name] of Object.entries(locals)) example = example.replaceAll(path, name)
// Let a case change the input of the real projection, and keep its result.
const imported = 'import { projectPlanning }'
assert(example.includes(imported))
example = example.replace(imported, 'import { projectPlanning as project }') + `
const projectPlanning: typeof project = read => {
  Object(window).prepare?.(read)
  const result = project(read)
  Object(window).projected = structuredClone(result)
  return result
}`
const bundle = await tools('esbuild').build({
  stdin:{ contents:host, resolveDir:resolve(consumer), loader:'ts' }, absWorkingDir:resolve(consumer),
  bundle:true, format:'iife', target:'es2024', write:false, minify:true, metafile:true,
  plugins:[{ name:'plan', setup(build) {
    build.onResolve({ filter:/^example:plan$/ }, () => ({ path:'plan', namespace:'example' }))
    build.onLoad({ filter:/.*/, namespace:'example' }, () => ({ contents:example, resolveDir:resolve(consumer), loader:'ts' }))
  } }],
})
assert(Object.keys(bundle.metafile.inputs).every(file => /^node_modules\/@aiur\/|^<stdin>$|^example:plan$/.test(file)), 'Installed packages only')
const css = ['build-fonts','build','build-list','build-timeline','build-order','build-dag','build-executor'].map(name => '@aiur/dashboard/' + name + '.css')
  .concat('@aiur/group-build-order/review.css').map(name => readFileSync(packages.resolve(name), 'utf8')).join('\n')
const browser = await chromium.launch({ executablePath:process.env.CHROME || '/usr/bin/chromium',
  args:['--disable-dev-shm-usage','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND'] })

// Drawing ends when the page is unchanged for three frames in a row. A view that never settles fails here.
const settle = page => page.evaluate(async () => {
  let changes = 0
  const watch = new MutationObserver(() => { changes++ })
  watch.observe(document.querySelector('#host'), { childList:true, subtree:true })
  try {
    for (let frame = 0, still = 0; still < 3; frame++) {
      if (frame > 60) throw Error('The view does not settle')
      changes = 0
      await new Promise(done => requestAnimationFrame(() => setTimeout(done)))
      still = changes ? 0 : still + 1
    }
  } finally { watch.disconnect() }
})
const measure = page => page.evaluate(() => {
  const vp = document.querySelector('.bd-vp'), box = vp.getBoundingClientRect()
  const marks = [...vp.querySelectorAll('.dag-area > [data-id]')].map(el => el.getBoundingClientRect())
  let overlaps = 0
  marks.forEach((a, i) => marks.slice(i + 1).forEach(b => {
    if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > .5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > .5) overlaps++
  }))
  return { view:vp.dataset.view, marks:marks.length, links:vp.querySelectorAll('.dag-links path').length, waves:vp.querySelectorAll('.dag-wave').length,
    scroll:[vp.scrollWidth - vp.clientWidth, vp.scrollHeight - vp.clientHeight], top:Math.round(box.top), bottom:Math.round(box.bottom), screen:innerHeight,
    page:document.documentElement.scrollWidth - innerWidth, mark:marks[0] && [Math.round(marks[0].width), Math.round(marks[0].height)], overlaps,
    outside:marks.filter(r => r.left < box.left || r.right > box.right + .5).length }
})

async function run(name, { width = 1440, theme = 'dark', query = '', options = {}, plan = rows } = {}, exercise) {
  const phone = width < 700
  const page = await browser.newPage({ viewport:{ width, height:phone ? 844 : 900 }, isMobile:phone, hasTouch:phone, offline:true,
    serviceWorkers:'block', reducedMotion:'reduce' })
  page.setDefaultTimeout(4000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', line => { if (line.type() === 'error') errors.push(line.text()) })
  await page.route('**/*', route => route.request().isNavigationRequest() ? route.fulfill({ contentType:'text/html',
    body:'<!doctype html><meta name=viewport content="width=device-width,initial-scale=1"><link rel=icon href="data:,"><style>body{margin:0}</style><div id=host></div>' }) :
    (errors.push(route.request().url()), route.abort()))
  try {
    await page.goto('https://build.invalid/build' + query)
    await page.addStyleTag({ content:css })
    await page.addScriptTag({ content:bundle.outputFiles[0].text })
    await page.evaluate(([rows, theme, options]) => { window.build = window.start(rows, theme, options) }, [plan, theme, options])
    await page.evaluate(() => document.fonts.ready)
    await settle(page)
    await exercise({ page, phone, $:selector => page.locator(selector), press:selector => phone ? page.locator(selector).tap() : page.locator(selector).click(),
      shot:async label => { if (shots) await page.screenshot({ path:join(shots, `${label}-${width}-${theme}.png`) }) } })
    assert.deepEqual(errors, [])
    console.log('passed', width, theme, name)
  } catch (error) {
    if (shots) await page.screenshot({ path:join(shots, `failed-${width}-${theme}.png`) })
    throw Error(`${name} at ${width} ${theme}: ${error.stack.slice(0, 900)} ${errors.slice(0, 3)}`)
  } finally { await page.close() }
}
// The saved plan is the only source for this list. It never passes through the page.
const planned = [...source.values()].map(ticket => ({ id:String(ticket.tracker), lane:ticket.lane,
  needs:ticket.depends_on.map(key => String(source.get(key).tracker)) }))
// Count the longest chain of dependencies. The wave written in the plan is not used.
const depth = new Map()
const waveOf = id => {
  if (!depth.has(id)) depth.set(id, 1 + Math.max(0, ...planned.find(ticket => ticket.id === id).needs.map(waveOf)))
  return depth.get(id)
}
async function exact(page, keep = () => true) {
  const shown = planned.filter(keep), ids = new Set(shown.map(ticket => ticket.id))
  // A drawn line has no name. Read its two ends and find the marks it joins.
  const drawn = await page.evaluate(() => {
    const area = document.querySelector('.dag-area').getBoundingClientRect()
    const marks = [...document.querySelectorAll('.dag-area > [data-id]')].map(el => {
      const box = el.getBoundingClientRect()
      return { id:el.dataset.id, x:box.x + box.width / 2 - area.x, y:box.y + box.height / 2 - area.y }
    })
    const at = ({ x, y }) => marks.reduce((a, b) => Math.hypot(b.x - x, b.y - y) < Math.hypot(a.x - x, a.y - y) ? b : a).id
    const bands = [...document.querySelectorAll('.dag-wave')].map(el => {
      const box = el.getBoundingClientRect()
      return { name:el.querySelector('b').textContent, top:box.top - area.y, bottom:box.bottom - area.y }
    })
    return { waves:marks.map(mark => mark.id + ' in ' + bands.filter(band => mark.y > band.top && mark.y < band.bottom).map(band => band.name)),
      ids:marks.map(mark => mark.id), links:[...document.querySelectorAll('.dag-links path')].map(path =>
      at(path.getPointAtLength(0)) + ' > ' + at(path.getPointAtLength(path.getTotalLength()))) }
  })
  assert.deepEqual(drawn.ids.sort(), [...ids].sort(), 'Each planned ticket appears once')
  assert.deepEqual(drawn.links.sort(), shown.flatMap(ticket => ticket.needs.filter(need => ids.has(need)).map(need => need + ' > ' + ticket.id)).sort(),
    'Each planned dependency appears once, in its own direction')
  assert.deepEqual(drawn.waves.sort(), shown.map(ticket => ticket.id + ' in W' + waveOf(ticket.id)).sort(), 'Each ticket is inside its own wave')
}
// Look at the drawn text itself. A box of the right size can still cut its label.
async function readable(page, labels = planned.map(ticket => '#' + ticket.id)) {
  const seen = await page.evaluate(() => {
    const inside = (a, b) => a.left >= b.left - .5 && a.right <= b.right + .5 && a.top >= b.top - .5 && a.bottom <= b.bottom + .5
    const text = el => { const range = document.createRange(); range.selectNodeContents(el); return range.getBoundingClientRect() }
    const cut = [], labels = []
    for (const el of document.querySelectorAll('.l1 .dag-n')) {
      const box = el.getBoundingClientRect(), label = el.querySelector('span')
      labels.push(label.textContent)
      if (el.scrollWidth > el.clientWidth || label.scrollWidth > label.clientWidth || el.scrollHeight > el.clientHeight ||
          !inside(text(label), box) || !inside(el.querySelector('i').getBoundingClientRect(), box)) cut.push(label.textContent)
    }
    // A long title ends in an ellipsis. Everything must still fit the height.
    for (const el of document.querySelectorAll('.l2 .dag-area > .bd-card')) {
      const box = el.getBoundingClientRect(), parts = [...el.querySelectorAll('*')].map(part => part.getBoundingClientRect())
      if (parts.some(part => part.height && (part.top < box.top - .5 || part.bottom > box.bottom + .5))) cut.push('card ' + el.dataset.id)
    }
    const gutter = parseFloat(getComputedStyle(document.querySelector('.dag-map')).getPropertyValue('--gutter'))
    for (const el of document.querySelectorAll('.dag-wave')) {
      const band = el.getBoundingClientRect(), column = { left:band.left, right:band.left + gutter, top:band.top, bottom:band.bottom }
      if (![...el.children].every(part => inside(text(part), column))) cut.push('wave ' + el.innerText.replace(/\s+/g, ' '))
    }
    return { cut, labels }
  })
  assert.deepEqual(seen.cut.slice(0, 5), [], seen.cut.length + ' labels do not fit')
  if (seen.labels.length) assert.deepEqual(seen.labels.sort(), [...labels].sort())
}
const id = n => `.dag-area > [data-id="${n}"]`
const foot = page => page.locator('.dag-foot').innerText()
const opened = page => page.evaluate(() => window.build.opened)
const detail = by => `.bd-detail [data-focus="detail:${by}"]`

// The other views keep their size. They show why the plan needs one that fits.
const before = async ({ page, press }) => {
  for (const view of ['graph', 'build-order']) {
    await press(`[data-v=${view}]`)
    await settle(page)
    const { scroll } = await measure(page)
    assert(scroll[1] > 5000, 'The whole plan does not fit here')
    console.log('  below the visible part of', view, scroll[1], 'px')
  }
}

const whole = async ({ page, phone, press, shot, $ }) => {
  const seen = await measure(page)
  console.log('  map', JSON.stringify(seen))
  assert.deepEqual([seen.view, seen.marks, seen.links, seen.waves], ['DAG', 285, 383, 9])
  assert(seen.scroll[0] <= 0 && seen.scroll[1] <= 0 && seen.page <= 0, 'The whole plan is visible without scrolling the view')
  await exact(page)
  assert.equal(seen.overlaps, 0)
  assert.equal(seen.outside, 0)
  if (!phone) assert(seen.bottom <= seen.screen, 'The page does not need to scroll either')
  assert.match(await $('.dag-total').innerText(), /285 tickets \/ 383 dependencies/)
  // Without colour, every state still has its own mark.
  const shapes = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.dag-key > span')].map(el => {
    const s = getComputedStyle(el.querySelector('i'))
    const filled = s.backgroundColor !== 'rgba(0, 0, 0, 0)' ? 'filled' : s.backgroundImage !== 'none' ? 'dot' : 'hollow'
    return [el.className, [s.borderRadius, s.borderTopStyle, s.borderTopWidth, s.borderLeftWidth, s.transform, filled].join()]
  })))
  assert(Object.keys(shapes).length >= 5)
  assert.equal(new Set(Object.values(shapes)).size, Object.keys(shapes).length, JSON.stringify(shapes))
  await shot('map')
  await press(id(9064))
  assert.match(await foot(page), /#9064.*Blocked.*Wave 3.*Needs 2.*Unblocks/s)
  await shot('path')
  for (const [label, level] of [['ids', 1], ['cards', 2]]) {
    await press(detail(1))
    const next = await measure(page)
    console.log('  ' + label, JSON.stringify(next))
    assert.equal(await $('.dag-map.l' + level).count(), 1)
    await exact(page)
    await readable(page)
    assert.deepEqual([next.marks, next.links, next.overlaps, next.outside], [285, 383, 0, 0])
    assert(next.scroll[0] <= 0 && next.page <= 0, 'Nothing scrolls sideways')
    assert.match(await foot(page), /#9064/)
    const chosen = await $(id(9064)).boundingBox()
    assert(chosen.y > next.top && chosen.y + chosen.height < next.bottom, 'A new level keeps the selected ticket in view')
    await shot(label)
  }
}

const select = async ({ page, phone, $, press }) => {
  await press(id(9064))
  assert.deepEqual(await opened(page), [], 'The first press names the ticket')
  const lit = await $('.dag-area > .on').count()
  assert(lit > 3 && lit < 285)
  // A near miss still finds the closest ticket.
  await press(id(9343))
  const box = await $(id(9064)).boundingBox()
  const near = [box.x + box.width / 2, box.y + box.height + 5]
  await (phone ? page.touchscreen.tap(...near) : page.mouse.click(...near))
  assert.match(await foot(page), /#9064/)
  await press(id(9064))
  assert.deepEqual(await opened(page), ['9064'])
  await press('#close')
  assert.equal(await page.evaluate(() => document.activeElement.dataset.id), '9064')
  await press('.dag-open')
  assert.deepEqual(await opened(page), ['9064', '9064'])
  await press('#close')
  await press('[data-v=list]')
  await press('[data-v=dag]')
  assert.match(await foot(page), /#9064/, 'Another view keeps the selection')
  assert(await page.evaluate(() => window.build.refresh()))
  assert.match(await foot(page), /#9064/)
  await page.evaluate(() => window.build.alter('replaced'))
  assert.doesNotMatch(await foot(page), /#9064/, 'A reopened ticket is different work')
}

const keyboard = async ({ page, $, shot }) => {
  await $('.dag-find').focus()
  await page.keyboard.type('agent runner')
  assert.match(await $('.dag-matches').innerText(), /^\d+ matches$/)
  await page.keyboard.press('Enter')
  const first = await foot(page)
  assert.match(first, /Agent Runner/)
  await page.keyboard.press('Enter')
  assert.notEqual(await foot(page), first)
  // Compare the drawn rings without their colour.
  const rings = await page.evaluate(() => {
    const ring = selector => {
      const { outlineStyle, outlineWidth } = getComputedStyle(document.querySelector('.dag-area > ' + selector))
      return outlineStyle + ' ' + outlineWidth
    }
    const found = ring('.found:not(.picked)'), picked = ring('.found.picked')
    return { found, picked }
  })
  await page.keyboard.press('Tab')
  rings.focus = await $('.dag-area > .found.picked:focus-visible').evaluate(el => {
    const { outlineStyle, outlineWidth } = getComputedStyle(el)
    return outlineStyle + ' ' + outlineWidth
  })
  assert.equal(new Set(Object.values(rings)).size, 3, 'A match, the selected match and the focused match look different ' + JSON.stringify(rings))
  await shot('rings')
  await $('.dag-find').focus()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('#9064')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  const active = () => page.evaluate(() => document.activeElement.dataset.id)
  assert.equal(await active(), '9064', 'The map has one Tab stop, at the selection')
  await page.keyboard.press('ArrowRight')
  const beside = await active()
  assert.notEqual(beside, '9064')
  await page.keyboard.press('ArrowLeft')
  assert.equal(await active(), '9064')
  await page.keyboard.press('ArrowDown')
  assert.match(await foot(page), /Wave 4/)
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('End')
  assert.equal(await active(), '9343')
  await page.keyboard.press('Enter')
  assert.deepEqual(await opened(page), ['9343'])
  await page.keyboard.press('Escape')
  assert.equal(await active(), '9343')
  await page.keyboard.press('Home')
  assert.match(await foot(page), /Wave 1/)
}

const navigation = async ({ page, phone, $, press }) => {
  const at = []
  for (const view of ['graph', 'kanban', 'list', 'build-order', 'dag']) {
    await press(`[data-v=${view}]`)
    const box = await $('.bd-seg.vw').boundingBox()
    at.push([Math.round(box.x), Math.round(box.y)].join())
    assert.equal(new URL(page.url()).searchParams.get('view'), view)
  }
  assert.equal(new Set(at).size, 1, 'The view buttons stay in one place ' + at)
  assert.equal(await $('[data-v=build-order]').getAttribute('aria-label'), 'Stack')
  await page.goBack()
  await $('.bd-vp[data-view="Build order"]').waitFor()
  await press('[data-v=kanban]')
  assert.equal(await $('.bd-detail').count(), 1)
  await press(detail(-1))
  assert(await $('.kb .bd-card.line').count())
  await press(detail(1))
  assert(await $('.kb .bd-card.full').count())
}

const filtered = async ({ page, $, press }) => {
  await press('[data-g=lane]')
  await $('.bd-opt').filter({ hasText:'Execution' }).press('Enter')
  await page.keyboard.press('Escape')
  const part = await measure(page)
  assert(part.marks > 5 && part.marks < 285 && part.scroll[1] <= 0)
  await exact(page, ticket => ticket.lane === 'Execution')
  assert.match(await $('.dag-total').innerText(), /Filters hide some links/)
  assert.equal(await $('.dag-map.l0').count(), 0, 'A small selection starts with more detail')
  await press('.bd-fclear')
  assert.equal((await measure(page)).marks, 285)
  await page.evaluate(() => window.build.alter('partial'))
  assert.match(await $('.dag-total').innerText(), /not shown.*Waves are unknown/)
  assert.equal(await $('.dag-wave').count(), 1)
}

const lost = async ({ page, $, press }) => {
  await press(id(9064))
  await page.evaluate(() => { window.old = document.querySelector('[data-id="9064"]') })
  assert.equal(await page.evaluate(() => window.build.lose()), false)
  assert.equal(await $('.dag-map').count(), 0)
  assert.match(await $('.bd-root').innerText(), /Build unavailable/)
  assert.doesNotMatch(await $('#host').innerHTML(), /9064/)
  await page.evaluate(() => { window.old.click(); window.build.revoke(); window.old.click() })
  assert.deepEqual(await opened(page), [])
  assert.equal(await $('.aiur-build').count(), 0)
}

// The grant can end between paint and use, before any refresh.
const withdrawn = async ({ page, phone, $, press }) => {
  await press(id(9064))
  await page.evaluate(() => window.build.withdraw())
  // Build can remove the map before the browser reports the action as done.
  await (phone ? press(id(9343)) : $(id(9343)).hover()).catch(() => {})
  await $('.bd-root').getByText('Build unavailable').waitFor()
  assert.equal(await $('.dag-map, .dag-foot').count(), 0)
  assert.deepEqual(await opened(page), [])
}

// The pointer can also leave the map with old links still lit.
const left = async ({ page, $, press }) => {
  await press(id(9064))
  await $(id(9343)).hover()
  await $(id(9343) + '.on').waitFor()
  const box = await $('.dag-wave b').first().boundingBox()
  await page.evaluate(() => window.build.withdraw())
  await page.mouse.move(box.x + 2, box.y + 2)
  await $('.bd-root').getByText('Build unavailable').waitFor()
  assert.equal(await $('.dag-map').count(), 0)
}

const longId = async ({ page, press, shot }) => {
  await page.evaluate(() => window.build.alter({ 9064:'PLATFORM-RUNNER-9064' }))
  await press(detail(1))
  await settle(page)
  await readable(page, planned.map(ticket => ticket.id === '9064' ? 'PLATFORM-RUNNER-9064' : '#' + ticket.id))
  const seen = await measure(page)
  assert.deepEqual([seen.marks, seen.links, seen.overlaps, seen.outside], [285, 383, 0, 0])
  assert(seen.scroll[0] <= 0)
  await shot('long')
}

const large = async ({ page, $, press, shot }) => {
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%' })
  await page.evaluate(() => window.build.refresh())
  // A wrapped toolbar changes the space for the map.
  await settle(page)
  const seen = await measure(page)
  console.log('  200% text', JSON.stringify(seen))
  assert.deepEqual([seen.marks, seen.overlaps, seen.outside], [285, 0, 0])
  assert(seen.page <= 0 && seen.scroll[0] <= 0)
  assert(await $('.bd-toolbar').evaluate(el => el.scrollWidth <= el.clientWidth + 1))
  await readable(page)
  for (const level of [1, 2]) {
    await press(detail(1))
    await settle(page)
    const next = await measure(page)
    console.log('  200% ' + ['', 'ids', 'cards'][level], JSON.stringify(next))
    assert.deepEqual([next.marks, next.overlaps, next.outside], [285, 0, 0])
    assert(next.page <= 0 && next.scroll[0] <= 0)
    await readable(page)
    await shot('large-' + level)
  }
}

// Three IDs with one long beginning. Only the end tells them apart.
const stem = 'PLATFORM-AGENT-RUNNER-CROSS-GATEWAY-RECOVERY-CURSOR-MIGRATION-AND-REPLAY-VERIFICATION-'
const enlarge = async (page, scale) => {
  await page.evaluate(scale => { document.documentElement.style.fontSize = scale * 100 + '%' }, scale)
  await settle(page)
}
const search = async ({ page, $ }, text) => {
  await $('.dag-find').fill(text)
  await $('.dag-find').press('Enter')
  return page.locator('.dag-area > .picked').evaluateAll(all => all[0]?.dataset.id)
}
// Read the letters of the selected ID that a person can see now.
const lettersOf = page => page.evaluate(() => {
  const box = document.querySelector('.dag-foot p'), view = box.getBoundingClientRect(), foot = document.querySelector('.dag-foot').getBoundingClientRect()
  const letters = box.querySelector('b').firstChild, range = document.createRange()
  return [...letters.data].map((letter, i) => {
    range.setStart(letters, i)
    range.setEnd(letters, i + 1)
    const at = range.getBoundingClientRect(), clip = box.querySelector('b').getBoundingClientRect()
    return at.top >= Math.max(view.top, foot.top, clip.top) - 2 && at.bottom <= Math.min(view.bottom, foot.bottom, clip.bottom) + 2 ? letter : '·'
  }).join('')
})

const exactId = async tools => {
  const { page, $ } = tools
  // Put the longer numbers first in the map.
  await page.evaluate(() => window.build.alter({ 9343:'10', 9061:'100', 9063:'101' }))
  await settle(page)
  for (const text of ['10', '#10']) {
    assert.equal(await search(tools, '#101'), '101')
    assert.equal(await search(tools, text), '10', 'The exact number comes first')
    await $('.dag-find').press('Enter')
    assert.notEqual(await page.locator('.dag-area > .picked').getAttribute('data-id'), '10', 'Enter goes on to the next match')
  }
  assert.equal(await search(tools, '#100'), '100')
  assert.equal(await $('.dag-matches').innerText(), '1 match')
}

// The same words typed again are a new search. Only a repeated Enter goes on.
const again = async tools => {
  const { page, $ } = tools, find = $('.dag-find')
  const picked = () => page.locator('.dag-area > .picked').getAttribute('data-id')
  await page.evaluate(() => window.build.alter({ 9343:'10', 9061:'100', 9063:'101' }))
  await settle(page)
  for (const clear of ['Escape', 'Backspace']) {
    assert.equal(await search(tools, '#10'), '10')
    if (clear === 'Backspace') await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.press(clear)
    assert.equal(await find.inputValue(), '')
    await page.keyboard.type('#10')
    await page.keyboard.press('Enter')
    assert.equal(await picked(), '10', 'After ' + clear + ', the exact number comes first again')
    await page.keyboard.press('Enter')
    assert.notEqual(await picked(), '10')
    // An update between two presses keeps the place.
    await page.evaluate(() => window.build.refresh())
    const before = await picked()
    await find.press('Enter')
    assert.notEqual(await picked(), before)
    await find.fill('')
  }
}

const sameLetters = async tools => {
  const { page, $ } = tools
  // In the map, the longer ID comes first and the exact one last.
  await page.evaluate(() => window.build.alter({ 9061:'ops-12', 9063:'OPS-1', 9064:'ops-1', 9343:'Ops-2' }))
  await settle(page)
  for (const mark of ['', '#']) {
    for (const id of ['ops-1', 'OPS-1', 'ops-12', 'Ops-2']) assert.equal(await search(tools, mark + id), id, 'The exact letters come first')
    await search(tools, mark + 'ops-1')
    const order = ['ops-1']
    for (let n = 0; n < 2; n++) {
      await $('.dag-find').press('Enter')
      order.push(await page.locator('.dag-area > .picked').getAttribute('data-id'))
    }
    assert.deepEqual(order, ['ops-1', 'OPS-1', 'ops-12'], 'Then the same ID in other letters, then a longer one')
    assert.equal(await search(tools, mark + 'ops-2'), 'Ops-2')
  }
}

// Enter confirms the text that a person composes. It must not search yet.
const composing = async tools => {
  const { page, $ } = tools
  await search(tools, '#9061')
  await $('.dag-find').fill('#9064')
  for (const how of [{ isComposing:true }, { keyCode:229 }]) {
    const left = await $('.dag-find').evaluate((el, how) => el.dispatchEvent(new KeyboardEvent('keydown', { key:'Enter', bubbles:true, cancelable:true, ...how })), how)
    assert(left, 'The browser keeps this key')
    assert.match(await foot(page), /#9061/)
  }
  await $('.dag-find').press('Enter')
  assert.match(await foot(page), /#9064/)
}

// The Open button takes room from the text. Text that no longer fits needs its own Tab stop.
const borderline = async ({ page, phone, $ }) => {
  const seen = { fits:0, scrolls:0 }
  for (let size = 14; size <= 190; size += 4) {
    const id = 'LONG-' + 'x'.repeat(size - 5)
    await page.evaluate(id => window.build.alter({ 9064:id }), id)
    await $('.dag-find').fill(id)
    await $('.dag-find').press('Enter')
    const { scrolls, stop } = await $('.dag-foot p').evaluate(el => ({ scrolls:el.scrollHeight > el.clientHeight + 1, stop:el.tabIndex === 0 && el.hasAttribute('tabindex') }))
    assert.equal(stop, scrolls, size + ' characters: a Tab stop exactly where the text scrolls')
    seen[scrolls ? 'scrolls' : 'fits']++
  }
  assert(seen.scrolls && (phone || seen.fits), JSON.stringify(seen))
}

// Select every ticket. Its number shows at once, and each word shows at once or after a scroll that a keyboard can do.
const words = (page, ids) => page.evaluate(ids => {
  const seen = { fits:0, scrolls:0, cut:[], most:0 }
  for (const id of ids ?? [...document.querySelectorAll('.dag-area > .dag-n')].map(el => el.dataset.id)) {
    document.querySelector(`.dag-area > [data-id="${id}"]`).focus()
    const foot = document.querySelector('.dag-foot'), p = foot.querySelector('p'), shown = new Set(), parts = []
    for (const el of p.querySelectorAll('b, span')) for (const word of el.textContent.matchAll(/\S+/g)) {
      const range = document.createRange()
      range.setStart(el.firstChild, word.index)
      range.setEnd(el.firstChild, word.index + word[0].length)
      parts.push({ range, el })
    }
    const look = () => parts.forEach(({ range, el }, i) => {
      // Clip by the footer, by the text box if it scrolls, and by a line limit. Only Open excuses that limit.
      const boxes = [foot, ...[p, el].filter(box => getComputedStyle(box).overflowY !== 'visible')].map(box => box.getBoundingClientRect())
      if ([...range.getClientRects()].every(line => boxes.every(box => line.top >= box.top - 1 && line.bottom <= box.bottom + 1))) shown.add(i)
    })
    look()
    const first = shown.has(0), scrolls = p.scrollHeight > p.clientHeight + 1, limited = foot.querySelector('.dag-open') && [...p.querySelectorAll('b')].some(el => el.scrollHeight > el.clientHeight + 1)
    if (scrolls && getComputedStyle(p).overflowY === 'auto') for (p.scrollTop = 0; ; p.scrollTop += 10) { look(); if (p.scrollTop + p.clientHeight >= p.scrollHeight - 1) break }
    const stop = p.matches('[tabindex="0"][role=group][aria-label="Selected ticket"]')
    if (!first || stop !== scrolls || shown.size < parts.length && (scrolls || !limited)) seen.cut.push(id)
    seen[scrolls ? 'scrolls' : 'fits']++
    seen.most = Math.max(seen.most, p.scrollHeight)
  }
  return seen
}, ids)

const shortIds = scale => async ({ page, phone, $, shot }) => {
  const open = await $('.dag-n').first().evaluate(el => { el.focus(); return document.querySelectorAll('.dag-open').length }), width = page.viewportSize().width
  await enlarge(page, scale)
  for (const how of ['planned', 'outside']) {
    if (how === 'outside') await page.evaluate(() => window.build.alter('outside'))
    await settle(page)
    const { cut, ...seen } = await words(page)
    console.log('  short IDs', width, open ? 'with Open' : 'read only', scale * 100 + '%', how, JSON.stringify(seen), 'cut', cut.length)
    assert.equal(cut.length, 0, how + ': a person can read each selected ticket, not ' + cut.slice(0, 3))
    assert.equal(seen.fits + seen.scrolls, 285)
    if (scale === 1 && open) assert.equal(seen.scrolls, 0, 'At the usual text size, short text needs no scroll')
  }
  await search({ page, $ }, '#9064')
  await shot((open ? 'short-' : 'read-only-') + scale)
  if (!phone || scale < 2) return
  // The same with real keys. An update keeps the place in the text, another ticket starts at the top.
  const text = $('.dag-foot p'), top = () => text.evaluate(el => el.scrollTop), map = () => $('.bd-vp').evaluate(el => el.scrollTop)
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  assert(await text.evaluate(el => el === document.activeElement))
  const still = await map()
  await page.keyboard.press('End')
  // The browser scrolls to the end in steps.
  await page.waitForFunction(() => { const p = document.querySelector('.dag-foot p'); return p.scrollTop > 100 && p.scrollTop + p.clientHeight >= p.scrollHeight - 1 })
  assert.equal(await map(), still, 'The keys scroll the text and not the map')
  // The update comes at once, before the browser reports the scroll.
  for (const by of [0, -90, 40]) {
    const place = await text.evaluate((el, by) => { el.scrollTop += by; const place = el.scrollTop; window.build.refresh(); return place }, by)
    await settle(page)
    assert(await text.evaluate(el => el === document.activeElement))
    assert.equal(await top(), place, 'An update keeps the place in the text')
  }
  assert(await top() > 100)
  assert.equal(await search({ page, $ }, '#9061'), '9061')
  assert.equal(await top(), 0, 'Another ticket starts at the top')
  await page.evaluate(() => window.build.refresh())
  await settle(page)
  assert.deepEqual([await top(), await page.locator('.picked').getAttribute('data-id')], [0, '9061'])
  // A lost grant removes the text and its place.
  await text.evaluate(el => { el.scrollTop = 200 })
  await page.evaluate(() => window.build.lose())
  assert.equal(await text.count(), 0)
  assert(!(await $('#host').innerText()).includes('#9061'))
  await page.evaluate(() => window.build.regain())
  await settle(page)
  assert.equal(await $('.dag-n').count(), 285)
  assert.equal(await top(), 0, 'New access starts at the top')
}
// Focus comes back to the ticket when its panel closes, or with the keys. Its text stays where the person was.
const returning = async ({ page, $, press }) => {
  const text = $('.dag-foot p'), place = () => text.evaluate(el => [el.dataset.ticket, el.scrollTop])
  const focused = () => page.evaluate(() => document.activeElement.dataset.id)
  await enlarge(page, 2)
  assert.equal(await search({ page, $ }, '#9064'), '9064')
  await settle(page)
  const ways = {
    'Close button':async () => { await press('.dag-open'); await press('#close') },
    'Escape in the panel':async () => { await $('.dag-open').focus(); await page.keyboard.press('Enter'); await page.locator('dialog').waitFor(); await page.keyboard.press('Escape') },
    'back to the map with the keys':async () => { await text.focus(); await page.keyboard.press('Shift+Tab') },
  }
  for (const [way, go] of Object.entries(ways)) {
    await text.evaluate(el => { el.scrollTop = el.scrollHeight })
    const before = await place()
    assert(before[1] > 20, 'The text scrolls')
    await go()
    await settle(page)
    assert.equal(await page.locator('dialog').count(), 0)
    assert.equal(await focused(), '9064', way)
    assert.deepEqual(await place(), before, way + ' keeps the place in the text')
  }
  // New data replaces the text at the same place, also with the ticket focused.
  const old = [await text.innerText(), (await place())[1]]
  await page.evaluate(() => window.build.alter('outside'))
  await settle(page)
  assert.equal(await focused(), '9064')
  assert(!old[0].includes('Waits for work outside this view') && (await text.innerText()).includes('Waits for work outside this view'))
  assert.equal((await place())[1], old[1])
  // Another ticket starts at the top, and so does this one later.
  for (const id of ['9061', '9064']) {
    await $(`.dag-area > [data-id="${id}"]`).focus()
    assert.equal(await $('.picked').getAttribute('data-id'), id)
    assert.equal((await place())[1], 0, 'A change of ticket starts at the top')
    assert((await text.innerText()).includes('#' + id))
    await text.evaluate(el => { el.scrollTop = el.scrollHeight })
  }
}
// Each state comes from the projection. Its mark is different from every other mark and equal to its legend.
const stateNames = { blocked:'Blocked', stalled:'Stalled', paused:'Paused', held:'Held', active:'In progress', queued:'Queued', unranked:'Unranked', open:'Not queued', closed:'Closed', dropped:'Not planned' }
const distinct = ids => async ({ page, press, shot }) => {
  await page.evaluate(() => window.build.alter('projected'))
  await settle(page)
  for (const level of ['Map', 'IDs']) {
    if (level === 'IDs') await press(detail(1))
    await settle(page)
    const seen = await page.evaluate(ids => {
      const look = i => {
        const { borderWidth, borderStyle, borderColor, borderRadius, backgroundColor, backgroundImage, transform } = getComputedStyle(i)
        return [borderWidth, borderStyle, borderColor, borderRadius, backgroundColor, backgroundImage, transform.split(',').length].join(' ')
      }
      return Object.fromEntries(Object.entries(ids).map(([state, id]) => {
        const el = document.querySelector(`.dag-area > .dag-n[data-id="${id}"]`), i = el.querySelector('i')
        return [state, { name:el.getAttribute('aria-label'), shown:i.checkVisibility({ opacityProperty:true, visibilityProperty:true }) && i.getBoundingClientRect().width >= 5,
          mark:look(i), key:look(document.querySelector(`.dag-key > .st-${state} i`)) }]
      }))
    }, ids)
    for (const [state, { name, shown, mark, key }] of Object.entries(seen)) {
      assert(name.includes(' · ' + stateNames[state] + ' · '), `${ids[state]} is ${state}: ${name}`)
      assert(shown, state + ' is visible')
      assert.equal(mark, key, `${level}: ${state} looks like its legend`)
    }
    assert.equal(new Set(Object.values(seen).map(({ mark }) => mark)).size, 10, level + ': ten states, ten marks')
    await shot('states-' + level)
  }
}
// Back and Forward keep the place in the text only for the ticket that it belongs to.
const textHistory = steps => async ({ page, $, press }) => {
  const text = $('.dag-foot p')
  await enlarge(page, 2)
  await settle(page)
  const does = {
    pick:async id => { await search({ page, $ }, '#' + id); await settle(page) },
    read:y => text.evaluate((el, y) => { el.scrollTop = y }, y),
    view:async id => { await press(`[data-v=${id}]`); await settle(page) },
    back:async () => { await page.goBack(); await settle(page) },
    forward:async () => { await page.goForward(); await settle(page) },
    lose:() => page.evaluate(() => window.build.lose()),
    regain:async () => { await page.evaluate(() => window.build.regain()); await settle(page) },
    update:async () => { await page.evaluate(() => window.build.refresh()); await settle(page) },
    at:async want => {
      const [id, y] = want.split(' ')
      assert.equal(await $('.dag-map').count(), 1, 'The DAG is open')
      assert.equal(await page.locator('.dag-area > .picked').getAttribute('data-id'), id)
      assert((await text.innerText()).startsWith('#' + id))
      assert.equal(await text.evaluate(el => el.scrollTop), Number(y), steps + ' · the place belongs to one ticket')
    },
  }
  for (const step of steps.split(', ')) {
    const [name, ...rest] = step.split(' ')
    await does[name](rest.join(' '))
  }
}
const journeys = {
  'another ticket':'pick 9064, read 300, view list, view dag, pick 9061, back, back, at 9061 0, update, at 9061 0, forward, forward, at 9061 0',
  'same ticket':'pick 9064, read 300, at 9064 300, view list, back, at 9064 300, update, at 9064 300, forward, back, at 9064 300',
  'two tickets':'pick 9064, read 300, view list, view dag, pick 9061, read 120, back, back, at 9061 0, forward, forward, at 9061 120',
  'lost access':'pick 9064, read 300, view list, lose, regain, back, at 9064 0, read 90, update, at 9064 90',
  'lost access twice':'pick 9064, read 300, view list, view dag, lose, regain, at 9064 0, lose, regain, back, back, at 9064 0',
}
const longIds = scale => async tools => {
  const { page, $, press, shot } = tools
  await page.evaluate(names => window.build.alter(names), { 9063:stem + '12', 9064:stem + '1', 9065:stem + '2' })
  await enlarge(page, scale)
  await press(detail(1))
  await settle(page)
  const cells = await page.evaluate(stem => [...document.querySelectorAll('.dag-n')].filter(el => el.dataset.id.startsWith(stem)).map(el => {
    const label = el.querySelector('span'), range = document.createRange()
    range.selectNodeContents(label)
    return { lines:new Set([...range.getClientRects()].map(box => Math.round(box.top))).size, ends:getComputedStyle(label).textOverflow,
      inside:range.getBoundingClientRect().height <= el.getBoundingClientRect().height, named:el.getAttribute('aria-label').includes(el.dataset.id) }
  }), stem)
  assert.deepEqual(cells, Array(3).fill({ lines:1, ends:'ellipsis', inside:true, named:true }), 'A long ID stays on one line in its own cell')
  for (const end of ['1', '12', '2']) {
    for (const text of [stem + end, '#' + stem + end]) assert.equal(await search(tools, text), stem + end, 'The complete ID finds its ticket')
    const tall = await $('.dag-foot').evaluate(el => el.offsetHeight)
    let read = await lettersOf(page)
    const seen = new Set([...read].flatMap((letter, i) => letter === '·' ? [] : [i]))
    // Tab to the text and scroll it with the keyboard.
    if (seen.size < read.length) {
      await $('.dag-find').press('Tab')
      await page.keyboard.press('Tab')
      // Some browsers focus a scrolling box only if it has its own Tab stop.
      assert.equal(await $('.dag-foot p[tabindex="0"][role=group][aria-label="Selected ticket"]').evaluate(el => el === document.activeElement), true, 'The text can be scrolled with the keyboard')
      const map = () => $('.bd-vp').evaluate(el => el.scrollTop), still = await map()
      for (let press = 0; press < 12; press++) {
        await page.keyboard.press('ArrowDown')
        await settle(page);
        [...await lettersOf(page)].forEach((letter, i) => { if (letter !== '·') seen.add(i) })
      }
      for (const key of ['End', ...Array(5).fill('ArrowDown')]) await page.keyboard.press(key)
      await settle(page)
      assert.equal(await map(), still, 'Reading the text does not scroll the map')
    }
    assert.equal(seen.size, (stem + end).length, 'A person can read the complete ID')
    assert((await visible(page)).includes(stem + end), 'The selected ticket is visible')
    assert.equal(await $('.dag-foot').evaluate(el => el.offsetHeight), tall)
    if (end === '2') console.log('  long ID', scale * 100 + '%', 'letters visible at once', [...read].filter(letter => letter !== '·').length, 'of', read.length)
  }
  await shot('long-' + scale)
  await press('.dag-open')
  assert.deepEqual(await opened(page), [stem + '2'])
}

// Count a mark only if it receives a press at its own centre.
const visible = page => page.evaluate(() => [...document.querySelectorAll('.dag-area > [data-id]')].filter(el => {
  const box = el.getBoundingClientRect()
  return el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
}).map(el => el.dataset.id))
const reachable = scale => async ({ page, $, press, shot }) => {
  if (scale > 1) await enlarge(page, scale)
  const first = await visible(page)
  await shot('reach-' + scale)
  assert(first.length > 0, 'The first screen shows a part of the map')
  for (const level of [0, 1]) {
    if (level) { await press(detail(1)); await settle(page) }
    const seen = new Set(await visible(page))
    const most = await page.evaluate(() => {
      const scrollers = []
      for (let el = document.querySelector('.bd-vp'); el; el = el.parentElement)
        if (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)) scrollers.push(el)
      window.scrollers = scrollers
      return scrollers.map(el => el.scrollHeight - el.clientHeight)
    })
    // Scroll the page to its end first and then the map, as a finger does.
    let best = 0
    for (const [i, end] of [...most.entries()].reverse()) for (let y = 0; y <= end + 60; y += 60) {
      await page.evaluate(([i, y]) => { window.scrollers[i].scrollTop = y }, [i, y])
      const now = await visible(page)
      best = Math.max(best, now.length)
      for (const id of now) seen.add(id)
    }
    console.log('  reach', scale * 100 + '%', ['Map', 'IDs'][level], JSON.stringify({ first:level ? undefined : first.length, atOnce:best, total:seen.size }))
    assert.equal(seen.size, 285, 'Scrolling uncovers every ticket')
    await page.evaluate(() => { for (const el of window.scrollers) el.scrollTop = 0 })
    // A focused ticket is never behind a bar.
    await $('.dag-area > [tabindex="0"]').focus()
    const hidden = []
    for (const key of ['Shift+Tab', 'Tab', 'Home', ...Array(level ? 40 : 14).fill('ArrowDown'), 'End', ...Array(5).fill('ArrowUp'), 'Home']) {
      await page.keyboard.press(key)
      if (key === 'Shift+Tab') { await page.evaluate(() => { for (const el of window.scrollers) el.scrollTop = 0 }); continue }
      const at = await page.evaluate(() => {
        const el = document.activeElement, box = el.getBoundingClientRect()
        const points = [[box.x + box.width / 2, box.y + 1], [box.x + box.width / 2, box.bottom - 1]]
        return points.every(point => el.contains(document.elementFromPoint(...point)) || document.elementFromPoint(...point)?.matches('.dag-n')) ? '' : el.dataset.id + ' ' + Math.round(box.y)
      })
      if (at) hidden.push(key + ' ' + at)
    }
    assert.deepEqual(hidden, [], 'Each focused ticket is visible')
  }
}

const escape = async ({ page, $, press }) => {
  const panel = $('.executor-footer__panel'), toggle = $('.executor-footer__toggle'), find = $('.dag-find')
  const state = () => page.evaluate(() => ({ text:document.querySelector('.dag-find').value, matches:document.querySelector('.dag-matches').textContent,
    found:document.querySelectorAll('.dag-map.searching, .dag-area > .found').length, focus:document.activeElement.className }))
  await press('.executor-footer__toggle')
  await $('.executor-footer textarea').fill('Half a thought')
  await find.fill('agent runner')
  await find.press('Enter')
  const before = await state(), chosen = await foot(page)
  for (const how of [{ isComposing:true }, { keyCode:229 }]) {
    await find.dispatchEvent('keydown', { key:'Escape', bubbles:true, cancelable:true, ...how })
    assert.deepEqual(await state(), before, 'Escape belongs to the text composition')
    assert(await panel.isVisible())
  }
  await page.keyboard.press('Escape')
  assert.deepEqual(await state(), { text:'', matches:'', found:0, focus:'dag-find' }, 'The first Escape clears the search')
  assert(await panel.isVisible(), 'The first Escape keeps the panel')
  assert.equal(await foot(page), chosen)
  await page.evaluate(() => window.build.refresh())
  assert.equal((await state()).text, '', 'An update does not bring the old search back')
  await page.keyboard.press('Escape')
  assert(await panel.isHidden(), 'The second Escape closes the panel')
  assert.equal((await state()).focus, 'executor-footer__toggle')
  await toggle.press('Enter')
  assert.equal(await $('.executor-footer textarea').inputValue(), 'Half a thought')
  // An open ticket uses the first Escape.
  await find.fill('agent runner')
  await find.press('Enter')
  await press('.dag-open')
  await page.keyboard.press('Escape')
  assert.equal(await $('dialog').count(), 0)
  assert(await panel.isVisible())
  assert.equal((await state()).text, 'agent runner')
}

const shows = view => async ({ $ }) => assert.equal(await $('.bd-vp').getAttribute('data-view'), view)
const readOnly = async ({ page, $, press }) => {
  await press(id(9064))
  await press(id(9064))
  assert.match(await foot(page), /#9064/)
  assert.equal(await $('.dag-open').count(), 0)
}

try {
  const cases = []
  for (const width of [1440, 390]) {
    for (const theme of ['dark', 'light']) cases.push(['whole plan', { width, theme }, whole])
    cases.push(['other views', { width }, before], ['select and open', { width }, select], ['navigation', { width, theme:'light' }, navigation],
      ['filters and coverage', { width }, filtered], ['lost access', { width }, lost], ['withdrawn before use', { width }, withdrawn], ['enlarged text', { width }, large], ['long ID', { width }, longId], ['read only', { width, options:{ readOnly:true } }, readOnly])
  }
  const first = rows.filter(row => !row.need.length).slice(0, 10), given = { blocked:'blocked', paused:'paused', held:'deferred', closed:'closed', dropped:'closed' }
  const states = Object.fromEntries(Object.keys(stateNames).map((state, i) => [state, String(first[i].n)]))
  const varied = rows.map(row => {
    const state = Object.keys(states).find(state => states[state] === String(row.n))
    return state ? { ...row, state:given[state] ?? 'waiting', closedAt:given[state] === 'closed' ? '2026-12-26T00:45:33Z' : undefined } : row
  })
  for (const width of [390, 1440]) for (const theme of ['dark', 'light']) cases.push(['ten states', { width, theme, plan:varied, options:{ states } }, distinct(states)])
  for (const width of [320, 390]) cases.push(['focus returns', { width }, returning])
  for (const width of [390, 1440]) for (const scale of [1, 2])
    cases.push(['reach ' + scale * 100 + '%', { width }, reachable(scale)], ['similar long IDs ' + scale * 100 + '%', { width }, longIds(scale)])
  for (const width of [390, 1440]) cases.push(['borderline label', { width }, borderline])
  for (const [width, scale] of [[390, 1], [390, 1.25], [390, 1.5], [390, 2], [1440, 1], [1440, 2]]) cases.push(['short IDs ' + scale * 100 + '%', { width }, shortIds(scale)])
  for (const width of [320, 390, 1440]) for (const scale of [1, 2]) cases.push(['read-only titles ' + scale * 100 + '%', { width, options:{ readOnly:true } }, shortIds(scale)])
  for (const [name, steps] of Object.entries(journeys)) cases.push(['text history, ' + name, { width:390 }, textHistory(steps)])
  cases.push(['reach 150%', { width:390 }, reachable(1.5)], ['exact number', {}, exactId], ['search again', {}, again], ['same letters', {}, sameLetters], ['Enter while composing', {}, composing], ['Escape in search', { options:{ executor:true } }, escape])
  cases.push(['keyboard and search', {}, keyboard], ['pointer leaves', {}, left], ['saved Timeline link', { query:'?view=graph' }, shows('Timeline')],
    ['older short Timeline link', { query:'?span=7&trees=1&live=min' }, async tools => {
    await shows('Timeline')(tools)
    assert.equal(new URL(tools.page.url()).search, '?view=graph&trees=1&live=min&span=7')
  }],
    ['saved Build order link', { query:'?view=build-order' }, shows('Build order')], ['host choice', { options:{ view:'Kanban' } }, shows('Kanban')],
    ['host without the DAG', { options:{ without:true } }, shows('Timeline')], ['DAG link without the DAG', { query:'?view=dag', options:{ without:true } }, shows('Timeline')])
  const failures = []
  // Four pages at a time.
  await Promise.all(Array.from({ length:4 }, async () => {
    for (let next = cases.shift(); next; next = cases.shift()) await run(...next).catch(error => failures.push(error.message))
  }))
  assert.equal(failures.length, 0, failures.join('\n\n'))
} finally { await browser.close() }
