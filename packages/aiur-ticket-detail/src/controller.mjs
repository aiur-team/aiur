/** Headless transport and state for an embedded ticket detail. */
export class TicketDetailController extends EventTarget {
  #state = { detail: null, loading: false, error: null, version: null };
  #adapters;
  #unsubscribe;
  #request;
  #stream;

  constructor(adapters = {}) { super(); this.#adapters = adapters; }
  get state() {
    return structuredClone({
      ...this.#state,
      announcement: this.#state.error?.message ?? (this.#state.loading ? 'Loading ticket details' : ''),
      controls: { refresh: { label: this.#state.error ? 'Retry loading ticket details' : 'Refresh ticket details', hidden: false, disabled: this.#state.loading } },
      focusOrder: this.#state.loading ? [] : ['refresh'],
    });
  }

  set adapters(value) {
    this.disconnect();
    this.#adapters = value ?? {};
    this.#patch({ detail: null, error: null, version: null });
  }
  get adapters() { return this.#adapters; }

  async load(options = {}) {
    return this.#load(options, false);
  }

  async loadEarlier() {
    const cursor = this.#state.detail?.next_cursor;
    if (!cursor || this.#state.loading) return false;
    return this.#load({ cursor }, true);
  }

  async #load(options, older) {
    this.#request?.abort();
    const request = new AbortController();
    this.#request = request;
    this.#patch({ loading: true, error: null });
    try {
      const detail = await this.#adapters.read(options, request.signal);
      if (this.#request !== request) return false;
      this.#patch(older ? { detail: appendEarlier(this.#state.detail, detail) } : { detail, version: detail.version ?? null });
      return true;
    } catch (error) {
      if (this.#request === request) this.#patch({ error: conversationError('read', error) });
      return false;
    } finally {
      if (this.#request === request) {
        this.#request = null;
        this.#patch({ loading: false });
      }
    }
  }

  connect() {
    this.#stopStream();
    const stream = new AbortController();
    this.#stream = stream;
    this.#unsubscribe = this.#adapters.subscribe?.((event) => {
      if (stream.signal.aborted) return;
      if (event?.error) {
        this.#patch({ error: conversationError('read', event.error) });
        return;
      }
      if (event?.version && event.version === this.#state.version) return;
      void this.load();
    }) ?? null;
    return () => { if (this.#stream === stream) this.disconnect(); };
  }

  disconnect() {
    this.#stopStream();
    if (this.#request) {
      this.#request.abort();
      this.#request = null;
      this.#patch({ loading: false });
    }
  }

  #stopStream() {
    this.#stream?.abort();
    this.#stream = null;
    this.#unsubscribe?.();
    this.#unsubscribe = null;
  }

  #patch(patch) {
    this.#state = { ...this.#state, ...patch };
    const state = this.state;
    this.dispatchEvent(new CustomEvent('aiur-conversation-state', { detail: state }));
    this.dispatchEvent(new CustomEvent('aiur-ticket-detail-state', { detail: state }));
    if (this.#state.error) this.dispatchEvent(new CustomEvent('aiur-conversation-error', { detail: this.#state.error }));
  }
}

function appendEarlier(current, page) {
  const timeline = new Map([...page.timeline ?? [], ...current.timeline ?? []].map(entry => [JSON.stringify(entry), entry]));
  return { ...current, timeline: [...timeline.values()], next_cursor: page.next_cursor };
}

function conversationError(action, error) {
  const messages = { permission_denied: 'Permission denied.', read_failed: 'Could not load the conversation.' };
  const reported = error?.code;
  const code = Object.hasOwn(messages, reported) ? reported : error?.name === 'NotAllowedError' || error?.name === 'PermissionDeniedError' ? 'permission_denied' : 'read_failed';
  return { action, code, message: messages[code], error };
}
