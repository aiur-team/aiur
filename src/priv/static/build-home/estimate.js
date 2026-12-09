// Server estimates are authoritative; missing complexity has no client fallback.
export const estHours = t => {
  const hours = t.override ? t.override.hours : t.est;
  return Number.isFinite(hours) && hours > 0 ? hours : null;
};
export const estLabel = t => { const h = estHours(t); return h == null ? '—' : '≈' + h + 'h'; };
export function etaLabel(D) {
  const q = D.sources.queue.state, part = q === 'incomplete' ? '≥' : '';
  const excluded = new Set(D.remaining_work?.excluded);
  const eligible = t => !excluded.has(t.id) && t.src?.kind !== 'pack';
  const plan = D.plan.filter(eligible), now = D.now.filter(eligible);
  const deferred = D.remaining_work?.deferred ?? 0;
  const openTickets = D.sources.open_tickets;
  const partialDeferred = part || q === 'unavailable' || openTickets?.truncated || openTickets?.state === 'unavailable';
  const toGo = q === 'unavailable' ? '—' : part + String(plan.length + now.length);
  const cap = D.capacity && D.capacity.max;
  const hs = plan.map(estHours), known = hs.filter(h => h != null);
  let eta = '—', title = '';
  if (q === 'unavailable') title = 'Queue unavailable';
  else if (!plan.length) title = '';
  else if (!cap) title = 'Agent cap unknown';
  else if (D.sources.estimates?.state === 'unavailable') title = 'Estimates unavailable';
  else if (!known.length) title = 'No planned ticket has an estimate';
  else {
    const h = Math.max(1, Math.round(known.reduce((s, x) => s + x, 0) / cap));
    const miss = hs.length - known.length;
    eta = (miss || part || now.length ? '≥' : '') + h + 'h';
    title = (miss ? miss + ' planned without an estimate · ' : '') + 'at ' + cap + ' agents';
  }
  const deferredText = deferred ? ' · ' + (partialDeferred ? '≥' : '') + deferred + ' deferred' : '';
  return { text: toGo + ' to go · ETA ' + eta + deferredText + (D.capacity?.stale ? ' · cap stale' : ''), title };
}
