// The Priority list: build queue sets in rank order. A drag, Alt+Arrow or a move button sends
// `queue-order`, the same queue mutation as `aiur queue order NAME --to POS`; the reply carries
// the sets as stored, so the page never shows an order the queue does not hold.
import { S, ctx, fx, onReset } from './state.js';
import { esc } from './dom.js';
import { nowMs } from './clock.js';
import { headRow, capRow, fpBar } from './list.js';

const STALE_MS = 10_000;
export const P = { state: 'loading', reason: null, sets: [], at: null, pending: null, note: '', focus: null };
onReset(() => Object.assign(P, { state: 'loading', reason: null, sets: [], at: null, pending: null, note: '', focus: null }));

// The rank position one step up or down, or null at either end.
export function stepTarget(sets, name, delta) {
  const from = sets.findIndex(set => set.name === name), to = from + delta;
  return from < 0 || to < 0 || to >= sets.length ? null : to;
}

export function priorityHTML(model, writable) {
  const n = model.sets.length;
  const row = (set, i) => {
    const known = Number.isInteger(set.completed) && Number.isInteger(set.total);
    // Unknown progress keeps an empty track and a dash, never a zero.
    const bar = known ? fpBar(set.completed, set.total, set.total > 0 && set.completed === set.total ? ' done' : '', 'done')
      : '<span class="fp-bar" role="img" aria-label="Progress unknown"></span>';
    const mv = (delta, glyph, word) => writable
      ? `<button type="button" class="pr-mv" data-mv="${delta}" aria-label="Move ${esc(set.name)} ${word}"${stepTarget(model.sets, set.name, delta) === null || model.pending ? ' disabled' : ''}>${glyph}</button>` : '';
    return `<div class="lr fp-grid fp-row pr-row${model.pending === set.name ? ' pr-busy' : ''}" role="row" tabindex="0" data-set="${esc(set.name)}"` +
      (writable ? ' draggable="true" aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"' : '') +
      ` aria-label="${esc(set.name)}, priority ${i + 1} of ${n}${set.held ? ', held' : ''}">` +
      `<span class="fp-name" role="cell">${mv(-1, '↑', 'up')}${mv(1, '↓', 'down')}<b class="pr-pos">${i + 1}</b> <span title="${esc(set.name)}">${esc(set.name)}</span></span>` +
      `<span class="fp-pg" role="cell">${bar}</span>` +
      `<span class="fp-count" role="cell">${known ? set.completed + '/' + set.total : '—'}</span>` +
      `<span class="fp-left" role="cell">${set.held ? 'Held' : esc(String(set.kind).replace('_', ' '))}</span></div>`;
  };
  const body = model.state === 'loading' ? capRow('Loading build queue…')
    : model.state === 'unavailable' ? capRow('Build queue unavailable · ' + (model.reason || 'unknown cause'))
      : n ? model.sets.map(row).join('') : capRow('No build queue sets');
  const help = writable ? 'Drag a set, or press Alt+↑ / Alt+↓ on it, to change dispatch priority. This is the order aiur queue order sets.'
    : 'Read-only dashboard: change this order with aiur queue order.';
  return '<div class="bd-list fp-list pr-list" role="table" aria-label="Build queue priority" tabindex="-1">' +
    headRow('fp-grid', [['fp-name', 'Set'], ['fp-pg', 'Progress'], ['fp-count', 'Done'], ['fp-left', 'Kind']]) +
    body + capRow(help, ' fp-sum') + '</div><div class="pr-live" role="status" aria-live="polite">' + esc(model.note) + '</div>';
}

const writable = () => ctx.snap?.writable === true;
const current = () => S.view === 'list' && S.list === 'priority' && ctx.vp;

function paint() {
  if (!current()) return;
  ctx.vp.innerHTML = priorityHTML(P, writable());
  wire(ctx.vp);
  if (P.focus) { ctx.vp.querySelector(`.pr-row[data-set="${CSS.escape(P.focus)}"]`)?.focus({ preventScroll: true }); P.focus = null; }
}

// Only the newest read may land: an older reply arriving late would repaint a stale queue.
let reads = 0;
function load() {
  P.at = nowMs();
  const life = ctx.life, read = ++reads;
  ctx.push('queue-sets', {}).then(reply => {
    if (ctx.life !== life || life.disposed || read !== reads) return;
    applySets(reply);
    paint();
  }, () => {});
}

function applySets(msg) {
  P.state = msg?.state === 'ok' ? 'ok' : 'unavailable';
  P.reason = msg?.reason ?? null;
  P.sets = Array.isArray(msg?.sets) ? msg.sets : [];
}

function move(name, to) {
  if (P.pending || to === null) return;
  P.pending = name; P.focus = name; P.note = 'Moving ' + name + '…';
  paint();
  ctx.push('queue-order', { name, to }).then(reply => {
    if (reply?.kind !== 'error') return;
    P.pending = null; P.focus = name; P.note = 'Could not move ' + name + ' · ' + reply.reason;
    paint();
  }, () => {});
}

export function applyQueueOrder(msg) {
  if (msg?.v !== 1 || msg.kind !== 'queue-order-result') return;
  applySets(msg.sets); P.at = nowMs(); P.pending = null; P.focus = msg.name;
  const at = P.sets.findIndex(set => set.name === msg.name);
  P.note = msg.ok ? `Moved ${msg.name} to priority ${at + 1} of ${P.sets.length}` : `Could not move ${msg.name} · ${msg.reason}`;
  paint();
}

let wired = null;
onReset(() => { wired = null; });
function wire(vp) {
  if (wired === vp) return;
  wired = vp;
  let drag = null;
  const rowOf = e => current() && e.target.closest?.('.pr-row[data-set]');
  ctx.life.on(vp, 'click', e => {
    const button = e.target.closest('.pr-mv'), row = button && rowOf(e);
    if (row) move(row.dataset.set, stepTarget(P.sets, row.dataset.set, +button.dataset.mv));
  });
  ctx.life.on(vp, 'keydown', e => {
    const row = rowOf(e);
    if (!row || !writable() || !e.altKey || !['ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    move(row.dataset.set, stepTarget(P.sets, row.dataset.set, e.key === 'ArrowUp' ? -1 : 1));
  });
  ctx.life.on(vp, 'dragstart', e => {
    const row = rowOf(e); if (!row) return;
    drag = row.dataset.set; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', drag);
  });
  ctx.life.on(vp, 'dragover', e => {
    const row = rowOf(e); if (!row || drag === null) return;
    e.preventDefault();
    vp.querySelectorAll('.pr-over').forEach(el => el !== row && el.classList.remove('pr-over'));
    row.classList.add('pr-over');
  });
  ctx.life.on(vp, 'drop', e => {
    const row = rowOf(e); if (!row || drag === null) return;
    e.preventDefault();
    const to = P.sets.findIndex(set => set.name === row.dataset.set);
    if (row.dataset.set !== drag && to >= 0) move(drag, to);
  });
  ctx.life.on(vp, 'dragend', () => { drag = null; vp.querySelectorAll('.pr-over').forEach(el => el.classList.remove('pr-over')); });
}

export function renderPriority() {
  // ponytail: the list re-reads the queue on entry and at most every 10 s of re-render; a push on
  // build_queue:changed would make CLI moves appear without a re-render.
  // No payload clock yet, or no prior read: read the queue now.
  const now = nowMs();
  if (!P.pending && (now === null || P.at === null || now - P.at > STALE_MS)) load();
  paint();
}

Object.assign(fx, { renderPriority });
