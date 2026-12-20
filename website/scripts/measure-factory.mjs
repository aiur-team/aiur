// Local browser measurement only. Compare two built sites with the same pinch,
// phone viewport and animation. See HOMEPAGE.md for the replay protocol.
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { preview } from 'vite'

const root = fileURLToPath(new URL('../', import.meta.url))
const device = { viewport: { width: 466, height: 678 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }
const scales = (process.env.ZOOMS || '1,2,3,4').split(',').map(Number)
const sweep = process.env.PINCH === '1'
const gestures = [2, 3.5, 5, 2.5, 1.5, 1]
const trials = Number(process.env.REPEATS || 1)
if (scales.some(z => !(z >= 1 && z <= 5)) || !Number.isInteger(trials) || trials < 1) {
  throw Error('Use zoom factors from 1 to 5 and a positive whole number of repeats')
}

// Move the pinch centre with the visual viewport as the gesture changes scale.
async function pinch(page, session, zoom, speed, settle) {
  const { x, y, scale } = await page.locator('#factory').evaluate(node => {
    const r = node.getBoundingClientRect()
    const v = visualViewport
    return { x: r.x + r.width / 2 - v.offsetLeft, y: r.y + r.height / 2 - v.offsetTop, scale: v.scale }
  })
  await session.send('Input.synthesizePinchGesture', {
    x, y, scaleFactor: zoom / scale, relativeSpeed: speed, gestureSourceType: 'mouse'
  })
  await page.waitForTimeout(settle)
  const actual = await page.evaluate(() => visualViewport.scale)
  if (Math.abs(actual - zoom) > .04) throw Error(`Requested ${zoom}×, measured ${actual}×`)
  return actual
}

async function sample(browser, site, zoom, follow) {
  const page = await browser.newPage({ ...device, colorScheme: 'dark', reducedMotion: 'no-preference' })
  try {
    await page.goto(site.url)
    await page.locator('html.ready').waitFor()
    await page.evaluate(() => document.fonts.ready)
    const belt = page.locator('#factory [data-tread]')
    const start = await belt.getAttribute('patternTransform')
    await page.waitForFunction(value => document.querySelector('#factory [data-tread]').getAttribute('patternTransform') !== value, start)
    if (follow) await page.locator('#followTicket').click()
    await page.waitForTimeout(1000)
    const session = await page.context().newCDPSession(page)
    const initial = await page.evaluate(() => visualViewport.scale)
    if (Math.abs(initial - 1) > .04) throw Error('Unexpected initial scale')
    const scale = zoom === 'pinch' || zoom === 1 ? initial : await pinch(page, session, zoom, 3200, 750)
    // Count new belt positions, including any gaps between gestures.
    const capture = await belt.evaluateHandle(node => {
      const start = performance.now(), times = []
      const position = () => node.getAttribute('patternTransform')
      let last = position()
      const observer = new MutationObserver(() => {
        const next = position()
        if (next !== last) times.push(performance.now() - start)
        last = next
      })
      observer.observe(node, { attributes: true, attributeFilter: ['patternTransform'] })
      return () => {
        observer.disconnect()
        return { elapsed: performance.now() - start, times }
      }
    })
    const reached = []
    if (zoom === 'pinch') {
      for (const target of gestures) reached.push(await pinch(page, session, target, 640, 420))
    } else await page.waitForTimeout(5000)
    const { elapsed, times } = await capture.evaluate(finish => finish())
    const gaps = times.slice(1).map((t, i) => t - times[i]).sort((a, b) => a - b)
    const p95 = gaps[Math.ceil(gaps.length * .95) - 1]
    return { scale: reached.length ? reached : scale, updates: times.length, ms: Math.round(elapsed),
      updatesPerSecond: +(1000 * times.length / elapsed).toFixed(1), p95GapMs: gaps.length ? Math.round(p95) : null }
  } finally {
    await page.close()
  }
}

const browser = await chromium.launch()
const sites = []
try {
  // Use independent loopback servers so both builds run under one browser.
  const builds = process.argv[2] ? { baseline: resolve(process.argv[2]) } : {}
  builds.candidate = resolve(root, 'dist')
  for (const [name, outDir] of Object.entries(builds)) {
    const server = await preview({ root, configFile: false, build: { outDir }, logLevel: 'error',
      preview: { host: '127.0.0.1', port: 0 } })
    sites.push({ name, server, url: server.resolvedUrls.local[0] })
  }
  for (let trial = 1; trial <= trials; trial++) {
    for (const follow of sweep ? [false] : [false, true]) {
      for (const zoom of sweep ? ['pinch'] : scales) {
        for (const site of sites) {
          const result = await sample(browser, site, zoom, follow)
          console.log(JSON.stringify({ chromium: browser.version(), trial, site: site.name,
            mode: follow ? 'follow' : 'overview', zoom, ...result }))
        }
      }
    }
    sites.reverse()
  }
} finally {
  await browser.close()
  for (const { server } of sites) await server.close()
}
