type Choice = 'confirmed' | 'cancelled'
type Confirmation = { root: HTMLElement, label: string, trigger: HTMLElement, fallback?: HTMLElement, signal?: AbortSignal }

const pending = new WeakMap<HTMLElement, () => void>()

function parent(node: Node): Node | null {
  return node.parentNode ?? (node.nodeType === 11 && 'host' in node ? (node as ShadowRoot).host : null)
}

/**
 * Ask for one local choice. Replacing the dialog, removing its host or aborting cancels it.
 * @param input - Supply a connected panel, its trigger and a stable local fallback if the trigger may disappear.
 * @returns A UI decision only. An invalid panel or unavailable dialog also yields cancelled.
 * The caller owns authorization, request revisions and any resulting write.
 */
export function confirmChoice({ root, label, trigger, fallback, signal }: Confirmation): Promise<Choice> {
  const doc = root?.ownerDocument
  const Observer = doc?.defaultView?.MutationObserver
  if (!Observer || !root.isConnected || root === doc.documentElement || root === doc.body || root === doc.head ||
      typeof label !== 'string' || !label.trim() || !root.contains(trigger) || (fallback && !root.contains(fallback)) ||
      signal?.aborted)
    return Promise.resolve('cancelled')

  const dialog = doc.createElement('dialog')
  if (typeof dialog.showModal !== 'function') return Promise.resolve('cancelled')
  dialog.className = 'aiur-dialog'
  dialog.setAttribute('aria-label', label)
  const header = doc.createElement('header'), heading = doc.createElement('h2'), footer = doc.createElement('footer')
  header.className = 'aiur-dialog__header'
  heading.className = 'aiur-dialog__title'
  heading.textContent = label
  header.append(heading)
  footer.className = 'aiur-dialog__footer'
  const no = doc.createElement('button'), yes = doc.createElement('button')
  no.type = yes.type = 'button'
  no.className = 'aiur-button aiur-button--ghost'
  no.textContent = 'Cancel'
  no.autofocus = true
  yes.className = 'aiur-button'
  yes.textContent = 'Confirm'
  footer.append(no, yes)
  dialog.append(header, footer)

  return new Promise(resolve => {
    const lifetime = new AbortController()
    const listeners = { signal: lifetime.signal }
    const chain = new Set<Node>()
    const removed = (records: MutationRecord[]) =>
      records.some(record => Array.from(record.removedNodes).some(node => chain.has(node)))
    const watcher = new Observer(records => { if (removed(records)) cancel() })
    const cancel = () => finish('cancelled')
    function finish(answer: Choice) {
      if (lifetime.signal.aborted) return
      lifetime.abort()
      watcher.disconnect()
      if (pending.get(root) === cancel) pending.delete(root)
      if (dialog.open) dialog.close()
      dialog.remove()
      if (root.isConnected && !pending.has(root)) {
        if (root.contains(trigger)) trigger.focus({ preventScroll: true })
        if (fallback && root.contains(fallback) && !trigger.matches(':focus'))
          fallback.focus({ preventScroll: true })
      }
      resolve(answer)
    }
    const previous = pending.get(root)
    pending.set(root, cancel)
    previous?.()
    if (lifetime.signal.aborted || signal?.aborted || !root.isConnected) return cancel()
    signal?.addEventListener('abort', cancel, listeners)
    dialog.addEventListener('close', cancel, listeners)
    function dismiss(event: Event) {
      event.stopPropagation()
      event.preventDefault()
      cancel()
    }
    dialog.addEventListener('cancel', dismiss, listeners)
    dialog.addEventListener('keydown', event => {
      event.stopPropagation()
      if (event.key === 'Escape') { event.preventDefault(); cancel() }
    }, listeners)
    no.addEventListener('click', cancel, listeners)
    yes.addEventListener('click', () => {
      if (!dialog.open || !dialog.isConnected || !root.contains(dialog) || !dialog.contains(yes) ||
          removed(watcher.takeRecords())) return cancel()
      finish('confirmed')
    }, listeners)
    root.append(dialog)
    // Observe only the edges that could detach this modal. A remove/reinsert in one turn still retires it.
    for (let node: Node | null = dialog; node; node = parent(node)) {
      chain.add(node)
      watcher.observe(node, { childList: true })
    }
    try {
      dialog.showModal()
      if (dialog.open) no.focus({ preventScroll: true })
      else cancel()
    } catch { cancel() }
  })
}
