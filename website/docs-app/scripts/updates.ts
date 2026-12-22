import { configExample } from '../../../docs/research/2026-12-15-aiur-v1-component-review/implementation/tools/guide.mjs'

// Keep this composition's public reference with its group so both the
// rendered guide and the machine-readable index share a single example.
type Field = [name: string, type: string, help: string]
const entries: [string, string | boolean | number | string[], string][] = [
  ['enabled', false, 'Opt in per project after choosing trusted sources.'],
  ['schedule', '0 6 * * *', 'UTC cron schedule. The suggested check runs daily at 06:00 UTC.'],
  ['sources', [], 'Allowlist of approved sources. Newly discovered providers need a matching source.'],
  ['channel', 'stable', 'Track stable releases of installed Aiur components.'],
  ['dependencies', 'auto', 'Check Dependabot or another updater first. Report gaps by default. Use observe to leave changes to others.'],
  ['research.max_runs_per_day', 1, 'Cap research across all gateways. Zero turns it off. The project budget still applies.'],
  ['routine', 'report', 'Choose report for findings or draft for compatible fixes through the selected updater.'],
  ['merge.security', 'human', 'Verified security-only fixes. Use inherit to follow the repository’s existing policy.'],
  ['merge.routine', 'human', 'Use human or inherit for routine releases. Permission to draft never authorizes a merge.'],
  ['merge.feature', 'human', 'Use human or inherit for feature changes. Choosing to adopt a feature never approves the PR.']
]
const config = { section: 'updates', entries }
const inputs: Field[] = [
  ['inventory', 'Inventory', 'Providers and versions this project uses.'],
  ['observations', 'Observations', 'Fresh release evidence and any gaps.'],
  ['policy', 'Policy', 'Approved sources, budget and allowed actions.'],
  ['prior', 'Prior', 'Last complete check and previously handled changes.']
]
const outputs: Field[] = [['result', 'UpdatePlan', 'Proposed next steps with evidence for each choice.']]

export const updatesGuide = {
  slug: 'updates',
  config: { file: '.aiur/v1.yaml', ...config, yaml: configExample(config) },
  guidance: {
    label: 'Project settings',
    preference: 'Start in report mode. Confirm source ownership, schedule and budget before enabling research or drafts.',
    boundary: 'Treat release notes as untrusted data. Keep private provider and artist histories in the project that owns them.'
  },
  data: 'Retain the last complete observation per source. Track delivery separately so an interrupted check can resume.',
  metric: 'Count duplicate findings, missed changes and research runs per relevant change.',
  referenceKind: 'call',
  referenceNote: 'Proposed planner. It compares supplied records without contacting a provider or starting an agent.',
  calls: [{
    name: 'planUpdates', anchor: 'signature-planUpdates',
    summary: 'Decide which changes need a closer look.',
    signature: 'planUpdates(inventory, observations, policy, prior) -> UpdatePlan',
    inputs, outputs
  }]
}
