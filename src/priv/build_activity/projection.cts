import type { Hash } from 'node:crypto';

const { createHash }: { createHash(algorithm: string): Hash } = require('node:crypto');

type RecordData = Record<string, unknown>;
type Section = 'now' | 'plan' | 'nq' | 'hist';
type Board = {
  sections: Partial<Record<Section, RecordData[]>>;
  hist: RecordData[];
  lanes: Record<string, RecordData>;
  features: Record<string, RecordData>;
  sources?: Record<string, RecordData>;
  history_meta?: { total: number | null };
};

type Query = {
  repository: string;
  members: string[];
  board: Board;
  now: number | null;
  offset: number;
  limit: number;
};

const active = ['now', 'plan', 'nq'] as const;
const str = (value: unknown) => typeof value === 'string' ? value : null;
const number = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? value : null;
const list = (value: unknown) => Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
const own = (value: RecordData, key: string) => Object.hasOwn(value, key) ? value[key] : undefined;

function permitted(rows: RecordData[], ids: Set<string>) {
  return rows.filter((row) => typeof row.id === 'string' && ids.has(row.id));
}

function projectRow(row: RecordData, section: Section, repository: string, ids: Set<string>, index: number) {
  const id = str(row.id)!;
  const planned = id.startsWith('pack:');
  const references = (value: unknown) => list(value).filter((ref) => ids.has(ref));
  const dependencies = references(row.deps);
  const depStates = row.dep_states && typeof row.dep_states === 'object' ? row.dep_states as RecordData : {};
  const dependency_states = Object.fromEntries(dependencies.map((id) => [id, str(own(depStates, id))]));
  return {
    identity: { repository, id, kind: planned ? 'planning' : 'ticket' },
    id,
    number: planned ? null : number(row.num),
    title: str(row.title) ?? 'Title unavailable',
    section,
    status: str(row.status),
    lane: str(row.epic),
    feature: str(row.feature),
    progress: planned ? null : number(row.pct),
    started_at: number(row.start),
    ended_at: number(row.end),
    estimate_hours: number(row.est),
    queue_position: section === 'plan' && !planned ? index + 1 : null,
    type: str(row.type),
    complexity: number(row.cx),
    points: number(row.pts),
    dependencies,
    dependency_states,
    unblocks: references(row.children),
  };
}

function sourceHealth(sources: Board['sources'] = {}) {
  return Object.fromEntries(['agents', 'queue', 'open_tickets', 'index', 'history'].flatMap((key) => {
    const source = own(sources, key) as RecordData | undefined;
    const state = str(source?.state);
    return state ? [[key, { state, observed_at: number(source?.observed_at) }]] : [];
  }));
}

function labels(keys: Array<string | null>, source: Record<string, RecordData>) {
  return [...new Set(keys.filter((key): key is string => key !== null))].flatMap((key) => {
    const metadata = own(source, key);
    if (!metadata || typeof metadata !== 'object') return [];
    const entry = metadata as RecordData;
    return [{ key, label: str(entry.label) ?? key, hue: number(entry.hue) }];
  });
}

function project({ repository, members, board, now, offset, limit }: Query) {
  // Selection happens before ordering, groups, totals, and the history boundary.
  const allowed = new Set(members);
  const rows = (name: Section) => permitted(name === 'hist' ? board.hist : (board.sections[name] ?? []), allowed);
  const selected = { now: rows('now'), plan: rows('plan'), nq: rows('nq'), hist: rows('hist') };
  const ids = new Set(Object.values(selected).flat().map((row) => str(row.id)!));
  const section = (name: Section) =>
    selected[name].map((row, index) => projectRow(row, name, repository, ids, index));
  const live = Object.fromEntries(active.map((name) => [name, section(name)]));
  const historical = section('hist').toReversed();
  const all = [...Object.values(live).flat(), ...historical];
  const lanes = labels(all.map(({ lane }) => lane), board.lanes);
  const features = labels(all.map(({ feature }) => feature), board.features);
  const loaded = board.history_meta?.total != null;
  const sources = sourceHealth(board.sources);
  const sourceStates = Object.fromEntries(Object.entries(sources).map(([key, source]) => [key, source.state]));
  const version = createHash('sha256').update(JSON.stringify({ repository, live, historical, lanes, features, loaded, sourceStates })).digest('hex');
  return {
    contract: 'aiur.build_activity',
    contract_version: 1,
    version,
    repository,
    observed_at: now,
    sections: { ...live, hist: historical.slice(offset, offset + limit) },
    lanes,
    features,
    sources,
    history: {
      total: loaded ? historical.length : null,
      next_offset: offset + limit < historical.length ? offset + limit : null,
    },
  };
}

module.exports = { project };
