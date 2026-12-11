import { expect } from '@playwright/test'
// Chromium can answer an async page.evaluate with "Promise was collected" (Playwright reports
// "Execution context was destroyed") when a full GC lands while the evaluate's continuation runs
// heavy page work, such as openModal after `await import()` (#7575). The page loads the modules
// itself, so spec evaluates can read them from window.bh and stay synchronous.
// hook.js imports every module below, so on a Build home page this adds no module the page lacks.
const MODULES = ['state', 'modal/frame', 'modal/conversation', 'hook', 'clock', 'trees', 'band', 'columns', 'history',
  'render', 'render-heads', 'layout', 'store', 'cards', 'life', 'usage', 'gantt', 'url', 'shell', 'agents', 'util', 'tools',
  'states', 'span', 'perf', 'offline', 'now-state', 'match', 'logos', 'list', 'estimate', 'dom']
// window.bh.<key> is the module's file name in camelCase: modal/frame is bh.frame, render-heads is bh.renderHeads.
export async function exposeBuildHomeModules(page) {
  await page.addInitScript(paths => addEventListener('DOMContentLoaded', async () => {
    // Build home routes only: harness and fixture pages import just the modules their test names.
    if (!/^\/(build|$)/.test(location.pathname)) return
    const key = path => path.split('/').pop().replace(/-(\w)/g, (_, c) => c.toUpperCase())
    const modules = await Promise.all(paths.map(path => import('/build-home/' + path + '.js')))
    window.bh = Object.fromEntries(paths.map((path, i) => [key(path), modules[i]]))
  }), MODULES)
}
// For specs whose first evaluate after a navigation does not already poll window.bh. Polls from
// Node, so a page.clock that holds the page's timers cannot stall it.
export const buildHomeModulesReady = page => expect.poll(() => page.evaluate(() => !!window.bh)).toBe(true)
