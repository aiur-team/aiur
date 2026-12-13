/** Connect a native modal to its host's dismissal and focus lifecycle. */
export function connectTicketFrame(
  dialog                   ,
  heading                                          ,
  onClose               ,
  closeOnSurface = false,
)              {
  let origin                     = null;
  let opened = false;
  const events = new AbortController();
  const close = ({ focus = true, notify = true }               = {}) => {
    if (!opened) return;
    opened = false;
    const trigger = origin;
    origin = null;
    if (dialog.open) dialog.close();
    if (focus && trigger?.isConnected && !trigger.matches(':disabled, [aria-disabled="true"]')) trigger.focus();
    if (notify) onClose?.();
  };

  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    close();
  }, { signal: events.signal });
  dialog.addEventListener('close', () => { if (!dialog.open) close(); }, { signal: events.signal });
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) {
      const bounds = dialog.getBoundingClientRect();
      if (closeOnSurface || event.clientX < bounds.left || event.clientX > bounds.right ||
          event.clientY < bounds.top || event.clientY > bounds.bottom) close();
    }
  }, { signal: events.signal });

  return {
    dialog,
    open(trigger = null) {
      if (opened) return;
      const root = dialog.getRootNode()                         ;
      const active = root.activeElement;
      origin = trigger ?? (active instanceof HTMLElement || active instanceof SVGElement ? active : null);
      dialog.showModal();
      opened = true;
      (typeof heading === 'function' ? heading() : heading)?.focus();
    },
    close,
    destroy() {
      events.abort();
      close();
    },
  };
}

export function element                                       (
  name   ,
  part         ,
  value         ,
)                           {
  const node = document.createElement(name);
  if (part) node.setAttribute('part', part);
  if (value) node.textContent = value;
  return node;
}

export function heading(title        , kind             , part        ) {
  const node = element(kind, part, title);
  node.tabIndex = -1;
  return node;
}
