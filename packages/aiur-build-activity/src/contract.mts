export const BUILD_ACTIVITY_CONTRACT = 'aiur.build_activity';
export const BUILD_ACTIVITY_VERSION = 1;
export const ACTIVITY_VIEWS = ['list', 'kanban', 'timeline', 'build-order'] as const;

export type ActivityView = typeof ACTIVITY_VIEWS[number];
export type ActivitySection = 'now' | 'plan' | 'nq' | 'hist';
export type TicketIdentity = {
  repository: string;
  id: string;
  kind: 'ticket' | 'planning';
};
export type ActivityMember = {
  identity: TicketIdentity;
  id: string;
  number: number | null;
  title: string;
  section: ActivitySection;
  status: string | null;
  lane: string | null;
  feature: string | null;
  progress: number | null;
  started_at: number | null;
  ended_at: number | null;
  estimate_hours: number | null;
  queue_position: number | null;
  type?: string | null;
  complexity?: number | null;
  points?: number | null;
  dependencies: string[];
  dependency_states?: Record<string, string | null>;
  unblocks: string[];
};
export type ActivityGroup = { key: string; label: string; hue: number | null };
export type SelectedMember = Omit<ActivityMember, 'section'> & { section: ActivitySection | null };
export type ActivityHistory = { total: number | null; next_cursor: string | null };
export type SourceHealth = { state: string; observed_at: number | null };
export type ActivitySnapshot = {
  contract: typeof BUILD_ACTIVITY_CONTRACT;
  contract_version: typeof BUILD_ACTIVITY_VERSION;
  version: string;
  repository: string;
  observed_at: number | null;
  sections: Record<ActivitySection, ActivityMember[]>;
  lanes: ActivityGroup[];
  features: ActivityGroup[];
  sources?: Record<string, SourceHealth>;
  history: ActivityHistory;
};
export type ActivityHistoryPage = { version: string; rows: ActivityMember[]; history: ActivityHistory };
export type ActivityFilters = Partial<Record<'feature' | 'lane' | 'tstate' | 'model' | 'astate' | 'stage', string[]>>;
export type BuildOrderTicket = {
  id: string;
  number: number | null;
  title: string;
  status?: string;
  lane?: string | null;
  feature?: string | null;
  estimate_hours?: number | null;
  progress_percent?: number | null;
  activity_identity?: TicketIdentity;
};
export type ActivityBuildOrder = {
  contract: 'aiur.build_order';
  contract_version: 1;
  repository: string;
  tickets: BuildOrderTicket[];
  features?: Array<{ key: string; title: string }>;
};

const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const nullableNumber = (value: unknown) => value === null || (typeof value === 'number' && Number.isFinite(value));
const nullableString = (value: unknown) => value === null || typeof value === 'string';
const ids = (value: unknown) => Array.isArray(value) && value.every((id) => typeof id === 'string');
const isHistory = (value: unknown): value is ActivityHistory =>
  object(value) && nullableNumber(value.total) && nullableString(value.next_cursor);

export function isMember(value: unknown, repository: string, section: ActivitySection): value is ActivityMember {
  if (!object(value) || !object(value.identity) || value.section !== section) return false;
  const identity = value.identity;
  if (identity.repository !== repository || identity.id !== value.id || typeof value.id !== 'string' ||
      typeof value.title !== 'string') return false;
  const tracked = identity.kind === 'ticket' && Number.isSafeInteger(value.number) && String(value.number) === value.id && /^[1-9]\d*$/.test(value.id);
  const planning = identity.kind === 'planning' && value.number === null && /^pack:[^/]+\/[^/]+$/.test(value.id);
  return (tracked || planning) && ids(value.dependencies) && ids(value.unblocks) &&
    [value.started_at, value.ended_at, value.progress, value.queue_position, value.estimate_hours].every(nullableNumber) &&
    [value.feature, value.lane, value.status].every(nullableString);
}

function groups(value: unknown) {
  return Array.isArray(value) && value.every(entry => object(entry) && typeof entry.key === 'string' &&
    typeof entry.label === 'string' && nullableNumber(entry.hue));
}

export function parseSnapshot(value: unknown): ActivitySnapshot {
  if (!object(value) || value.contract !== BUILD_ACTIVITY_CONTRACT || value.contract_version !== BUILD_ACTIVITY_VERSION ||
      typeof value.repository !== 'string' || typeof value.version !== 'string' || !object(value.sections) ||
      !groups(value.lanes) || !groups(value.features) || !isHistory(value.history) || !nullableNumber(value.observed_at)) {
    throw new TypeError('Invalid Build Activity snapshot');
  }
  const { sections, repository } = value;
  for (const section of ['now', 'plan', 'nq', 'hist'] as const) {
    const rows = sections[section];
    if (!Array.isArray(rows) || !rows.every(row => isMember(row, repository, section))) {
      throw new TypeError(`Invalid Build Activity ${section} section`);
    }
  }
  return value as unknown as ActivitySnapshot;
}

export function parseHistory(value: unknown, repository: string): ActivityHistoryPage {
  if (!object(value) || typeof value.version !== 'string' || !Array.isArray(value.rows) ||
      !value.rows.every(row => isMember(row, repository, 'hist')) || !isHistory(value.history)) {
    throw new TypeError('Invalid Build Activity history page');
  }
  return value as unknown as ActivityHistoryPage;
}

export const identityKey = ({ repository, kind, id }: TicketIdentity) => JSON.stringify([repository, kind, id]);
