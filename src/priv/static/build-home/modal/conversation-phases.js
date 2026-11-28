import { esc } from '../dom.js';
import { fmtT } from '../util.js';

// Work phases derived from transcript entries; entries without a signal stay in the current phase.
export const PHASES = { reading: 'Reading ticket', plan: 'Plan', progress: 'Progress', commits: 'Commits', testing: 'Testing', ci: 'CI', review: 'Review', merge: 'Merge' };
const MILESTONES = { implementation_started: 'progress', pr_opened: 'ci', pr_reviewed: 'review', pr_merged: 'merge' };
const EVENTS = { commit: 'commits', pr: 'ci', review: 'review', merge: 'merge' };
const TOOLS = [
  [/\bgh pr merge\b|merge[- ]queue/i, 'merge'],
  [/\bgh (pr checks|run (view|watch|list|rerun))\b/i, 'ci'],
  [/\bgit (commit|push)\b/i, 'commits'],
  [/\b(mix test|npm (run )?test|npx playwright|playwright test|pytest|cargo test|go test|vitest|jest)\b/i, 'testing'],
  [/code-review|gh pr review|\bhuman-review\b/i, 'review'],
  [/ExitPlanMode|ce-plan|ce-brainstorm|TodoWrite|update_plan/i, 'plan'],
];
const EDITS = /^(edit|write|multiedit|apply_patch|notebookedit)$/i;
export function phaseOf(o) {
  if (o.k === 'ev') {
    if (o.ev === 'milestone') return MILESTONES[/^ev:breakpoint:[^:]+:(.+)$/.exec(o.id)?.[1]] || '';
    if (o.ev === 'commit') return o.label === 'Commit pushed' ? 'commits' : '';
    return EVENTS[o.ev] || '';
  }
  if (o.k !== 'tool' && o.k !== 'diff') return '';
  const text = (o.name || '') + ' ' + (o.arg || '');
  const hit = TOOLS.find(([re]) => re.test(text));
  if (hit) return hit[1];
  return o.k === 'diff' || EDITS.test(o.name || '') ? 'edit' : '';
}
// An edit opens Progress early on; once CI or review has started, edits are fixes inside that phase.
const next = (current, signal) => !signal ? current : signal === 'edit' ? (['ci', 'review', 'merge'].includes(current) ? current : 'progress') : signal;
const opened = new Map();
export function sectionLog(log) {
  log.querySelectorAll(':scope > .cv-phase').forEach(section => section.replaceWith(...section.querySelector('.cv-phase-content').children));
  const groups = [];
  let phase = 'reading';
  for (const el of log.querySelectorAll(':scope > [data-k]')) {
    const p = next(phase, el.dataset.phase);
    if (!groups.length || p !== phase) groups.push({ phase: p, rows: [] });
    phase = p; groups.at(-1).rows.push(el);
  }
  groups.forEach((group, index) => {
    const key = group.rows[0].dataset.eid, details = document.createElement('details');
    details.className = 'cv-phase'; details.dataset.phase = group.phase; details.dataset.key = key;
    details.open = opened.get(key) ?? index === groups.length - 1;
    const summary = document.createElement('summary'), content = document.createElement('div');
    summary.tabIndex = 0; summary.textContent = label(group); content.className = 'cv-phase-content';
    summary.addEventListener('click', () => opened.set(key, !details.open));
    log.insertBefore(details, group.rows[0]);
    content.append(...group.rows); details.append(summary, content);
  });
}
export const forgetPhases = () => opened.clear();
function label(group) {
  const name = group.phase === 'ci' && group.rows.some(el => el.dataset.phase === 'edit') ? 'CI fixes' : PHASES[group.phase];
  const times = group.rows.map(el => +el.dataset.ms).filter(Number.isFinite);
  const span = times.length ? ' · ' + fmtT(times[0]) + (times.at(-1) !== times[0] ? '–' + fmtT(times.at(-1)) : '') : '';
  return name + ' · ' + group.rows.length + (group.rows.length === 1 ? ' step' : ' steps') + span;
}
export function phasesHTML(log) {
  const sections = Array.from(log?.querySelectorAll(':scope > .cv-phase') || []);
  if (!sections.length) return '';
  return '<ol class="bm-workphases" aria-label="Work phases">' + sections.map(s => {
    const key = s.dataset.key;
    const parts = s.querySelector('summary').textContent.split(' · ');
    const details = parts.slice(1).join(' · ');
    return '<li><button type="button" data-phase-key="' + esc(key) + '"><span><strong>' + esc(parts[0]) + '</strong> · ' + esc(phaseSummary(s)) + '</span><small>' + esc(details) + '</small></button></li>';
  }).join('') + '</ol>';
}
export function phaseSummary(section) {
  const rows = Array.from(section.querySelectorAll('[data-k]'));
  const message = rows.filter(row => ['say', 'op'].includes(row.dataset.k) && (row.querySelector('p')?.textContent || '').trim()).at(-1);
  if (message) return message.querySelector('p')?.textContent || message.textContent.trim();
  const agentMessage = rows.filter(row => row.dataset.k === 'say').at(-1);
  if (agentMessage) return agentMessage.querySelector('p')?.textContent || agentMessage.textContent.trim();
  const edited = rows.filter(row => row.dataset.k === 'diff').map(row => row.dataset.file).filter(Boolean);
  if (edited.length) return `${edited.length} file${edited.length === 1 ? '' : 's'} edited · ${edited[0]}`;
  const edits = rows.filter(row => row.dataset.phase === 'edit');
  if (edits.length) {
    const paths = edits.map(row => row.querySelector('.cv-tool-summary')?.textContent?.split(' · ')[0]).filter(Boolean);
    if (paths.length) return `${paths.length} file${paths.length === 1 ? '' : 's'} edited · ${paths[0]}`;
  }
  const commits = rows.filter(row => row.dataset.phase === 'commits');
  if (commits.length) return commits.map(row => row.querySelector('.cv-tool-summary')?.textContent || row.dataset.label).filter(Boolean).at(-1) || `${commits.length} commit${commits.length === 1 ? '' : 's'} recorded`;
  const tests = rows.filter(row => row.dataset.phase === 'testing');
  if (tests.length) return tests.map(row => row.querySelector('.cv-tool-summary')?.textContent || row.dataset.label).filter(Boolean).at(-1) || `${tests.length} test run${tests.length === 1 ? '' : 's'} recorded`;
  const failed = rows.filter(row => row.classList.contains('bad')).map(row => row.dataset.label || row.textContent.trim()).filter(Boolean);
  if (failed.length) return `Failed: ${failed.join(', ')}`;
  const last = rows.at(-1);
  return last?.dataset.label || last?.querySelector('summary')?.textContent || last?.textContent.trim() || 'Work recorded';
}
