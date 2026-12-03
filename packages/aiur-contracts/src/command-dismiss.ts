export interface CommandDismissRequest {
  idempotency_key: string;
  expected_version: number;
}

/** Dismiss a Command using the same ticket-scoped bearer grant as answer. */
export async function dismissCommand(
  baseUrl: string | URL,
  decisionId: string,
  scopeToken: string,
  request: CommandDismissRequest,
  options: { fetch?: typeof fetch; signal?: AbortSignal; project?: string } = {},
): Promise<void> {
  const url = new URL(`/api/v1/commands/${encodeURIComponent(decisionId)}/dismiss`, baseUrl);
  if (options.project) {
    url.searchParams.set("project", options.project);
  }
  const requestFetch = options.fetch ?? globalThis.fetch;
  const response = await requestFetch(url, {
    method: "POST",
    headers: {
      authorization: `Bearer ${scopeToken}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(request),
    signal: options.signal,
  });

  await response.body?.cancel();
  if (!response.ok) {
    throw new Error(`Aiur Command dismissal failed (HTTP ${response.status})`);
  }
}
