const root = document.documentElement;
const themeToggle = document.getElementById('themeToggle');
const promptBox = document.getElementById('prompt');
const copyButton = document.getElementById('copyPrompt');
const feedback = document.getElementById('copyStatus');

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

function edited() {
  feedback.textContent = '';
  copyButton.disabled = !promptBox.value.trim();
}

edited();
copyButton.hidden = false;
promptBox.addEventListener('input', edited);
copyButton.addEventListener('click', async () => {
  const text = promptBox.value;
  feedback.textContent = '';
  try {
    await navigator.clipboard.writeText(text);
    if (text === promptBox.value) feedback.textContent = 'Copied. Paste into your coding agent.';
  } catch {
    if (text !== promptBox.value) return;
    promptBox.focus();
    promptBox.select();
    feedback.textContent = 'Prompt selected. Use your device’s Copy command.';
  }
});
