import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const { find } = require('./media.cts');

test('find reads only the metadata file keyed by attachment id', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aiur-thread-media-index-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const attachmentId = 'med_0123456789abcdef01234567';
  const file = path.join(root, 'upload.bin');
  fs.writeFileSync(file, 'clip');
  fs.writeFileSync(path.join(root, `${attachmentId}.json`), JSON.stringify({
    upload_id: 'upl_aaaaaaaaaaaaaaaaaaaaaaaa',
    attachment_id: attachmentId,
    path: file,
    kind: 'audio',
    mime_type: 'audio/ogg',
    byte_size: 4,
    created_at: Date.now(),
  }));
  const originalRead = fs.readFileSync;
  const originalList = fs.readdirSync;
  const reads = [];
  let listings = 0;
  fs.readFileSync = function (target, ...args) {
    reads.push(String(target));
    return originalRead.call(this, target, ...args);
  };
  fs.readdirSync = function (...args) {
    listings++;
    return originalList.apply(this, args);
  };
  try {
    assert.equal(find({ root, attachment_id: attachmentId }).attachment_id, attachmentId);
  } finally {
    fs.readFileSync = originalRead;
    fs.readdirSync = originalList;
  }
  assert.deepEqual(reads, [path.join(root, `${attachmentId}.json`)]);
  assert.equal(listings, 0);
});
