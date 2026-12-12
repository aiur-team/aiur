export declare const BUILD_ACTIVITY_CONTRACT = "aiur.build_activity";
export declare const BUILD_ACTIVITY_VERSION = 1;
export declare const ACTIVITY_VIEWS: readonly ["list", "kanban", "timeline", "build-order"];
export type ActivityView = typeof ACTIVITY_VIEWS[number];
export type ActivitySection = 'now' | 'plan' | 'nq' | 'hist';
export type TicketIdentity = {
    repository: string;
    id: string;
    kind: 'ticket' | 'planning';
};
export type ActivityMember = {
    identity: TicketIdentity;
    id: string;
    number: number | null;
    title: string;
    section: ActivitySection;
    status: string | null;
    lane: string | null;
    feature: string | null;
    progress: number | null;
    started_at: number | null;
    ended_at: number | null;
    estimate_hours: number | null;
    queue_position: number | null;
    type?: string | null;
    complexity?: number | null;
    points?: number | null;
    dependencies: string[];
    dependency_states?: Record<string, string | null>;
    unblocks: string[];
};
export type ActivityGroup = {
    key: string;
    label: string;
    hue: number | null;
};
export type SelectedMember = Omit<ActivityMember, 'section'> & {
    section: ActivitySection | null;
};
export type ActivityHistory = {
    total: number | null;
    next_cursor: string | null;
};
export type SourceHealth = {
    state: string;
    observed_at: number | null;
};
export type ActivitySnapshot = {
    contract: typeof BUILD_ACTIVITY_CONTRACT;
    contract_version: typeof BUILD_ACTIVITY_VERSION;
    version: string;
    repository: string;
    observed_at: number | null;
    sections: Record<ActivitySection, ActivityMember[]>;
    lanes: ActivityGroup[];
    features: ActivityGroup[];
    sources?: Record<string, SourceHealth>;
    history: ActivityHistory;
};
export type ActivityHistoryPage = {
    version: string;
    rows: ActivityMember[];
    history: ActivityHistory;
};
export type ActivityFilters = Partial<Record<'feature' | 'lane' | 'tstate' | 'model' | 'astate' | 'stage', string[]>>;
export type BuildOrderTicket = {
    id: string;
    number: number | null;
    title: string;
    status?: string;
    lane?: string | null;
    feature?: string | null;
    estimate_hours?: number | null;
    progress_percent?: number | null;
    activity_identity?: TicketIdentity;
};
export type ActivityBuildOrder = {
    contract: 'aiur.build_order';
    contract_version: 1;
    repository: string;
    tickets: BuildOrderTicket[];
    features?: Array<{
        key: string;
        title: string;
    }>;
};
export declare function isMember(value: unknown, repository: string, section: ActivitySection): value is ActivityMember;
export declare function parseSnapshot(value: unknown): ActivitySnapshot;
export declare function parseHistory(value: unknown, repository: string): ActivityHistoryPage;
export declare const identityKey: ({ repository, kind, id }: TicketIdentity) => string;
