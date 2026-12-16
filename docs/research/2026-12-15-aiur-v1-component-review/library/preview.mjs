// Build the research snapshot only. No files are emitted under website/.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildTokens } from '../../../../packages/aiur-style/src/tokens/build.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../../../..');
const out = join(here, 'dist');
const copy = (from, to) => cpSync(join(repo, from), join(out, to), { recursive: true });

function assembleCatalog() {
  const read = name => JSON.parse(readFileSync(join(here, 'src', name + '.json'), 'utf8'));
  const catalog = read('catalog');
  const policies = read('policies');
  for (const key of Object.keys(policies)) {
    if (Object.hasOwn(catalog, key)) throw new Error('Duplicate catalog key ' + key);
  }
  writeFileSync(join(out, 'catalog.json'), JSON.stringify({ ...catalog, ...policies }));
  mkdirSync(join(out, 'components'), { recursive: true });
}

function sharedAssets() {
  buildTokens(out);
  copy('packages/aiur-style/src/css/fonts.css', 'fonts.css');
  copy('packages/aiur-style/fonts', 'fonts');
  copy('packages/aiur-style/assets/aiur-logo.png', 'images/aiur-logo.png');
  copy('website/public/heroicons-LICENSE.txt', 'heroicons-LICENSE.txt');
  copy('website/src/home/families.css', 'families.css');
  for (const file of ['contract', 'graph', 'html', 'parse', 'styles']) {
    copy('packages/aiur-build-order/src/' + file + '.js', 'aiur-build-order/' + file + '.js');
  }
  for (const file of ['glyphs.js', 'settings.js', 'settings.css', 'trials.js',
    'factories.js', 'compare.js', 'examples.js', 'fleet.js']) {
    copy('website/src/home/' + file, 'home/' + file);
  }
}

function screenshots() {
  copy('docs/design/build-kanban/design.png', 'images/prototype.png');
  copy('docs/design/build-kanban/build-home-phone.png', 'images/build-phone.png');
  copy('docs/design/executor-chat-pane/design.png', 'images/chat-prototype.png');
  copy('docs/design/executor-chat-pane/footer-1440.png', 'images/chat-implemented.png');
  for (const name of ['build-dark', 'commands-dark', 'streamdeck-dark']) {
    copy('website/public/images/dashboard/' + name + '.png', 'images/' + name + '.png');
  }
}

function generateAndCheck() {
  cpSync(join(here, 'src'), out, { recursive: true, filter: name => extname(name) !== '.json' });
  assembleCatalog();
  sharedAssets();
  screenshots();
  for (const name of ['catalog', 'plan', 'study', 'skill-study', 'mcp-preview', 'factory-trial']) {
    const flags = ['catalog', 'plan'].includes(name) ? ['--write'] : [];
    execFileSync(process.execPath, [join(here, 'scripts', name + '.mjs'), ...flags], { stdio: 'inherit' });
  }
}

function serve() {
  const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript',
    '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.txt': 'text/plain' };
  const files = new Map();
  for (const entry of readdirSync(out, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !types[extname(entry.name)]) continue;
    const file = join(entry.parentPath, entry.name);
    files.set(file.slice(out.length).replaceAll('\\', '/'), file);
  }
  files.set('/', files.get('/index.html'));
  const server = createServer((request, response) => {
    const file = files.get(request.url.split('?')[0]);
    if (!file) return response.writeHead(404).end();
    response.writeHead(200, { 'Content-Type': types[extname(file)], 'Cache-Control': 'no-store' });
    response.end(readFileSync(file));
  });
  server.listen(0, '127.0.0.1', () => console.log('Open http://127.0.0.1:' + server.address().port + '/'));
}

generateAndCheck();
if (!process.argv.includes('--check')) serve();
