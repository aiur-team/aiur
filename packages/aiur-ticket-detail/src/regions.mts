import { element, heading } from './frame.mjs';

export type TicketMedia = {
  kind?: string;
  url?: string;
  caption?: string;
};
export type TicketEvent = {
  at?: string;
  kind?: string;
  label?: string;
};
export type TicketDocument = {
  identifier?: string;
  title?: string;
  url?: string;
  status?: string;
  phase?: string;
  summary?: { text?: string };
  pr?: { number?: number; url?: string };
  media?: TicketMedia[];
  timeline?: TicketEvent[];
};

export function safeUrl(href: string | undefined, baseUrl: string): URL | null {
  if (!href) return null;
  try {
    const url = new URL(href, baseUrl);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null;
    return url;
  } catch {
    return null;
  }
}

export function link(href: string | undefined, baseUrl: string, label: string): HTMLAnchorElement | null {
  const url = safeUrl(href, baseUrl);
  if (!url) return null;
  const node = element('a', 'link', label);
  node.href = url.href;
  node.rel = 'noopener noreferrer';
  return node;
}

function mediaItem(item: TicketMedia, baseUrl: string) {
  const url = safeUrl(item.url, baseUrl);
  if (!url) return null;
  const figure = element('figure', 'media-item');
  switch (item.kind) {
    case 'image': {
      const image = element('img', 'image');
      image.src = url.href;
      image.alt = item.caption ?? '';
      image.loading = 'lazy';
      figure.append(image);
      break;
    }
    case 'video':
    case 'audio': {
      const player = element(item.kind, item.kind);
      player.src = url.href;
      player.controls = true;
      player.preload = 'none';
      player.setAttribute('aria-label', item.caption ?? (item.kind === 'video' ? 'Ticket video' : 'Ticket audio'));
      figure.append(player);
      break;
    }
    default:
      return null;
  }
  if (item.caption) figure.append(element('figcaption', 'media-caption', item.caption));
  return figure;
}

export function media(ticket: TicketDocument, baseUrl: string): HTMLElement {
  const region = element('section', 'media');
  const items = (ticket.media ?? []).map((item) => mediaItem(item, baseUrl))
    .filter((item): item is HTMLElement => item !== null);
  if (!items.length) return region;
  region.setAttribute('aria-label', 'Media');
  const list = element('div', 'media-grid');
  list.append(...items);
  region.append(heading('Media', 'h3', 'region-heading'), list);
  return region;
}

export function timeline(ticket: TicketDocument, earlier?: HTMLButtonElement): HTMLElement {
  const region = element('section', 'timeline');
  region.setAttribute('aria-label', 'Timeline');
  const list = element('ol', 'timeline-list');
  for (const item of ticket.timeline ?? []) {
    const row = element('li', 'timeline-item');
    if (item.at) {
      const time = element('time', 'timestamp', item.at);
      time.dateTime = item.at;
      row.append(time);
    }
    row.append(element('span', 'timeline-label', item.label ?? humanize(item.kind)));
    list.append(row);
  }
  region.append(heading('Timeline', 'h3', 'region-heading'), list);
  if (earlier) region.append(earlier);
  return region;
}

export const humanize = (value?: string) => value ? value.replaceAll('_', ' ') : 'Unknown';
