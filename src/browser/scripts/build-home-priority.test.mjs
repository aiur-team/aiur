import { test } from 'node:test';
import assert from 'node:assert/strict';
import { P, priorityHTML, stepTarget, applyQueueOrder, renderPriority, thumbHTML } from '../../priv/static/build-home/priority.js';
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

const feature = images => ({ name: 'f4-home', kind: 'list', held: false, completed: 1, total: 2, tickets: [{ number: 11, state: 'ready' }, { number: 12, state: 'in_review' }], images });
const shots = [{ url: '/commands/dec-new/media/med_new', ticket: '12', alt: 'Home mock' }, { url: '/commands/dec-old/media/med_old', ticket: '11', alt: null }];

test('a feature row leads with its newest image', () => {
  const html = thumbHTML(feature(shots));
  assert.match(html, /<img src="\/commands\/dec-new\/media\/med_new" alt="Home mock"/);
  assert.doesNotMatch(html, /med_old/);
  assert.match(row(priorityHTML(model({ sets: [feature(shots)] }), true), 'f4-home'), /pr-thumb"><img src="\/commands\/dec-new/);
});

test('no imagery yet and unreadable imagery are different empty states', () => {
  assert.match(thumbHTML(feature([])), /pr-empty[^>]*><b>No mock yet</);
  assert.match(thumbHTML(feature(null)), /pr-empty[^>]*><b>Imagery unavailable</);
  assert.match(priorityHTML(model({ sets: [feature(null)] }), true), /images unknown · 2 tickets/);
  assert.match(priorityHTML(model({ sets: [feature([])] }), true), /0 images · 2 tickets/);
});

test('an open feature lists every image and its tickets under its row; a closed one does not', () => {
  const title = n => ({ 11: 'Draw the home', 12: 'Ship the home' })[n];
  const closed = priorityHTML(model({ sets: [feature(shots)] }), true, title);
  assert.match(closed, /aria-expanded="false"/);
  assert.doesNotMatch(closed, /pr-detail/);
  const open = priorityHTML(model({ sets: [feature(shots)], open: 'f4-home' }), true, title);
  assert.match(open, /aria-expanded="true"/);
  const detail = open.slice(open.indexOf('pr-detail'));
  assert.deepEqual([...detail.matchAll(/class="pr-shot" href="([^"]+)"/g)].map(m => m[1]), ['/commands/dec-new/media/med_new', '/commands/dec-old/media/med_old']);
  assert.match(detail, /data-ticket="11"><b>#11<\/b> <span>Draw the home<\/span><em>ready<\/em>/);
  assert.match(detail, /data-ticket="12"><b>#12<\/b> <span>Ship the home<\/span><em>in review<\/em>/);
});
