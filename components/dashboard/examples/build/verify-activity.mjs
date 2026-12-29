import assert from 'node:assert/strict'
import { analyzeOrder } from '../../../group-build-order/planner/analyzeOrder.ts'
import { freezeMeasurement } from '../../../group-delivery/src/measure.ts'
import { recordOperations } from '../../../group-telemetry/examples/invocations.mts'
import { activitySnapshot } from './activity.mts'

// Run the actual planner. The ticket, worker, grant, child, prices and acceptance observations are fixtures.
export async function activityFixture(frame) {
  const key = frame.details.find(d => d.key.ticket === '2').key
  const { actor, account, grantRevision, grant, instance } = frame.binding
  const viewer = { actor, account, grantRevision, grant, instance }
  const context = { project: key.project, ticket: key.ticket, run: 'private-factory', attempt: 'run',
    target: 'v1', mode: 'fixture' }
  const child = { ...context, attempt: 'private-child' }
  const permits = c => [context, child].some(scope => Object.entries(scope).every(([k, v]) => c[k] === v))
  const start = frame.now - 60000
  let now = start + 1000
  const log = recordOperations(context, permits, () => now++)
  const header = { key: 'build-order.analyzeOrder', via: 'library', trigger: 'agent' }
  const plan = { revision: 'new', tickets: [{ id: '2' }], gates: [], edges: [] }
  const judge = result => result.ok ? 'passed' : 'failed'
  const stale = await log.call(header, () => analyzeOrder(plan, { revision: 'old', checks: [], gates: [] }), judge)
  assert.equal(stale.ok, false)
  log.note('planning.checkRevision', 'manual', 'human')
  const retry = { ...header, trigger: 'retry' }
  const a = log.call(retry, () => analyzeOrder(plan), judge)
  const b = log.call(retry, () => analyzeOrder(plan), judge)
  const pending = log.snapshot()
  for (const result of await Promise.all([a, b])) assert.equal(result.ok, true)
  log.note('scheduler.dispatch', 'skipped', 'agent')
  const saved = log.snapshot()
  const scope = ['factory', context.project, context.target]
  const milestone = (kind, offset) => ({ scope, subject: key.ticket, source: kind, kind,
    occurredMs: start + offset, observedMs: start + offset })
  const check = { id: 'delivery/acceptance', version: 1, unit: 'flag' }
  const measurement = freezeMeasurement({ scope, fromMs: start, untilMs: frame.now, knownAtMs: frame.now,
    evidenceDigest: 'private-export', definitions: [check],
    facts: [milestone('requested', 10), milestone('created', 100), milestone('merged', 2100),
      { ...milestone('sample', 3100), ...check, value: 0 }],
  }, s => s[1] === key.project && s[2] === context.target)
  assert.equal(typeof measurement, 'object')
  const ticket = { context, batches: [saved, pending, saved], measurement,
    coverage: 'partial', expected: [header.key, 'scheduler.dispatch', 'runner.start'],
    evidence: { context, usageSnapshot: 'private-ledger', steps: [
      { ...header, atMs: start + 1000, charge: { currency: 'USD', amount: '0.15' } },
      { ...retry, atMs: start + 1003, recovered: true, inspect: true, charge: 'unpriced' },
      { ...retry, atMs: start + 1004, charge: 'included',
        child: { context: child, parent: 1, attempt: 2, state: 'returned', notice: 'truncated', consumption: 'unread' } },
    ] },
  }
  const snapshot = activitySnapshot({ key, viewer, revision: 1, attempt: context.attempt }, ticket, permits)
  assert.ok(snapshot)
  assert.doesNotMatch(JSON.stringify(snapshot), /private-|epoch|dataRef/)
  return snapshot
}

export async function verifyActivity({ page, expect, theme, data, activity, capture }) {
  await page.evaluate(([frame, theme, evidence]) => { window.fixture = window.start(frame, theme, evidence) },
    [data, theme, activity])
  const card = page.locator('.kb .bd-card[data-id="2"]')
  const summary = page.locator('.bm-activity summary')
  const details = page.getByRole('region', { name: 'Operation history' })
  const inspect = details.getByRole('button', { name: 'Inspect workflow step for build-order.analyzeOrder' })
  await card.press('Enter')
  await expect(summary).toContainText('Acceptance failed')
  await expect(summary.locator('.ba-mode')).toBeVisible()
  await expect(summary.locator('.ba-mode')).toHaveText('fixture')
  assert.ok(await summary.evaluate(el => el.scrollWidth <= el.clientWidth + 1 && el.offsetHeight <= 46))
  await expect(details).toBeHidden()
  await expect(page.locator('dialog textarea')).toHaveCount(0)
  await capture('activity-closed')
  await summary.focus()
  await page.keyboard.press('Enter')
  await expect(details).toBeVisible()
  for (const words of ['3 observed calls', '1 failed', '2 retries', 'human', 'manual', 'skipped', 'runner.start',
    'unobserved', 'recovered', 'fixture', 'partial', 'merge 2000 ms', 'verification unknown', 'acceptance failed',
    '1 ticket · 0/1 verified · 1 unmatched', 'child attempt 2', 'truncated', 'unread', 'USD 0.15',
    '1 priced · 1 unpriced · 1 included in parent']) await expect(details).toContainText(words)
  await expect(details.locator('time')).toHaveCount(5)
  await expect(details.getByRole('button')).toHaveCount(1)
  assert.ok(await details.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
  await expect(page.getByRole('tab', { name: 'Description' })).toBeInViewport()
  await capture('activity-open')
  await page.keyboard.press('Tab')
  await expect(details).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(inspect).toBeFocused()
  await page.keyboard.press('Enter')
  const savedControl = await inspect.elementHandle()
  const state = () => page.evaluate(() => window.fixture.status())
  assert.deepEqual((await state()).inspected, [2])
  assert.equal((await state()).reads, 1)
  await page.evaluate(() => window.fixture.lose())
  await expect(summary).toHaveCount(0)
  assert.equal((await state()).activityReads, 1, 'A lost stream is not a saved read')
  await page.locator('dialog [part=refresh]').click()
  await summary.press('Space')
  await expect(details.locator('time')).toHaveCount(5)
  await expect(details).toContainText('2 retries')
  await page.keyboard.press('Escape')
  await expect(card).toBeFocused()
  await card.press('Enter')
  await summary.press('Enter')
  await expect(details).toContainText('3 observed calls')
  await page.evaluate(() => window.fixture.deny())
  await expect(summary).toHaveCount(0)
  assert.doesNotMatch(await page.locator('dialog').textContent(), /USD|unmatched|truncated|child attempt/)
  await savedControl.evaluate(el => el.click())
  assert.deepEqual((await state()).inspected, [2])
  await page.evaluate(() => window.fixture.revoke())
  assert.equal((await state()).subscriptions, (await state()).releases)

  await page.evaluate(args => { window.fixture = window.start(...args) }, [data, theme, activity, 'saved'])
  await card.press('Enter')
  await summary.press('Enter')
  await expect(details).toContainText('USD 0.15')
  await expect(details).toContainText('child attempt 2')
  const revoked = await details.evaluate(region => {
    window.fixture.change('readonly')
    return { attached: region.isConnected, text: document.querySelector('#host').textContent }
  })
  assert.equal(revoked.attached, false, 'Saved access loss must immediately retire the expanded report')
  assert.doesNotMatch(revoked.text, /USD|unmatched|truncated|child attempt/)
  await expect(page.locator('dialog [part=announcement]')).toContainText('Changes are not shown by themselves')
  await expect(summary).toHaveCount(0)
  assert.equal((await state()).activityReads, 1)
  await page.evaluate(() => window.fixture.deny())
  await expect(page.locator('dialog')).toHaveCount(0)

  for (const source of ['saved', 'failed']) {
    await page.evaluate(args => { window.fixture = window.start(...args) }, [data, theme, activity, source])
    await card.press('Enter')
    await expect(page.locator('dialog [part=announcement]')).toContainText('Changes are not shown by themselves')
    assert.equal((await state()).subscriptions, 0)
    await expect(page.locator('dialog textarea, dialog .tk-request')).toHaveCount(0)
    if (source === 'saved') {
      await expect(summary).toBeVisible()
      await summary.press('Enter')
      await expect(details).toContainText('3 observed calls')
      await expect(details.getByRole('button')).toHaveCount(0)
      await expect(details).toContainText('child attempt 2')
      await capture('activity-saved')
      await summary.evaluate(el => new Promise(resolve => {
        el.parentElement.addEventListener('toggle', () => resolve(), { once: true })
        el.click()
      }))
      // A permission check can also discover lost access before any host notification.
      await page.evaluate(() => window.fixture.expireOnCheck())
      await summary.press('Enter')
      await expect(summary).toHaveCount(0)
      await page.locator('dialog [part=refresh]').click()
      await expect(page.locator('dialog [part=announcement]')).toContainText('Changes are not shown by themselves')
    }
    await expect(summary).toHaveCount(0)
    assert.equal((await state()).activityReads, source === 'saved' ? 1 : 0)
    assert.doesNotMatch(await page.locator('dialog').textContent(), /USD|unmatched|truncated|child attempt/)
    await page.evaluate(() => window.fixture.revoke())
    await expect(page.locator('dialog')).toHaveCount(0)
  }
}
