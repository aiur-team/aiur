function region(doc) {
    const existing = doc.querySelector('[data-aiur="toasts"]');
    if (existing)
        return existing;
    const list = doc.createElement('ol');
    list.className = 'aiur-toasts';
    list.dataset.aiur = 'toasts';
    // A polite live region announces each toast without stealing focus.
    list.setAttribute('aria-live', 'polite');
    list.setAttribute('role', 'status');
    doc.body.append(list);
    return list;
}
/** Show a transient message; returns a function that dismisses it. */
export function showToast(message, { tone = 'accent', timeout = 5000, region: target } = {}) {
    const item = document.createElement('li');
    item.className = tone === 'accent' ? 'aiur-toast' : `aiur-toast aiur-toast--${tone}`;
    const text = document.createElement('p');
    text.className = 'aiur-toast__text';
    text.textContent = message;
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'aiur-button aiur-button--ghost aiur-button--icon aiur-button--sm';
    close.setAttribute('aria-label', 'Dismiss');
    close.textContent = '×';
    item.append(text, close);
    let timer;
    const dismiss = () => { clearTimeout(timer); item.remove(); };
    close.addEventListener('click', dismiss);
    (target ?? region(document)).append(item);
    if (timeout > 0)
        timer = setTimeout(dismiss, timeout);
    return dismiss;
}
