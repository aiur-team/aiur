import { loadFeatureSpan } from './features.js';
// Port of design build.js:1091–1127; real-data differences follow C10-T02.
import { S, ctx, fx, onReset, FKEYS } from './state.js';
import { $, $$, esc } from './dom.js';
import { writeURL } from './url.js';
import { I } from './icons.js';
import { AST } from './now-state.js';
import { modelInfo } from './agents.js';
import { LOGOS } from './logos.js';
import { NP, colKey, tstate } from './match.js';
import { syncAst } from './band.js';
import { stageChip, stageNote, stageOptions } from './workflow.js';
export { syncAst } from './band.js';

export const rowOk = (state, t) => (!state.f.lane.length || state.f.lane.includes(colKey(t))) && (tstate(t) !== NP || state.f.tstate.includes(NP)) && featureOk(state, t);
// An epic row's click fills the feature filter with the epic's features, so the graph and the
// ticket list lay out only their tickets. A single-feature focus stays separate (`S.feature`).
const featureOk = (state, t) => { const want = state.f.feature || []; return !want.length || want.includes(t.feature) || (t.also || []).some(f => want.includes(f)); };
export const layoutKey = state => state.f.lane.join(',') + (state.f.tstate.includes(NP) ? '|np' : '') + '|f:' + (state.f.feature || []).join(',');
let lastKey = '';
export const setLastKey = key => { lastKey = key; };
onReset(() => { lastKey = ''; });
const selected = k => k === 'feature' ? (S.feature ? [S.feature] : S.f.feature) : S.f[k];
const ticketOptions = [['merged', 'Merged', 'merged'], ['failed', 'Failed', 'failed'], ['in progress', 'In progress', 'active'], ['queued', 'Queued', 'queued'], ['held', 'Held', 'held'], ['blocked', 'Blocked', 'blocked'], ['open', 'Not queued', 'open']];
// Same merged/total source as the Features list rows.
function featureOption(f, bars) {
  const bar = bars?.find(b => b.key === f.key);
  return [f.key, f.label + '  ' + (bar ? Math.floor(bar.merged * 100 / bar.total) + '%' : '—'), null, f.hue, null, null, bar ? bar.merged + ' of ' + bar.total + ' merged' : 'unknown'];
}
// shortcut: row-only diffs refresh open options on the next render; revisit for live option updates.
export function FOPTS() {
  const D = ctx.D ?? { all: [], hist: [], features: {}, lanes: {}, order: [], counts: {} };
  const models = [...new Set([...D.all.map(t => t.agent?.model), ...S.f.model])].filter(k => typeof k === 'string' && k && !Object.hasOwn(LOGOS, k)).sort();
  const features = Object.values(D.features).filter(f => f.stats?.total > 0 || !f.stats || f.key === S.feature)
    .sort((a, b) => (a.from ?? 0) - (b.from ?? 0) || a.key.localeCompare(b.key));
  const recent = features.filter(f => f.stats?.total > 0 || !f.stats).slice(-6);
  const current = Object.hasOwn(D.features, S.feature) ? D.features[S.feature] : null;
  if (current && !recent.includes(current)) recent.push(current);
  const lanes = D.order.filter(k => (D.counts == null || D.counts[k] > 0) && Object.hasOwn(D.lanes, k));
  for (const k of S.f.lane) if (!lanes.includes(k)) lanes.push(k);
  const tickets = [...ticketOptions];
  if (D.hist.some(t => t.status === 'not_planned') || S.f.tstate.includes(NP)) tickets.push([NP, 'Not planned', 'np']);
  return {
    model: { label: 'Model', opts: Object.keys(LOGOS).map(k => [k, modelInfo(k).name, LOGOS[k].src]).concat(models.map(k => [k, modelInfo(k).name, null, null, null, modelInfo(k).mono])) },
    feature: { label: 'Feature', opts: recent.map(f => featureOption(f, D.feature_progress?.bars)).concat(S.feature && !current ? [[S.feature, S.feature]] : []) },
    lane: { label: 'Lane', opts: lanes.map(k => [k, D.lanes[k]?.label ?? k, null, D.lanes[k]?.unsorted ? null : D.lanes[k]?.hue]) },
    tstate: { label: 'Ticket', opts: tickets.map(o => [o[0], o[1], null, null, o[2]]) },
    stage: { label: 'Stage', opts: stageOptions() },
    astate: { label: 'Agent', opts: Object.keys(AST).map(v => [v, AST[v].label, null, null, AST[v].cls]).concat([['none', 'No agent', null, null, 'open']]) },
  };
}
function optionHTML(o, k) {
  return '<button class="bd-opt' + (o[4] ? ' lst st-' + o[4] : '') + (selected(k).includes(o[0]) ? ' on' : '') + '" type="button" data-o="' + esc(o[0]) + '" aria-pressed="' + selected(k).includes(o[0]) + '"' + (o[6] ? ' title="' + esc(o[6]) + '"' : '') + '>' + (o[4] ? '<u></u>' : '') + (o[2] ? '<img src="' + esc(o[2]) + '" alt="">' : Number.isFinite(o[3]) ? '<i style="background:oklch(.66 .14 ' + o[3] + ')"></i>' : o[5] ? '<span class="ax-mono" aria-hidden="true">' + esc(o[5]) + '</span>' : '') + esc(o[1]) + '</button>';
}
export function renderFilters() {
  const host = $('#bd-filters', ctx.root); if (!host) return;
  const O = FOPTS(), active = host.contains(document.activeElement) ? document.activeElement : null;
  const attr = active?.hasAttribute('data-o') ? 'data-o' : 'data-g', value = active?.getAttribute(attr), group = active?.dataset.g || S.pop;
  let html = I.filter;
  FKEYS.forEach(k => {
    if (k === 'stage' && !stageChip()) return;
    const n = k === 'feature' ? (fx.activeFeature() ? 1 : S.f.feature.length) : selected(k).length;
    html += '<button class="bd-fg' + (n ? ' has' : '') + (S.pop === k ? ' open' : '') + '" type="button" data-g="' + k + '" aria-expanded="' + (S.pop === k) + '"' + (S.pop === k ? ' aria-controls="bd-pop"' : '') + '>' + O[k].label + (n ? ' <b>' + n + '</b>' : '') + I.chev + '</button>';
  });
  if (FKEYS.some(k => selected(k).length)) html += '<button class="bd-fclear" type="button" id="bd-fclr">Clear</button>';
  if (S.pop) html += '<div class="bd-pop" id="bd-pop" role="group" aria-label="' + O[S.pop].label + '">' + O[S.pop].opts.map(o => optionHTML(o, S.pop)).join('') + (S.pop === 'stage' && stageNote() ? '<p class="bd-wf-note" role="status">' + stageNote() + '</p>' : '') + '</div>';
  host.innerHTML = html;
  $$('[data-g]', host).forEach(b => b.onclick = e => { e.stopPropagation(); S.pop = S.pop === b.dataset.g ? null : b.dataset.g; renderFilters(); });
  const clr = $('#bd-fclr', host);
  if (clr) clr.onclick = () => { FKEYS.forEach(k => S.f[k] = []); S.pop = null; if (S.feature) setFeature(null); else filtersChanged(); };
  const pop = $('#bd-pop', host);
  if (pop) {
    pop.style.left = $('[data-g="' + S.pop + '"]', host).offsetLeft + 'px';
    $$('[data-o]', pop).forEach(b => b.onclick = e => {
      e.stopPropagation(); const k = S.pop, v = b.dataset.o;
      if (k === 'feature') { S.pop = null; setFeature(S.feature === v ? null : v); $('[data-g="feature"]', host)?.focus(); return; }
      S.f[k] = S.f[k].includes(v) ? S.f[k].filter(x => x !== v) : S.f[k].concat(v); filtersChanged();
    });
  }
  if (value != null) ($('[' + attr + '="' + CSS.escape(value) + '"]', host) || $('[data-g="' + group + '"]', host))?.focus({ preventScroll: true });
  syncAst();
}
function changedLayout() {
  const key = layoutKey(S);
  if (ctx.D && key.split('|')[0] !== lastKey.split('|')[0]) ctx.D._fwd = null;
  return key !== lastKey;
}
export function filtersChanged() {
  writeURL(); renderFilters(); syncAst();
  const changed = changedLayout();
  if (S.loading || !ctx.D) return;
  if (S.view === 'list') fx.renderList(); else if (S.view === 'kanban') fx.renderKanban(); else if (changed) fx.relayout(); else fx.decorateAll();
}
export function setFeature(k) {
  const wasCompact = S.feature && S.fmode === 'compact';
  S.feature = k; S.f.feature = []; if (!k) S.fmode = 'focus';
  writeURL(); fx.renderFeatures(); renderFilters();
  if (S.loading || !ctx.D) return;
  const changed = changedLayout();
  if (S.view === 'list') fx.renderList();
  else if (S.view === 'kanban') fx.renderKanban();
  else if (changed || wasCompact || (k && S.fmode === 'compact')) fx.relayout(); else { fx.decorateAll(); fx.applyCols(fx.visibleCols()); }
  if (k) loadFeatureSpan(k);
}
Object.assign(fx, { renderFilters, filtersChanged, syncAst, setFeature });
