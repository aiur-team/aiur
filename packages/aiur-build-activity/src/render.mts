import {
  computeLayout, createKanbanBoard, edgeGeometry, FKEYS, ganttExt, kanbanSize, laneWidth, listHTML,
  makeLabel, makeMark, markBuildOrderTickets, match, placeMark, renderTicketCard, rowOk,
} from './canonical.mjs';
import type { ActivityBuildOrder, ActivityFilters, ActivityGroup, ActivityMember, ActivitySection, ActivitySnapshot, SelectedMember } from './contract.mjs';

const sections = ['now', 'plan', 'nq', 'hist'] as const;
const colors = (values: ActivityGroup[]) => Object.fromEntries(values.map(group => [group.key, group]));

function dashboardRow(row: ActivityMember) {
  return {
    model: row,
    id: row.id, num: row.number, sec: row.section, status: row.status, title: row.title,
    epic: row.lane, feature: row.feature, also: [], pct: row.progress,
    start: row.started_at, end: row.ended_at, est: row.estimate_hours, qpos: row.queue_position,
    type: row.type, cx: row.complexity, pts: row.points, deps: row.dependencies, dep_states: row.dependency_states,
    cue: row.section === 'plan' ? { waitAny: Object.values(row.dependency_states ?? {}).includes('blocking') } : null,
    src: row.identity.kind === 'planning' ? { kind: 'pack' } : null,
  };
}

export function boardModel(snapshot: ActivitySnapshot, filters: ActivityFilters, done: number) {
  const rows = {
    now: snapshot.sections.now.map(dashboardRow),
    plan: snapshot.sections.plan.map(dashboardRow),
    nq: snapshot.sections.nq.map(dashboardRow),
    hist: snapshot.sections.hist.map(dashboardRow),
  };
  const all = sections.flatMap(section => rows[section]);
  const sources = snapshot.sources ?? {};
  const data = {
    ...rows, sources,
    byId: Object.fromEntries(all.map(row => [row.id, row])),
    children: Object.fromEntries(all.map(row => [row.id, row.model.unblocks])),
    lanes: colors(snapshot.lanes), features: colors(snapshot.features),
    order: snapshot.lanes.map(({ key }) => key),
  };
  const f = Object.fromEntries(FKEYS.map((key: keyof ActivityFilters) => [key, filters[key] ?? []]));
  const state = {
    f, list: 'tickets', histFrom: 0, kDone: done, kCols: { now: true, plan: true, nq: true, hist: true },
  };
  return { data, state };
}

type Model = ReturnType<typeof boardModel>;
type BoardRow = ReturnType<typeof dashboardRow>;
type CardItem = { t: BoardRow; sec: ActivitySection; det?: string; kb?: boolean; h?: number };
type Rect = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom' | 'width' | 'height'>;
type TimelineItem = CardItem & { key: string; y: number; h: number; lane?: number; lanes?: number };
const emptyLane = { key: 'unsorted', label: 'Unsorted', unsorted: true };

export function paintList(host: HTMLElement, model: Model, snapshot: ActivitySnapshot, loading: boolean) {
  const { data, state } = model;
  const history = { more: Boolean(snapshot.history.next_cursor), total: snapshot.history.total, state: loading ? 'loading' : 'ready', moreId: null };
  host.innerHTML = listHTML(data, state, history, data, snapshot.observed_at);
}

function card(item: CardItem, data: Model['data'], size: string, view: string) {
  return renderTicketCard(item, {
    lane: data.lanes[item.t.epic ?? 'unsorted'] ?? emptyLane,
    detail: size, snapshot: data, view, fontSize: 13,
  }) as HTMLElement;
}

export function paintKanban(host: HTMLElement, model: Model) {
  const { data, state } = model;
  const det = kanbanSize(state, host.clientWidth);
  const next = createKanbanBoard(data, state, det, (item: CardItem) => card(item, data, det, 'kanban'));
  const scroll = host.querySelector('.kb')?.scrollLeft ?? 0;
  host.replaceChildren(next);
  next.scrollLeft = scroll;
}

export function paintBuildOrder(host: HTMLElement, input: ActivityBuildOrder, members: Map<string, SelectedMember>) {
  const node = document.createElement('aiur-build-order') as HTMLElement & { json: ActivityBuildOrder };
  node.json = input;
  node.setAttribute('view', 'both');
  host.replaceChildren(node);
  markBuildOrderTickets(node, (id: string) => {
    const member = members.get(id);
    return member && { id, title: member.title };
  });
}

function layoutSection(
  section: ActivitySection,
  items: TimelineItem[],
  height: number,
  model: Model,
  widths: { gutter: number; gap: number; column: number; width: number },
  lanes: string[],
  offset: number,
  geometry: Map<string, Rect>,
) {
  const node = document.createElement('section');
  const label = { hist: 'History', now: 'In progress', plan: 'Planned', nq: 'Not queued' }[section];
  node.dataset.section = section;
  const heading = document.createElement('h3');
  heading.textContent = label;
  node.append(heading);
  node.setAttribute('aria-label', label);
  node.style.blockSize = `${height}px`;
  for (const item of items) {
    const column = lanes.indexOf(item.key);
    const segments = item.lanes || 1;
    const width = widths.column / segments;
    const x = widths.gutter + Math.max(0, column) * (widths.column + widths.gap) + (item.lane ?? 0) * width;
    const size = item.h >= 100 ? 'full' : item.h >= 28 ? 'line' : 'mini';
    const row = card(item, model.data, size, 'gantt');
    Object.assign(row.style, { left: `${x}px`, top: `${item.y}px`, width: `${Math.max(8, width - 4)}px`, height: `${item.h}px` });
    row.tabIndex = 0;
    node.append(row);
    const y = offset + item.y;
    geometry.set(item.t.id, { left: x, right: x + width, top: y, bottom: y + item.h, width, height: item.h });
  }
  return node;
}

function drawConnections(parent: HTMLElement, geometry: Map<string, Rect>, rows: BoardRow[], width: number, height: number) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('class', 'activity-connections');
  const origin = { left: 0, top: 0 };
  for (const row of rows) {
    const target = geometry.get(row.id);
    if (!target) continue;
    for (const dependency of row.deps) {
      const source = geometry.get(dependency);
      if (!source) continue;
      const { path, arrow } = edgeGeometry(source, target, origin);
      for (const [shape, size] of [[path, 'line'], [arrow, 'arrow']]) {
        const edge = document.createElementNS(ns, 'path');
        edge.setAttribute('d', shape);
        edge.setAttribute('class', size);
        svg.append(edge);
      }
    }
  }
  parent.append(svg);
}

export function paintTimeline(host: HTMLElement, model: Model, snapshot: ActivitySnapshot) {
  const filtered = Object.fromEntries(sections.map(section =>
    [section, model.data[section].filter(row => rowOk(model.state, row) && match(row, model.state))],
  )) as Record<ActivitySection, BoardRow[]>;
  const rows = sections.flatMap(section => filtered[section]);
  const groups = [...new Set(rows.map(row => row.epic ?? 'unsorted'))];
  const gutter = 76;
  const width = Math.max(host.clientWidth, groups.length * 165 + gutter, 280);
  const dims = { vpW: width, vpH: host.clientHeight || 660, gut: gutter };
  const { gap, cw } = laneWidth(dims, Math.max(1, groups.length), false);
  const layout = computeLayout({ ...model.data, ...filtered }, { ...model.state, view: 'gantt', flow: false, span: 3 },
    dims, model.data.sources, { gantt: ganttExt, now: snapshot.observed_at });
  const view = document.createElement('div');
  view.className = 'activity-timeline';
  view.style.inlineSize = `${width}px`;
  const widths = { gutter, gap, column: cw, width };
  const geometry = new Map<string, Rect>();
  let offset = 0;

  for (const section of ['hist', 'now', 'plan', 'nq'] as const) {
    const layoutPart = section === 'now' ? layout.band : layout.secs[section];
    const columns = section === 'now' ? Array.from({ length: layout.band.BK }, (_, index) => `b${index}`) : groups;
    const node = layoutSection(section, layoutPart.items, layoutPart.h, model, widths, columns, offset, geometry);
    if (section !== 'now') {
      const { marks, labels } = layout.secs[section];
      for (const mark of marks) {
        const element = makeMark(mark);
        placeMark(element, mark, width, gutter);
        node.append(element);
      }
      for (const label of labels) {
        const [element, divider] = makeLabel(label);
        if (divider) node.append(divider);
        node.append(element);
      }
    }
    offset += layoutPart.h;
    view.append(node);
  }
  drawConnections(view, geometry, rows, width, offset);
  const undated = layout.secs.hist.unplaced ?? [];
  if (undated.length) {
    const unknown = document.createElement('section');
    unknown.className = 'activity-unplaced';
    const title = document.createElement('h3');
    title.textContent = 'Time unavailable';
    unknown.append(title);
    for (const id of undated) {
      const ticket = model.data.byId[id];
      const node = card({ t: ticket, sec: 'hist', kb: true }, model.data, 'line', 'gantt');
      node.tabIndex = 0;
      unknown.append(node);
    }
    view.append(unknown);
  }
  host.replaceChildren(view);
}
