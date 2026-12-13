import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';

const home = new URL('../../../src/priv/static/build-home/', import.meta.url);
const buildOrder = new URL('../../../src/priv/static/aiur-build-order/', import.meta.url);
const dest = new URL('../dist/', import.meta.url);
await mkdir(dest, { recursive: true });

const files = ['contract', 'transport', 'render', 'index'];
for (const name of files) {
  const source = await readFile(new URL(`../src/${name}.mts`, import.meta.url), 'utf8');
  const code = stripTypeScriptTypes(source).replace(/[ \t]+$/gm, '').trimStart();
  await writeFile(new URL(`${name}.mjs`, dest), code);
}

const facade = `export { createKanbanBoard, kanbanSize } from './dashboard/kanban.js';
export { listHTML } from './dashboard/list.js';
export { renderTicketCard } from './dashboard/cards.js';
export { computeLayout, laneWidth, makeLabel, makeMark, placeMark } from './dashboard/layout.js';
export { edgeGeometry } from './dashboard/edges.js';
export { ganttExt } from './dashboard/gantt.js';
export { match } from './dashboard/match.js';
export { rowOk } from './dashboard/filters.js';
export { FKEYS } from './dashboard/state.js';
export { markBuildOrderTickets } from './dashboard/build-order-selection.js';
export { mountActivityViews } from './dashboard/view-mount.js';
import './build-order/index.js';
`;
await writeFile(new URL('canonical.mjs', dest), facade);
await cp(home, new URL('dashboard/', dest), { recursive: true });
await cp(buildOrder, new URL('build-order/', dest), { recursive: true });
await cp(new URL('../src/style.css', import.meta.url), new URL('style.css', dest));
