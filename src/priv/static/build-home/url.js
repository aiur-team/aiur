import { S, ctx } from './state.js';
export function fromServer(state = {}) {
  Object.assign(S, {
    view: state.view ?? 'list', list: state.list ?? 'priority', span: state.span ?? 1, feature: state.feature ?? null,
    fmode: state.fmode ?? 'focus', fsort: state.fsort ?? 'goal', liveMin: state.live_min ?? false,
    trees: state.trees ?? false, ticket: state.ticket ?? null,
  });
  for (const key of ['lane', 'model', 'tstate', 'astate', 'stage']) S.f[key] = [...(state[key] ?? [])];
  // The Features view's epic rows focus several features at once; the single-feature key stays `feature`.
  S.f.feature = [...(state.features ?? [])];
}
export function writeURL(extra) {
  if (extra && Object.hasOwn(extra, 'ticket')) S.ticket = extra.ticket || null;
  const params = {};
  const set = (key, value) => { if (value) params[key] = value; };
  set('view', S.view !== 'list' ? S.view : '');
  set('list', S.list !== 'priority' ? S.list : '');
  set('fsort', S.fsort !== 'goal' ? S.fsort : '');
  set('trees', S.trees ? '1' : ''); set('live', S.liveMin ? 'min' : '');
  set('span', S.span !== 1 ? String(S.span) : '');
  set('feature', S.feature); set('fmode', S.feature && S.fmode === 'compact' ? 'compact' : '');
  set('features', (S.f.feature || []).join(','));
  for (const key of ['lane', 'model', 'tstate', 'astate', 'stage']) set(key, S.f[key].join(','));
  if (extra && Object.hasOwn(extra, 'ticket')) params.ticket = extra.ticket || '';
  const life = ctx.life;
  return ctx.push('build:url', params).then(() => {
    if (ctx.life === life && !life.disposed) ctx.urlPending = false;
  }).catch(() => { if (ctx.life === life && !life.disposed) ctx.urlPending = true; });
}
export function flushURL() { ctx.urlPending = false; return writeURL(); }
