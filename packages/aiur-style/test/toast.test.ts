// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { showToast } from '../src/js/toast.js';

afterEach(() => { document.body.replaceChildren(); vi.useRealTimers(); });

test('toasts share one polite live region and carry their tone', () => {
  showToast('Agent added');
  showToast('Delivery failed', { tone: 'blocking' });
  const regions = document.querySelectorAll('[data-aiur="toasts"]');
  expect(regions).toHaveLength(1);
  expect(regions[0].getAttribute('aria-live')).toBe('polite');
  const toasts = Array.from(regions[0].querySelectorAll('.aiur-toast'));
  expect(toasts.map(toast => toast.textContent?.replace('×', ''))).toEqual(['Agent added', 'Delivery failed']);
  expect(toasts[1].classList.contains('aiur-toast--blocking')).toBe(true);
  expect(toasts[0].classList.contains('aiur-toast--accent')).toBe(false);
});

test('a toast removes itself after its timeout, and timeout 0 keeps it until dismissed', () => {
  vi.useFakeTimers();
  showToast('Transient', { timeout: 1000 });
  const sticky = showToast('Sticky', { timeout: 0 });
  vi.advanceTimersByTime(999);
  expect(document.querySelectorAll('.aiur-toast')).toHaveLength(2);
  vi.advanceTimersByTime(1);
  expect(Array.from(document.querySelectorAll('.aiur-toast'), t => t.querySelector('p')!.textContent)).toEqual(['Sticky']);
  vi.advanceTimersByTime(60_000);
  expect(document.querySelectorAll('.aiur-toast')).toHaveLength(1);
  sticky();
  expect(document.querySelectorAll('.aiur-toast')).toHaveLength(0);
});

test('the dismiss button removes only its own toast', () => {
  showToast('First', { timeout: 0 });
  showToast('Second', { timeout: 0 });
  document.querySelector<HTMLButtonElement>('.aiur-toast button')!.click();
  expect(Array.from(document.querySelectorAll('.aiur-toast p'), p => p.textContent)).toEqual(['Second']);
});
