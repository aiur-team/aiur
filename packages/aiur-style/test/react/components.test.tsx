// @vitest-environment jsdom
import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { Chip, Meter, ReviewCard, StageMap, Dialog, FormField } from '../../src/react/index.js';

const html = (node: React.ReactNode) =>
  new DOMParser().parseFromString(renderToString(node), 'text/html').body.firstElementChild!;

it('Chip maps tone and dot onto the vanilla class contract', () => {
  const chip = html(<Chip tone="blocking" dot>Blocking</Chip>);
  expect(chip.className).toBe('aiur-chip aiur-chip--blocking');
  expect(chip.querySelector('.aiur-chip__dot')?.getAttribute('aria-hidden')).toBe('true');
  expect(html(<Chip>Plain</Chip>).className).toBe('aiur-chip');
});

it('Meter renders a known value as a sized bar with its number', () => {
  const meter = html(<Meter label="Claude weekly" value={0.82} />);
  expect((meter as HTMLElement).style.getPropertyValue('--aiur-meter-value')).toBe('0.82');
  const track = meter.querySelector('[role="meter"]')!;
  expect(track.getAttribute('aria-valuenow')).toBe('0.82');
  expect(track.getAttribute('aria-valuetext')).toBe('82%');
  expect(meter.classList.contains('aiur-meter--unknown')).toBe(false);
});

it('Meter renders an unknown value as unknown, never as zero', () => {
  const meter = html(<Meter label="Codex usage" value={null} />);
  expect(meter.classList.contains('aiur-meter--unknown')).toBe(true);
  expect((meter as HTMLElement).style.getPropertyValue('--aiur-meter-value')).toBe('');
  const track = meter.querySelector('[role="meter"]')!;
  expect(track.hasAttribute('aria-valuenow')).toBe(false);
  expect(track.getAttribute('aria-valuetext')).toBe('Unknown');
  expect(meter.textContent).not.toContain('0%');
});

it('ReviewCard marks only the recommended option', () => {
  const card = html(<ReviewCard title="Next surface?" question="Pick one" options={[
    { id: 'a', label: 'Tables', recommended: true }, { id: 'b', label: 'Modals' }]} />);
  const options = Array.from(card.querySelectorAll('.aiur-review__option'));
  expect(options.map(option => option.hasAttribute('data-recommended'))).toEqual([true, false]);
  expect(options[0].querySelector('.aiur-chip--super')?.textContent).toBe('Recommended');
});

it('StageMap marks the current stage as the current step', () => {
  const map = html(<StageMap stages={[{ id: 'p', label: 'Plan', state: 'done' }, { id: 'r', label: 'Review', state: 'current' }, { id: 'm', label: 'Merge' }]} />);
  const stages = Array.from(map.querySelectorAll('li'));
  expect(stages.map(stage => stage.dataset.state)).toEqual(['done', 'current', 'pending']);
  expect(stages.map(stage => stage.getAttribute('aria-current'))).toEqual([null, 'step', null]);
});

it('FormField links its label to the control by id', () => {
  const field = html(<FormField label="Ticket" htmlFor="ticket" error="Required"><input id="ticket" className="aiur-input" /></FormField>);
  expect(field.querySelector('label')?.getAttribute('for')).toBe('ticket');
  expect(field.querySelector('.aiur-error')?.getAttribute('role')).toBe('alert');
});

it('Dialog opens and closes the native modal from its open prop', () => {
  const showModal = vi.fn(function (this: HTMLDialogElement) { this.setAttribute('open', ''); });
  const close = vi.fn(function (this: HTMLDialogElement) { this.removeAttribute('open'); });
  Object.assign(HTMLDialogElement.prototype, { showModal, close });
  const container = document.createElement('div');
  const root = createRoot(container);
  act(() => root.render(<Dialog id="d" open title="Add agent" onClose={() => {}}>Body</Dialog>));
  expect(showModal).toHaveBeenCalledTimes(1);
  expect(container.querySelector('dialog')?.getAttribute('aria-labelledby')).toBe('d-title');
  act(() => root.render(<Dialog id="d" open={false} title="Add agent" onClose={() => {}}>Body</Dialog>));
  expect(close).toHaveBeenCalledTimes(1);
  act(() => root.unmount());
});
