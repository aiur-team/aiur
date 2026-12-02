export { TicketDetailController } from './controller.mjs';
export type { TicketDetailAdapters, TicketDetailControl, TicketDetailError, TicketDetailState } from './controller.mjs';
import type { TicketDetailAdapters } from './controller.mjs';

export declare function ticketDetailHttpAdapters(options: { baseUrl: string; token: string; identifier: string }): TicketDetailAdapters;
