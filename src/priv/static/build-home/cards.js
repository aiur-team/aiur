import { isUnfiled, refText, queueText } from './unfiled.js';
import { activeFeature } from './features.js';
// Port of design build.js:807–877, 1543–1547; unknowns are explicit at the trust boundary.
import { S, ctx, fx, onReset } from './state.js';
import { esc } from './dom.js';
import { nowMs } from './clock.js';
import { fmtD, fmtT, fmtH, dayKey } from './util.js';
import { I } from './icons.js';
import { progress } from './now-state.js';
import { rowState, holdLinkHTML, agentClasses, glowHTML, logoHTML, lineLogoHTML, srHTML } from './agents.js';
import { colKey, match } from './match.js';
import { place } from './render.js';
import { cardLabel, labelCard } from './a11y.js';
import { estHours, estLabel } from './estimate.js';
import { decorateStage } from './workflow.js';

const CX = ['❶', '❷', '❸', '❹', '❺'], CXH = [145, 110, 80, 50, 25];
export const finite = (x, lo = 0, hi = Number.MAX_SAFE_INTEGER) => Number.isFinite(x) && x >= lo && x <= hi ? x : null;
const unk = (field, title) => '<span data-unknown="' + field + '" title="' + esc(title) + '">—</span>';
const number = (x, field, title) => finite(x) === null ? unk(field, title) : String(x);
let ageTick = false;
const warned = new Set();
onReset(() => { ageTick = false; warned.clear(); });
export function age(promoted) {
  const now = nowMs(), time = finite(promoted);
  if (now === null || time === null) return unk('promoted', 'Promotion time unknown');
  const minutes = Math.floor(Math.max(0, now - time) / 60000);
  return minutes < 1 ? 'just now' : minutes < 60 ? minutes + 'm ago' : minutes < 1440 ? Math.floor(minutes / 60) + 'h ago' : Math.floor(minutes / 1440) + 'd ago';
}
function promo(time) { return I.up + ' promoted ' + age(time); }
function rendered() { return [...ctx.R.values(), ...(ctx.L?.band.items ?? []).map(it => it.el)].filter(Boolean); }
function tickAges() {
  for (const el of rendered()) {
    const row = ctx.D.byId[el.dataset.id], cue = el.querySelector('.bd-q.promo');
    if (row && cue) cue.innerHTML = promo(row.cue?.promoted);
  }
}
export function alignActiveGlow(el) {
  const glow = el.querySelector('.bd-glow');
  if (!glow || !el.classList.contains('ag-active')) return;
  for (const animation of glow.getAnimations()) {
    if (animation.animationName === 'bdRot') animation.startTime = 0;
  }
}
function lane(key) {
  if (Object.hasOwn(ctx.D.lanes, key)) return ctx.D.lanes[key];
  if (!warned.has(key)) { console.warn('Unknown lane:', key); warned.add(key); }
  return { key: 'unsorted', unsorted: true };
}
export function cardDetail(it) {
  // A Kanban card's tier is the board's size choice, not a timeline geometry.
  if (it.kb) return it.det;
  const L = ctx.L;
  if (!it.gantt && !it.gt && !(S.view === 'gantt' && it.sec === 'hist')) return L.det;
  const fs = L.fs, tiers = ['bar', 'mini', 'line', 'full'];
  let i = it.h >= 8.8 * fs ? 3 : it.h >= 2.1 * fs ? 2 : it.h >= 20 ? 1 : 0;
  if ((it.lanes || 1) >= 3) i = Math.min(i, 1); else if ((it.lanes || 1) >= 2) i = Math.min(i, 2);
  return tiers[Math.min(i, tiers.indexOf(L.base))];
}
function complexity(t) {
  const cx = finite(t.cx, 1, 5), known = cx !== null && Number.isInteger(cx);
  const points = finite(t.pts) === null ? 'points unknown' : t.pts + ' pts';
  return '<span class="bd-cx' + (known ? '" style="--cxh:' + CXH[cx - 1] : ' unk') + '" title="' +
    (known ? 'Complexity ' + cx + '/5' : 'Complexity unknown') + ' · ' + points + '" aria-hidden="true">' + (known ? CX[cx - 1] : '—') + '</span>';
}
function trackPromotionAge() {
  if (!ageTick && ctx.life) { ctx.life.every(60000, tickAges); ageTick = true; }
}
function planContent(t, points, trackAge) {
  const c = t.cue || {}, cues = [];
  if (c.promoted != null && !isUnfiled(t)) {
    cues.push('<span class="bd-q promo">' + promo(c.promoted) + '</span>');
    trackAge?.();
  }
  if (c.held) cues.push('<span class="bd-q held" title="' + esc(c.held) + '">' + I.lock + ' held</span>');
  if (c.wait != null && !c.blockedChain) cues.push('<span class="bd-q">' + I.hourglass + ' waits on #' + number(c.wait, 'wait', 'Prerequisite unknown') + '</span>');
  if (c.capacity) cues.push('<span class="bd-q" title="' + esc(c.capacity) + '">' + I.hourglass + ' no authorized source</span>');
  if (c.blockedChain && !c.failed) cues.push('<span class="bd-q" style="color:var(--block-ink);border-color:var(--block-line)">' + I.warn + ' prereq chain failed</span>');
  if (t.override) cues.push('<span class="bd-q ovr" title="' + esc(t.override.reason) + '">' + I.pencil + ' estimate overridden</span>');
  const blocks = Array.isArray(c.failed?.blocks) ? c.failed.blocks : [];
  const body = c.failed ? '<div class="bd-alert">' + I.warn + '<span>Prereq #' + number(c.failed.by, 'failed.by', 'Prerequisite unknown') + ' failed' +
    (blocks.length ? ' · blocks ' + blocks.map(n => '#' + number(n, 'failed.blocks', 'Blocked ticket unknown')).join(' ') : '') + '</span></div>' :
    cues.length ? '<div class="bd-cues">' + cues.join('') + '</div>' : '';
  const label = isUnfiled(t) ? 'Not filed' : (t.qpos == null ? esc(queueText(t)) : 'Q' + number(t.qpos, 'qpos', 'Queue position unknown')) +
    (c.held ? ' · held' : c.failed ? ' · prereq failed' : c.wait ? ' · waiting' : ' · queued');
  return { body, status: '<div class="bd-status"><span>' + label + '</span><span>' + (estHours(t) === null ? unk('est', 'Estimate unknown') : estLabel(t)) + ' · ' + points + ' pts</span></div>' };
}
function historyContent(t, points, view) {
  const labels = { done: 'Merged', failed: 'Failed · closed', not_planned: 'Not planned', closed: 'Closed' };
  const label = Object.hasOwn(labels, t.status) ? labels[t.status] : 'State unknown';
  const end = finite(t.end, 0, 8640000000000000), recordedStart = finite(t.start, 0, 8640000000000000);
  const start = end === null || recordedStart === null ? recordedStart : Math.min(recordedStart, end);
  const hrs = end !== null && start !== null ? Math.max(0, end - start) / 3600000 : null;
  let body = '', value = end === null ? unk('end', 'Close time unknown') : fmtD(end);
  if (view === 'gantt') {
    value = hrs === null ? unk('duration', 'Duration unknown') : fmtH(hrs);
    body = '<div class="bd-time">' + (start === null ? 'Start unknown' : fmtD(start) + ' ' + fmtT(start)) + '<br>→ ' +
      (end === null ? unk('end', 'Close time unknown') : (dayKey(start) === dayKey(end) ? '' : fmtD(end) + ' ') + fmtT(end)) +
      '</div><div class="bd-badges"><span class="h">' + value + '</span><span>' + points + ' pts</span></div>';
    return { body, status: '' };
  }
  return { body, status: '<div class="bd-status"><span>' + label + '</span><span>' + value + '</span></div>' };
}
export function makeCard(it) {
  return renderTicketCard(it, {
    lane: lane(colKey(it.t)), detail: cardDetail(it), view: S.view, snapshot: ctx.snap,
    fontSize: ctx.L?.fs, decorate, trackAge: trackPromotionAge,
  });
}

/** Render the same ticket card for a dashboard or isolated host context. */
export function renderTicketCard(it, model) {
  const t = it.t, e = model.lane, det = model.detail, ag = rowState(t), cls = agentClasses(t, det);
  const pg = t.sec === 'now' ? progress(finite(t.pct, 0, 100)) : null;
  const el = document.createElement('div');
  const startUnknown = it.startUnknown || (model.view === 'gantt' && t.sec === 'hist' && t.start == null);
  const estUnknown = it.estUnknown || (model.view === 'gantt' && t.sec === 'now' && estHours(t) === null);
  el._it = it; el.dataset.id = t.id; el.tabIndex = -1;
  el.className = 'bd-card ' + det + ' ' + t.sec + (t.status === 'failed' ? ' failed' : '') + (cls.ag ? ' ' + cls.ag : '') +
    (startUnknown ? ' start-unknown' : '') + (estUnknown ? ' est-unknown' : '') + (it.ghost ? ' ghost' : '') + (e.unsorted ? ' unsorted' : '') + (it.gantt ? ' gplan' : '') +
    (t.sec === 'plan' && (t.cue?.failed || t.cue?.blockedChain) ? ' blk' : '') + (cls.hasAg ? ' has-ag' : '') + (t.status === 'not_planned' ? ' np' : '');
  if (t.sec === 'hist' && t.status === 'done') el.classList.add('completed');
  const hue = finite(e.hue, 0, 360);
  if (hue !== null) el.style.setProperty('--h', hue);
  if (e.unsorted && hue === null) el.style.setProperty('--ec', 'var(--muted)');
  if (pg?.known) { el.style.setProperty('--pct', t.pct + '%'); el.style.setProperty('--ph', Math.round(42 + t.pct * 1.03)); }
  if (!it.kb && ((det === 'mini' && it.h > 34) || (det === 'line' && it.h > 3.2 * model.fontSize))) el.classList.add('tall');
  const glow = glowHTML(t), sr = srHTML(t, model.snapshot);
  const id = isUnfiled(t) ? '<span title="Not filed yet">—</span>' : '#' + number(t.num, 'num', 'Ticket number unknown');
  const tip = refText(t) + ' · ' + t.title + (ag ? ' · ' + ag.label : '') + (startUnknown ? ' · start unknown' : '') + (estUnknown ? ' · estimate unknown' : '') + (t.dispatch_wait ? ' · ' + t.dispatch_wait : '');
  const bar = pg?.known ? '<span class="bd-bar"><i style="width:' + finite(t.pct, 0, 100) + '%"></i></span>' : '';
  if (det === 'bar') el.innerHTML = glow + '<div class="bd-in" title="' + esc(tip) + '">' + sr + '</div>';
  else if (det === 'line' || det === 'mini') el.innerHTML = glow + '<div class="bd-in" title="' + esc(tip) + '">' + sr + '<span class="bd-dot"></span><span class="bd-id">' + id + '</span>' +
    (det === 'line' ? '<span class="bd-title">' + esc(t.title) + '</span>' + (t.sec === 'now' ? lineLogoHTML(t) + bar : t.status === 'failed' ? '<span class="bd-lx">' + I.warn + '</span>' : '') : '') + '</div>';
  else {
    const top = '<div class="bd-top"><span class="bd-ic">' + I[t.type === 'bug' ? 'bug' : t.type === 'docs' ? 'docs' : t.type === 'chore' ? 'chore' : e.key === 'design' ? 'pen' : 'feature'] +
      '</span><span class="bd-id">' + id + '</span>' + complexity(t) + '</div>';
    const points = number(t.pts, 'pts', 'Points unknown');
    let body = '', status = '';
    if (t.sec === 'hist') ({ body, status } = historyContent(t, points, model.view));
    else if (t.sec === 'now') status = '<div class="bd-status"><span>' + (holdLinkHTML(t) || (ag.cls ? ag.label : '<span data-unknown="state" title="State unknown">' + ag.label + '</span>')) + '</span><span>' + (pg.known ? pg.text : unk('pct', 'Progress unknown')) + '</span></div>' + bar;
    else if (t.sec === 'plan') ({ body, status } = planContent(t, points, model.trackAge));
    else status = '<div class="bd-status"><span>Open · not queued</span><span>' + points + ' pts</span></div>';
    const wait = t.dispatch_wait ? '<div class="bd-cues"><span class="bd-q" title="' + esc(t.dispatch_wait) + '">' + I.hourglass + ' ' + esc(t.dispatch_wait) + '</span></div>' : '';
    el.innerHTML = glow + '<div class="bd-in"' + (startUnknown || estUnknown ? ' title="' + esc(tip) + '"' : '') + '>' + sr + top + '<div class="bd-title">' + esc(t.title) + '</div>' + wait + body + status + '</div>' + logoHTML(t, det);
  }
  el.querySelector('.bd-hold')?.addEventListener('click', event => event.stopPropagation());
  el.querySelector('.bd-hold')?.addEventListener('keydown', event => event.stopPropagation());
  el.setAttribute('role', 'button');
  if (model.decorate) model.decorate(el);
  else el.setAttribute('aria-label', cardLabel(t, model.snapshot, el));
  return el;
}
export function decorate(el) {
  const t = ctx.D.byId[el.dataset.id], F = activeFeature();
  if (!t) return;
  const inFeat = F && t.feature === F, also = F && !inFeat && t.also.includes(F), ghost = el.classList.contains('ghost');
  el.classList.toggle('dim', !match(t) || (!!F && S.fmode === 'focus' && !inFeat && !also && !ghost));
  el.classList.toggle('also', !!also); el.classList.toggle('feat-on', !!inFeat); decorateStage(el);
  const hue = F && Object.hasOwn(ctx.D.features, F) ? finite(ctx.D.features[F].hue, 0, 360) : null;
  if (hue !== null) el.style.setProperty('--fh', hue); else el.style.removeProperty('--fh');
  labelCard(el);
}
export function decorateAll() { rendered().forEach(decorate); fx.drawEdgesSoon(10); }
export function refreshTicket(id) {
  if (!ctx.L) return;
  for (const it of ctx.L.band.items) if (it.t.id === id && ctx.D.byId[id]) {
    it.t = ctx.D.byId[id];
    const el = makeCard(it);
    el.classList.add('noanim'); place(el, it);
    it.el?.replaceWith(el); it.el = el; alignActiveGlow(el);
  }
  fx.drawEdgesSoon(30);
}
Object.assign(fx, { makeCard, decorateAll, refreshTicket, tickCardAges: tickAges, alignActiveGlow });
