export { TicketDetailController } from './controller.mjs';
export type { TicketDetailAdapters, TicketDetailControl, TicketDetailError, TicketDetailState } from './controller.mjs';

export interface TicketDetailOptions {
  baseUrl?: string;
  token?: string;
  identifier?: string;
  adapters?: TicketDetailAdapters;
}

export declare class AiurTicketDetail extends HTMLElement {
  adapters: TicketDetailAdapters;
  readonly controller: TicketDetailController;
  configure(options: TicketDetailOptions): this;
  load(): Promise<boolean>;
}

export declare function defineTicketDetail(registry?: CustomElementRegistry): void;
export declare function mountTicketDetail(element: Element, options: TicketDetailOptions): {
  controller: TicketDetailController;
  destroy(): void;
  commands: { refresh(): Promise<boolean> };
};
