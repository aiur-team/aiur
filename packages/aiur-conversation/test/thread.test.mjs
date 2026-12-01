import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<body></body>', { url: 'http://localhost' });
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.EventTarget = dom.window.EventTarget;
globalThis.Event = dom.window.Event;
globalThis.CustomEvent = dom.window.CustomEvent;
globalThis.customElements = dom.window.customElements;
globalThis.document = dom.window.document;

test('thread element renders entries, exposes controls slot and refreshes on live changes', async () => {
  const { AiurThread, defineThread } = await import('../src/thread.mjs');
  const registry = dom.window.customElements;
  registry.define('aiur-thread', AiurThread);
  const element = dom.window.document.createElement('aiur-thread');
  element.innerHTML = '<button slot="controls">Refresh</button>';
  dom.window.document.body.append(element);
  let changed;
  let reads = 0;
  let verdict;
  element.adapters = {
    read: async () => { reads += 1; return { entries: [{ pos: reads * 2 - 1, role: 'agent', kind: 'message', text: `Reply ${reads}`, media: [{ url: '/media/generated.png', name: 'generated.png', mime_type: 'image/png' }] }, { pos: reads * 2, kind: 'command', decision_id: 'decision-7' }], next_after: reads * 2 }; },
    send: async () => ({}), subscribe: (callback) => { changed = callback; return () => {}; },
    answer: async (payload) => { verdict = payload; return {}; },
  };
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(element.shadowRoot.querySelector('[part="entry-body"]').textContent, 'Reply 1');
  assert.equal(element.shadowRoot.querySelector('[part="media"]').alt, 'generated.png');
  const form = element.shadowRoot.querySelector('[part="verdict"]');
  form.querySelector('textarea').value = 'Proceed with the fix';
  form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(verdict, { command_id: 'decision-7', answer: 'Proceed with the fix' });
  assert.ok(element.shadowRoot.querySelector('slot[name="controls"]'));
  changed();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(element.state.entries.length, 4);
  assert.equal(typeof defineThread('other-thread', registry), 'function');
  element.remove();
});

test('slotted thread controls call the controller commands', async () => {
  const { defineThread } = await import('../src/thread.mjs');
  defineThread('host-thread', dom.window.customElements);
  const thread = dom.window.document.createElement('host-thread');
  dom.window.document.body.append(thread);
  let reads = 0;
  let sent = null;
  thread.adapters = {
    read: async () => ({ entries: [], next_after: 0 }),
    send: async (message) => { sent = message; return { request_id: 41, status: 'queued' }; },
  };
  const input = dom.window.document.createElement('textarea');
  input.slot = 'entry-input';
  input.value = 'Hello from host controls';
  const send = dom.window.document.createElement('button');
  send.slot = 'send';
  const load = dom.window.document.createElement('button');
  load.slot = 'load';
  thread.append(input, send, load);
  await thread.load();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(thread.shadowRoot.querySelector('slot[name="send"]').assignedElements()[0], send);
  assert.equal(typeof send.onclick, 'function');
  assert.equal(thread.state.loading, false);
  assert.equal(send.disabled, false);
  const originalLoad = thread.adapters.read;
  thread.adapters.read = async (...args) => { reads++; return originalLoad(...args); };
  load.click();
  await new Promise((resolve) => setTimeout(resolve, 0));
  send.click();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.ok(reads > 0);
  assert.equal(sent.text, 'Hello from host controls');
  assert.equal(typeof sent.client_request_id, 'string');
  assert.equal(thread.state.receipt.status, 'queued');
  assert.equal(thread.state.sending, false);
  assert.equal(thread.state.entries.length, 0);
  assert.equal(thread.state.sending, false);
  thread.remove();
});

test('renderThread resolves attachment ids into responsive image, audio and video media', async () => {
  const dom = new JSDOM('<body></body>', { url: 'https://host.example/app' });
  const { renderThread } = await import('../src/thread.mjs');
  const view = renderThread([
    { pos: 1, role: 'operator', text: 'See these', attachments: [
      { attachment_id: 'img_1', mime_type: 'image/png', alt_text: 'Screenshot' },
      { attachment_id: 'aud_2', mime_type: 'audio/ogg', caption: 'Clip' },
      { attachment_id: 'vid_3', mime_type: 'video/mp4' },
    ] },
  ], { mediaBaseUrl: '/api/v1/executor/thread/attachments', document: dom.window.document });
  assert.equal(view.querySelector('[part="entry-body"]').textContent, 'See these');
  assert.equal(view.querySelector('img').src, 'https://host.example/api/v1/executor/thread/attachments/img_1');
  assert.equal(view.querySelector('img').alt, 'Screenshot');
  assert.equal(view.querySelector('audio').controls, true);
  assert.equal(view.querySelector('video').controls, true);
  assert.equal(view.querySelectorAll('[part="media"]').length, 3);
  const unsafe = renderThread([{ text: 'x', media: [{ url: 'javascript:alert(1)', mime_type: 'image/png' }] }], { document: dom.window.document });
  assert.equal(unsafe.querySelector('[part="media"]'), null);
  dom.window.close();
});
