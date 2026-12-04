import assert from 'node:assert/strict';
import test from 'node:test';
import { dismissCommand } from '../dist/index.js';

test('dismiss sends the scoped request and surfaces a conflict', async () => {
  const request = { idempotency_key: 'dismiss-1', expected_version: 3 };
  const statuses = [200, 409];
  const fetch = async (url, options) => {
    assert.equal(url.href, 'https://aiur.example/api/v1/commands/dec%2F1/dismiss?project=owner%2Frepo');
    assert.equal(options.method, 'POST');
    assert.equal(options.headers.authorization, 'Bearer grant');
    assert.equal(options.headers['content-type'], 'application/json');
    assert.deepEqual(JSON.parse(options.body), request);
    return new Response('{}', { status: statuses.shift() });
  };

  const options = { fetch, project: 'owner/repo' };
  await dismissCommand('https://aiur.example/', 'dec/1', 'grant', request, options);
  await assert.rejects(dismissCommand('https://aiur.example/', 'dec/1', 'grant', request, options), /HTTP 409/);
});
