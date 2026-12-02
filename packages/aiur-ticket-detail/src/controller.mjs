/** Headless transport and state for an embedded ticket detail. */
export class TicketDetailController extends EventTarget {
  #state = { detail: null, loading: false, error: null, version: null };
  #adapters;
  #unsubscribe;
  #generation = 0;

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
    this.#generation++;
    this.#adapters = value ?? {};
    this.#patch({ detail: null, error: null, version: null });
  }
  get adapters() { return this.#adapters; }

  async load(options = {}) {
    const generation = this.#generation;
    this.#patch({ loading: true, error: null });
    try {
      const detail = await this.#adapters.read(options);
      if (generation !== this.#generation) return false;
      this.#patch({ detail, version: detail.version ?? null });
      return true;
    } catch (error) {
      if (generation === this.#generation) this.#patch({ error: conversationError('read', error) });
      return false;
    } finally {
      if (generation === this.#generation) this.#patch({ loading: false });
    }
  }

  connect() {
    this.disconnect();
    this.#unsubscribe = this.#adapters.subscribe?.((event) => {
      if (event?.error) {
        this.#patch({ error: conversationError('read', event.error) });
        return;
      }
      if (event?.version && event.version === this.#state.version) return;
      void this.load();
    }) ?? null;
    return () => this.disconnect();
  }

  disconnect() { this.#unsubscribe?.(); this.#unsubscribe = null; }

  #patch(patch) {
    this.#state = { ...this.#state, ...patch };
    const state = this.state;
    this.dispatchEvent(new CustomEvent('aiur-conversation-state', { detail: state }));
    this.dispatchEvent(new CustomEvent('aiur-ticket-detail-state', { detail: state }));
    if (this.#state.error) this.dispatchEvent(new CustomEvent('aiur-conversation-error', { detail: this.#state.error }));
  }
}

function conversationError(action, error) {
  const messages = { permission_denied: 'Permission denied.', read_failed: 'Could not load the conversation.' };
  const reported = error?.code;
  const code = Object.hasOwn(messages, reported) ? reported : error?.name === 'NotAllowedError' || error?.name === 'PermissionDeniedError' ? 'permission_denied' : 'read_failed';
  return { action, code, message: messages[code], error };
}
