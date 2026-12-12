import { type ActivityFilters, type ActivitySnapshot, type ActivityView, type SelectedMember, type TicketIdentity } from './contract.mjs';
import { type BuildActivitySource } from './transport.mjs';
export { ACTIVITY_VIEWS, BUILD_ACTIVITY_CONTRACT, BUILD_ACTIVITY_VERSION, identityKey, parseSnapshot } from './contract.mjs';
export type { ActivityBuildOrder, ActivityFilters, ActivityHistoryPage, ActivityMember, ActivitySnapshot, ActivityView, SelectedMember, TicketIdentity } from './contract.mjs';
export { BuildActivityError, buildActivityHttp } from './transport.mjs';
export type { BuildActivityClientOptions, BuildActivitySource } from './transport.mjs';
export type TicketActivation = {
    identity: TicketIdentity;
    member: SelectedMember;
    view: ActivityView;
    origin: HTMLElement | SVGElement;
};
export type BuildActivityOptions = {
    view?: ActivityView;
    filters?: ActivityFilters;
    snapshot?: ActivitySnapshot;
    source?: BuildActivitySource;
    buildOrderRoot?: string | null;
    pollMs?: number | null;
    onActivate?: (event: TicketActivation) => void;
    onViewChange?: (view: ActivityView) => void;
    onError?: (error: unknown) => void;
};
export type BuildActivityMount = {
    update: (snapshot: ActivitySnapshot) => void;
    setView: (view: ActivityView) => void;
    setFilters: (filters: ActivityFilters) => void;
    setSource: (source: BuildActivitySource | undefined) => void;
    setBuildOrderRoot: (root: string | null) => void;
    refresh: () => Promise<void>;
    loadEarlier: () => Promise<void>;
    dispose: () => void;
    readonly view: ActivityView;
    readonly selection: TicketIdentity | null;
};
/** Mount four Aiur views in one host-owned element. Each mount owns its reads, focus and selection. */
export declare function mountBuildActivity(root: HTMLElement | ShadowRoot, options?: BuildActivityOptions): BuildActivityMount;
