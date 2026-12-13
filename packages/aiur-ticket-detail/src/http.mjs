/** HTTP transport for TicketDetailController: the detail read and its SSE change stream. */
export function ticketDetailHttpAdapters({ baseUrl, token, identifier }) {
  const base = new URL(baseUrl);
  const headers = { authorization: `Bearer ${token}` };
  const detailPath = `/api/v1/tickets/${encodeURIComponent(identifier)}/detail`;
  return {
    async read(query = {}, signal) {
      const url = new URL(detailPath, base);
      for (const [key, value] of Object.entries(query)) if (value != null) url.searchParams.set(key, value);
      const response = await fetch(url, { headers, signal });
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
