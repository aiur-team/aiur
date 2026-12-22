import { promptIcons, renderIcon } from './icon.js';
import './prompt.css';

// Leave the prompt itself readable when scripts or clipboard access are unavailable.
export function enablePrompt(panel, name = 'Prompt') {
  const donation = name === 'Donation';
  const prompt = panel.querySelector('p');
  panel.insertAdjacentHTML('beforeend', `
    <textarea class="manual" aria-label="Copy this prompt" readonly hidden></textarea>
    <button type="button" class="square" id="copy${name}" aria-label="${donation ? 'Copy donation prompt' : 'Copy prompt'}"></button>
    <span id="${donation ? 'donationStatus' : 'copyStatus'}" role="status" aria-atomic="true"></span>`);
  const button = panel.querySelector('button');
  const manual = panel.querySelector('textarea');
  const status = panel.querySelector('[role=status]');
  const icon = renderIcon(promptIcons.clipboard, 22);
  button.innerHTML = icon;

  let attempt = 0;
  button.addEventListener('click', async () => {
    const current = ++attempt;
    const text = prompt.textContent;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      if (current !== attempt) return;
      button.innerHTML = icon;
      status.textContent = 'Copy manually';
      prompt.hidden = true;
      manual.value = text;
      manual.hidden = false;
      manual.focus();
      manual.select();
      return;
    }
    if (current !== attempt) return;
    manual.hidden = true;
    prompt.hidden = false;
    button.innerHTML = renderIcon(promptIcons.check, 22);
    status.textContent = 'Copied';
    setTimeout(() => {
      if (current !== attempt) return;
      button.innerHTML = icon;
      status.textContent = '';
    }, 2100);
  });
}
