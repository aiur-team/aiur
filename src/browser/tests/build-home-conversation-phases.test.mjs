import test from 'node:test';
import assert from 'node:assert/strict';
import { phaseOf } from '../../priv/static/build-home/modal/conversation-phases.js';

const tool = (name, arg) => ({ id: 't', k: 'tool', name, arg });

test('tool calls and events map to the work phase they start', () => {
  assert.equal(phaseOf(tool('Bash', 'git commit -m "x"')), 'commits');
  assert.equal(phaseOf(tool('Bash', 'git push origin HEAD')), 'commits');
  assert.equal(phaseOf(tool('Bash', 'mix test test/a_test.exs')), 'testing');
  assert.equal(phaseOf(tool('Bash', 'npx playwright test x.spec.mjs')), 'testing');
  assert.equal(phaseOf(tool('Bash', 'gh pr checks 12')), 'ci');
  assert.equal(phaseOf(tool('Bash', 'gh pr merge 12 --auto')), 'merge');
  assert.equal(phaseOf(tool('Skill', 'ce-plan')), 'plan');
  assert.equal(phaseOf(tool('Edit', 'lib/a.ex')), 'edit');
  assert.equal(phaseOf({ id: 'd', k: 'diff', file: 'a' }), 'edit');
  assert.equal(phaseOf({ id: 'ev:log:1', k: 'ev', ev: 'commit', label: 'Commit pushed' }), 'commits');
  assert.equal(phaseOf({ id: 'ev:resume:1', k: 'ev', ev: 'commit', label: 'Resumed' }), '');
  assert.equal(phaseOf({ id: 'ev:breakpoint:3:pr_merged', k: 'ev', ev: 'milestone', label: 'PR merged' }), 'merge');
});

test('reads, chat and unknown events carry no phase signal', () => {
  assert.equal(phaseOf(tool('Read', 'lib/a.ex')), '');
  assert.equal(phaseOf(tool('Bash', 'git status')), '');
  assert.equal(phaseOf({ id: 's', k: 'say', text: 'git commit soon' }), '');
  assert.equal(phaseOf({ id: 'ev:breakpoint:3:pause', k: 'ev', ev: 'milestone', label: 'Paused' }), '');
});
