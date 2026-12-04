import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isUnfiled, refText, refTitle, queueText, srcLine, srcTitle, findWas } from '../../priv/static/build-home/unfiled.js';
import { stClass, stText } from '../../priv/static/build-home/list.js';
import { treeStatus } from '../../priv/static/build-home/chains.js';
import { headerHTML } from '../../priv/static/build-home/modal/header.js';
const pack = { id: 'pack:demo/A', sec: 'plan', num: null, qpos: null, src: { kind: 'pack', path: 'docs/build-plan.md', wave: null }, title: '<img src=x>', wave: 1 };
test('future regression guard: modal header renders the canonical CI-wait label', () => {
  const html = headerHTML({ ...pack, sec: 'now', agent: { state: 'ci_wait', model: 'codex' } });
  assert.match(html, /bm-st idle/);
  assert.match(html, /Waiting for CI/);
  assert.doesNotMatch(html, /Planned · not filed/);
});
test('the ticket header shows the lifecycle status alongside the CI phase', () => {
  const ticket = { ...pack, num: 42, sec: 'now', agent: { state: 'ci_wait' } };
  const observed = headerHTML({ ...ticket, lifecycle_status: 'in_progress' });
  assert.match(observed, /<span class="bm-lifecycle">in_progress<\/span>/);
  assert.match(observed, /Waiting for CI/);
  assert.doesNotMatch(headerHTML(ticket), /bm-lifecycle/);
});
test('filed unknown references and invalid queues remain distinct from unfiled', () => {
  for (const num of [null, undefined, NaN, Infinity, '1<b>']) {
    assert.equal(refText({num}), '#—');
    assert.equal(refTitle({num}), 'Ticket number unknown');
  }
  for (const qpos of [NaN, Infinity, '1<b>']) assert.equal(queueText({num: 9, qpos}), 'Q—');
  assert.equal(queueText({num: 9, qpos: null}), 'Q?');
  assert.equal(refText(pack), '—');
  assert.equal(queueText(pack), 'Not filed');
});
test('unfiled identities and unknown queue positions are explicit', () => {
  assert.equal(isUnfiled(null), false); assert.equal(isUnfiled(undefined), false); assert.equal(isUnfiled(pack), true); assert.equal(refText(pack), '—'); assert.equal(refTitle(pack), 'Not filed yet');
  assert.equal(refText({num: 57}), '#57'); assert.equal(queueText(pack), 'Not filed');
  assert.equal(queueText({num: 9, qpos: null}), 'Q?'); assert.equal(queueText({num: 9, qpos: 3}), 'Q3');
  assert.equal(stClass(pack), 'open'); assert.equal(stText(pack), 'Not filed'); assert.equal(treeStatus(pack), 'Not filed · W1');
});
test('source phases preserve zero and omit unknown phase', () => {
  assert.equal(srcLine(pack), 'docs/build-plan.md · not filed yet');
  assert.equal(srcLine({...pack, src: {...pack.src, wave: 0}}), 'docs/build-plan.md · wave 0 · not filed yet');
});
test('source-less pack identities stay unfiled without inventing a source path', () => {
  for (const src of [undefined, null]) {
    const row = {id:'pack:unknowns/alpha', num:null, src};
    assert.equal(isUnfiled(row), true);
    assert.equal(refText(row), '—'); assert.equal(queueText(row), 'Not filed');
    assert.equal(stText(row), 'Not filed');
    assert.equal(srcLine(row), 'Source unknown · not filed yet');
    assert.equal(srcTitle(row), 'Source unknown');
    assert.equal(isUnfiled({...row, num:57}), false);
    assert.equal(isUnfiled({...row, id:'57'}), false);
  }
});
test('filed alias lookup resolves old pack identity', () => {
  const filed = {id:'57', was:pack.id}; assert.equal(findWas([filed], pack.id), filed); assert.equal(findWas([filed], 'pack:demo/X'), null);
});
test('modal header uses the source and safely renders a pack title', () => {
  const html = headerHTML(pack);
  assert.match(html, /Planned · not filed/); assert.match(html, /title="Not filed yet">—/);
  assert.match(html, /aria-disabled="true" title="From docs\/build-plan.md"/);
  assert.match(html, /&lt;img src=x&gt;/); assert.doesNotMatch(html, /#null|Qnull/);
});
test('pack-only first wave is not ready and unavailable packs retain the marker', async () => {
  const { computeLayout } = await import('../../priv/static/build-home/layout.js');
  const { resetState, S } = await import('../../priv/static/build-home/state.js');
  resetState();
  const D = {hist:[],now:[],plan:[{...pack,epic:null}],nq:[],lanes:{},features:{},byId:{}};
  const sources = {queue:{state:'ok'},index:{state:'ok'},history:{state:'ok'},packs:{state:'unavailable',observed_at:0,reason:'1 of 2 planning packs could not be read'}};
  const L = computeLayout(D,S,{vpW:1440,vpH:1000,gut:80},sources);
  assert.equal(L.secs.plan.labels[0].t, '1');
  assert.equal(L.secs.plan.marks.at(-1).label, 'Planning packs unavailable');
  assert.match(L.secs.plan.marks.at(-1).sub, /1 of 2.*checked/);
  const healthy = computeLayout(D,S,{vpW:1440,vpH:1000,gut:80},{...sources,packs:{state:'ok'}});
  assert.equal(healthy.secs.plan.marks.length,0);
  assert.ok(Math.abs(L.secs.plan.h - healthy.secs.plan.h - 104) < 0.001);
});
test('an empty planned list preserves escaped pack failures and observation time', async () => {
  const { listHTML } = await import('../../priv/static/build-home/list.js');
  const { resetState, S } = await import('../../priv/static/build-home/state.js');
  resetState();
  const D = {hist:[],now:[],plan:[],nq:[],lanes:{},features:{},children:{}};
  const sources = {queue:{state:'ok'},index:{state:'ok'},history:{state:'ok'},packs:{state:'unavailable',observed_at:0,reason:'1 of 2 <broken> packs'}};
  const html = listHTML(D,S,{more:false},{sources},0);
  assert.match(html, /data-sec="plan"/);
  assert.match(html, /Planning packs unavailable.*1 of 2 &lt;broken&gt; packs.*checked/);
  assert.doesNotMatch(html, /<broken>/);
});

test('planned list reports unknown pack failure cause and checked time honestly', async () => {
  const { listHTML } = await import('../../priv/static/build-home/list.js');
  const { resetState, S } = await import('../../priv/static/build-home/state.js');
  resetState();
  const D = {hist:[],now:[],plan:[],nq:[],lanes:{},features:{},children:{}};
  for (const packs of [{state:'unavailable'}, {state:'unavailable',reason:null,observed_at:null}, {state:'unavailable',reason:'',observed_at:null}, {state:'unavailable',observed_at:NaN}]) {
    const sources = {queue:{state:'ok'},index:{state:'ok'},history:{state:'ok'},packs};
    const html = listHTML(D,S,{more:false},{sources},123456789);
    assert.match(html, /Planning packs unavailable · unknown cause · checked unknown<\/em>/);
  }
});
test('planned board reports unknown pack failure cause and checked time honestly', async () => {
  const { computeLayout } = await import('../../priv/static/build-home/layout.js');
  const { resetState, S } = await import('../../priv/static/build-home/state.js');
  resetState();
  const D = {hist:[],now:[],plan:[],nq:[],lanes:{},features:{},byId:{}};
  for (const packs of [{state:'unavailable'}, {state:'unavailable',reason:null,observed_at:null}, {state:'unavailable',reason:'',observed_at:null}, {state:'unavailable',observed_at:NaN}]) {
    const sources = {queue:{state:'ok'},index:{state:'ok'},history:{state:'ok'},packs};
    const mark = computeLayout(D,S,{vpW:1440,vpH:1000,gut:80},sources).secs.plan.marks.at(-1);
    assert.equal(mark.label, 'Planning packs unavailable');
    assert.equal(mark.sub, 'unknown cause · checked unknown');
  }
});
