import { ctx } from './state.js';
import { intake } from './protocol.js';
import { setNow } from './clock.js';
import { timed } from './perf.js';
export const applyDiff = timed('applyDiff', applyDiffImpl);
export const mergeEarlier = timed('mergeEarlier', mergeEarlierImpl);

function commit(snap, clock = true) {
  const D = { ...intake(snap), sources: snap.sources, capacity: snap.capacity, remaining_work: snap.remaining_work, repo: snap.repo };
  ctx.snap = snap; ctx.D = D;
  ctx.proto.epoch = snap.epoch; ctx.proto.generation = snap.generation;
  if (clock) setNow(snap.now);
  return { ok: true };
}
export function acceptSnapshot(msg) {
  if (!Number.isFinite(msg.now)) return { error: 'invalid' };
  try { return commit(structuredClone(msg)); }
  catch { return { error: 'invalid' }; }
}
function applyDiffImpl(msg) {
  if (!Number.isFinite(msg.now)) return { error: 'invalid' };
  try {
    const copy = structuredClone(ctx.snap);
    const ids = new Set([...msg.remove, ...msg.upsert.map(row => {
      if (!row.id || !Object.hasOwn(copy.sections, row.sec)) throw new Error('invalid row');
      return row.id;
    })]);
    for (const key of Object.keys(copy.sections)) copy.sections[key] = copy.sections[key].filter(row => !ids.has(row.id));
    for (const row of msg.upsert) copy.sections[row.sec].push(structuredClone(row));
    const set = structuredClone(msg.set);
    if (set.icons) set.icons = { ...(copy.icons || {}), ...set.icons };
    Object.assign(copy, set, { generation: msg.generation, now: msg.now });
    return commit(copy);
  } catch { return { error: 'invalid' }; }
}
function mergeEarlierImpl(msg) {
  if (msg.epoch !== ctx.proto.epoch) return { error: 'epoch' };
  try {
    const copy = structuredClone(ctx.snap), ids = new Set(ctx.D.all.map(row => row.id));
    for (const row of msg.rows) {
      if (!row.id || !Object.hasOwn(copy.sections, row.sec)) throw new Error('invalid row');
      if (!ids.has(row.id)) { copy.sections[row.sec].push(structuredClone(row)); ids.add(row.id); }
    }
    copy.history = structuredClone(msg.history);
    return commit(copy, false);
  } catch { return { error: 'invalid' }; }
}
