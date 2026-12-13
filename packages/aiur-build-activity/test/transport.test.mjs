import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { BUILD_ACTIVITY_CONTRACT, identityKey, buildActivityHttp, parseSnapshot } from '../dist/index.mjs';

const snapshot = {
  contract: BUILD_ACTIVITY_CONTRACT, contract_version: 1, repository: 'org/north',
  version: 'abc', observed_at: null, sections: { now: [], plan: [], nq: [], hist: [] },
  lanes: [], features: [], history: { total: null, next_cursor: 'opaque' },
};

test('passes authorized request fields and abort signals to the three bounded reads', async () => {
  const requests = [];
  const fetch = async (url, init) => {
    requests.push([url, init]);
    if (url.pathname.endsWith('/history')) {
      return Response.json({ version: 'abc', rows: [], history: { total: null, next_cursor: null } });
    }
    if (url.pathname.endsWith('/build-order')) {
      return Response.json({ contract: 'aiur.build_order', contract_version: 1, tickets: [] });
    }
    return Response.json(snapshot);
  };
  const source = buildActivityHttp({ baseUrl: 'https://aiur.example', token: 'fixture', project: 'org/north', pageSize: 2, fetch });
  const { signal } = new AbortController();
  assert.deepEqual(await source.snapshot({ signal }), snapshot);
  assert.equal((await source.history('opaque/=+?', 'org/north', { signal })).history.next_cursor, null);
  await source.buildOrder('42', { signal });
  assert.deepEqual(requests.map(([url, options]) => [
    url.pathname, Object.fromEntries(url.searchParams), options.headers.authorization, options.signal === signal,
  ]), [
    ['/api/v1/build-activity/snapshot', { limit: '2', project: 'org/north' }, 'Bearer fixture', true],
    ['/api/v1/build-activity/history', { cursor: 'opaque/=+?', limit: '2', project: 'org/north' }, 'Bearer fixture', true],
    ['/api/v1/build-activity/build-order', { root: '42', project: 'org/north' }, 'Bearer fixture', true],
  ]);
});

test('carries server resync codes and refuses a member from a different repository', async () => {
  const source = buildActivityHttp({
    baseUrl: 'https://aiur.example', token: 'fixture',
    fetch: async () => Response.json({ error: { code: 'resync_required' } }, { status: 409 }),
  });
  await assert.rejects(source.history('cursor', 'org/north'), { code: 'resync_required', status: 409 });
  assert.throws(() => parseSnapshot({
    ...snapshot, sections: {
      ...snapshot.sections, now: [{
        section: 'now', id: '42', number: 42, title: 'South ticket', identity: { repository: 'org/south', id: '42', kind: 'ticket' },
        status: null, lane: null, feature: null, progress: null, started_at: null, ended_at: null, estimate_hours: null, queue_position: null,
        dependencies: [], unblocks: [],
      }],
    },
  }), /Invalid Build Activity now section/);
  assert.notEqual(identityKey({ repository: 'org/north', id: '42', kind: 'ticket' }), identityKey({ repository: 'org/south', id: '42', kind: 'ticket' }));
});

test('exports the packaged runtime, stylesheet and declarations', async () => {
  const { exports } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  for (const file of [...Object.values(exports['.']), exports['./style.css']]) {
    assert((await readFile(new URL(`../${file}`, import.meta.url), 'utf8')).length > 0);
  }
});
