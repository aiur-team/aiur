import type { TicketDetailController, TicketDetailState } from './controller.mjs';
import { connectTicketFrame, element, heading } from './frame.mjs';
import { humanize, link, media, safeUrl, timeline, type TicketDocument } from './regions.mjs';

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

let nextHeadingId = 0;
const button = (label: string, part: string) => {
  const node = element('button', part, label);
  node.type = 'button';
  node.className = 'aiur-button aiur-button--ghost';
  return node;
};

function ticketHeadline(ticket: TicketDocument) {
  return [ticket.identifier && `#${ticket.identifier}`, ticket.title].filter(Boolean).join(' ') || 'Ticket details';
}

function createPanel(root: HTMLElement | ShadowRoot) {
  const dialog = element('dialog', 'dialog');
  dialog.className = 'aiur-dialog aiur-ticket-detail';
  const cover = element('div', 'cover');
  const title = heading('Ticket details', 'h2', 'heading');
  title.id = `aiur-ticket-detail-${++nextHeadingId}`;
  dialog.setAttribute('aria-labelledby', title.id);
  const header = element('header', 'header');
  const meta = element('div', 'status');
  const titleBlock = element('div', 'title');
  titleBlock.append(title, meta);
  const actions = element('div', 'actions');
  header.append(titleBlock, actions);
  const panels = element('div', 'panels');
  const side = element('aside', 'sidebar');
  const main = element('div', 'main');
  const documentRegion = element('section', 'document');
  const conversation = element('section', 'conversation');
  const footer = element('footer', 'composer');
  conversation.setAttribute('aria-label', 'Conversation');
  main.append(documentRegion, conversation, footer);
  panels.append(side, main);
  const announcement = element('p', 'announcement');
  announcement.setAttribute('role', 'status');
  dialog.append(cover, header, announcement, panels);
  root.append(dialog);
  return { dialog, cover, title, meta, actions, side, documentRegion, conversation, footer, announcement };
}

/** Mount the shared host-themed ticket dialog. The host owns its transport and its action slots. */
export function mountTicketDetail(root: HTMLElement | ShadowRoot, options: TicketDetailViewOptions) {
  const { planning, slots, allowOperatorActions } = options;
  const controller = planning ? undefined : options.controller;
  const view = createPanel(root);
  const close = button('Close', 'close');
  const refresh = controller && button('Refresh', 'refresh');
  const earlier = controller && button('Load earlier', 'earlier');
  const dynamicLinks = element('div', 'links');
  const permalink = safeUrl(options.permalink, options.baseUrl);
  const copy = permalink ? button('Copy link', 'copy') : undefined;
  const operator = !planning && allowOperatorActions ? slots?.actions : undefined;
  if (operator) view.actions.append(operator);
  if (slots?.cover) view.cover.append(slots.cover);
  view.cover.hidden = !view.cover.children.length;
  view.actions.append(dynamicLinks);
  if (copy) view.actions.append(copy);
  if (refresh) view.actions.append(refresh);
  view.actions.append(close);
  if (slots?.conversation && !planning) view.conversation.append(slots.conversation);
  view.conversation.hidden = !view.conversation.children.length;
  if (slots?.composer && !planning) view.footer.append(slots.composer);
  view.footer.hidden = !view.footer.children.length;
  const frame = connectTicketFrame(view.dialog, view.title, () => {
    controller?.disconnect();
    options.onClose?.();
  });
  const events = new AbortController();
  const signal = events.signal;
  close.addEventListener('click', () => frame.close(), { signal });
  copy?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(permalink!.href);
      if (!signal.aborted) view.announcement.textContent = 'Link copied';
    } catch {
      if (!signal.aborted) view.announcement.textContent = 'Could not copy the link';
    }
  }, { signal });
  refresh?.addEventListener('click', () => void controller?.load(), { signal });
  earlier?.addEventListener('click', () => void controller?.loadEarlier(), { signal });
  const render = () => renderDetail(view, options, controller?.state, dynamicLinks, refresh, earlier);
  controller?.addEventListener('aiur-ticket-detail-state', render, { signal });
  render();
  frame.open(options.origin);
  if (controller) {
    controller.connect();
    void controller.load();
  }
  return {
    dialog: view.dialog,
    close: frame.close,
    destroy() {
      events.abort();
      frame.destroy();
      view.dialog.remove();
    },
  };
}

type Control = HTMLButtonElement | undefined;

function renderDetail(
  view: ReturnType<typeof createPanel>,
  options: TicketDetailViewOptions,
  state: TicketDetailState | undefined,
  links: HTMLElement,
  refresh: Control,
  earlier: Control,
) {
  const ticket: TicketDocument = state?.detail ?? {};
  const title = options.planning?.title ?? ticketHeadline(ticket);
  if (view.title.textContent !== title) view.title.textContent = title;
  view.announcement.textContent = options.planning ? 'Not filed' : (state?.announcement ?? '');
  if (refresh) {
    refresh.disabled = state?.controls.refresh.disabled ?? false;
    refresh.textContent = state?.error ? 'Retry' : 'Refresh';
  }
  const status = options.planning ? 'Not filed' : humanize(ticket.status);
  view.meta.textContent = ticket.phase && !options.planning ? `${status} · ${humanize(ticket.phase)}` : status;
  renderLinks(links, ticket, options.baseUrl);
  renderDocument(view.documentRegion, options, ticket);
  if (!options.planning && state?.detail) {
    if (earlier) earlier.disabled = state.loading;
    view.side.replaceChildren(timeline(ticket, state.detail.next_cursor ? earlier : undefined), media(ticket, options.baseUrl));
  } else {
    view.side.replaceChildren();
  }
  const related = options.related;
  if (related?.blockers.length) view.side.append(relationList('Blockers', related.blockers));
  if (related?.unblocks.length) view.side.append(relationList('Unblocks', related.unblocks));
}

function relationList(label: string, entries: readonly string[]) {
  const section = element('section', 'relationships');
  const list = element('ul', 'relationship-list');
  list.append(...entries.map(entry => element('li', 'relationship', entry)));
  section.append(heading(label, 'h3', 'region-heading'), list);
  return section;
}

function renderLinks(region: HTMLElement, ticket: TicketDocument, baseUrl: string) {
  const issue = link(ticket.url, baseUrl, 'Issue on GitHub');
  const pr = link(ticket.pr?.url, baseUrl, ticket.pr?.number ? `PR #${ticket.pr.number}` : 'Pull request');
  region.replaceChildren(...[issue, pr].filter((link): link is HTMLAnchorElement => link !== null));
}

function renderDocument(region: HTMLElement, options: TicketDetailViewOptions, ticket: TicketDocument) {
  const documentSlot = options.slots?.document;
  if (documentSlot) {
    if (region.firstChild !== documentSlot) region.replaceChildren(documentSlot);
    return;
  }
  const body = options.planning?.text ?? ticket.summary?.text;
  region.replaceChildren(heading('Document', 'h3', 'region-heading'));
  if (body) region.append(element('p', 'summary', body));
}
