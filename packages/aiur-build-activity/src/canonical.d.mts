/**
 * The interfaces that the TypeScript host uses from the canonical dashboard JavaScript.
 * The package build assembles the matching runtime facade and copies its modules.
 */
import type { ActivityFilters, ActivitySection } from './contract.mjs';

type Sections<Row> = Record<ActivitySection, Row[]>;
type Card<Row> = { t: Row; sec: ActivitySection; kb?: boolean; det?: string; h?: number };
type PositionedCard<Row> = Card<Row> & { key: string; y: number; h: number; lane?: number; lanes?: number };
type Layout<Row> = {
  band: { BK: number; h: number; items: PositionedCard<Row>[] };
  secs: Record<Exclude<ActivitySection, 'now'>, {
    h: number;
    items: PositionedCard<Row>[];
    labels: object[];
    marks: object[];
    unplaced?: string[];
  }>;
};

export declare const FKEYS: Array<keyof ActivityFilters>;
export declare const ganttExt: object;
export declare function computeLayout<Row>(data: Sections<Row>, state: object, dims: object, sources: object, extensions: object): Layout<Row>;
export declare function createKanbanBoard<Row>(data: Sections<Row>, state: object, size: string, card: (item: Card<Row>) => HTMLElement): HTMLElement;
export declare function edgeGeometry(start: object, end: object, origin: object): { path: string; arrow: string };
export declare function kanbanSize(state: object, width: number): string;
export declare function laneWidth(dims: { vpW: number; vpH: number; gut: number }, count: number, flow: boolean): { gap: number; cw: number };
export declare function listHTML(data: object, state: object, history: object, payload: object, now: number | null): string;
export declare function makeLabel(label: object): [HTMLElement, HTMLElement | null];
export declare function makeMark(mark: object): HTMLElement;
export declare function markBuildOrderTickets(host: HTMLElement, resolve: (id: string) => { id: string; title: string } | undefined): void;
export declare function match(ticket: object, state: object): boolean;
export declare function placeMark(element: HTMLElement, mark: object, width: number, gutter: number): void;
export declare function renderTicketCard(item: object, context: object): HTMLElement;
export declare function rowOk(state: object, ticket: object): boolean;
export declare function mountActivityViews<T>(renderers: Record<string, (options: T) => void>): {
  render(view: string, options: T): boolean;
  dispose(): void;
};
