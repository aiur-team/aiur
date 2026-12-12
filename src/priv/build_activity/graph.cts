type Item = Record<string, unknown>;
type Identity = { repository: string; id: string; kind: 'ticket' | 'planning' };
type Member = Item & { id: string; activity_identity: Identity };
type Graph = {
  contract: string;
  contract_version: number;
  generated_at?: string;
  edges: Array<Item & { from: string; to: string; kind: string }>;
  gates: Array<Item & { key: string }>;
  features: Array<Item & { key: string }>;
  epics: Array<Item & { key: string; features?: string[] }>;
  lanes: Array<Item & { key: string }>;
  sources: Record<string, { status?: string; observed_at?: string }>;
};

function projectGraph({ document, members, repository, root }: { document: Graph; members: Member[]; repository: string; root: string | null }) {
  const tickets: Member[] = members.map((ticket) => ({
    ...ticket, url: ticket.activity_identity.kind === 'ticket'
      ? `https://github.com/${repository}/issues/${ticket.activity_identity.id}` : null,
  }));
  const ids = new Set(tickets.map(({ id }) => id));
  const gateCandidates = new Set(document.gates.map(({ key }) => key));
  const edges = document.edges.filter(({ from, to, kind }) => ids.has(from) && (kind === 'gates' ? gateCandidates.has(to) : ids.has(to)));
  const gateKeys = new Set(edges.filter(({ kind }) => kind === 'gates').map(({ to }) => to));
  const gates = document.gates.filter(({ key }) => gateKeys.has(key)).map(({ key, title, status }) => ({ key, title, status }));
  const groupRecords = (records: Array<Item & { key: string }>, membership: string): Array<Item & { key: string }> => {
    const groups = new Set(tickets.map((ticket) => ticket[membership]));
    return records.filter(({ key }) => groups.has(key)).map(({ progress: _old, ...record }) => ({ ...record, url: null }));
  };
  const features = groupRecords(document.features, 'feature');
  const featureKeys = new Set(features.map(({ key }) => key));
  const epics = groupRecords(document.epics, 'epic').map((record) => ({
    ...record, features: Array.isArray(record.features) ? record.features.filter((key) => typeof key === 'string' && featureKeys.has(key)) : [],
  }));
  const sources = Object.fromEntries(Object.entries(document.sources).map(([name, { status, observed_at }]) => [name, { status, observed_at }]));

  return {
    contract: document.contract,
    contract_version: document.contract_version,
    generated_at: document.generated_at,
    repository,
    build_order_id: `${repository}:activity:${root ?? 'catalog'}`,
    title: 'Build Order',
    root: null,
    sources,
    tickets, edges, gates, features, epics, lanes: groupRecords(document.lanes, 'lane'),
  };
}

module.exports = { projectGraph };
