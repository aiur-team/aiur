import { TicketDetailController } from './controller.mjs';

const Base = globalThis.HTMLElement ?? class {};
const style = `:host{display:block;color:var(--aiur-ticket-fg,#20252b);font:var(--aiur-ticket-font,system-ui,sans-serif)}*{box-sizing:border-box}.card{display:grid;gap:1rem;max-width:100%;padding:var(--aiur-ticket-padding,1rem);background:var(--aiur-ticket-bg,#fff);border:1px solid var(--aiur-ticket-border,#d6dbe1);border-radius:var(--aiur-ticket-radius,12px)}.summary,.timeline,.gallery{min-width:0}.media{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr));gap:.75rem}.media img,.media video,.media audio{display:block;width:100%;max-height:320px;object-fit:contain}.timeline{display:grid;gap:.5rem}.entry{padding:.6rem;border-inline-start:3px solid var(--aiur-ticket-accent,#5965d8);overflow-wrap:anywhere}.muted{color:var(--aiur-ticket-muted,#667085)}[part=status]{justify-self:start;border-radius:999px;padding:.2rem .65rem;background:var(--aiur-ticket-chip,#eef0ff)}[part=error]{color:var(--aiur-ticket-error,#b42318)}button{font:inherit}@media(max-width:420px){.card{padding:.75rem}.media{grid-template-columns:minmax(0,1fr)}}`;

export class AiurTicketDetail extends Base {
  #controller = new TicketDetailController();
  #unsubscribe;
  #options = {};

  constructor() {
    super();
    if (!this.attachShadow) return;
    this.attachShadow({ mode: 'open' });
    this.shadowRoot.innerHTML = `<style>${style}</style><article class="card" part="card"><header part="header"><h2 part="title"></h2><span part="status"></span></header><p class="muted" part="announcement" aria-live="polite"></p><section class="summary" part="summary"></section><section class="gallery" part="gallery"></section><section class="timeline" part="timeline"></section><p part="error" role="status" hidden></p><button part="retry" type="button">Refresh</button><slot name="controls"></slot></article>`;
    this.#controller.addEventListener('aiur-ticket-detail-state', (event) => this.#render(event.detail));
    this.shadowRoot.querySelector('[part=retry]').addEventListener('click', () => this.#controller.load());
    this.addEventListener('click', (event) => {
      if (event.target.closest?.('[slot="controls"][data-command="refresh"]')) void this.#controller.load();
    });
  }

  set adapters(adapters) { this.#controller.adapters = adapters; }
  get adapters() { return this.#controller.adapters; }
  get controller() { return this.#controller; }
  configure(options) { this.#options = options; this.#controller.adapters = options.adapters ?? makeAdapters(options); this.#render(this.#controller.state); return this; }

  connectedCallback() { this.#unsubscribe = this.#controller.connect(); void this.load(); }
  disconnectedCallback() { this.#unsubscribe?.(); this.#controller.disconnect(); }
  load() { return this.#controller.load(); }

  #render(state) {
    if (!this.shadowRoot) return;
    const detail = state.detail;
    this.shadowRoot.querySelector('[part=title]').textContent = detail?.title ?? this.#options.identifier ?? 'Ticket';
    this.shadowRoot.querySelector('[part=status]').textContent = detail?.status?.replaceAll('_', ' ') ?? (state.loading ? 'Loading' : 'Unavailable');
    this.shadowRoot.querySelector('[part=announcement]').textContent = state.announcement ?? '';
    this.shadowRoot.querySelector('[part=summary]').textContent = detail?.summary?.text ?? '';
    this.#renderMedia(detail?.media ?? []);
    this.#renderTimeline(detail?.timeline ?? []);
    const error = this.shadowRoot.querySelector('[part=error]');
    error.hidden = !state.error;
    error.textContent = state.error?.message ?? '';
    const refresh = this.shadowRoot.querySelector('[part=retry]');
    refresh.disabled = state.controls?.refresh?.disabled ?? false;
    refresh.setAttribute('aria-label', state.controls?.refresh?.label ?? 'Refresh ticket details');
    refresh.textContent = state.error ? 'Retry' : 'Refresh';
    for (const control of this.querySelectorAll('[slot="controls"][data-command="refresh"]')) {
      const controlState = state.controls?.refresh;
      control.hidden = controlState?.hidden ?? false;
      control.disabled = controlState?.disabled ?? false;
      control.setAttribute('aria-label', controlState?.label ?? 'Refresh ticket details');
    }
    this.dispatchEvent(new CustomEvent('aiur-ticket-detail-render', { detail: state, bubbles: true, composed: true }));
  }

  #renderMedia(items) {
    const gallery = this.shadowRoot.querySelector('[part=gallery]');
    gallery.replaceChildren();
    for (const item of items) {
      const figure = document.createElement('figure');
      figure.setAttribute('part', 'media-item');
      const visual = item.kind === 'image' ? document.createElement('img') : item.kind === 'video' ? document.createElement('video') : item.kind === 'audio' ? document.createElement('audio') : null;
      if (visual) {
        visual.src = item.url;
        visual.setAttribute('part', 'media');
        if (visual instanceof HTMLMediaElement) visual.controls = true;
        if (visual instanceof HTMLImageElement) visual.alt = item.caption ?? '';
        figure.append(visual);
      }
      const caption = document.createElement('figcaption');
      caption.setAttribute('part', 'caption');
      caption.textContent = item.caption ?? item.kind;
      figure.append(caption);
      gallery.append(figure);
    }
  }

  #renderTimeline(entries) {
    const timeline = this.shadowRoot.querySelector('[part=timeline]');
    timeline.replaceChildren();
    for (const entry of entries) {
      const row = document.createElement('article');
      row.className = 'entry';
      row.setAttribute('part', 'timeline-entry');
      const title = document.createElement('strong');
      title.setAttribute('part', 'timeline-label');
      title.textContent = entry.label ?? entry.kind;
      row.append(title);
      if (entry.detail?.quote) {
        const quote = document.createElement('blockquote');
        quote.setAttribute('part', 'verdict-quote');
        quote.textContent = entry.detail.quote;
        row.append(quote);
      }
      if (entry.at) {
        const time = document.createElement('time');
        time.dateTime = entry.at;
        time.textContent = new Date(entry.at).toLocaleString();
        row.append(time);
      }
      timeline.append(row);
    }
  }
}

function makeAdapters({ baseUrl, token, identifier }) {
  const base = new URL(baseUrl);
  const headers = { authorization: `Bearer ${token}` };
  const detailPath = `/api/v1/tickets/${encodeURIComponent(identifier)}/detail`;
  return {
    async read(query = {}) {
      const url = new URL(detailPath, base);
      for (const [key, value] of Object.entries(query)) if (value != null) url.searchParams.set(key, value);
      const response = await fetch(url, { headers });
      if (!response.ok) throw Object.assign(new Error(`Ticket detail request failed (${response.status})`), { code: `http_${response.status}` });
      return response.json();
    },
    subscribe(callback) {
      const url = new URL(`${detailPath}/stream`, base);
      const abort = new AbortController();
      void readEvents(url, headers, abort.signal, callback);
      return () => abort.abort();
    }
  };
}

async function readEvents(url, headers, signal, callback) {
  try {
    const response = await fetch(url, { headers, signal });
    if (!response.ok || !response.body) throw new Error(`Ticket stream failed (${response.status})`);
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let pending = '';
    while (!signal.aborted) {
      const { value, done } = await reader.read();
      if (done) break;
      pending += decoder.decode(value, { stream: true });
      const blocks = pending.split(/\r?\n\r?\n/);
      pending = blocks.pop() ?? '';
      for (const block of blocks) dispatchEventBlock(block, callback);
    }
  } catch (error) {
    if (!signal.aborted) callback(normalizeStreamError(error));
  }
}

function dispatchEventBlock(block, callback) {
  const event = block.split(/\r?\n/).filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trim()).join('\n');
  if (event) callback(JSON.parse(event));
}

function normalizeStreamError(error) {
  return { error: { code: 'ticket_stream_unavailable', message: error?.message ?? 'Ticket updates are unavailable', retryable: true } };
}

export function defineTicketDetail(registry = globalThis.customElements) {
  if (registry && !registry.get('aiur-ticket-detail')) registry.define('aiur-ticket-detail', AiurTicketDetail);
}

export function mountTicketDetail(element, options) {
  defineTicketDetail(element.ownerDocument?.defaultView?.customElements ?? globalThis.customElements);
  if (!(element instanceof AiurTicketDetail)) {
    const component = element.ownerDocument.createElement('aiur-ticket-detail');
    component.configure(options);
    element.replaceChildren(component);
    element = component;
  } else {
    element.configure(options);
  }
  return { controller: element.controller, destroy: () => element.remove(), commands: { refresh: () => element.controller.load() } };
}
