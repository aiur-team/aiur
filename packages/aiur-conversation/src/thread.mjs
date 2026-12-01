import { ThreadController } from './thread-controller.mjs';

const BASE = globalThis.HTMLElement ?? class {};
const STYLE = `:host{display:block;min-width:0;max-width:100%;color:var(--aiur-thread-fg,var(--aiur-color-fg,#1c2128));font:var(--aiur-thread-font,var(--aiur-font-body,system-ui,sans-serif))}*{box-sizing:border-box}.thread{display:flex;min-width:0;max-width:100%;flex-direction:column;gap:var(--aiur-thread-gap,12px);padding:var(--aiur-thread-padding,12px);background:var(--aiur-thread-bg,var(--aiur-color-surface,#fff));border:1px solid var(--aiur-thread-line,var(--aiur-color-line,#d0d7de));border-radius:var(--aiur-thread-radius,12px);max-height:var(--aiur-thread-max-height,60vh);overflow:auto}.entries{display:flex;min-width:0;flex-direction:column;gap:var(--aiur-thread-entry-gap,8px)}.entry{align-self:start;min-width:0;max-width:var(--aiur-thread-entry-max-width,85%);padding:var(--aiur-thread-entry-padding,8px 12px);border-radius:var(--aiur-thread-entry-radius,12px);background:var(--aiur-thread-entry-bg,var(--aiur-color-surface-2,#eef1f4));white-space:pre-wrap;overflow-wrap:anywhere}.entry[data-role="operator"]{align-self:end;background:var(--aiur-thread-own-bg,var(--aiur-color-accent,#dcecff))}.entry-body{min-width:0;overflow-wrap:anywhere}.entry time{display:block;color:var(--aiur-thread-muted,var(--aiur-color-muted,#58606a));font-size:var(--aiur-thread-timestamp-size,.8em)}.media{display:block;max-width:100%;height:auto;margin-block:var(--aiur-thread-media-gap,8px);border-radius:var(--aiur-thread-media-radius,8px)}audio.media{width:min(100%,var(--aiur-thread-audio-width,360px))}video.media{width:100%}.error{color:var(--aiur-thread-error,#b42318)}button,textarea{max-width:100%;font:inherit;color:inherit;background:var(--aiur-thread-control-bg,var(--aiur-color-surface-2,#eef1f4));border:1px solid var(--aiur-thread-line,#d0d7de);border-radius:var(--aiur-thread-control-radius,6px);padding:var(--aiur-thread-control-padding,6px 10px)}button:focus-visible,textarea:focus-visible{outline:2px solid var(--aiur-thread-focus,var(--aiur-color-focus,Highlight))}[hidden]{display:none!important}`;

/** Render thread messages into a portable, responsive default view. */
export function renderThread(messages, { mediaBaseUrl, document: doc = globalThis.document } = {}) {
  if (!doc) throw new Error('renderThread needs a document');
  const entries = doc.createElement('div');
  entries.className = 'entries';
  entries.setAttribute('part', 'entries');
  for (const entry of messages ?? []) {
    const article = doc.createElement('article');
    article.className = 'entry';
    article.setAttribute('part', 'entry');
    article.dataset.role = entry.role ?? '';
    article.dataset.kind = entry.kind ?? '';
    const body = doc.createElement('div');
    body.className = 'entry-body';
    body.setAttribute('part', 'entry-body');
    body.textContent = entry.text ?? entry.body ?? (entry.kind === 'command' ? `Command ${entry.decision_id ?? ''}` : '');
    article.append(body);
    for (const media of entry.media ?? entry.attachments ?? []) {
      const url = mediaUrl(media, mediaBaseUrl, doc);
      if (!url) continue;
      const mime = media.mime_type ?? '';
      let visual;
      if (mime.startsWith('image/')) {
        visual = doc.createElement('img');
        visual.alt = media.alt_text ?? media.name ?? 'Conversation attachment';
      } else if (mime.startsWith('audio/')) {
        visual = doc.createElement('audio');
        visual.controls = true;
      } else if (mime.startsWith('video/')) {
        visual = doc.createElement('video');
        visual.controls = true;
      } else {
        visual = doc.createElement('a');
        visual.href = url;
        visual.rel = 'noopener';
        visual.textContent = media.name ?? media.caption ?? 'Open attachment';
      }
      if (visual.tagName !== 'A') visual.src = url;
      visual.classList.add('media');
      visual.setAttribute('part', 'media');
      if (media.caption) visual.setAttribute('aria-label', media.caption);
      article.append(visual);
    }
    if (entry.at ?? entry.created_at) {
      const time = doc.createElement('time');
      time.setAttribute('part', 'timestamp');
      time.dateTime = entry.at ?? entry.created_at;
      time.textContent = new Date(time.dateTime).toLocaleString();
      article.append(time);
    }
    entries.append(article);
  }
  return entries;
}

function mediaUrl(media, mediaBaseUrl, doc) {
  let value = media?.url;
  const id = media?.attachment_id ?? media?.locator?.attachment_id;
  if (!value && id && mediaBaseUrl) value = `${mediaBaseUrl.replace(/\/$/, '')}/${encodeURIComponent(id)}`;
  if (!value && media?.locator?.kind === 'url') value = media.locator.value;
  try {
    const url = new URL(value, doc.baseURI);
    return ['http:', 'https:', 'blob:'].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

export class AiurThread extends BASE {
  #controller = new ThreadController();
  #root;
  #entries;
  #status;
  #unsubscribe;
  #adapters = {};
  #verdictDrafts = new Map();
  #mediaBaseUrl = null;

  constructor() {
    super();
    this.#root = this.attachShadow({ mode: 'open' });
    this.#root.innerHTML = `<style>${STYLE}</style><section class="thread" part="thread" aria-label="Ticket conversation"><div class="entries" part="entries"></div><p class="status" part="status" role="status"></p><p class="error" part="error" role="alert" hidden></p><slot name="controls"></slot><slot name="entry-input"></slot><slot name="load"></slot><slot name="send"></slot><slot name="entry"></slot></section>`;
    this.#entries = this.#root.querySelector('.entries');
    this.#status = this.#root.querySelector('.status');
    this.#wireController(this.#controller);
  }

  set adapters(value) { this.#adapters = value ?? {}; this.#unsubscribe?.(); this.#controller = new ThreadController(this.#adapters); this.#wireController(this.#controller); if (this.isConnected) { this.#unsubscribe = this.#controller.connect(); this.load(); } }
  get adapters() { return this.#adapters; }
  set mediaBaseUrl(value) { this.#mediaBaseUrl = value; this.#render(this.#controller.state); }
  get mediaBaseUrl() { return this.#mediaBaseUrl; }
  get state() { return this.#controller.state; }
  load() { return this.#controller.load(); }
  send(text, attachments) { return this.#controller.send(text, attachments); }
  refreshReceipt() { return this.#controller.refreshReceipt(); }
  answer(commandId, answer) { return this.#controller.answer(commandId, answer); }

  #control(name, fallbackLabel, action) {
    const slot = this.#root.querySelector(`slot[name="${name}"]`);
    const button = slot?.assignedElements?.()[0];
    if (button && button.tagName === 'BUTTON') {
      const controlState = this.#controller.state;
      button.disabled = controlState.loading || controlState.sending;
      button.setAttribute('aria-label', fallbackLabel);
      button.onclick = (event) => { event.preventDefault(); action(); };
    }
  }

  connectedCallback() { this.#unsubscribe = this.#controller.connect(); this.load(); }
  disconnectedCallback() { this.#unsubscribe?.(); }

  #wireController(controller) {
    for (const type of ['aiur-conversation-state', 'aiur-conversation-error']) {
      controller.addEventListener(type, ({ detail }) => {
        if (controller !== this.#controller) return;
        if (type === 'aiur-conversation-state') this.#render(detail);
        this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
      });
    }
  }

  #render(state) {
    this.#status.textContent = state.loading ? 'Loading conversation…' : state.entries.length ? '' : 'No messages yet';
    const error = this.#root.querySelector('.error');
    error.hidden = !state.error;
    error.textContent = state.error?.message ?? '';
    const rendered = renderThread(state.entries, { mediaBaseUrl: this.#mediaBaseUrl, document: this.ownerDocument });
    this.#entries.replaceChildren(...Array.from(rendered.children).map((article, index) => {
      const entry = state.entries[index];
      const answered = new Set(state.answeredCommands ?? []);
      if (entry.kind === 'command' && entry.decision_id && !answered.has(entry.decision_id)) {
        const form = this.ownerDocument.createElement('form'); form.setAttribute('part', 'verdict');
        const label = this.ownerDocument.createElement('label'); label.setAttribute('part', 'verdict-label'); label.textContent = 'Your answer';
        const input = this.ownerDocument.createElement('textarea'); input.required = true; input.setAttribute('part', 'verdict-input');
        input.value = this.#verdictDrafts.get(entry.decision_id) ?? '';
        input.addEventListener('input', () => this.#verdictDrafts.set(entry.decision_id, input.value));
        const submit = this.ownerDocument.createElement('button'); submit.type = 'submit'; submit.setAttribute('part', 'verdict-submit'); submit.textContent = 'Answer';
        form.addEventListener('submit', async (event) => {
          event.preventDefault(); submit.disabled = true;
          const sent = await this.answer(entry.decision_id, input.value);
          if (sent) this.#verdictDrafts.delete(entry.decision_id); else submit.disabled = false;
        });
        label.append(input); form.append(label, submit); article.append(form);
      }
      return article;
    }));
    this.#control('load', 'Refresh conversation', () => this.load());
    this.#control('send', 'Send message', () => {
      const input = this.#root.querySelector('slot[name="entry-input"]')?.assignedElements?.()[0];
      if (input) this.send(input.value);
    });
    this.setAttribute('data-loading', String(state.loading));
    if (state.error) this.setAttribute('data-error-code', state.error.code ?? 'unknown'); else this.removeAttribute('data-error-code');
    this.dispatchEvent(new CustomEvent('aiur-thread-state', { detail: state, bubbles: true, composed: true }));
  }
}

export function defineThread(tag = 'aiur-thread', registry = globalThis.customElements) {
  if (!registry) throw new Error('defineThread needs a browser with custom elements');
  const existing = registry.get(tag);
  if (existing) return existing;
  const element = tag === 'aiur-thread' ? AiurThread : class extends AiurThread {};
  registry.define(tag, element);
  return element;
}
