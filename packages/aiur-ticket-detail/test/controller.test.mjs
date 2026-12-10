import test from 'node:test';
import assert from 'node:assert/strict';
import { TicketDetailController } from '../src/controller.mjs';

test('loads ticket detail and publishes the returned version', async () => {
  const controller = new TicketDetailController({ read: async () => ({ identifier: '644', version: 'sha256:abc' }) });
  let state;
  controller.addEventListener('aiur-conversation-state', (event) => { state = event.detail; });
  assert.equal(await controller.load(), true);
  assert.equal(controller.state.detail.identifier, '644');
  assert.equal(state.version, 'sha256:abc');
  assert.equal(state.loading, false);
});

test('uses shared conversation state and error semantics when detail reading fails', async () => {
  const controller = new TicketDetailController({ read: async () => { throw Object.assign(new Error('expired'), { code: 'http_401' }); } });
  let failure;
  controller.addEventListener('aiur-conversation-error', (event) => { failure = event.detail; });
  assert.equal(await controller.load(), false);
  assert.deepEqual({ ...controller.state.error, error: undefined }, { ...failure, error: undefined });
  assert.equal(failure.action, 'read');
  assert.equal(failure.code, 'read_failed');
  assert.equal(failure.message, 'Could not load the conversation.');
  assert.equal(failure.error.message, 'expired');
  assert.deepEqual(controller.state.controls.refresh, { label: 'Retry loading ticket details', hidden: false, disabled: false });
  assert.deepEqual(controller.state.focusOrder, ['refresh']);
});

test('a permission failure uses the shared permission code', async () => {
  const controller = new TicketDetailController({ read: async () => { throw Object.assign(new Error('denied'), { name: 'NotAllowedError' }); } });
  await controller.load();
  assert.equal(controller.state.error.code, 'permission_denied');
});

test('discards a read completed after transport replacement', async () => {
  let finish;
  const controller = new TicketDetailController({ read: () => new Promise((resolve) => { finish = resolve; }) });
  const pending = controller.load();
  controller.adapters = { read: async () => ({ identifier: 'new' }) };
  finish({ identifier: 'old' });
  assert.equal(await pending, false);
  assert.equal(controller.state.detail, null);
  assert.equal(await controller.load(), true);
  assert.equal(controller.state.detail.identifier, 'new');
});
