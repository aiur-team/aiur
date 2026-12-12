import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, resolve } from 'node:path';
import { once } from 'node:events';
import { promisify } from 'node:util';
import { chromium, expect } from '@playwright/test';

const command = promisify(execFile);
const repo = new URL('../../../', import.meta.url).pathname;
const scratch = await mkdtemp(resolve(tmpdir(), 'aiur-build-activity-'));
const pageHtml = await readFile(new URL('./fixtures/build-activity-host.html', import.meta.url), 'utf8');
const types = { '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };
let browser, server;
try {
  for (const name of ['build-activity', 'ticket-detail']) {
    const { stdout } = await command('npm', ['pack', '--json', '--pack-destination', scratch], { cwd: resolve(repo, 'packages', `aiur-${name}`) });
    const [{ filename }] = JSON.parse(stdout);
    const target = resolve(scratch, name);
    await mkdir(target);
    await command('tar', ['-xzf', resolve(scratch, filename), '--strip-components=1', '-C', target]);
  }
  server = createServer(async (request, response) => {
    const path = new URL(request.url, 'http://localhost').pathname;
    try {
      if (path === '/') {
        response.writeHead(200, { 'Content-Type': 'text/html' });
        response.end(pageHtml);
      } else if (/^\/(build-activity|ticket-detail)\//.test(path)) {
        const body = await readFile(resolve(scratch, path.slice(1)));
        response.writeHead(200, { 'Content-Type': types[extname(path)] ?? 'text/javascript' });
        response.end(body);
      } else if (path === '/favicon.ico') {
        response.writeHead(204).end();
      } else {
        response.writeHead(404).end();
      }
    } catch {
      response.writeHead(404).end();
    }
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const executablePath = process.env.AIUR_ACTIVITY_BROWSER;
  browser = await chromium.launch(executablePath ? { executablePath } : {});
  const page = await browser.newPage({ viewport: { width: 1080, height: 800 } });
  const browserErrors = [];
  page.on('pageerror', error => { browserErrors.push(error.message); console.error(error); });
  page.on('console', message => { if (message.type() === 'error') console.error(message.text()); });
  page.on('response', response => { if (response.status() >= 400) console.error(response.status(), response.url()); });
  await page.goto(`http://127.0.0.1:${server.address().port}`);

  const main = page.locator('#north');
  const other = page.locator('#south');
  await expect(main.getByRole('row', { name: /North live/ })).toBeVisible();
  await expect(other.getByRole('row', { name: /South live/ })).toBeVisible();

  await main.getByRole('row', { name: /North live/ }).press('Enter');
  await expect(page.getByRole('heading', { name: /First detail/ })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Operator action' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(main.getByRole('row', { name: /North live/ })).toBeFocused();

  await main.getByRole('row', { name: /North planning/ }).click();
  await expect(page.getByRole('dialog')).toContainText('Planning brief');
  await expect(page.getByRole('dialog')).toContainText('Not filed');
  await expect(page.getByRole('button', { name: 'Refresh' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Close' }).click();
  assert.equal(await page.evaluate(() => window.ticketReads), 1);

  await page.evaluate(() => window.north.setView('kanban'));
  await expect(main.getByRole('region', { name: 'Kanban board' })).toBeVisible();
  await main.getByRole('button', { name: /North live/ }).press('Space');
  await expect(page.getByRole('dialog')).toContainText('First detail');
  await page.keyboard.press('Escape');

  await page.evaluate(() => {
    window.north.setFilters({ lane: ['shipping'] });
    window.north.setView('timeline');
  });
  await expect(main.getByRole('button', { name: /North live/ })).toBeVisible();
  await expect(main.getByRole('button', { name: /North planning/ })).toHaveCount(0);
  await page.evaluate(() => {
    window.north.setFilters({});
    window.north.setView('list');
  });
  await main.getByRole('button', { name: /Load earlier/ }).click();
  await expect(main.getByRole('row', { name: /North older/ })).toBeVisible();

  await page.evaluate(() => window.handleStale());
  await expect(page.getByRole('dialog')).toContainText('Fresh result');
  await expect(page.getByRole('dialog')).not.toContainText('Stale result');
  await page.keyboard.press('Escape');

  await page.evaluate(() => window.north.setView('build-order'));
  await expect(main.locator('.aiur-bo-graph-node')).toHaveCount(2);
  await main.getByRole('button', { name: 'North planning' }).press('Enter');
  await expect(page.getByRole('dialog')).toContainText('Planning brief');
  await page.keyboard.press('Escape');
  await expect(main.getByRole('button', { name: 'North planning' })).toBeFocused();

  await page.evaluate(() => window.north.dispose());
  await expect(main.locator('.aiur-build-activity')).toHaveCount(0);
  await other.getByRole('row', { name: /South live/ }).click();
  await expect(page.getByRole('dialog')).toContainText('South detail');
  assert.deepEqual(await page.evaluate(() => window.activated), [
    'org/north#42', 'org/north#pack:work/PLAN', 'org/north#42', 'org/north#pack:work/PLAN', 'org/south#42',
  ]);
  await page.setViewportSize({ width: 390, height: 844 });
  const panel = await page.getByRole('dialog').boundingBox();
  assert(panel && panel.width <= 390);
  assert.deepEqual(browserErrors, []);
  console.log('Packed host passed isolated roots, List, Kanban, Timeline, Build Order, scope-qualified selection, pagination and modal checks');
} finally {
  await browser?.close();
  server?.close();
  await rm(scratch, { recursive: true, force: true });
}
