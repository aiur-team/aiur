import type { TicketDetailController } from './controller.mjs';

export type TicketDetailViewOptions = {
  controller?: TicketDetailController;
  planning?: { title: string; text?: string };
  baseUrl: string;
  origin?: HTMLElement | SVGElement | null;
  allowOperatorActions?: boolean;
  permalink?: string;
  related?: { blockers: readonly string[]; unblocks: readonly string[] };
  slots?: { cover?: HTMLElement; document?: HTMLElement; conversation?: HTMLElement; composer?: HTMLElement; actions?: HTMLElement };
  onClose?: () => void;
};

export declare function mountTicketDetail(root: HTMLElement | ShadowRoot, options: TicketDetailViewOptions): {
  dialog: HTMLDialogElement;
  close(): void;
  destroy(): void;
};
