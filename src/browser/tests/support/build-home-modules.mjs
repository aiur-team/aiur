// Chromium can answer an async page.evaluate with "Promise was collected" (Playwright reports
// "Execution context was destroyed") when a full GC lands while the evaluate's continuation runs
// heavy page work, such as openModal after `await import()` (#7575). The page loads the modules
// itself, so spec evaluates can read them from window.bh and stay synchronous.
export async function exposeBuildHomeModules(page) {
  await page.addInitScript(() => addEventListener('DOMContentLoaded', async () => {
    const load = path => import('/build-home/' + path + '.js')
    window.bh = { state: await load('state'), frame: await load('modal/frame'), hook: await load('hook'), clock: await load('clock'), trees: await load('trees') }
  }))
}
