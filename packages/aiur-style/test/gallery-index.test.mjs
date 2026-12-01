import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// Each component stylesheet names the gallery page that shows it; null marks a non-component entry point.
const pages = {
  'banner.css': 'index.html', 'base.css': null, 'button.css': 'index.html', 'card.css': 'card.html',
  'chat.css': 'chat.html', 'chip.css': 'chip.html', 'command.css': 'command.html', 'dashboard-button.css': null,
  'dashboard-shell.css': 'shell.html', 'dialog.css': 'dialog.html', 'empty.css': 'empty.html', 'features.css': 'content.html',
  'field.css': 'field.html', 'focus.css': null, 'fonts.css': null, 'footer.css': 'index.html', 'form.css': 'form.html',
  'meter.css': 'meter.html', 'orb.css': 'orb.html', 'page.css': 'shell.html', 'prose.css': 'content.html',
  'scrollcue.css': 'content.html', 'shell.css': 'shell.html', 'stages.css': 'stages.html', 'table.css': 'table.html',
  'tabs.css': 'command.html', 'theme-toggle.css': 'topbar.html', 'timeline.css': 'timeline.html', 'toast.css': 'toast.html',
  'topbar.css': 'topbar.html', 'vitepress.css': null,
};

test('every component stylesheet has a gallery page linked from the components index', () => {
  const index = readFileSync(join(root, 'gallery/components.html'), 'utf8');
  const sources = readdirSync(join(root, 'src/css')).filter(file => file.endsWith('.css')).sort();
  assert.deepEqual(sources, Object.keys(pages).sort(), 'Add the new stylesheet and its gallery page to this map');
  for (const [css, page] of Object.entries(pages)) {
    if (!page) continue;
    assert.ok(existsSync(join(root, 'gallery', page)), `${css}: missing gallery/${page}`);
    if (page !== 'index.html') assert.match(index, new RegExp(`href="${page}"`), `${css}: ${page} is not linked`);
  }
});

test('each new component page shows every class and variant its stylesheet defines', () => {
  for (const name of ['chip', 'card', 'table', 'meter', 'timeline', 'stages', 'chat', 'orb', 'form', 'dialog', 'toast', 'empty']) {
    const css = readFileSync(join(root, 'src/css', `${name}.css`), 'utf8');
    const html = readFileSync(join(root, 'gallery', `${name}.html`), 'utf8');
    const used = new Set(Array.from(html.matchAll(/class="([^"]*)"/g), match => match[1].split(/\s+/)).flat());
    for (const [, cls] of css.matchAll(/\.(aiur-[a-z0-9_-]+)/g)) assert.ok(used.has(cls), `${name}.html does not show .${cls}`);
  }
});
