import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const { project } = require('../../priv/build_activity/projection.cts');

const row = (id, extra = {}) => ({
  id: String(id),
  num: typeof id === 'number' ? id : null,
  title: `Work ${id}`,
  epic: 'public',
  feature: 'road',
  ...extra,
});

function input() {
  return {
    repository: 'org/north',
    members: ['1', '2', '3', 'pack:road/track'],
    board: {
      sections: {
        now: [row(1, { deps: ['2', '99'], children: ['99'], status: 'running', pct: null })],
        plan: [row(99, { title: 'Private queue item', epic: 'hidden', feature: 'hidden' }), row('pack:road/track')],
        nq: [],
      },
      hist: [row(2, { end: 100 }), row(99, { end: 150, title: 'Private history item' }), row(3, { end: 200 })],
      history_meta: { total: 3 },
      lanes: { public: { label: 'Public lane', count: 190 }, hidden: { label: 'Private lane' } },
      features: { road: { label: 'Road project', stats: { total: 123 } }, hidden: { label: 'Private feature' } },
    },
    now: 500,
    offset: 0,
    limit: 1,
  };
}

test('filters forbidden rows before pagination, grouping, totals and dependency links', () => {
  const result = project(input());
  assert.deepEqual(result.sections.now[0].dependencies, ['2']);
  assert.deepEqual(result.sections.now[0].unblocks, []);
  assert.deepEqual(result.sections.hist.map(({ id }) => id), ['3']);
  assert.deepEqual(result.history, { total: 2, next_offset: 1 });
  assert.deepEqual(result.lanes, [{ key: 'public', label: 'Public lane', hue: null }]);
  assert.deepEqual(result.features, [{ key: 'road', label: 'Road project', hue: null }]);
  assert.doesNotMatch(JSON.stringify(result), /Private|\b190\b|\b123\b|\b99\b/);
});

test('only includes the planning member authorized by the grant and never gives it a ticket number', () => {
  const value = input();
  const planned = project(value).sections.plan[0];
  assert.deepEqual(planned.identity, { repository: 'org/north', id: 'pack:road/track', kind: 'planning' });
  assert.equal(planned.number, null);
  assert.equal(planned.queue_position, null);
  value.members.pop();
  assert.deepEqual(project(value).sections.plan, []);
});

test('a new polling time or forbidden change never changes an authorized page version', () => {
  const value = input();
  const before = project(value);
  value.now = 600;
  value.board.hist[1].title = 'Other private history';
  value.board.history_meta.total++;
  value.offset = 1;
  const page = project(value);
  assert.equal(page.version, before.version);
  assert.deepEqual(page.sections.hist.map(({ id }) => id), ['2']);
  assert.equal(page.history.next_offset, null);
  value.board.sections.now[0].pct = 0;
  const updated = project(value);
  assert.notEqual(updated.version, before.version);
  assert.equal(before.sections.now[0].progress, null);
  assert.equal(updated.sections.now[0].progress, 0);
});

test('the same number from another repository has a different identity and version', () => {
  const north = project(input());
  const south = project({ ...input(), repository: 'org/south' });
  assert.notDeepEqual(north.sections.now[0].identity, south.sections.now[0].identity);
  assert.notEqual(north.version, south.version);
});
