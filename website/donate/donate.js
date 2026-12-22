import { enablePrompt } from '../src/prompt.js';

const root = document.documentElement;
const themeToggle = document.getElementById('themeToggle');

function showTheme() {
  const dark = root.dataset.theme !== 'light';
  themeToggle.setAttribute('aria-pressed', String(dark));
  themeToggle.title = dark ? 'Switch to light mode' : 'Switch to dark mode';
  document.querySelector('meta[name="theme-color"]').content = getComputedStyle(root).backgroundColor;
}

showTheme();
themeToggle.hidden = false;
themeToggle.addEventListener('click', () => {
  root.dataset.theme = root.dataset.theme === 'light' ? 'dark' : 'light';
  try { localStorage.setItem('aiur-theme', root.dataset.theme); } catch {}
  showTheme();
});

enablePrompt(document.querySelector('.prompt'));
