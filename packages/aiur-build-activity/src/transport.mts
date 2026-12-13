import { parseHistory, parseSnapshot, type ActivityBuildOrder, type ActivityHistoryPage, type ActivitySnapshot } from './contract.mjs';

export type ReadOptions = { signal?: AbortSignal };
export type BuildActivitySource = {
  snapshot(options?: ReadOptions): Promise<ActivitySnapshot>;
  history(cursor: string, repository: string, options?: ReadOptions): Promise<ActivityHistoryPage>;
  buildOrder?(root: string | null, options?: ReadOptions): Promise<ActivityBuildOrder>;
};
export type BuildActivityClientOptions = {
  baseUrl: string;
  token: string;
  project?: string;
  pageSize?: number;
  fetch?: typeof fetch;
};

export class BuildActivityError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, status: number) {
    super(`Build Activity request failed (${status})`);
    this.code = code;
    this.status = status;
  }
}

/** Reads the grant-scoped projection. Provide a fresh client when the scope changes. */
export function buildActivityHttp(options: BuildActivityClientOptions): BuildActivitySource {
  const { baseUrl, token, pageSize = 40, project, fetch: read = fetch } = options;
  const base = new URL(baseUrl);
  if (base.username || base.password || !['http:', 'https:'].includes(base.protocol)) throw new TypeError('Invalid Aiur base URL');
  const headers = { authorization: `Bearer ${token}`, accept: 'application/json' };
  const request = async (path: string, params: Record<string, string>, signal?: AbortSignal) => {
    const url = new URL(`/api/v1/build-activity/${path}`, base);
    for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
    if (project) url.searchParams.set('project', project);
    const response = await read(url, { headers, signal, redirect: 'error' });
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      throw new BuildActivityError(body?.error?.code ?? 'read_failed', response.status);
    }
    return response.json();
  };

  return {
    async snapshot({ signal } = {}) {
      return parseSnapshot(await request('snapshot', { limit: String(pageSize) }, signal));
    },
    async history(cursor, repository, { signal } = {}) {
      return parseHistory(await request('history', { cursor, limit: String(pageSize) }, signal), repository);
    },
    async buildOrder(root, { signal } = {}) {
      const body = await request('build-order', root ? { root } : {}, signal);
      if (body?.contract !== 'aiur.build_order' || body?.contract_version !== 1 || !Array.isArray(body.tickets)) {
        throw new TypeError('Invalid Build Order document');
      }
      return body as ActivityBuildOrder;
    },
  };
}
