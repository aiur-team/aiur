import { showToast } from '../dist/js/index.js';
const theme = new URLSearchParams(location.search).get('theme');
if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
for (const button of document.querySelectorAll('[data-toast]')) {
  button.addEventListener('click', () => showToast(button.dataset.toast, { tone: button.dataset.tone, timeout: 0 }));
}
for (const button of document.querySelectorAll('[data-open-dialog]')) {
  button.addEventListener('click', () => document.getElementById(button.dataset.openDialog).showModal());
}
for (const button of document.querySelectorAll('[data-close-dialog]')) {
  button.addEventListener('click', () => button.closest('dialog').close());
}
