import { activeFeature, loadFeatureSpan } from './features.js';
import { S, ctx, fx, resetState, renderChrome } from './state.js';
import { createLife } from './life.js';
import { shell } from './shell.js';
import { decide } from './protocol.js';
import { acceptSnapshot, applyDiff } from './store.js';
import { H } from './history.js';
import { fromServer, flushURL } from './url.js';
import { markFirstBoard } from './perf.js';
import { mountActivityViews } from './view-mount.js';
import { relayoutTimeline } from './render.js';
import './clock.js';
import './columns.js';
import './cards.js';
import { seedDaemon } from './offline.js';
import './tools.js';
import './usage.js';

import './span.js';
import './edges.js';
import './trees.js';
import './band.js';
import './states.js';
import './list.js';
import './build-order.js';
import './kanban.js';
import { applyQueueOrder } from './priority.js';
import { controlMessage } from './modal/frame.js';
import './modal/conversation.js';
import './modal/live.js';
import { applyDoc, applyQueueAdd, reconnectDoc } from './modal/doc.js';
import './modal/composer.js';
import './modal/command.js';
import { announceState, noteDiff } from './a11y.js';
import './filters.js';
import { receiveWorkflows } from './workflow.js';

export function writeOwnData() {
  if (ctx.bdTrees != null) ctx.root.dataset.bdTrees = ctx.bdTrees;
  if (ctx.bdStates != null) ctx.root.dataset.bdStates = ctx.bdStates;
  Object.assign(ctx.root.dataset, { buildHomeHook: 'mounted', bdMounted: '', bdPaging: H.state, buildSocket: ctx.socket });
  if (ctx.proto.epoch !== null) {
    ctx.root.dataset.buildEpoch = ctx.proto.epoch;
    ctx.root.dataset.buildGeneration = ctx.proto.generation;
  }
}
function showServerState(ds) {
  if (ctx.snap) return;
  // The LiveView refreshes this hint until a snapshot lands, so the footer follows the daemon tick (#8247).
  seedDaemon(ds.daemon); fx.renderStatus(); fx.renderOffline();
  if (ds.buildState !== 'unavailable') return;
  fx.renderUnavailable(ds.buildReason);
  if (ds.buildReason === 'timeout') retryResync();
}
function firstPaint() {
  ctx.inited = true; S.loading = false;
  renderChrome(); fx.viewport(); fx.relayout(); markFirstBoard(); fx.jumpNow(true); S.ready = true;
  ctx.life.frame('ticket', () => fx.openFromURL());
  if (activeFeature()) loadFeatureSpan(S.feature);
}
function repaint() { renderChrome(); fx.relayout(); fx.update(); if (activeFeature()) loadFeatureSpan(S.feature); }
function clearResyncRetry(resetAttempt = false) {
  ctx.proto.retrySeq = (ctx.proto.retrySeq || 0) + 1;
  ctx.proto.retryPending = false;
  if (resetAttempt) ctx.proto.retryAttempt = 0;
}
function retryResync() {
  if (!ctx.life || ctx.proto.retryPending) return;
  const attempt = ctx.proto.retryAttempt || 0;
  const delay = Math.min(2_100 * 2 ** attempt, 8_400);
  const seq = (ctx.proto.retrySeq || 0) + 1;
  ctx.proto.retrySeq = seq;
  ctx.proto.retryAttempt = attempt + 1;
  ctx.proto.retryPending = true;
  const life = ctx.life;
  life.later('build-resync-retry', delay, () => {
    if (ctx.life !== life || life.disposed || ctx.proto.retrySeq !== seq) return;
    ctx.proto.retryPending = false;
    resync(true);
  });
}
function reloadOnce() {
  try {
    if (!sessionStorage.getItem('aiur-build-reloaded')) {
      sessionStorage.setItem('aiur-build-reloaded', '1'); ctx.reload(); return;
    }
  } catch { /* Storage unavailable: show the version error instead of looping. */ }
  fx.renderUnavailable('version');
}
export function receive(msg) {
  if (msg.kind === 'error') {
    if (msg.reason === 'throttled') retryResync();
    else if (!ctx.snap) {
      // A slow read is not terminal: keep the loading state and retry with backoff (#8247).
      fx.renderUnavailable(msg.reason);
      if (msg.reason === 'timeout') retryResync();
    }
    return;
  }
  switch (decide({ ...ctx.proto, resyncing: ctx.proto.inFlight }, msg)) {
    case 'reload': reloadOnce(); break;
    case 'resync': resync(); break;
    case 'apply': {
      if (msg.kind !== 'snapshot' && msg.kind !== 'diff') return;
      const first = !ctx.snap;
      const previous = msg.kind === 'diff' ? ctx.D : null;
      const result = msg.kind === 'snapshot' ? acceptSnapshot(msg) : applyDiff(msg);
      if (result.error) {
        if (msg.kind === 'diff') resync(); else fx.renderUnavailable('invalid');
        return;
      }
      clearResyncRetry(true);
      fx.tickCardAges();
      if (msg.kind === 'snapshot') {
        renderPartialNotice(msg.unavailable_rows);
        if (first) firstPaint();
        else { repaint(); fx.modalSync({ upsert: ctx.D.all, snapshot: true }); }
      }
      else { announceState(noteDiff(previous, ctx.D, msg)); fx.dataChanged(msg); fx.modalSync(msg); fx.drawEdgesSoon(30); if (msg.set?.features && activeFeature()) loadFeatureSpan(S.feature); }
      writeOwnData();
      break;
    }
  }
}
function renderPartialNotice(count) {
  const host = ctx.root?.querySelector('#bd-partial');
  if (!host) return;
  const n = Number.isSafeInteger(count) && count > 0 ? count : 0;
  host.textContent = n ? `${n} ${n === 1 ? 'row' : 'rows'} unavailable · this board is partial` : '';
  host.hidden = n === 0;
  if (n) host.setAttribute('role', 'status'); else host.removeAttribute('role');
}
export function resync(retry = false) {
  if (ctx.proto.inFlight) return;
  clearResyncRetry(!retry);
  ctx.proto.inFlight = true;
  const seq = ++ctx.resyncSeq, life = ctx.life;
  const current = () => ctx.life === life && !life.disposed && seq === ctx.resyncSeq;
  return ctx.push('build-resync', {}).then(reply => {
    if (!current()) return;
    ctx.proto.inFlight = false; receive(reply);
  }, () => { if (current()) ctx.proto.inFlight = false; });
}
function onServerURL({ state }) {
  const view = S.view, span = S.span, ticket = S.ticket, feature = S.feature;
  fromServer(state);
  if (ticket !== S.ticket) fx.syncTicket(S.ticket);
  renderChrome();
  if (view !== S.view && !S.loading) fx.viewport();
  fx.relayout(); fx.update();
  if (span !== S.span || view !== S.view) fx.jumpNow(true);
  if (feature !== S.feature) loadFeatureSpan(S.feature);
}
export function createBuildHomeHook() {
  return {
    mounted() {
      let urlState;
      try { urlState = JSON.parse(this.el.dataset.urlState || '{}'); } catch { urlState = {}; }
      resetState(urlState); seedDaemon(this.el.dataset.daemon);
      ctx.root = this.el; ctx.life = createLife(); ctx.resync = resync;
      const activityViews = mountActivityViews({
        list: () => fx.renderList(),
        kanban: () => fx.renderKanban(),
        timeline: relayoutTimeline,
        'build-order': () => fx.mountBuildOrder(),
      });
      ctx.activityViews = activityViews;
      ctx.life.cleanup(() => activityViews.dispose());
      ctx.push = (e, p) => this.pushEvent(e, p); ctx.reload = () => location.reload();
      this.buildLife = ctx.life;
      this.buildActive = shell();
      if (!this.buildActive) return;
      fx.wireTrees();
      fx.renderTools(); fx.renderFilters(); fx.initModal();
      if (S.view === 'build-order') activityViews.render(S.view);
      writeOwnData();
      this.handleEvent('build-ticket-control', controlMessage);
      this.handleEvent('build-conversation', msg => fx.receiveConversation(msg));
      this.handleEvent('build-ticket-doc', applyDoc); this.handleEvent('build-queue-add', applyQueueAdd);
      this.handleEvent('build-queue-order', applyQueueOrder);
      this.handleEvent('send-status', msg => fx.sendStatus(msg));
      this.handleEvent('modal:command', msg => fx.renderCommand(msg));
      this.handleEvent('build-workflows', receiveWorkflows); this.handleEvent('build-diff', receive); this.handleEvent('build:url', onServerURL);
      showServerState(this.el.dataset); resync();
    },
    updated() { if (this.buildActive) { writeOwnData(); showServerState(this.el.dataset); } },
    disconnected() {
      if (!this.buildActive) return;
      ctx.socket = 'down'; ctx.proto.inFlight = false; ctx.resyncSeq++; writeOwnData(); fx.renderOffline();
    },
    reconnected() {
      if (!this.buildActive) return;
      ctx.socket = 'up'; writeOwnData(); resync(); flushURL(); fx.renderOffline(); fx.reconnectConversation(); reconnectDoc();
    },
    destroyed() {
      this.buildLife?.dispose();
      if (ctx.life === this.buildLife) { ctx.proto.inFlight = false; ctx.resyncSeq++; }
    },
  };
}
