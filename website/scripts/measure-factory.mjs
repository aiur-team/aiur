// Local browser measurement only. Compare two built sites with the same pinch,
// phone viewport and animation. See HOMEPAGE.md for the replay protocol.
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { preview } from 'vite'

const root = fileURLToPath(new URL('../', import.meta.url))
const device = { viewport: { width: 466, height: 678 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }
const scales = (process.env.ZOOMS || '1,2,3,4').split(',').map(Number)
const trials = Number(process.env.REPEATS || 1)
if (scales.some(z => !(z >= 1 && z <= 5)) || !Number.isInteger(trials) || trials < 1) {
  throw Error('Use zoom factors from 1 to 5 and a positive whole number of repeats')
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
    if (zoom > 1) {
      const rect = await page.locator('#factory').boundingBox()
      const session = await page.context().newCDPSession(page)
      await session.send('Input.synthesizePinchGesture', {
        x: rect.x + rect.width / 2, y: rect.y + rect.height / 2,
        scaleFactor: zoom, relativeSpeed: 3200, gestureSourceType: 'mouse'
      })
      await page.waitForTimeout(750)
    }
    const scale = await page.evaluate(() => visualViewport.scale)
    if (Math.abs(scale - zoom) > .04) throw Error(`Requested ${zoom}×, measured ${scale}×`)
    // A callback without belt movement is not an update. Count changed positions
    // after the opening and pinch, without forcing layout or writing to the scene.
    const { elapsed, times } = await belt.evaluate(node => new Promise(resolve => {
      const start = performance.now(), times = []
      const position = () => node.getAttribute('patternTransform')
      let last = position()
      const observer = new MutationObserver(() => {
        const next = position()
        if (next !== last) times.push(performance.now() - start)
        last = next
      })
      observer.observe(node, { attributes: true, attributeFilter: ['patternTransform'] })
      setTimeout(() => {
        observer.disconnect()
        resolve({ elapsed: performance.now() - start, times })
      }, 5000)
    }))
    const gaps = times.slice(1).map((t, i) => t - times[i]).sort((a, b) => a - b)
    const p95 = gaps[Math.ceil(gaps.length * .95) - 1]
    return { scale, updates: times.length, ms: Math.round(elapsed),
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
    for (const follow of [false, true]) {
      for (const zoom of scales) {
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
