// Workflow stage markers and the Stage filter on Build nodes (#8852). The LiveView pushes
// `build-workflows` with { state: 'ok' | 'unavailable', tickets: { id: [stage] } }.
import { S, ctx, fx, onReset } from './state.js';
import { esc } from './dom.js';

export const UNKNOWN = 'unknown';
let W = { state: 'loading', tickets: {} }, seen = false;
onReset(() => { W = { state: 'loading', tickets: {} }; seen = false; });

const label = stage => stage.replaceAll('_', ' ');
// An entry the engine did not name a status for is never shown as a stage.
const stageId = s => typeof s?.stage === 'string' && s.status !== UNKNOWN ? s.stage : UNKNOWN;
const current = (id, w) => w.state === 'ok' && Object.hasOwn(w.tickets, id) && Array.isArray(w.tickets[id]) ? w.tickets[id] : null;

// Current stage ids of a ticket for the Stage filter; null when the engine read is not ok.
export function stagesOf(id, w = W) {
  return w.state === 'ok' ? (current(id, w) ?? []).map(stageId) : null;
}
// What a Build node says about its workflow: null without an instance or a readable engine.
export function stageInfo(id, w = W) {
  const list = current(id, w);
  if (!list?.length) return null;
  const known = list.filter(s => stageId(s) !== UNKNOWN);
  if (!known.length) return { unknown: true, text: 'stage unknown', title: 'Workflow stage unknown' };
  const back = known.find(s => typeof s.returned_from === 'string');
  const text = known.map(s => label(s.stage)).join(' + ');
  const title = 'Workflow ' + (known[0].workflow ?? 'unknown') + ' · ' +
    known.map(s => label(s.stage) + ' (' + s.status + (Number.isInteger(s.round) ? ', round ' + s.round : '') + ')').join(', ') +
    (back ? ' · returned from ' + label(back.returned_from) : '') + (known.length < list.length ? ' · another stage unknown' : '');
  return { unknown: false, back: !!back, stages: known.map(s => s.stage), text, title };
}
export function markerHTML(id, w = W) {
  const info = stageInfo(id, w);
  if (!info) return '';
  if (info.unknown) return '<span class="bd-wf unk" data-unknown="stage" title="' + info.title + '">' + info.text + '</span>';
  return '<span class="bd-wf' + (info.back ? ' back' : '') + '" data-stage="' + esc(info.stages.join(' ')) + '" title="' + esc(info.title) + '">' +
    (info.back ? '<b aria-hidden="true">↩</b>' : '') + esc(info.text) + '</span>';
}
export function stageText(id) {
  const info = stageInfo(id);
  return info ? (info.unknown ? 'Workflow stage unknown' : 'Workflow stage ' + info.text + (info.back ? ', returned' : '')) : '';
}
export function stageOptions() {
  const stages = new Set(S.f.stage);
  for (const id of Object.keys(W.state === 'ok' ? W.tickets : {})) stagesOf(id).forEach(s => stages.add(s));
  return [...stages].sort().map(k => [k, k === UNKNOWN ? 'Stage unknown' : label(k)]);
}
// The chip shows once the engine has listed a stage, or while the URL holds a stage filter.
export const stageChip = () => seen || S.f.stage.length > 0;
export const stageNote = () => W.state === 'unavailable' ? 'Workflow stages unavailable' : W.state === 'loading' ? 'Loading workflow stages…' : '';
export function decorateStage(el) {
  el.querySelector(':scope > .bd-in > .bd-wf')?.remove();
  el.classList.toggle('wf', !!current(el.dataset.id, W));
  const html = el.classList.contains('bar') ? '' : markerHTML(el.dataset.id);
  if (html) el.querySelector(':scope > .bd-in')?.insertAdjacentHTML('beforeend', html);
}
export function receiveWorkflows(msg) {
  W = msg?.state === 'ok' && msg.tickets && typeof msg.tickets === 'object' ? { state: 'ok', tickets: msg.tickets } : { state: 'unavailable', tickets: {} };
  if (Object.keys(W.tickets).length) seen = true;
  if (ctx.root) fx.renderFilters();
  if (S.loading || !ctx.D) return;
  if (S.view === 'list') fx.renderList(); else if (S.view === 'kanban') fx.renderKanban(); else fx.decorateAll();
}
