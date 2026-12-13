import { type ActivityBuildOrder, type ActivityHistoryPage, type ActivitySnapshot } from './contract.mjs';
export type ReadOptions = {
    signal?: AbortSignal;
};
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
export declare class BuildActivityError extends Error {
    readonly code: string;
    readonly status: number;
    constructor(code: string, status: number);
}
/** Reads the grant-scoped projection. Provide a fresh client when the scope changes. */
export declare function buildActivityHttp(options: BuildActivityClientOptions): BuildActivitySource;
