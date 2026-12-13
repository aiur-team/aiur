import { test } from 'node:test';
import assert from 'node:assert/strict';
import { P, priorityHTML, stepTarget, applyQueueOrder, renderPriority } from '../../priv/static/build-home/priority.js';
import { resetState, ctx } from '../../priv/static/build-home/state.js';

const sets = [
  { name: 'first', kind: 'list', held: false, completed: 2, total: 4 },
  { name: 'later', kind: 'build_order', held: true, completed: null, total: 3 },
];
const model = patch => ({ state: 'ok', reason: null, sets, pending: null, note: '', ...patch });
const rows = html => [...html.matchAll(/data-set="([^"]+)"/g)].map(match => match[1]);
const row = (html, name) => html.match(new RegExp(`<div class="lr[^"]*pr-row[^"]*"[^>]*data-set="${name}"[\\s\\S]*?</div>`))[0];

test('moves stop at either end of the rank order', () => {
  assert.equal(stepTarget(sets, 'first', -1), null);
  assert.equal(stepTarget(sets, 'first', 1), 1);
  assert.equal(stepTarget(sets, 'later', -1), 0);
  assert.equal(stepTarget(sets, 'later', 1), null);
  assert.equal(stepTarget(sets, 'missing', 1), null);
});

test('rows keep the stored rank order with their priority position', () => {
  const html = priorityHTML(model(), true);
  assert.deepEqual(rows(html), ['first', 'later']);
  assert.match(row(html, 'later'), /aria-label="later, priority 2 of 2, held"/);
});

test('unknown progress renders a dash and an empty track, never zero', () => {
  const later = row(priorityHTML(model(), true), 'later');
  assert.match(later, /class="fp-count" role="cell">—</);
  assert.match(later, /aria-label="Progress unknown"/);
  assert.doesNotMatch(later, /width:/);
  assert.match(row(priorityHTML(model(), true), 'first'), /2\/4/);
});

test('writable rows drag and move by keyboard; read-only rows do not', () => {
  const writable = priorityHTML(model(), true), readOnly = priorityHTML(model(), false);
  assert.match(row(writable, 'first'), /draggable="true" aria-keyshortcuts="Alt\+ArrowUp Alt\+ArrowDown"/);
  assert.match(row(writable, 'first'), /aria-label="Move first up" disabled/);
  assert.doesNotMatch(row(writable, 'first'), /aria-label="Move first down" disabled/);
  assert.doesNotMatch(readOnly, /draggable|pr-mv/);
  assert.match(readOnly, /Read-only dashboard: change this order with aiur queue order/);
});

test('loading and unavailable queues say so instead of listing nothing', () => {
  assert.match(priorityHTML(model({ state: 'loading', sets: [] }), true), /Loading build queue…/);
  assert.match(priorityHTML(model({ state: 'unavailable', reason: 'disabled', sets: [] }), true), /Build queue unavailable · disabled/);
});

test('a move result adopts the order the queue stored and announces it', () => {
  resetState();
  applyQueueOrder({ v: 1, kind: 'queue-order-result', name: 'later', ok: true, sets: { state: 'ok', sets: [sets[1], sets[0]] } });
  assert.deepEqual(P.sets.map(set => set.name), ['later', 'first']);
  assert.equal(P.note, 'Moved later to priority 1 of 2');
  applyQueueOrder({ v: 1, kind: 'queue-order-result', name: 'first', ok: false, reason: 'not_found', sets: { state: 'ok', sets } });
  assert.equal(P.note, 'Could not move first · not_found');
  assert.equal(P.pending, null);
});

test('a late reply from an older queue read never replaces a newer one', async () => {
  resetState();
  const replies = [];
  ctx.life = { disposed: false, on() {} };
  ctx.push = () => new Promise(resolve => replies.push(resolve));
  renderPriority(); // no payload clock yet, so each render reads the queue
  renderPriority();
  assert.equal(replies.length, 2);
  replies[1]({ state: 'ok', sets });
  replies[0]({ state: 'unavailable', reason: 'disabled', sets: [] });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(P.state, 'ok');
  assert.deepEqual(P.sets.map(set => set.name), ['first', 'later']);
});
