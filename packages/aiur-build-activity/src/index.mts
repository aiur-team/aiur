import { ACTIVITY_VIEWS, identityKey, parseSnapshot, type ActivityBuildOrder, type ActivityFilters, type ActivityMember, type ActivitySnapshot, type ActivityView, type SelectedMember, type TicketIdentity } from './contract.mjs';
import { BuildActivityError, type BuildActivitySource } from './transport.mjs';
import { boardModel, paintBuildOrder, paintKanban, paintList, paintTimeline } from './render.mjs';
import { mountActivityViews } from './canonical.mjs';

export { ACTIVITY_VIEWS, BUILD_ACTIVITY_CONTRACT, BUILD_ACTIVITY_VERSION, identityKey, parseSnapshot } from './contract.mjs';
export type { ActivityBuildOrder, ActivityFilters, ActivityHistoryPage, ActivityMember, ActivitySnapshot, ActivityView, SelectedMember, TicketIdentity } from './contract.mjs';
export { BuildActivityError, buildActivityHttp } from './transport.mjs';
export type { BuildActivityClientOptions, BuildActivitySource } from './transport.mjs';

export type TicketActivation = {
  identity: TicketIdentity;
  member: SelectedMember;
  view: ActivityView;
  origin: HTMLElement | SVGElement;
};

export type BuildActivityOptions = {
  view?: ActivityView;
  filters?: ActivityFilters;
  snapshot?: ActivitySnapshot;
  source?: BuildActivitySource;
  buildOrderRoot?: string | null;
  pollMs?: number | null;
  onActivate?: (event: TicketActivation) => void;
  onViewChange?: (view: ActivityView) => void;
  onError?: (error: unknown) => void;
};

export type BuildActivityMount = {
  update: (snapshot: ActivitySnapshot) => void;
  setView: (view: ActivityView) => void;
  setFilters: (filters: ActivityFilters) => void;
  setSource: (source: BuildActivitySource | undefined) => void;
  setBuildOrderRoot: (root: string | null) => void;
  refresh: () => Promise<void>;
  loadEarlier: () => Promise<void>;
  dispose: () => void;
  readonly view: ActivityView;
  readonly selection: TicketIdentity | null;
};

function graphMembers(graph: ActivityBuildOrder, snapshot: ActivitySnapshot) {
  const byId = new Map(Object.values(snapshot.sections).flat().map((ticket) => [identityKey(ticket.identity), ticket]));
  const members = new Map<string, SelectedMember>();
  for (const ticket of graph.tickets) {
    const identity = ticket.activity_identity;
    if (!identity || identity.repository !== snapshot.repository) continue;
    const key = identityKey(identity);
    const member = byId.get(key);
    members.set(ticket.id, member ?? {
      id: identity.id, identity, number: ticket.number, title: ticket.title,
      section: null, status: ticket.status ?? null, lane: ticket.lane ?? null, feature: ticket.feature ?? null,
      progress: ticket.progress_percent ?? null, estimate_hours: ticket.estimate_hours ?? null,
      started_at: null, ended_at: null, queue_position: null, dependencies: [], unblocks: [],
    });
  }
  return members;
}

function note(message: string) {
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  status.textContent = message;
  return status;
}

/** Mount four Aiur views in one host-owned element. Each mount owns its reads, focus and selection. */
export function mountBuildActivity(root: HTMLElement | ShadowRoot, options: BuildActivityOptions = {}): BuildActivityMount {
  const region = document.createElement('section');
  region.className = 'bd-root aiur-build-activity';
  region.setAttribute('aria-label', 'Build activity');
  const viewport = document.createElement('div');
  viewport.className = 'activity-viewport';
  const footer = document.createElement('div');
  footer.className = 'activity-footer';
  region.append(viewport, footer);
  root.append(region);

  const lifetime = new AbortController();
  const pollMs = options.pollMs === undefined ? 30_000 : options.pollMs;
  let view = options.view ?? 'list';
  let filters = options.filters ?? {};
  let snapshot: ActivitySnapshot | null = null;
  let visibleRows = new Map<string, ActivityMember>();
  let graphRows = new Map<string, SelectedMember>();
  let source = options.source;
  let graph: ActivityBuildOrder | null = null;
  let graphVersion: string | null = null;
  let buildOrderRoot = options.buildOrderRoot ?? null;
  let selection: TicketIdentity | null = null;
  let done = 40;
  let stopPoll: ReturnType<typeof setTimeout> | undefined;
  let snapshotRequest: AbortController | undefined;
  let historyRequest: AbortController | undefined;
  let graphRequest: AbortController | undefined;
  let error: unknown;
  const views = mountActivityViews({
    list: (model: ReturnType<typeof boardModel>) => paintList(viewport, model, snapshot!, !!historyRequest),
    kanban: (model: ReturnType<typeof boardModel>) => paintKanban(viewport, model),
    timeline: (model: ReturnType<typeof boardModel>) => paintTimeline(viewport, model, snapshot!),
    'build-order': () => {
      if (graph && snapshot) {
        graphRows = graphMembers(graph, snapshot);
        paintBuildOrder(viewport, graph, graphRows);
      } else viewport.replaceChildren(note(error || !source?.buildOrder ? 'Build Order is unavailable' : 'Loading Build Order'));
    },
  });

  function activeElement() {
    const tree = region.getRootNode() as Document | ShadowRoot;
    return tree.activeElement;
  }

  function showFooter() {
    footer.replaceChildren();
    if (error) {
      footer.append(note(error instanceof Error ? error.message : 'Build Activity is unavailable'));
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.dataset.retry = '';
      retry.textContent = 'Retry';
      footer.append(retry);
    }
    if (snapshot?.history.next_cursor && source && (view === 'kanban' || view === 'timeline')) {
      const more = document.createElement('button');
      more.type = 'button';
      more.className = 'lr-more';
      more.disabled = !!historyRequest;
      more.textContent = 'Load earlier';
      footer.append(more);
    }
  }

  function paint() {
    if (lifetime.signal.aborted) return;
    region.dataset.view = view;
    const held = activeElement();
    const id = region.contains(held) ? (held as HTMLElement | SVGElement).dataset?.id : null;
    if (!snapshot) viewport.replaceChildren(note(error ? 'Build Activity is unavailable' : 'Loading build activity'));
    else {
      const model = boardModel(snapshot, filters, done);
      visibleRows = new Map(Object.values(snapshot.sections).flat().map((member) => [member.id, member]));
      views.render(view, model);
    }
    if (id) viewport.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
    showFooter();
  }

  function fail(cause: unknown) {
    error = cause;
    options.onError?.(cause);
  }

  async function readGraph(force = false) {
    if (!snapshot || !source?.buildOrder || view !== 'build-order' || graphRequest || (!force && graphVersion === snapshot.version)) return;
    const request = new AbortController();
    const { version, repository } = snapshot;
    graphRequest = request;
    try {
      const detail = await source.buildOrder(buildOrderRoot, { signal: request.signal });
      if (graphRequest !== request || version !== snapshot?.version) return;
      if (detail.repository.toLowerCase() !== repository.toLowerCase()) throw new TypeError('Build Order repository does not match the Activity scope');
      graph = detail;
      graphVersion = version;
      error = undefined;
    } catch (cause) {
      if (graphRequest === request) fail(cause);
    } finally {
      if (graphRequest === request) {
        graphRequest = undefined;
        paint();
        if (snapshot?.version !== version) void readGraph();
      }
    }
  }

  function update(next: ActivitySnapshot) {
    if (lifetime.signal.aborted) return;
    next = parseSnapshot(next);
    const sameRepo = snapshot?.repository === next.repository;
    if (sameRepo && snapshot?.version === next.version) return;
    historyRequest?.abort();
    historyRequest = undefined;
    graphRequest?.abort();
    graphRequest = undefined;
    graph = null;
    graphVersion = null;
    snapshot = next;
    if (!sameRepo) selection = null;
    paint();
    void readGraph();
  }

  async function refresh() {
    if (!source || lifetime.signal.aborted) return;
    clearTimeout(stopPoll);
    snapshotRequest?.abort();
    const request = new AbortController();
    snapshotRequest = request;
    try {
      const next = await source.snapshot({ signal: request.signal });
      if (snapshotRequest !== request) return;
      error = undefined;
      update(next);
      showFooter();
      void readGraph(true);
    } catch (cause) {
      if (snapshotRequest === request) { fail(cause); paint(); }
    } finally {
      if (snapshotRequest === request) {
        snapshotRequest = undefined;
        if (pollMs && pollMs > 0) stopPoll = setTimeout(() => void refresh(), pollMs);
      }
    }
  }

  async function loadEarlier() {
    const cursor = snapshot?.history.next_cursor;
    if (!source || !snapshot || !cursor || historyRequest || lifetime.signal.aborted) return;
    const request = new AbortController();
    const { version, repository } = snapshot;
    historyRequest = request;
    paint();
    try {
      const page = await source.history(cursor, repository, { signal: request.signal });
      if (historyRequest !== request || snapshot?.version !== version) return;
      if (page.version !== version) { await refresh(); return; }
      const all = new Map([...snapshot.sections.hist, ...page.rows].map((member) => [identityKey(member.identity), member]));
      snapshot = { ...snapshot, sections: { ...snapshot.sections, hist: [...all.values()] }, history: page.history };
      error = undefined;
    } catch (cause) {
      if (historyRequest !== request) return;
      if (cause instanceof BuildActivityError && cause.code === 'resync_required') await refresh();
      else fail(cause);
    } finally {
      if (historyRequest === request) { historyRequest = undefined; paint(); }
    }
  }

  function activate(event: MouseEvent | KeyboardEvent) {
    if (!(event.target instanceof Element)) return;
    if (event.target.closest('a')) return;
    if (event instanceof KeyboardEvent) {
      if (!['Enter', ' '].includes(event.key) || event.target.closest('button')) return;
    }
    const target = event.target.closest<HTMLElement | SVGElement>('[data-id], [data-activity-graph-id]');
    if (!target || !viewport.contains(target)) return;
    const member = target.dataset.activityGraphId
      ? graphRows.get(target.dataset.activityGraphId)
      : visibleRows.get(target.dataset.id ?? '');
    if (!member) return;
    event.preventDefault();
    selection = member.identity;
    const detail = { identity: member.identity, member, view, origin: target };
    options.onActivate?.(detail);
    region.dispatchEvent(new CustomEvent('aiur-build-activity:activate', { detail, bubbles: true, composed: true }));
  }

  region.addEventListener('keydown', activate, { signal: lifetime.signal });
  region.addEventListener('click', (event) => {
    if (event.target instanceof Element) {
      if (event.target.closest('[data-retry]')) { void refresh(); return; }
      if (event.target.closest('.kb-more')) { done += 40; paint(); return; }
      if (event.target.closest('.lr-more')) { void loadEarlier(); return; }
    }
    activate(event);
  }, { signal: lifetime.signal });
  let width = region.clientWidth;
  const resize = new ResizeObserver(() => {
    if (region.clientWidth === width) return;
    width = region.clientWidth;
    if (view === 'timeline') paint();
  });
  resize.observe(region);

  function resetReads() {
    clearTimeout(stopPoll);
    snapshotRequest?.abort();
    historyRequest?.abort();
    graphRequest?.abort();
    snapshotRequest = historyRequest = graphRequest = undefined;
  }

  if (options.snapshot) update(options.snapshot);
  else paint();
  if (source) void refresh();
  return {
    update,
    refresh,
    loadEarlier,
    get view() { return view; },
    get selection() { return selection; },
    setView(next) {
      if (!ACTIVITY_VIEWS.includes(next) || view === next || lifetime.signal.aborted) return;
      view = next;
      paint();
      void readGraph();
      options.onViewChange?.(view);
      region.dispatchEvent(new CustomEvent('aiur-build-activity:view', { detail: view, bubbles: true, composed: true }));
    },
    setFilters(next) { filters = next; paint(); },
    setSource(next) {
      if (lifetime.signal.aborted) return;
      resetReads();
      source = next;
      snapshot = graph = null;
      graphVersion = null;
      selection = null;
      visibleRows.clear();
      graphRows.clear();
      error = undefined;
      paint();
      if (source) void refresh();
    },
    setBuildOrderRoot(next) {
      if (buildOrderRoot === next || lifetime.signal.aborted) return;
      buildOrderRoot = next;
      graphRequest?.abort();
      graphRequest = undefined;
      graph = null;
      graphVersion = null;
      paint();
      void readGraph();
    },
    dispose() {
      lifetime.abort();
      resetReads();
      views.dispose();
      resize.disconnect();
      region.remove();
    },
  };
}
