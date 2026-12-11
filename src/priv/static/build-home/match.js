import { AST } from './now-state.js';
import { S, FKEYS } from './state.js';
export { colKey } from './layout.js';
import { colKey } from './layout.js';
import { stagesOf } from './workflow.js';
export const NP = 'not planned';
const HIST_STATE = { done: 'merged', failed: 'failed', not_planned: NP };
export const tstate = t => t.sec === 'hist' ? (Object.hasOwn(HIST_STATE, t.status) ? HIST_STATE[t.status] : null) : t.sec === 'now' ? 'in progress' : t.sec === 'plan' ? (!t.cue ? null : t.cue.held ? 'held' : (t.cue.waitAny || t.cue.failed || t.cue.blockedChain) ? 'blocked' : 'queued') : 'open';
export const astate = t => t.sec === 'now' ? (Object.hasOwn(AST, t.agent?.state) ? t.agent.state : null) : 'none';
export function match(t, state = S) {
  for (const k of FKEYS) {
    const sel = state.f[k]; if (!sel.length) continue;
    const v = k === 'type' ? t.type : k === 'model' ? (t.agent ? t.agent.model : 'none') : k === 'feature' ? t.feature : k === 'lane' ? colKey(t) : k === 'tstate' ? tstate(t) : k === 'stage' ? stagesOf(t.id) : astate(t);
    if (Array.isArray(v) ? !v.some(x => sel.includes(x)) : !sel.includes(v)) return false;
  }
  return true;
}
