export interface TicketDetailError { action: 'read'; code: 'permission_denied' | 'read_failed'; message: string; error: unknown }
export interface TicketDetailControl { label: string; hidden: boolean; disabled: boolean }
export interface TicketDetailState { detail: Record<string, any> | null; loading: boolean; error: TicketDetailError | null; version: string | null; announcement: string; controls: { refresh: TicketDetailControl }; focusOrder: string[] }
export interface TicketDetailQuery { timeline_limit?: number; cursor?: string }
export interface TicketDetailAdapters { read(options?: TicketDetailQuery, signal?: AbortSignal): Promise<Record<string, any>>; subscribe?(callback: (event: { version?: string }) => void): (() => void) | void }
export declare class TicketDetailController extends EventTarget { constructor(adapters?: TicketDetailAdapters); readonly state: TicketDetailState; adapters: TicketDetailAdapters; load(options?: TicketDetailQuery): Promise<boolean>; loadEarlier(): Promise<boolean>; connect(): () => void; disconnect(): void }
